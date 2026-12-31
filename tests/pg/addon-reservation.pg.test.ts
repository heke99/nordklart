import { expect, it } from 'vitest'
import { seedCompany } from './fixtures'
import { getPool } from './setup'

async function buyer() {
  const { companyId } = await seedCompany()
  const { rows: [base] } = await getPool().query(`
    insert into public.company_subscriptions(company_id,plan_id,plan_version_id,status)
    select $1,p.id,v.id,'active'
    from public.platform_price_plans p join public.platform_plan_versions v on v.plan_id=p.id
    where p.code='company_start' and v.status='active' order by v.version_number desc limit 1
    returning id`, [companyId])
  return async (plan: string) => {
    const { rows: [checkout] } = await getPool().query(`
      insert into public.billing_checkout_sessions
        (company_id,parent_subscription_id,plan_version_id,checkout_kind,status,amount_excl_vat)
      select $1,$2,v.id,'addon','created',v.price_excl_vat
      from public.platform_price_plans p join public.platform_plan_versions v on v.plan_id=p.id
      where p.code=$3 and v.status='active' order by v.version_number desc limit 1
      returning id`, [companyId, base.id, plan])
    return checkout.id as string
  }
}

it.each([
  'addon_ai_automation', 'addon_api_webhooks', 'addon_bankgiro_operations',
  'addon_extra_company_user', 'addon_extra_external_advisor', 'addon_extra_payroll_5_employees',
  'addon_extra_agency_staff', 'addon_extra_agency_10_clients',
])(
  'Å1 reserves %s once across competing requests and releases expired reservations',
  async code => {
    const reserve = await buyer()
    const attempts = await Promise.allSettled([reserve(code), reserve(code)])
    const success = attempts.filter(r => r.status === 'fulfilled')
    expect(success).toHaveLength(1)
    expect(attempts.find(r => r.status === 'rejected')?.reason).toMatchObject({
      code: '23505', constraint: 'billing_checkout_one_open_feature',
    })
    const id = success[0].value
    await getPool().query("update billing_checkout_sessions set status='open' where id=$1", [id])
    await expect(reserve(code)).rejects.toMatchObject({ code: '23505' })
    const otherCompany = await buyer()
    expect(await otherCompany(code)).not.toBe(id)
    await getPool().query("update billing_checkout_sessions set status='expired' where id=$1", [id])
    expect(await reserve(code)).not.toBe(id)
  },
)

it('Å1 allows simultaneous reservations for different services', async () => {
  const reserve = await buyer()
  const ids = await Promise.all([
    reserve('addon_ai_automation'), reserve('addon_api_webhooks'),
    reserve('addon_extra_company_user'), reserve('addon_extra_external_advisor'),
  ])
  expect(new Set(ids).size).toBe(4)
})
