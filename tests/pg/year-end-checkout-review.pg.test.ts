import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { insertFiscalPeriod, seedCompany } from './fixtures'
import { getPool, withServiceRole } from './setup'

const choices = [
  { completion: 'k2', version: 'new', audit_required: true },
  { completion: 'k2', version: 'previous', audit_required: false },
  { completion: 'external', version: null, audit_required: null },
] as const

async function reserve(choice: (typeof choices)[number]) {
  const db = getPool()
  const { companyId, userId, fiscalPeriodId } = await seedCompany()
  const year = choice.version === 'previous' ? '2025' : '2026'
  const dates = { period_start: year + '-01-01', period_end: year + '-12-31' }
  const periodId = year === '2026' ? fiscalPeriodId : await insertFiscalPeriod({
    companyId, userId, name: year, periodStart: dates.period_start, periodEnd: dates.period_end,
  })
  const review = { period_id: periodId, ...dates, ...choice }
  const planId = (await db.query(`
    select pv.id from platform_plan_versions pv join platform_price_plans pp on pp.id=pv.plan_id
    where pp.code='year_end_one_time' and pv.status='active' order by pv.version_number desc limit 1`)).rows[0].id
  const id = randomUUID()
  const customer = 'cus_' + randomUUID()
  const session = 'cs_' + randomUUID()
  const intent = 'pi_' + randomUUID()
  const quote = { stripe_price_id: 'price_local', price_excl_vat: 2495, vat_rate: 25,
    tax_behavior: 'exclusive', trial_days: 0 }
  // Simulate losing the session creation response. The verified event carries
  // only routing references, never eligibility answers or the review itself.
  await db.query(`insert into billing_checkout_sessions
    (id,company_id,fiscal_period_id,plan_version_id,checkout_kind,stripe_customer_id,
     status,amount_excl_vat,currency,metadata)
    values ($1,$2,$3,$4,'one_time',$5,'created',2495,'SEK',$6)`,
  [id, companyId, periodId, planId, customer, { checkout_quote: quote, year_end_review: review }])

  async function deliver(type: string) {
    const eventId = 'evt_' + randomUUID()
    const paid = type === 'checkout.session.completed'
    const object = {
      id: session, customer, client_reference_id: id, mode: 'payment', payment_intent: intent,
      currency: 'sek', payment_status: paid ? 'paid' : 'unpaid',
      amount_subtotal: 249500, amount_total: 311875,
      total_details: { amount_discount: 0, amount_tax: 62375, amount_shipping: 0 },
      metadata: {
        nordklart_checkout_id: id, nordklart_company_id: companyId, nordklart_plan_version_id: planId,
        nordklart_fiscal_period_id: periodId, nordklart_checkout_kind: 'one_time',
      },
    }
    await db.query(`insert into stripe_webhook_events (stripe_event_id,event_type,company_id,payload)
      values ($1,$2,$3,$4)`, [eventId, type, companyId, { id: eventId, type, data: { object } }])
    await withServiceRole(client => client.query('select stripe_recover_checkout_reference($1)', [eventId]))
    if (type === 'checkout.session.expired') {
      return withServiceRole(client => client.query('select stripe_mark_checkout_expired($1,$2)', [eventId, session]))
    }
    if (paid) {
      await withServiceRole(client => client.query(
        "select stripe_finalize_checkout_v2($1,$2,$3,null,'paid',249500,62375,311875,'sek',null)",
        [eventId, session, customer]))
    }
    return withServiceRole(client => client.query(`
      select stripe_apply_one_time_purchase_event($1,$2,now(),$3,$4,null,null,$5,$6,null,'sek',null)`,
    [eventId, type, session, intent, object.payment_status, paid ? 311875 : null]))
  }

  const refund = (amount: number) => withServiceRole(client => client.query(`
    select stripe_apply_one_time_purchase_event($1,'charge.refunded',now(),null,$2,$3,null,
      'succeeded',311875,$4,'sek',null)`, ['evt_' + randomUUID(), intent, 'ch_' + id, amount]))

  async function verify(status: string, purchase: string | null, refunded = 0) {
    const { rows } = await db.query(`
      select c.status, c.metadata, c.fiscal_period_id, c.refunded_minor::int as refunded,
        p.status as purchase, p.fiscal_period_id as purchased_period,
        exists (
          select 1 from (
            select metadata from one_time_purchases where company_id=$1
            union all select metadata from billing_events where company_id=$1
            union all select metadata from company_billing_profiles where company_id=$1
            union all select payload from stripe_webhook_events where company_id=$1
          ) related where metadata @? '$.**.year_end_review' or metadata @? '$.**.audit_required'
        ) as copied
      from billing_checkout_sessions c
      left join one_time_purchases p on p.company_id=c.company_id
      where c.company_id=$1 and c.id=$2 and c.stripe_checkout_session_id=$3`, [companyId, id, session])
    expect(rows).toEqual([{
      status, metadata: { year_end_review: review, checkout_quote: quote }, fiscal_period_id: periodId,
      refunded, purchase, purchased_period: purchase ? periodId : null, copied: false,
    }])
  }

  return { deliver, refund, verify }
}

describe('Å3 · engångsköpets period och bedömning', () => {
  it.each(choices)('bevarar $completion / $version efter återhämtning, omleverans och återbetalning', async choice => {
    const c = await reserve(choice)
    await c.deliver('checkout.session.completed')
    await c.verify('completed', 'paid')
    await c.deliver('checkout.session.completed')
    await c.verify('completed', 'paid')
    await c.refund(100000)
    await c.verify('completed', 'paid', 100000)
    await c.refund(311875)
    await c.verify('completed', 'refunded', 311875)
  })

  it.each([
    ['checkout.session.expired', 'expired'],
    ['checkout.session.async_payment_failed', 'failed'],
  ])('bevarar bedömningen utan köp efter %s', async (event, status) => {
    const c = await reserve(choices[0])
    await c.deliver(event)
    await c.verify(status, null)
  })
})
