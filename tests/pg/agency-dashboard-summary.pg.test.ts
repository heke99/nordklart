import { expect, it } from 'vitest'
import { insertAuthUser, insertCompany, insertCompanyMember, insertTransaction, seedCompany } from './fixtures'
import { getPool, withUserContext } from './setup'

const summary = 'select * from public.agency_dashboard_summary(p_company_id => $1)'
const read = (user: string, company: string) => withUserContext(user, async client =>
  (await client.query(summary, [company])).rows)

it('F17 exposes a read-only invoker RPC to authenticated users, never anon', async () => {
  const { rows } = await getPool().query(`select p.prosecdef, p.provolatile,
    has_function_privilege('anon', p.oid, 'execute') as anon,
    has_function_privilege('authenticated', p.oid, 'execute') as authenticated
    from pg_proc p where p.oid='public.agency_dashboard_summary(uuid)'::regprocedure`)
  expect(rows).toEqual([{ prosecdef: false, provolatile: 's', anon: false, authenticated: true }])
})

it('F17 scopes settings, identity and both worklist predicates to the requested readable company', async () => {
  const db = getPool()
  const { companyId, userId } = await seedCompany()
  const other = await seedCompany()
  await insertCompanyMember({ companyId: other.companyId, userId, role: 'viewer' })
  await db.query(`update public.company_settings set company_name='Kund A', is_sandbox=false, ore_rounding=false
    where company_id=$1`, [companyId])
  await db.query(`insert into public.agent_profiles(company_id,display_name,avatar_id,verified_at)
    values ($1,'Kim','notionists-1','2026-03-01T12:00:00Z'), ($2,'Alex','other',null)`, [companyId, other.companyId])
  await db.query(`insert into public.transactions(company_id,user_id,date,description,amount,currency,category,is_business,is_ignored)
    select $1,$2,'2026-03-01','Bank',100,'SEK','uncategorized',business,ignored
    from (values (null,false),(null,false),(null,true),(true,false),(false,false)) t(business,ignored)`, [companyId, userId])
  await insertTransaction(other)
  await db.query(`insert into public.pending_operations(company_id,user_id,title,operation_type,status)
    select $1,$2,'Förslag','categorize_transaction',state
    from unnest(array['pending','committing','committed','rejected','superseded','failed']) as state`, [companyId, userId])
  await db.query(`insert into public.pending_operations(company_id,user_id,title,operation_type)
    values ($1,$2,'Annat förslag','categorize_transaction')`, [other.companyId, other.userId])

  expect(await read(other.userId, companyId)).toEqual([])
  expect(await read(userId, companyId)).toEqual([{
    company_id: companyId,
    settings: { company_name: 'Kund A', is_sandbox: false, ore_rounding: false },
    agent: { display_name: 'Kim', avatar_id: 'notionists-1', verified_at: expect.any(String) },
    unbooked: '2', pending: '1',
  }])
  expect(await read(userId, other.companyId)).toMatchObject([{
    company_id: other.companyId, agent: { display_name: 'Alex', verified_at: null }, unbooked: '1', pending: '1',
  }])
})

it('F17 returns an empty dashboard for a readable agency client and no row after revocation', async () => {
  const db = getPool()
  const owner = await insertAuthUser()
  const accountant = await insertAuthUser()
  const company = await insertCompany({ createdBy: owner })
  const { rows: [agency] } = await db.query(
    "insert into public.agencies(name,created_by) values ('Byrå A',$1) returning id", [owner])
  await db.query(`insert into public.agency_members(agency_id,user_id,role,status)
    values ($1,$2,'accountant','active')`, [agency.id, accountant])
  await db.query(`insert into public.agency_clients(agency_id,company_id,status,access_level)
    values ($1,$2,'active','review')`, [agency.id, company])
  await withUserContext(accountant, async client => {
    const access = 'select can_read, can_write from public.resolve_company_access($1) where can_read'
    expect((await client.query(access, [company])).rows).toEqual([{ can_read: true, can_write: false }])
    expect((await client.query(summary, [company])).rows).toEqual([{
      company_id: company, settings: null, agent: null, unbooked: '0', pending: '0',
    }])
    await db.query("update public.agency_clients set status='paused' where agency_id=$1 and company_id=$2",
      [agency.id, company])
    expect((await client.query(access, [company])).rows).toEqual([])
    expect((await client.query(summary, [company])).rows).toEqual([])
  })
})
