import { expect, it } from 'vitest'
import { insertAuthUser, insertCompany, insertCompanyMember } from './fixtures'
import { withServiceRole, withUserContext } from './setup'

it('F17/F70 resolves only requested menu features with the full catalogue decisions', async () => {
  const owner = await insertAuthUser()
  const outsider = await insertAuthUser()
  const company = await insertCompany({ createdBy: owner })
  await insertCompanyMember({ companyId: company, userId: owner, role: 'owner' })
  const menu = 'select * from public.company_menu_feature_access_catalog($1, $2::text[])'
  const codes = ['bookkeeping.core', 'bookkeeping.core', 'unknown.feature']
  await withUserContext(owner, async client => {
    const full = await client.query('select * from public.company_feature_access_catalog($1)', [company])
    expect(full.rows.length).toBeGreaterThan(1)
    const expected = full.rows.filter(row => codes.includes(row.feature_code))
    expect(expected).toHaveLength(1)
    expect((await client.query(menu, [company, codes])).rows).toEqual(expected)
    expect((await client.query(menu, [company, []])).rows).toEqual([])
    expect((await client.query(menu, [company, null])).rows).toEqual([])
    const all = full.rows.map(row => row.feature_code).reverse()
    expect((await client.query(menu, [company, all])).rows).toEqual(full.rows)
  })
  await withUserContext(outsider, async client => {
    expect((await client.query(menu, [company, codes])).rows).toEqual([])
  })
  await withServiceRole(async client => {
    expect((await client.query(menu, [company, codes])).rows).toHaveLength(1)
  })
})
