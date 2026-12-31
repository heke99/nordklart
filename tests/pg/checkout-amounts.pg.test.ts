import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { seedCompany } from './fixtures'
import { getPool, withServiceRole } from './setup'

type Payment = {
  subtotal: number
  discount: number
  tax: number
  total: number
  currency: string
  status: string
}
const paid: Payment = { subtotal: 249500, discount: 0, tax: 62375, total: 311875, currency: 'sek', status: 'paid' }
const trial: Payment = { ...paid, subtotal: 0, tax: 0, total: 0, status: 'no_payment_required' }

async function reserve(options: { legacy?: boolean; inclusive?: boolean; trialDays?: number; net?: number } = {}) {
  const { companyId, fiscalPeriodId } = await seedCompany()
  const db = getPool()
  const recurring = options.trialDays !== undefined
  const kind = recurring ? 'subscription' : 'one_time'
  const code = recurring ? 'company_start' : 'year_end_one_time'
  const { rows } = await db.query(`
    select pv.id from platform_plan_versions pv join platform_price_plans pp on pp.id=pv.plan_id
    where pp.code=$1 and pv.status='active' order by pv.version_number desc limit 1`, [code])
  const sessionId = 'cs_' + randomUUID()
  const customerId = 'cus_' + randomUUID()
  const subscriptionId = recurring ? 'sub_' + randomUUID() : null
  const paymentIntentId = 'pi_' + randomUUID()
  const net = options.net ?? 2495
  const metadata = options.legacy ? {} : { checkout_quote: {
    stripe_price_id: 'price_local', price_excl_vat: net, tax_behavior: options.inclusive ? 'inclusive' : 'exclusive',
    vat_rate: 25, trial_days: options.trialDays ?? 0,
  } }
  await db.query(`insert into billing_checkout_sessions
    (company_id,plan_version_id,checkout_kind,fiscal_period_id,stripe_checkout_session_id,
     stripe_customer_id,status,amount_excl_vat,currency,metadata)
    values ($1,$2,$3,$4,$5,$6,'open',$7,'SEK',$8)`,
  [companyId, rows[0].id, kind, recurring ? null : fiscalPeriodId, sessionId, customerId, net, metadata])

  const settle = async (payment: Payment, type = 'checkout.session.completed') => {
    const eventId = 'evt_' + randomUUID()
    const object = {
      id: sessionId, customer: customerId, mode: recurring ? 'subscription' : 'payment', subscription: subscriptionId,
      payment_status: payment.status, currency: payment.currency,
      amount_subtotal: payment.subtotal, amount_total: payment.total,
      total_details: { amount_discount: payment.discount, amount_tax: payment.tax, amount_shipping: 0 },
    }
    await db.query(`insert into stripe_webhook_events (stripe_event_id, event_type, company_id, payload)
      values ($1,$2,$3,$4)`, [eventId, type, companyId, { id: eventId, type, data: { object } }])
    return withServiceRole(client => client.query(
      'select stripe_finalize_checkout_v2($1,$2,$3,$4,$5,$6,$7,$8,$9,null)',
      [eventId, sessionId, customerId, subscriptionId, payment.status, payment.total - payment.tax,
        payment.tax, payment.total, payment.currency]))
  }
  const state = async () => (await db.query(`select status, (amount_excl_vat*100)::int as net,
    (amount_tax*100)::int as tax, (amount_incl_vat*100)::int as total,
    gross_paid_minor::int as gross, refunded_minor::int as refunded,
    (select count(*)::int from one_time_purchases where company_id=$1) as purchases,
    (select count(*)::int from company_subscriptions where company_id=$1) as subscriptions
    from billing_checkout_sessions where stripe_checkout_session_id=$2`, [companyId, sessionId])).rows[0]
  const apply = async (type: string, gross: number | null, refunded: number | null, currency = 'sek') => {
    const checkout = type.startsWith('checkout.')
    return withServiceRole(client => client.query(
      `select stripe_apply_one_time_purchase_event($1,$2,now(),$3,$4,null,$5,$6,$7,$8,$9,null)`,
      ['evt_' + randomUUID(), type, checkout ? sessionId : null, paymentIntentId,
        type.startsWith('refund.') ? 're_' + randomUUID() : null, checkout ? 'paid' : 'succeeded', gross, refunded, currency]))
  }
  return { settle, state, apply, companyId, sessionId, customerId }
}

describe('Å1 / KÖP-6 settlement against the reserved offer', () => {
  it.each([
    { subtotal: 249499, total: 311874 }, { subtotal: 249501, total: 311876 },
    { total: 311874 }, { total: 311876 }, { currency: 'eur' }, { discount: -100, total: 311975 },
    { discount: 100 }, { tax: -1, total: 249499 }, { status: 'no_payment_required' }, trial,
  ])('does not deliver or overwrite the reservation for a mismatch %j', async change => {
    const c = await reserve()
    await expect(c.settle({ ...paid, ...change })).rejects.toThrow('CHECKOUT_AMOUNT_MISMATCH')
    expect(await c.state()).toMatchObject({ status: 'open', net: 249500, gross: 0, purchases: 0 })
    await c.settle(paid, 'checkout.session.async_payment_succeeded')
    expect(await c.state()).toMatchObject({ status: 'completed', net: 249500, tax: 62375, total: 311875, purchases: 1 })
  })

  it.each([
    { inclusive: false, net: 2495, payment: { ...paid, tax: 0, total: 249500 } },
    { inclusive: false, net: 2495, payment: { ...paid, discount: 9500, tax: 28800, total: 268800 } },
    { inclusive: false, net: 2495, payment: { ...trial, subtotal: 249500, discount: 249500 } },
    { inclusive: true, net: 2495, payment: { ...paid, subtotal: 311875, discount: 11875, tax: 60000, total: 300000 } },
    { inclusive: true, net: 100.02, payment: { ...paid, subtotal: 12503, tax: 2501, total: 12503 } },
  ])('respects reported tax, actual discounts and inclusive rounding %#', async ({ inclusive, net, payment }) => {
    const c = await reserve({ inclusive, net })
    await c.settle(payment)
    await c.settle(payment, 'checkout.session.async_payment_succeeded')
    expect(await c.state()).toMatchObject({ net: payment.total - payment.tax, tax: payment.tax, total: payment.total, purchases: 1 })
  })

  it('distinguishes an actual free trial from a repeat subscriber paying immediately', async () => {
    const first = await reserve({ trialDays: 14 })
    await expect(first.settle(paid)).rejects.toThrow('CHECKOUT_AMOUNT_MISMATCH')
    await expect(first.settle({ ...trial, tax: 1, total: 1, status: 'paid' })).rejects.toThrow('CHECKOUT_AMOUNT_MISMATCH')
    await first.settle(trial)
    expect(await first.state()).toMatchObject({ total: 0, subscriptions: 1 })
    const returning = await reserve({ trialDays: 0 })
    await expect(returning.settle(trial)).rejects.toThrow('CHECKOUT_AMOUNT_MISMATCH')
    await returning.settle(paid)
    expect(await returning.state()).toMatchObject({ total: 311875, subscriptions: 1 })
  })

  it.each([
    ['paid', null, null, null, null],
    ['paid', 249500, null, null, 'sek'],
    ['paid', null, 62375, 311875, 'sek'],
    ['paid', 249500, 62375, null, 'sek'],
    ['paid', 249500, null, 311875, 'sek'],
    ['paid', 249500, 62375, 311875, null],
    ['no_payment_required', null, null, null, 'sek'],
    ['no_payment_required', 249500, 0, 249500, 'sek'],
  ] as const)('Å1 holds incomplete or inconsistent legacy settlement %# until a verified payment', async (status, net, tax, total, currency) => {
    const c = await reserve({ legacy: true })
    const before = await c.state()
    await expect(withServiceRole(client => client.query(
      'select stripe_finalize_checkout_v2($1,$2,$3,null,$4,$5,$6,$7,$8,null)',
      ['evt_' + randomUUID(), c.sessionId, c.customerId, status, net, tax, total, currency],
    ))).rejects.toThrow('CHECKOUT_AMOUNT_MISMATCH')
    expect(await c.state()).toEqual(before)
    await c.settle(paid)
    expect(await c.state()).toMatchObject({ status: 'completed', total: paid.total, purchases: 1 })
  })

  it('keeps in-flight legacy sessions eligible without inventing their trial or discount terms', async () => {
    const c = await reserve({ legacy: true, trialDays: 14 })
    await c.settle(trial)
    expect(await c.state()).toMatchObject({ total: 0, subscriptions: 1 })
    const discounted = await reserve({ legacy: true })
    await discounted.settle({ ...paid, discount: 9500, tax: 28800, total: 268800 })
    expect(await discounted.state()).toMatchObject({ net: 240000, tax: 28800, total: 268800, purchases: 1 })
  })

  it('prevents a late inconsistent confirmation from changing the settled balance', async () => {
    const c = await reserve()
    await c.settle(paid)
    await c.apply('checkout.session.completed', paid.total, null)
    await expect(c.settle({ ...paid, tax: 0, total: paid.subtotal }, 'checkout.session.async_payment_succeeded'))
      .rejects.toThrow('CHECKOUT_AMOUNT_MISMATCH')
    expect(await c.state()).toMatchObject({ gross: 311875, total: 311875 })
  })

  it.each([
    ['charge.refunded', 311876, 100000, 'sek'],
    ['charge.refunded', 311875, 311876, 'sek'],
    ['refund.created', null, -1, 'sek'],
    ['refund.created', null, 5000, 'eur'],
    ['refund.created', null, 211876, 'sek'],
  ] as const)('rejects inconsistent %s gross %s, refund %s %s before recording a corrected refund',
    async (type, gross, amount, currency) => {
      const c = await reserve()
      await c.settle(paid)
      await c.apply('checkout.session.completed', paid.total, null)
      await c.apply('refund.created', null, 100000)
      await expect(c.apply(type, gross, amount, currency)).rejects.toThrow('PURCHASE_AMOUNT_MISMATCH')
      expect(await c.state()).toMatchObject({ gross: 311875, refunded: 100000 })
      await c.apply('refund.created', null, 211875)
      expect(await c.state()).toMatchObject({ gross: 311875, refunded: 311875 })
      const { rows } = await getPool().query(`select status, refunded_minor::int as refunded,
        (select count(*)::int from stripe_one_time_refunds where company_id=$1) as refunds
        from one_time_purchases where company_id=$1`, [c.companyId])
      expect(rows).toEqual([{ status: 'refunded', refunded: 311875, refunds: 2 }])
    })
})
