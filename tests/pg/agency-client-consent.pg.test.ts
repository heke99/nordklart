import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { insertAuthUser, insertCompany, insertCompanyMember } from '@/tests/pg/fixtures'
import { getPool, withUserContext } from '@/tests/pg/setup'

/**
 * Covers 20260714130000_agency_client_consent_hardening:
 *   - An agency admin cannot self-activate a client link to a company they
 *     do not administer (previously possible → cross-tenant escalation).
 *   - Pending links can be created by agency admins.
 *   - The client company's owner approves (activates) the link.
 *   - Agency admins who also administer the client company (agency-created
 *     workspaces) can self-activate.
 */

async function seedAgencyWithAdmin(): Promise<{ agencyId: string; adminId: string }> {
  const adminId = await insertAuthUser()
  const agencyId = randomUUID()
  await getPool().query(
    `INSERT INTO public.agencies (id, name, status, created_by)
     VALUES ($1, 'Konsultbyrån AB', 'active', $2)`,
    [agencyId, adminId],
  )
  await getPool().query(
    `INSERT INTO public.agency_members (agency_id, user_id, role, status)
     VALUES ($1, $2, 'agency_admin', 'active')`,
    [agencyId, adminId],
  )
  return { agencyId, adminId }
}

describe('agency_clients consent hardening', () => {
  it('blocks an agency admin from inserting an ACTIVE link to a foreign company', async () => {
    const { agencyId, adminId } = await seedAgencyWithAdmin()
    const victimOwner = await insertAuthUser()
    const victimCompany = await insertCompany({ createdBy: victimOwner, name: 'Offer AB' })
    await insertCompanyMember({ companyId: victimCompany, userId: victimOwner, role: 'owner' })

    await withUserContext(adminId, async (client) => {
      await expect(
        client.query(
          `INSERT INTO public.agency_clients (agency_id, company_id, status)
           VALUES ($1, $2, 'active')`,
          [agencyId, victimCompany],
        ),
      ).rejects.toThrow(/row-level security/i)
    })
  })

  it('allows an agency admin to create a PENDING link', async () => {
    const { agencyId, adminId } = await seedAgencyWithAdmin()
    const clientOwner = await insertAuthUser()
    const clientCompany = await insertCompany({ createdBy: clientOwner, name: 'Kund AB' })
    await insertCompanyMember({ companyId: clientCompany, userId: clientOwner, role: 'owner' })

    await withUserContext(adminId, async (client) => {
      await expect(
        client.query(
          `INSERT INTO public.agency_clients (agency_id, company_id, status)
           VALUES ($1, $2, 'pending')`,
          [agencyId, clientCompany],
        ),
      ).resolves.toBeTruthy()
    })
  })

  it('blocks the agency admin from flipping a pending link to active', async () => {
    const { agencyId, adminId } = await seedAgencyWithAdmin()
    const clientOwner = await insertAuthUser()
    const clientCompany = await insertCompany({ createdBy: clientOwner, name: 'Kund AB' })
    await insertCompanyMember({ companyId: clientCompany, userId: clientOwner, role: 'owner' })
    await getPool().query(
      `INSERT INTO public.agency_clients (agency_id, company_id, status)
       VALUES ($1, $2, 'pending')`,
      [agencyId, clientCompany],
    )

    await withUserContext(adminId, async (client) => {
      const result = await client
        .query(
          `UPDATE public.agency_clients SET status = 'active'
           WHERE agency_id = $1 AND company_id = $2`,
          [agencyId, clientCompany],
        )
        .catch((err: Error) => err)

      // Either the WITH CHECK rejects loudly or zero rows update — both mean
      // the escalation is blocked and the link stays pending.
      if (result instanceof Error) {
        expect(result.message).toMatch(/row-level security/i)
      } else {
        expect(result.rowCount).toBe(0)
      }
    })

    const { rows } = await getPool().query(
      `SELECT status FROM public.agency_clients WHERE agency_id = $1 AND company_id = $2`,
      [agencyId, clientCompany],
    )
    expect(rows[0].status).toBe('pending')
  })

  it('lets the client company owner approve a pending link', async () => {
    const { agencyId } = await seedAgencyWithAdmin()
    const clientOwner = await insertAuthUser()
    const clientCompany = await insertCompany({ createdBy: clientOwner, name: 'Kund AB' })
    await insertCompanyMember({ companyId: clientCompany, userId: clientOwner, role: 'owner' })
    await getPool().query(
      `INSERT INTO public.agency_clients (agency_id, company_id, status)
       VALUES ($1, $2, 'pending')`,
      [agencyId, clientCompany],
    )

    await withUserContext(clientOwner, async (client) => {
      const result = await client.query(
        `UPDATE public.agency_clients
         SET status = 'active', approved_by_client_user_id = auth.uid(), approved_at = now()
         WHERE agency_id = $1 AND company_id = $2`,
        [agencyId, clientCompany],
      )
      expect(result.rowCount).toBe(1)
    })
  })

  it('allows self-activation when the agency admin also administers the client company', async () => {
    const { agencyId, adminId } = await seedAgencyWithAdmin()
    const clientCompany = await insertCompany({ createdBy: adminId, name: 'Byråns kund AB' })
    await insertCompanyMember({ companyId: clientCompany, userId: adminId, role: 'owner' })

    await withUserContext(adminId, async (client) => {
      await expect(
        client.query(
          `INSERT INTO public.agency_clients (agency_id, company_id, status)
           VALUES ($1, $2, 'active')`,
          [agencyId, clientCompany],
        ),
      ).resolves.toBeTruthy()
    })
  })
})

it('preserves declined and ended links while allowing only one fresh decision', async () => {
  const { agencyId, adminId } = await seedAgencyWithAdmin()
  const ownerId = await insertAuthUser()
  const companyId = await insertCompany({ createdBy: ownerId, name: 'Ny förfrågan AB' })
  await insertCompanyMember({ companyId, userId: ownerId, role: 'owner' })
  const values = [agencyId, companyId]
  const sql = "INSERT INTO public.agency_clients (agency_id, company_id, status) VALUES ($1, $2, 'pending')"
  const request = () => getPool().query(sql, values)
  for (const approved of [false, true]) {
    await request()
    if (approved) {
      await getPool().query("UPDATE public.agency_clients SET status='active', approved_at=now(), approved_by_client_user_id=$3 WHERE agency_id=$1 AND company_id=$2 AND status='pending'", [...values, ownerId])
    }
    await getPool().query("UPDATE public.agency_clients SET status='ended', ended_at=now(), ended_by=$3 WHERE agency_id=$1 AND company_id=$2 AND status <> 'ended'", [...values, ownerId])
  }
  await withUserContext(adminId, client => client.query(sql, values))
  await request()
  await expect(request()).rejects.toMatchObject({ code: '23505' })
  const { rows } = await getPool().query('SELECT status, approved_at IS NOT NULL AS approved FROM public.agency_clients WHERE agency_id=$1 AND company_id=$2 ORDER BY status, approved', values)
  expect(rows).toEqual([{ status: 'ended', approved: false }, { status: 'ended', approved: true }, { status: 'pending', approved: false }])
}, 120000)
