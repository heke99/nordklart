import { expect, it } from 'vitest'
import { insertAuthUser, insertCompanyMember, insertFiscalPeriod, insertTransaction, seedCompany } from './fixtures'
import { getPool, withUserContext } from './setup'

const navigation = 'select * from public.agency_navigation(p_company_id => $1, p_feature_codes => $2::text[])'
const codes = ['year_end.projects', 'bookkeeping.core', 'unknown.feature', 'bookkeeping.core']

it('F17 matches the three separate reads for the selected company, including all year-end periods', async () => {
  const db = getPool()
  const main = await seedCompany()
  const other = await seedCompany()
  const { userId, companyId, fiscalPeriodId } = main
  await insertCompanyMember({ userId, companyId: other.companyId, role: 'viewer' })
  await insertTransaction(main)
  const prior = await insertFiscalPeriod({ userId, companyId, name: '2025',
    periodStart: '2025-01-01', periodEnd: '2025-12-31' })
  const older = await insertFiscalPeriod({ userId, companyId, name: '2024',
    periodStart: '2024-01-01', periodEnd: '2024-12-31' })
  const { rows: [product] } = await db.query("select id from public.platform_products where code='year_end'")
  // Keep time and revocation decisions in the app's existing period predicate.
  await db.query(`insert into public.one_time_purchases
    (company_id, product_id, fiscal_period_id, purchase_type, status, permanent_access,
     access_starts_at, access_expires_at, paid_at, access_revoked_at)
    values ($1,$2,$3,'year_end','paid',true,null,null,'2026-01-02',null),
           ($1,$2,$4,'year_end','active',false,'2025-01-01','2025-12-31','2025-01-01',null),
           ($1,$2,$5,'year_end','fulfilled',false,null,null,'2024-01-01','2024-12-01'),
           ($1,$2,$3,'year_end','refunded',false,null,null,null,null),
           ($1,$2,null,'custom','paid',true,null,null,null,null),
           ($6,$2,$7,'year_end','active',true,null,null,null,null)`,
  [companyId, product.id, fiscalPeriodId, prior, older, other.companyId, other.fiscalPeriodId])

  await withUserContext(userId, async client => {
    const { rows: [summary] } = await client.query('select * from public.agency_dashboard_summary($1)', [companyId])
    const features = await client.query(`select feature_code, enabled
      from public.company_menu_feature_access_catalog($1,$2::text[])`, [companyId, codes])
    const purchases = await client.query(`select to_jsonb(p) as purchase from (
      select id, fiscal_period_id, permanent_access, access_starts_at, access_expires_at,
             paid_at, access_revoked_at, status
      from public.one_time_purchases
      where company_id=$1 and purchase_type='year_end' and status in ('paid','active','fulfilled')
    ) p`, [companyId])
    expect(features.rows).toHaveLength(2)
    expect(purchases.rows).toHaveLength(3)
    const { rows } = await client.query(navigation, [companyId, codes])
    expect(rows).toHaveLength(1)
    const { features: actualFeatures, purchases: actualPurchases, ...actualSummary } = rows[0]
    expect(actualSummary).toEqual(summary)
    expect(actualFeatures).toHaveLength(2)
    expect(actualFeatures).toEqual(expect.arrayContaining(features.rows))
    expect(actualPurchases).toHaveLength(3)
    expect(actualPurchases).toEqual(expect.arrayContaining(purchases.rows.map(row => row.purchase)))
  })
  await withUserContext(other.userId, async client => {
    expect((await client.query(navigation, [companyId, codes])).rows).toEqual([])
  })
})

it('F17 preserves empty arrays for a readable client and returns no row after agency revocation', async () => {
  const db = getPool()
  const { userId, companyId } = await seedCompany()
  const actor = await insertAuthUser()
  const { rows: [agency] } = await db.query(
    "insert into public.agencies(name,created_by) values ('Byrå A',$1) returning id", [userId])
  await db.query(`insert into public.agency_members(agency_id,user_id,role,status)
    values ($1,$2,'accountant','active')`, [agency.id, actor])
  await db.query(`insert into public.agency_clients(agency_id,company_id,status,access_level)
    values ($1,$2,'active','review')`, [agency.id, companyId])
  await withUserContext(actor, async client => {
    expect((await client.query(navigation, [companyId, []])).rows).toMatchObject([{
      company_id: companyId, features: [], purchases: [],
    }])
    expect((await client.query(navigation, [companyId, codes])).rows[0].features).toHaveLength(2)
    await db.query('delete from public.agency_members where user_id=$1 and agency_id=$2', [actor, agency.id])
    expect((await client.query(navigation, [companyId, codes])).rows).toEqual([])
  })
})
