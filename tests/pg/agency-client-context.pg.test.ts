import { expect, it } from 'vitest'
import { insertAuthUser, insertTransaction, seedCompany } from './fixtures'
import { getPool, withUserContext } from './setup'

const context = 'select * from public.agency_client_context(p_feature_codes => $1::text[])'
const codes = ['bookkeeping.core', 'year_end.projects']

function save(user: string, company: string | null) {
  return getPool().query(`insert into public.user_preferences(user_id, active_company_id) values ($1,$2)
    on conflict(user_id) do update set active_company_id=excluded.active_company_id`, [user, company])
}

async function joinAgency(owner: string, actor: string) {
  const db = getPool()
  const { rows: [agency] } = await db.query(
    "insert into public.agencies(name,created_by) values ('Byrå',$1) returning id", [owner])
  await db.query(`insert into public.agency_members(agency_id,user_id,role,status)
    values ($1,$2,'accountant','active')`, [agency.id, actor])
  return agency.id as string
}

it('F17 returns the four caller-scoped reads once across agencies and refreshes them after a switch', async () => {
  const db = getPool()
  const first = await seedCompany()
  const second = await seedCompany()
  await insertTransaction(first)
  const actor = await insertAuthUser()
  const agency = await joinAgency(first.userId, actor)
  await joinAgency(second.userId, actor)
  await db.query(`insert into public.agency_clients(agency_id,company_id,status,access_level)
    values ($1,$2,'active','review'), ($1,$3,'active','bookkeeping')`, [agency, first.companyId, second.companyId])
  await save(actor, null)
  await save(second.userId, second.companyId)
  await withUserContext(actor, async client => {
    const read = async () => (await client.query(context, [codes])).rows
    expect(await read()).toEqual([])
    for (const company of [first.companyId, second.companyId]) {
      await save(actor, company)
      // Convert the reference rows in PostgreSQL too, preserving timestamp and bigint JSON representations.
      const { rows } = await client.query(`select to_jsonb(w) as workspace, to_jsonb(a) as actor,
        to_jsonb(c) as company, to_jsonb(n) as navigation
        from public.dashboard_workspace() w
        cross join public.dashboard_user_context() a
        cross join public.companies c
        cross join public.agency_navigation($1,$2::text[]) n
        where c.id=$1`, [company, codes])
      expect(rows).toMatchObject([{
        workspace: { user_id: actor, active_company_id: company }, actor: { user_id: actor },
        company: { id: company }, navigation: { company_id: company },
      }])
      expect(await read()).toEqual(rows)
    }
    // Membership remains active but the saved client is no longer readable.
    await db.query("update public.agency_clients set status='paused' where agency_id=$1 and company_id=$2",
      [agency, second.companyId])
    expect(await read()).toEqual([])
  })
})

it('F17 requires active agency membership even when the caller owns the saved company', async () => {
  const db = getPool()
  const { userId, companyId } = await seedCompany()
  const owner = await insertAuthUser()
  const other = await insertAuthUser()
  const agency = await joinAgency(owner, userId)
  await db.query(`insert into public.agency_members(agency_id,user_id,role,status)
    values ($1,$2,'accountant','active')`, [agency, other])
  await save(userId, companyId)
  await withUserContext(userId, async client => {
    const read = async () => (await client.query(context, [[]])).rows
    expect(await read()).toMatchObject([{
      workspace: { user_id: userId }, actor: { user_id: userId },
      company: { id: companyId }, navigation: { company_id: companyId, features: [] },
    }])
    await db.query("update public.agency_members set status='revoked' where agency_id=$1 and user_id=$2",
      [agency, userId])
    expect((await client.query('select * from public.dashboard_workspace()')).rows)
      .toMatchObject([{ active_company_id: companyId, company_access: { can_read: true } }])
    expect(await read()).toEqual([])
  })
  await withUserContext(other, async client => {
    expect((await client.query(context, [codes])).rows).toEqual([])
  })
})
