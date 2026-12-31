import { expect, it } from 'vitest'
import { getPool, withUserContext } from './setup'
import { insertCompanyMember, seedCompany } from './fixtures'

it('F70 pairs the signed-in user’s saved selection with the current role on every call', async () => {
  const first = await seedCompany()
  const second = await seedCompany()
  const db = getPool()
  const select = (userId: string, companyId: string | null) => db.query(
    `insert into public.user_preferences(user_id, active_company_id) values ($1,$2)
     on conflict(user_id) do update set active_company_id = excluded.active_company_id`, [userId, companyId],
  )
  const read = (userId: string) => withUserContext(userId, async client =>
    (await client.query('select * from public.dashboard_workspace()')).rows)
  await select(second.userId, second.companyId)
  await select(first.userId, null)
  expect(await read(first.userId)).toMatchObject([{ user_id: first.userId, active_company_id: null, company_access: null }])
  await select(first.userId, first.companyId)
  expect(await read(first.userId)).toMatchObject([{
    user_id: first.userId, active_company_id: first.companyId,
    company_access: { company_id: first.companyId, can_read: true, can_write: true },
  }])
  await insertCompanyMember({ userId: first.userId, companyId: second.companyId, role: 'viewer' })
  await select(first.userId, second.companyId)
  expect(await read(first.userId)).toMatchObject([{
    user_id: first.userId, active_company_id: second.companyId,
    company_access: { company_id: second.companyId, can_read: true, can_write: false },
  }])
  await db.query('delete from company_members where company_id=$1 and user_id=$2', [second.companyId, first.userId])
  const revoked = await read(first.userId)
  expect(revoked).toHaveLength(1)
  expect(revoked[0].company_access?.can_read).not.toBe(true)
  expect(await read(second.userId)).toMatchObject([{
    user_id: second.userId, company_access: { company_id: second.companyId, can_write: true },
  }])
})
