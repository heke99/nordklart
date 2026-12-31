import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import { confirmedAgencyClients } from '@/lib/agency/batches'
import { insertAuthUser, insertCompany } from './fixtures'
import { getPool, withUserContext } from './setup'

type Client = { agency_id: string; company_id: string }

it('F17/F70 reconciles a committed client replacement between the two list queries', async () => {
  const owner = await insertAuthUser()
  const accountant = await insertAuthUser()
  const first = await insertCompany({ createdBy: owner })
  const next = await insertCompany({ createdBy: owner })
  const agency = randomUUID()
  const db = getPool()
  await db.query("INSERT INTO public.agencies(id, name, created_by) VALUES ($1,'Testbyrå',$2)", [agency, owner])
  await db.query(
    "INSERT INTO public.agency_members(agency_id,user_id,role,status) VALUES ($1,$2,'accountant','active')",
    [agency, accountant],
  )
  await db.query(
    `INSERT INTO public.agency_clients(agency_id,company_id,status,access_level)
       VALUES ($1,$2,'active','bookkeeping'), ($1,$3,'paused','bookkeeping')`,
    [agency, first, next],
  )
  await withUserContext(accountant, async reader => {
    let reads = 0
    const result = await confirmedAgencyClients(async () => {
      const overview = await reader.query<Client>(
        `SELECT agency_id, company_id FROM public.agency_client_overview_v
          WHERE agency_id = $1 AND agency_client_status = 'active'`, [agency],
      )
      if (++reads === 1) {
        expect(overview.rows.map(row => row.company_id)).toEqual([first])
        // A separate connection commits a same-size swap before the history
        // read. Waiting for the commit avoids a timing-dependent test.
        const writer = await db.query(
          `UPDATE public.agency_clients SET status = CASE WHEN company_id = $2 THEN 'paused' ELSE 'active' END
            WHERE agency_id = $1 AND company_id IN ($2,$3)`, [agency, first, next],
        )
        expect(writer.rowCount).toBe(2)
      }
      const history = await reader.query<Client & { status: string }>(
        'SELECT agency_id, company_id, status FROM public.agency_clients WHERE agency_id = $1', [agency],
      )
      return [overview.rows, history.rows]
    })
    expect(reads).toBe(2)
    expect(result.complete).toBe(true)
    expect(result.clients).toEqual([{ agency_id: agency, company_id: next }])
  })
})

it('counts active clients separately per agency before paging', async () => {
  const owner = await insertAuthUser()
  const accountant = await insertAuthUser()
  const db = getPool()
  const agencies = [randomUUID(), randomUUID()]
  for (const [index, agency] of agencies.entries()) {
    await db.query("insert into agencies(id, name, created_by) values ($1,'Byrå',$2)", [agency, owner])
    await db.query("insert into agency_members(agency_id,user_id,role,status) values ($1,$2,'accountant','active')",
      [agency, accountant])
    for (let i = 0; i < index + 2; i++) {
      const company = await insertCompany({ createdBy: owner })
      await db.query(`insert into agency_clients(agency_id,company_id,status,access_level)
        values ($1,$2,$3,'bookkeeping')`, [agency, company, i ? 'active' : 'paused'])
    }
  }
  await withUserContext(accountant, async client => {
    const source = 'from public.agency_active_directory_v where agency_id = any($1::uuid[])'
    const { rows } = await client.query(`select agency_id, agency_total::int ${source} order by agency_total`, [agencies])
    expect(rows).toEqual([
      { agency_id: agencies[0], agency_total: 1 },
      { agency_id: agencies[1], agency_total: 2 },
      { agency_id: agencies[1], agency_total: 2 },
    ])
    const second = await client.query(`select company_id, agency_total::int ${source}
      order by company_name,agency_id,company_id limit 1 offset 1`, [[agencies[1]]])
    const expected = await client.query(`select company_id from public.agency_client_overview_v
      where agency_id=$1 and agency_client_status='active' order by company_name,agency_id,company_id`, [agencies[1]])
    expect(second.rows).toEqual([{ ...expected.rows[1], agency_total: 2 }])
  })
})
