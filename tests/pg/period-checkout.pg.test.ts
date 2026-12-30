import { expect, it } from 'vitest'
import { getPool } from './setup'
import { insertAuthUser, insertCompany, insertFiscalPeriod, insertCompanyMember } from './fixtures'

it('KÖP-4/6 allows one repurchase after expiry and blocks racing checkouts until confirmation', async () => {
  const db = getPool()
  const userId = await insertAuthUser()
  const companyId = await insertCompany({ createdBy: userId })
  const period = await insertFiscalPeriod({ userId, companyId })
  const {
    rows: [plan],
  } = await db.query(
    `select v.id, p.id product from platform_plan_versions v
     join platform_price_plans pl on pl.id=v.plan_id join platform_products p on pl.product_id=p.id
     where p.code='year_end' limit 1`,
  )
  await db.query(
    `insert into one_time_purchases(company_id,product_id,purchase_type,status,fiscal_period_id,access_starts_at,access_expires_at,permanent_access)
     values ($1,$2,'year_end','paid',$3,now()-interval '2 days',now()-interval '1 day',false)`,
    [companyId, plan.product, period],
  )
  const start = () =>
    db.query(
      `insert into billing_checkout_sessions(company_id,plan_version_id,checkout_kind,fiscal_period_id,amount_excl_vat,currency)
     values ($1,$2,'one_time',$3,2495,'SEK') returning id`,
      [companyId, plan.id, period],
    )
  const attempts = await Promise.allSettled([start(), start()])
  expect(attempts.filter((a) => a.status === 'fulfilled')).toHaveLength(1)
  expect(attempts.find((a) => a.status === 'rejected')).toMatchObject({ reason: { code: '23505' } })
  expect(
    (await db.query('select status from one_time_purchases where company_id=$1', [companyId])).rows,
  ).toEqual([{ status: 'expired' }])
  await db.query("update billing_checkout_sessions set status='expired' where company_id=$1", [companyId])
  await start()
  await db.query(
    "update billing_checkout_sessions set status='completed' where company_id=$1 and status='created'",
    [companyId],
  )
  await db.query("update one_time_purchases set status='paid', permanent_access=true where company_id=$1", [
    companyId,
  ])
  await expect(start()).rejects.toMatchObject({ code: '23505' })
})

it('KÖP-3 prepares a missing year once, including a prior broken fiscal year, without granting access', async () => {
  const db = getPool()
  const userId = await insertAuthUser()
  const companyId = await insertCompany({createdBy:userId})
  await insertCompanyMember({userId,companyId,role:'owner'})
  const start = async (from:string,to:string) => (await db.query('select prepare_purchase_year($1,$2,$3,$4) id',[companyId,userId,from,to])).rows[0].id
  const [a,b] = await Promise.all([start('2024-07-01','2025-06-30'),start('2024-07-01','2025-06-30')])
  expect(a).toBe(b)
  await expect(start('2024-01-01','2024-12-31')).rejects.toThrow('OVERLAP')
  await expect(start('2022-01-01','2022-12-31')).rejects.toThrow('CONTIGUOUS')
  await expect(start('2099-01-01','2099-12-31')).rejects.toThrow('RANGE')
  const prior = await start('2023-07-01','2024-06-30')
  expect((await db.query('select previous_period_id from fiscal_periods where id=$1',[a])).rows[0].previous_period_id).toBe(prior)
  expect((await db.query('select id from one_time_purchases where company_id=$1',[companyId])).rowCount).toBe(0)
})
