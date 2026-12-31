import { expect, it } from 'vitest'
import { insertAuthUser, insertCompanyMember, seedCompany } from './fixtures'
import { getPool, withUserContext } from './setup'

const selection = 'select * from public.agency_company_selection()'

function save(userId: string, companyId: string | null, locale: 'sv' | 'en') {
  return getPool().query(`insert into public.user_preferences(user_id, active_company_id, locale)
    values ($1,$2,$3) on conflict(user_id) do update
    set active_company_id=excluded.active_company_id, locale=excluded.locale`, [userId, companyId, locale])
}

it('F17 returns only the caller’s saved company and locale and follows a switch to a readable company', async () => {
  const first = await seedCompany()
  const second = await seedCompany()
  await insertCompanyMember({ userId: first.userId, companyId: second.companyId, role: 'viewer' })
  await save(second.userId, second.companyId, 'sv')
  await save(first.userId, null, 'en')
  await withUserContext(first.userId, async client => {
    const read = async () => (await client.query(selection)).rows
    // Neither an accessible company nor another user's preference is a saved choice.
    expect(await read()).toEqual([])
    await save(first.userId, first.companyId, 'sv')
    expect(await read()).toEqual([{ user_id: first.userId, active_company_id: first.companyId, locale: 'sv' }])
    await save(first.userId, second.companyId, 'en')
    expect(await read()).toEqual([{ user_id: first.userId, active_company_id: second.companyId, locale: 'en' }])
  })
  await withUserContext(second.userId, async client => {
    expect((await client.query(selection)).rows).toEqual([
      { user_id: second.userId, active_company_id: second.companyId, locale: 'sv' },
    ])
  })
})

it('F17 rechecks the saved agency client after membership revocation without replacing the choice', async () => {
  const db = getPool()
  const { userId, companyId } = await seedCompany()
  const actor = await insertAuthUser()
  const { rows: [agency] } = await db.query(
    "insert into public.agencies(name,created_by) values ('Byrå A',$1) returning id", [userId])
  await db.query(`insert into public.agency_members(agency_id,user_id,role,status)
    values ($1,$2,'accountant','active')`, [agency.id, actor])
  await db.query(`insert into public.agency_clients(agency_id,company_id,status,access_level)
    values ($1,$2,'active','review')`, [agency.id, companyId])
  await save(actor, companyId, 'en')
  const stored = { user_id: actor, active_company_id: companyId, locale: 'en' }
  await withUserContext(actor, async client => {
    const access = 'select can_read, can_write from public.resolve_company_access($1) where can_read'
    expect((await client.query(access, [companyId])).rows).toEqual([{ can_read: true, can_write: false }])
    expect((await client.query(selection)).rows).toEqual([stored])
    await db.query('delete from public.agency_members where user_id=$1 and agency_id=$2', [actor, agency.id])
    expect((await client.query(access, [companyId])).rows).toEqual([])
    expect((await client.query(selection)).rows).toEqual([])
    expect((await client.query(`select user_id,active_company_id,locale from public.user_preferences
      where user_id=$1`, [actor])).rows).toEqual([stored])
  })
})
