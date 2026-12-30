import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { seedCompany } from './fixtures'
import { getPool, withServiceRole } from './setup'

async function buyer() {
  const { companyId } = await seedCompany()
  const db = getPool()
  const customerId = 'cus_' + randomUUID()
  const reserve = async (trial = false, legacy = false) => {
    const id = randomUUID()
    const subscription = 'sub_' + randomUUID()
    const session = 'cs_' + randomUUID()
    const payment = trial ? 'no_payment_required' : 'paid'
    const net = trial ? 0 : 19900
    const metadata = legacy ? {} : { checkout_quote: {
      stripe_price_id: 'price_local', price_excl_vat: 199, vat_rate: 25, tax_behavior: 'exclusive', trial_days: trial ? 14 : 0,
    } }
    const version = (await db.query(`
      select pv.id from platform_plan_versions pv join platform_price_plans pp on pp.id=pv.plan_id
      where pp.code='company_start' and pv.status='active' order by pv.version_number desc limit 1`)).rows[0].id
    await db.query(`insert into billing_checkout_sessions
      (id,company_id,plan_version_id,checkout_kind,stripe_checkout_session_id,stripe_customer_id,status,amount_excl_vat,metadata)
      values ($1,$2,$3,'subscription',$4,$5,'open',199,$6)`, [id, companyId, version, session, customerId, metadata])

    if (legacy) await db.query('update billing_checkout_sessions set reserved_base_ids=null where id=$1', [id])
    const fail = () => withServiceRole(client => client.query(`
      select stripe_apply_one_time_purchase_event($1,'checkout.session.async_payment_failed',now(),$2,null,null,null,'unpaid')`,
    ['evt_' + randomUUID(), session]))
    const pay = async () => {
      const event = 'evt_' + randomUUID()
      const type = trial ? 'checkout.session.completed' : 'checkout.session.async_payment_succeeded'
      const object = {
        object: 'checkout.session', id: session, mode: 'subscription', customer: customerId, client_reference_id: id,
        subscription, payment_status: payment, amount_subtotal: net, amount_total: net * 1.25, currency: 'sek',
        total_details: { amount_discount: 0, amount_tax: net / 4, amount_shipping: 0 },
        metadata: { nordklart_company_id: companyId, nordklart_checkout_id: id, nordklart_plan_version_id: version,
          nordklart_checkout_kind: 'subscription' },
      }
      await db.query(`insert into stripe_webhook_events (stripe_event_id, event_type, company_id, payload)
        values ($1,$2,$3,$4)`, [event, type, companyId, { id: event, type, data: { object } }])
      await withServiceRole(client => client.query('select stripe_recover_checkout_reference($1)', [event]))
      await withServiceRole(client => client.query(`
        select stripe_finalize_checkout_v2($1,$2,$3,$4,$5,$6,$7,$8,'sek',null)`,
      [event, session, customerId, subscription, payment, net, net / 4, net * 1.25]))
    }
    const sync = async (status: string) => (await withServiceRole(client => client.query(`
      select stripe_sync_subscription_v3($1,now(),$2,$3,$4) as result`,
    ['evt_' + randomUUID(), subscription, customerId, status]))).rows[0].result
    const expire = () => withServiceRole(client => client.query('select stripe_mark_checkout_expired($1,$2)',
      ['evt_' + randomUUID(), session]))
    const state = async () => (await db.query(`select * from billing_checkout_sessions where id=$1`, [id])).rows[0]
    return { id, pay, expire, sync, state, subscription, fail }
  }
  const subscriptions = async () => (await db.query(`
    select external_subscription_id as id, status from company_subscriptions where company_id=$1 order by created_at`,
  [companyId])).rows
  return { reserve, subscriptions, companyId }
}

describe('Å1 / base plan settlement', () => {
  it.each(['paid', 'trial', 'legacy'])('holds a late %s checkout after a newer base was activated', async mode => {
    const { reserve, subscriptions, companyId } = await buyer()
    const old = await reserve(mode === 'trial', mode === 'legacy')
    await old.expire()
    const current = await reserve()
    await current.pay()
    await old.pay()
    expect(await subscriptions()).toEqual([{ id: current.subscription, status: 'active' }])
    const check = async () => {
      expect(await old.state()).toMatchObject({
        status: 'completed', stripe_subscription_id: old.subscription, superseded_stripe_ids: [],
        base_replacement_review: true, payment_status: mode === 'trial' ? 'no_payment_required' : 'paid',
        gross_paid_minor: mode === 'trial' ? '0' : '24875',
      })
      expect((await getPool().query(`select source_id from billing_events
        where company_id=$1 and event_type='stripe.checkout.base_replacement_review'`, [companyId])).rows)
        .toEqual([{ source_id: old.id }])
    }
    await check()
    await old.fail()
    await old.pay()
    await check()
    expect((await old.sync('active')).applied).toBe(false)
    expect(await subscriptions()).toEqual([{ id: current.subscription, status: 'active' }])
    await current.sync('canceled')
    await old.pay()
    await check()
    expect(await subscriptions()).toEqual([{ id: current.subscription, status: 'cancelled' }])
    const next = await reserve()
    await next.pay()
    await old.pay()
    await check()
    expect(await subscriptions()).toEqual([
      { id: current.subscription, status: 'cancelled' }, { id: next.subscription, status: 'active' },
    ])
  })

  it.each(['active', 'paused', 'past_due', 'trialing'])('keeps a later %s base while the original link is still open', async status => {
    const { reserve, subscriptions, companyId } = await buyer()
    const old = await reserve()
    const later = 'sub_' + randomUUID()
    await getPool().query(`insert into company_subscriptions
      (company_id,plan_id,plan_version_id,status,external_provider,external_subscription_id)
      select $1, pv.plan_id, pv.id, $2, 'stripe', $3 from platform_plan_versions pv
      join platform_price_plans pp on pp.id=pv.plan_id
      where pp.code='company_plus' and pv.status='active' order by pv.version_number desc limit 1`,
    [companyId, status, later])
    expect((await old.state()).status).toBe('open')
    await old.pay()
    await old.pay()
    expect(await subscriptions()).toEqual([{ id: later, status }])
    expect(await old.state()).toMatchObject({ base_replacement_review: true, superseded_stripe_ids: [] })
  })

  it('only replaces the pre-existing base and rejects its late reactivation', async () => {
    const { reserve, subscriptions } = await buyer()
    const first = await reserve()
    await first.pay()
    const second = await reserve()
    await second.pay()
    expect((await second.state()).superseded_stripe_ids).toEqual([first.subscription])
    await first.sync('active')
    await second.pay()
    expect(await subscriptions()).toEqual([
      { id: first.subscription, status: 'cancelled' }, { id: second.subscription, status: 'active' },
    ])
    expect(await second.state()).toMatchObject({ base_replacement_review: false, superseded_stripe_ids: [first.subscription] })
  })

  it('does not make either concurrent first payment an automatic cancellation target', async () => {
    const { reserve, subscriptions } = await buyer()
    const first = await reserve()
    await first.expire()
    const second = await reserve()
    await Promise.all([first.pay(), second.pay()])
    const states = await Promise.all([first.state(), second.state()])
    expect(states.map(state => state.superseded_stripe_ids)).toEqual([[], []])
    const winners = states.filter(state => !state.base_replacement_review)
    expect(winners).toHaveLength(1)
    expect(await subscriptions()).toEqual([{ id: winners[0].stripe_subscription_id, status: 'active' }])
  })
})
