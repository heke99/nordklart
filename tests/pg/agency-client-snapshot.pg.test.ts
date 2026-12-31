import { expect, it } from 'vitest'
import { insertAuthUser, insertCompany, insertCompanyMember } from './fixtures'
import { getPool, withUserContext } from './setup'

const snapshot = 'select * from public.agency_client_snapshot()'

async function addAgency(owner: string, actor: string) {
  const db = getPool()
  const { rows: [agency] } = await db.query(
    "insert into public.agencies(name,created_by) values ('Byrå',$1) returning id", [owner])
  await db.query(`insert into public.agency_members(agency_id,user_id,role,status)
    values ($1,$2,'accountant','active')`, [agency.id, actor])
  return agency.id as string
}

it('F17 exposes a stable, authenticated invoker read without an agency override', async () => {
  const { rows } = await getPool().query(`select p.prosecdef, p.provolatile,
    has_function_privilege('anon',p.oid,'execute') as anon,
    has_function_privilege('authenticated',p.oid,'execute') as authenticated
    from pg_proc p where p.oid='public.agency_client_snapshot()'::regprocedure`)
  expect(rows).toEqual([{ prosecdef: false, provolatile: 's', anon: false, authenticated: true }])
})

it('F17 matches the two ordered RLS reads for exactly one active membership, even with other readable links', async () => {
  const db = getPool()
  const owner = await insertAuthUser()
  const actor = await insertAuthUser()
  const other = await insertAuthUser()
  const agency = await addAgency(owner, actor)
  const second = await addAgency(owner, other)
  const outside = await insertCompany({ createdBy: owner })
  await insertCompanyMember({ userId: actor, companyId: outside, role: 'owner' })
  await db.query(`insert into public.agency_clients(agency_id,company_id,status,access_level)
    values ($1,$2,'active','bookkeeping')`, [second, outside])
  await withUserContext(actor, async client => {
    const read = async () => (await client.query(snapshot)).rows
    expect(await read()).toEqual([{ agency_id: agency, clients: [], history: [] }])
    // Exercise tied names and timestamps, as well as inactive and pending links.
    for (const [i, status] of ['active', 'paused', 'active', 'ended', 'suspended', 'pending', 'active'].entries()) {
      const company = await insertCompany({ createdBy: owner, name: i === 6 ? 'A' : 'B' })
      await db.query(`insert into public.agency_clients
        (agency_id,company_id,status,access_level,created_at,approved_at,ended_at)
        values ($1,$2,$3,'bookkeeping',$4,$5,$6)`,
      [agency, company, status, i === 2 ? '2026-01-02' : '2026-01-01',
        status === 'pending' ? null : '2026-01-03', status === 'ended' ? '2026-01-04' : null])
    }
    const clients = await client.query(`select to_jsonb(d) - 'agency_total' as item
      from public.agency_active_directory_v d where d.agency_id=$1
      order by d.company_name, d.agency_id, d.company_id`, [agency])
    const history = await client.query(`select to_jsonb(h) as item from (
      select id, agency_id, company_id, status, created_at, approved_at, ended_at
      from public.agency_clients where agency_id=$1
    ) h order by h.created_at desc, h.id`, [agency])
    expect(clients.rows).toHaveLength(3)
    expect(history.rows).toHaveLength(7)
    const expected = [{ agency_id: agency, clients: clients.rows.map(r => r.item), history: history.rows.map(r => r.item) }]
    expect(await read()).toEqual(expected)
    await db.query(`insert into public.agency_members(agency_id,user_id,role,status)
      values ($1,$2,'accountant','active')`, [second, actor])
    expect(await read()).toEqual([])
    await db.query("update public.agency_members set status='suspended' where agency_id=$1 and user_id=$2", [second, actor])
    expect(await read()).toEqual(expected)
    await db.query("update public.agency_members set status='revoked' where agency_id=$1 and user_id=$2", [agency, actor])
    expect((await client.query('select company_id from public.agency_clients where agency_id=$1', [second])).rows)
      .toEqual([{ company_id: outside }])
    expect(await read()).toEqual([])
  })
})

it('F17 returns all 200 clients and asks for paging at 201 links even when only 200 are active', async () => {
  const owner = await insertAuthUser()
  const actor = await insertAuthUser()
  const agency = await addAgency(owner, actor)
  const db = getPool()
  await db.query(`with companies as (
    insert into public.companies(name,entity_type,created_by)
      select 'Kund ' || n,'aktiebolag',$1 from generate_series(1,200) n returning id
    ) insert into public.agency_clients(agency_id,company_id,status,access_level)
      select $2,id,'active','bookkeeping' from companies`, [owner, agency])
  await withUserContext(actor, async client => {
    const read = async () => (await client.query(snapshot)).rows
    const rows = await read()
    expect(rows).toHaveLength(1)
    expect(rows[0].clients).toHaveLength(200)
    expect(rows[0].history).toHaveLength(200)
    const extra = await insertCompany({ createdBy: owner })
    await db.query(`insert into public.agency_clients(agency_id,company_id,status,access_level)
      values ($1,$2,'paused','bookkeeping')`, [agency, extra])
    expect(await read()).toEqual([])
    await db.query("update public.agency_clients set status='active' where agency_id=$1 and company_id=$2", [agency, extra])
    expect(await read()).toEqual([])
  })
})
