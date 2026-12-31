import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import { insertAuthUser, insertCompany, insertCompanyMember } from './fixtures'
import { getPool, withUserContext } from './setup'

const fields = 'id, agency_id, company_id, status, created_at, approved_at, ended_at'
const order = 'order by created_at desc, id'

async function historyFixture() {
  const db = getPool()
  const owner = await insertAuthUser()
  const accountant = await insertAuthUser()
  const agencies = [randomUUID(), randomUUID()]
  const statuses = [['pending', 'active', 'paused', 'suspended', 'ended'], ['active', 'ended']]
  for (const [index, agency] of agencies.entries()) {
    await db.query("insert into public.agencies(id, name, created_by) values ($1, 'Testbyrå', $2)", [agency, owner])
    await db.query(`insert into public.agency_members(agency_id, user_id, role, status)
      values ($1, $2, 'accountant', 'active')`, [agency, accountant])
    for (const status of statuses[index]) {
      const company = await insertCompany({ createdBy: owner })
      // Equal timestamps across agencies exercise the id tie-breaker on every page.
      await db.query(`insert into public.agency_clients
        (agency_id, company_id, status, access_level, created_at, approved_at, ended_at)
        values ($1, $2, $3, 'bookkeeping', '2026-01-01T12:00:00Z', $4, $5)`,
      [agency, company, status, status === 'pending' ? null : '2026-01-02T12:00:00Z',
        status === 'ended' ? '2026-01-03T12:00:00Z' : null])
    }
  }
  return { agencies, accountant }
}

it('F70 counts all five statuses per agency before filtering and paging the history', async () => {
  const { agencies, accountant } = await historyFixture()
  await withUserContext(accountant, async client => {
    const scope = 'where agency_id = any($1::uuid[])'
    const source = await client.query(`select ${fields} from public.agency_clients ${scope} ${order}`, [agencies])
    expect(source.rows).toHaveLength(7)
    expect(source.rows.map(row => row.status).sort()).toEqual([
      'active', 'active', 'ended', 'ended', 'paused', 'pending', 'suspended',
    ])
    const expected = source.rows.map(row => ({
      ...row, agency_total: row.agency_id === agencies[0] ? 5 : 2, total_type: 'bigint',
    }))
    const history = `select ${fields}, agency_total::int, pg_typeof(agency_total)::text as total_type
      from public.agency_client_history_v ${scope}`
    for (const offset of [0, 2, 4, 6, 8]) {
      const page = await client.query(`${history} ${order} limit 2 offset $2`, [agencies, offset])
      expect(page.rows).toEqual(expected.slice(offset, offset + 2))
    }
    const active = await client.query(`${history} and status = 'active' ${order}`, [agencies])
    expect(active.rows).toEqual(expected.filter(row => row.status === 'active'))
  })
})

it('F70 returns only the rows and agency totals readable by the current user', async () => {
  const { agencies } = await historyFixture()
  const db = getPool()
  const view = await db.query(`select reloptions from pg_class
    where oid = 'public.agency_client_history_v'::regclass`)
  expect(view.rows[0].reloptions).toContain('security_invoker=true')

  const member = await insertAuthUser()
  const outsider = await insertAuthUser()
  const { rows: [company] } = await db.query(`select company_id from public.agency_clients
    where agency_id = $1 and status = 'ended'`, [agencies[1]])
  await db.query(`insert into public.agency_members(agency_id, user_id, role, status)
    values ($1, $2, 'accountant', 'active')`, [agencies[0], member])
  await insertCompanyMember({ companyId: company.company_id, userId: member, role: 'owner' })
  // The member sees a full agency and just one engagement of another agency.
  // The second total must not count that other agency's hidden client.
  for (const [user, count] of [[member, 6], [outsider, 0]] as const) {
    await withUserContext(user, async client => {
      const scope = 'where agency_id = any($1::uuid[])'
      const base = await client.query(`select ${fields} from public.agency_clients ${scope} ${order}`, [agencies])
      expect(base.rows).toHaveLength(count)
      const history = await client.query(`select ${fields}, agency_total::int
        from public.agency_client_history_v ${scope} ${order}`, [agencies])
      expect(history.rows).toEqual(base.rows.map(row => ({
        ...row, agency_total: row.agency_id === agencies[0] ? 5 : 1,
      })))
    })
  }
})
