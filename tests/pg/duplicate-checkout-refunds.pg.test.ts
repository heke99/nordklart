import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { seedCompany } from './fixtures'
import { getPool, withServiceRole } from './setup'

// Reproduce a paid callback after expiry of the first payment link. The
// replacement has a discount so cross-crediting either payment is visible.
async function customer() {
  const db = getPool()
  const { companyId, userId, fiscalPeriodId } = await seedCompany()
  const customerId = 'cus_' + randomUUID()
  const versionId = (await db.query(`
    select pv.id from platform_plan_versions pv join platform_price_plans pp on pp.id=pv.plan_id
    where pp.code='year_end_one_time' and pv.status='active' order by pv.version_number desc limit 1`)).rows[0].id
  const access = async () => (await withServiceRole(client => client.query(
    'select allowed, purchase_id from resolve_year_end_period_capability_for_user($1,$2,$3,true)',
    [userId, companyId, fiscalPeriodId]))).rows[0]
  const reserve = async (discount = 0) => {
    const id = randomUUID()
    const sessionId = 'cs_test_' + randomUUID()
    const intent = 'pi_' + randomUUID()
    const charge = 'ch_' + randomUUID()
    const tax = (249500 - discount) / 4
    const gross = 249500 - discount + tax
    const metadata = { checkout_quote: { stripe_price_id: 'price_local', price_excl_vat: 2495,
      vat_rate: 25, tax_behavior: 'exclusive', trial_days: 0 } }
    await db.query(`insert into billing_checkout_sessions
      (id, company_id, plan_version_id, fiscal_period_id, stripe_customer_id, stripe_checkout_session_id,
       status, checkout_kind, amount_excl_vat, currency, metadata)
      values ($1,$2,$3,$4,$5,$6,'open','one_time',2495,'SEK',$7)`,
    [id, companyId, versionId, fiscalPeriodId, customerId, sessionId, metadata])
    const eventId = 'evt_' + randomUUID()
    const type = 'checkout.session.async_payment_succeeded'
    const object = {
      object: 'checkout.session', id: sessionId, customer: customerId, client_reference_id: id,
      payment_intent: intent, payment_status: 'paid', mode: 'payment', currency: 'sek',
      amount_subtotal: 249500, total_details: { amount_discount: discount, amount_tax: tax, amount_shipping: 0 },
      amount_total: gross, automatic_tax: { enabled: true, status: 'complete' },
      metadata: { nordklart_checkout_id: id, nordklart_company_id: companyId, nordklart_plan_version_id: versionId,
        nordklart_fiscal_period_id: fiscalPeriodId, nordklart_checkout_kind: 'one_time' },
    }
    const expire = () => withServiceRole(client => client.query(
      'select stripe_mark_checkout_expired($1,$2)', ['evt_' + randomUUID(), sessionId]))
    const pay = async () => {
      await db.query(`insert into stripe_webhook_events (stripe_event_id, event_type, company_id, payload)
        values ($1,$2,$3,$4) on conflict (stripe_event_id) do nothing`, [
        eventId, type, companyId, { id: eventId, type, data: { object } },
      ])
      await withServiceRole(client => client.query('select stripe_recover_checkout_reference($1)', [eventId]))
      await withServiceRole(client => client.query(
        "select stripe_finalize_checkout_v2($1,$2,$3,null,'paid',$4,$5,$6,'sek',null)",
        [eventId, sessionId, customerId, gross - tax, tax, gross]))
      return (await withServiceRole(client => client.query(`
        select stripe_apply_one_time_purchase_event($1,$2,'2026-07-01 10:00Z',$3,$4,null,null,'paid',$5,null,'sek',null) result`,
      [eventId, type, sessionId, intent, gross]))).rows[0].result
    }
    const refund = (amount: number, minute: number, ref: string | null, status = 'succeeded',
      eventType = ref ? 'refund.updated' : 'charge.refunded', event = 'evt_' + randomUUID()) =>
      withServiceRole(async client => (await client.query(`
        select stripe_apply_one_time_purchase_event($1,$2,$3,null,$4,$5,$6,$7,$8,$9,'sek',null) result`,
      [event, eventType, new Date(Date.UTC(2026, 6, 1, 11, minute)), intent, charge, ref, status,
        ref ? null : gross, amount])).rows[0].result)
    const balance = async () => (await db.query(`
      select gross_paid_minor::int as paid, refunded_minor::int as refunded,
        (gross_paid_minor-refunded_minor)::int as net, stripe_payment_intent_id as intent
      from billing_checkout_sessions where id=$1`, [id])).rows[0]
    return { id, intent, gross, expire, pay, refund, balance }
  }
  return { reserve, access, companyId }
}

describe('KÖP-6 / two distinct payments for one year', () => {
  it.each([true, false])('tracks individual refunds on the extra charge in either payment order, original first=%s', async originalFirst => {
    const { reserve, access } = await customer()
    const original = await reserve()
    await original.expire()
    const replacement = await reserve(9500)
    const [linked, extra] = originalFirst ? [original, replacement] : [replacement, original]
    const first = 're_' + randomUUID()
    const second = 're_' + randomUUID()
    const early = 'evt_' + randomUUID()
    const credit = () => extra.refund(100000, 1, first, 'succeeded', 'refund.created', early)
    const unmatched = { applied: false, reason: 'purchase_not_found' }
    expect(await credit()).toMatchObject(unmatched)
    const { purchase_id } = await linked.pay()
    expect(await extra.pay()).toMatchObject(unmatched)
    expect(await credit()).toMatchObject(unmatched)
    await credit()
    expect(await extra.balance()).toEqual({ intent: extra.intent, paid: extra.gross, refunded: 100000, net: extra.gross - 100000 })
    const credits = await getPool().query(`
      select checkout_id, purchase_id, amount_minor::int as amount, last_event_id
      from stripe_one_time_refunds where stripe_refund_id=$1`, [first])
    expect(credits.rows).toEqual([{ checkout_id: extra.id, purchase_id: null, amount: 100000, last_event_id: early }])
    await expect(linked.refund(100000, 2, first)).rejects.toThrow('PURCHASE_REFUND_REFERENCE_CONFLICT')
    await extra.refund(extra.gross - 100000, 2, second, 'pending', 'refund.created')
    expect((await extra.balance()).refunded).toBe(100000)
    await extra.refund(extra.gross - 100000, 3, second, 'succeeded', 'charge.refund.updated')
    expect((await extra.balance()).net).toBe(0)
    await extra.refund(extra.gross, 4, null)
    await extra.refund(extra.gross - 100000, 5, second, 'failed', 'refund.failed')
    await extra.refund(extra.gross, 4, null)
    await extra.refund(extra.gross - 100000, 3, second)
    await extra.pay()
    expect(await extra.balance()).toEqual({ intent: extra.intent, paid: extra.gross, refunded: 100000, net: extra.gross - 100000 })
    expect(await linked.balance()).toEqual({ intent: linked.intent, paid: linked.gross, refunded: 0, net: linked.gross })
    expect(await access()).toEqual({ allowed: true, purchase_id })
    await expect(extra.refund(extra.gross - 99999, 6, 're_' + randomUUID())).rejects.toThrow('PURCHASE_AMOUNT_MISMATCH')
    await extra.refund(extra.gross - 100000, 7, 're_' + randomUUID())
    expect((await extra.balance()).net).toBe(0)
    expect(await access()).toEqual({ allowed: true, purchase_id })
  })

  it('prevents a third checkout while an unmatched paid session still has a balance', async () => {
    const { reserve, access } = await customer()
    const original = await reserve()
    await original.expire()
    const linked = await reserve(9500)
    await linked.pay()
    await original.pay()
    await linked.refund(linked.gross, 1, 're_' + randomUUID())
    expect((await access()).allowed).toBe(false)
    expect((await original.balance()).net).toBe(311875)
    await expect(reserve()).rejects.toMatchObject({ code: '23505', detail: 'STRIPE_UNRECONCILED_YEAR_END_PAYMENT' })
    await original.refund(original.gross, 2, 're_' + randomUUID())
    expect((await original.balance()).net).toBe(0)
    expect((await reserve()).id).toBeTruthy()
  })

  it('keeps the other partial credit when the full charge snapshot arrives before its individual events', async () => {
    const { reserve, access } = await customer()
    const original = await reserve()
    await original.pay()
    await original.refund(original.gross, 3, null)
    const replacement = await reserve(9500)
    const { purchase_id } = await replacement.pay()
    const ref = 're_' + randomUUID()
    await original.refund(211875, 2, ref)
    await original.refund(211875, 4, ref, 'failed', 'refund.failed')
    await original.refund(100000, 1, 're_' + randomUUID())
    await original.refund(original.gross, 3, null)
    expect(await original.balance()).toEqual({ intent: original.intent, paid: 311875, refunded: 100000, net: 211875 })
    expect(await access()).toEqual({ allowed: true, purchase_id })
  })
})
