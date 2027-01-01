import { createHmac, randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { POST } from '@/app/api/stripe/webhook/route'
import replay from './stripe-checkout-replay.json'
import { seedCompany } from './fixtures'
import { getPool, withServiceRole } from './setup'

vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => localService() }))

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
    const lateUnpaid = () => withServiceRole(client => client.query(`
      select stripe_apply_one_time_purchase_event($1,'checkout.session.completed','2026-07-01 10:00Z',
        $2,$3,null,null,'unpaid',null,null,'sek',null)`, ['evt_' + randomUUID(), sessionId, intent]))
    return { id, intent, gross, expire, pay, refund, balance, lateUnpaid, object, charge }
  }
  return { reserve, access, companyId }
}

// Only the PostgREST transport is substituted. The real client serialises
// named arguments, and each call commits independently as service_role.
// In particular, a failed HTTP response cannot roll back an earlier RPC.
let newerAttemptFinished = false
let loseFinalizationResponse = false
function localService() {
  return createClient('http://127.0.0.1:1', 'synthetic', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input, init) => {
      const { pathname, searchParams } = new URL(String(input))
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      const rpc = pathname.match(/^\/rest\/v1\/rpc\/(stripe_(?:recover_checkout_reference|sync_subscription_v3|mark_checkout_expired|finalize_checkout_v2|apply_one_time_purchase_event))$/)?.[1]
      const keys = Object.keys(body)
      if (keys.some(key => !/^[a-z_]+$/.test(key))) throw new Error('Unexpected field')
      const values = Object.values(body)
      const event = searchParams.get('stripe_event_id')?.match(/^eq\.(evt_[\w-]+)$/)?.[1]
      const result = await withServiceRole(async db => {
        await db.query('set local role service_role')
        if (rpc && init?.method === 'POST') {
          const args = keys.map((key, i) => `${key} => $${i + 1}`)
          return (await db.query(`select public.${rpc}(${args.join(',')}) as result`, values)).rows[0].result
        }
        if (pathname === '/rest/v1/billing_checkout_sessions' && init?.method === 'GET') {
          const filters = ['company_id', 'stripe_checkout_session_id', 'stripe_subscription_id', 'status',
            'stripe_customer_id', 'checkout_kind']
          return (await db.query(`select superseded_stripe_ids,base_replacement_review from billing_checkout_sessions
            where company_id=$1 and stripe_checkout_session_id=$2 and stripe_subscription_id=$3 and status=$4
              and stripe_customer_id=$5 and checkout_kind=$6`,
          filters.map(key => searchParams.get(key)?.replace(/^eq\./, '')))).rows
        }
        if (pathname !== '/rest/v1/stripe_webhook_events') throw new Error('Unexpected table')
        if (init?.method === 'GET' && event) {
          return (await db.query('select id,status,attempt_count,updated_at from stripe_webhook_events where stripe_event_id=$1', [event])).rows
        }
        if (init?.method === 'POST') {
          const params = keys.map((_, i) => `$${i + 1}`)
          await db.query(`insert into stripe_webhook_events (${keys}) values (${params})`, values)
          return null
        }
        if (init?.method === 'PATCH') {
          const set = keys.map((key, i) => `${key}=$${i + 1}`)
          const update = `update stripe_webhook_events set ${set} where `
          const attempt = searchParams.get('attempt_count')?.replace(/^eq\./, '')
          if (event) {
            if (newerAttemptFinished) {
              await db.query("update stripe_webhook_events set attempt_count=attempt_count+1,status='processed' where stripe_event_id=$1", [event])
            }
            const status = searchParams.get('status')?.replace(/^eq\./, '')
            return (await db.query(update + `stripe_event_id=$${values.length + 1} and attempt_count=$${values.length + 2}
              and status=$${values.length + 3} returning id`, [...values, event, attempt, status])).rows
          }
          const id = searchParams.get('id')?.match(/^eq\.(.+)$/)?.[1]
          const cutoff = searchParams.get('or')?.match(/^\(status\.eq\.failed,and\(status\.eq\.received,updated_at\.lt\.(.+)\)\)$/)?.[1]
          if (id && cutoff) {
            return (await db.query(update + `id=$${values.length + 1} and
              (status='failed' or (status='received' and updated_at<$${values.length + 2})) and attempt_count=$${values.length + 3} returning id`,
            [...values, id, cutoff, attempt])).rows
          }
        }
        throw new Error('Unexpected webhook query')
      }).catch((error: unknown) => {
        if (error instanceof Error && 'code' in error && error.code === '23505') {
          return Response.json({ code: error.code, message: error.message }, { status: 409 })
        }
        throw error
      })
      if (result instanceof Response) return result
      if (rpc === 'stripe_finalize_checkout_v2' && loseFinalizationResponse) {
        loseFinalizationResponse = false
        throw new Error('Lost response after commit')
      }
      return Response.json(result)
    } },
  })
}

const deliveryEpoch = 1782900000
function delivery(type: string, object: object, second: number, apiVersion?: string) {
  const id = 'evt_' + randomUUID()
  const body = JSON.stringify({ id, type, object: 'event', created: deliveryEpoch + second, api_version: apiVersion, livemode: false, data: { object } })
  const send = () => {
    const now = Math.floor(Date.now() / 1000)
    const signature = createHmac('sha256', 'whsec_local_test').update(`${now}.${body}`).digest('hex')
    return POST(new Request('http://localhost/api/stripe/webhook', {
      method: 'POST', body, headers: { 'stripe-signature': `t=${now},v1=${signature}`, 'content-type': 'application/json' },
    }))
  }
  const record = async () => (await getPool().query(
    'select status,attempt_count,processing_error from stripe_webhook_events where stripe_event_id=$1', [id],
  )).rows[0]
  return { send, record }
}

describe('KÖP-6 / signed webhook through PostgreSQL', () => {
  beforeEach(() => {
    newerAttemptFinished = false
    loseFinalizationResponse = false
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', 'whsec_local_test')
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_local')
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
      if (init?.method !== 'GET' || !/^https:\/\/api\.stripe\.com\/v1\/charges\/ch_[\w-]+$/.test(input)) {
        throw new Error('Unexpected provider request')
      }
      return Response.json({ invoice: null })
    })
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('keeps the successful takeover when an earlier delivery tries to mark its event ignored', async () => {
    const event = delivery('invoice.upcoming', { id: 'preview' }, 1)
    newerAttemptFinished = true
    expect((await event.send()).status).toBe(409)
    expect(await event.record()).toMatchObject({ status: 'processed', attempt_count: 2 })
    expect((await event.send()).status).toBe(200)
  })

  // The first row replays the sandbox pair. Other rows reuse its event
  // ordering with synthetic orders and the prices from stripe-test-133.tsv.
  // Local seed versions can predate a price change. The checkout quote
  // holds the agreed amount, while the plan version supplies the features.
  it.each([
    ['company_start', 799, 'extra_company_user', 79, 'company.users', 1, 2],
    ['company_plus', 999, 'extra_external_advisor', 49, 'external.advisors', 2, 3],
    ['company_pro', 1399, 'extra_payroll_5_employees', 149, 'payroll.employees', 25, 30],
    ['agency_start', 799, 'extra_agency_staff', 199, 'agency.staff', 2, 3],
    ['agency_plus', 1999, 'extra_agency_10_clients', 499, 'agency.clients', 25, 35],
    ['agency_pro', 3999, 'extra_agency_10_clients', 499, 'agency.clients', 100, 110],
    ['company_start', 799, 'ai_automation', 199, 'ai.assistant', false, true],
    ['company_plus', 999, 'api_webhooks', 299, 'api.webhooks', false, true],
    ['company_start', 799, 'bankgiro_operations', 99, 'bankgiro.application', false, true],
  ] as const)('applies trial and add-on limits once for %s (%i) + %s, then cancels both', async (
    plan, basePrice, extra, addonPrice, feature, before, after,
  ) => {
    const { companyId } = await seedCompany()
    const customer = 'cus_' + randomUUID()
    const start = Math.floor(Date.now() / 1000) - 170
    const db = getPool()
    const check = async (expected: boolean | number) => {
      const result = (await withServiceRole(client => client.query(
        'select allowed, limit_value::int as capacity from company_commercial_limit($1,$2)', [companyId, feature],
      ))).rows[0]
      if (typeof expected === 'number') expect(result.capacity).toBe(expected)
      else expect(result).toMatchObject({ allowed: expected, capacity: null })
      if (feature === 'bankgiro.application') {
        const operations = (await withServiceRole(client => client.query(
          "select allowed, reason from company_feature_access($1,'bankgiro.operations')", [companyId],
        ))).rows[0]
        expect(operations.allowed).toBe(false)
        if (expected) expect(operations.reason).toBe('provisioning_pending')
        else expect(operations.reason).not.toBe('provisioning_pending')
      }
    }
    const event = (type: string, object: object, offset: number) =>
      delivery(type, object, start + offset - deliveryEpoch, '2026-07-29.dahlia')
    const buy = async (parent?: string) => {
      const kind = parent ? 'addon' : 'subscription'
      const price = parent ? addonPrice : basePrice
      const amount = parent ? price * 100 : 0
      const version = (await db.query(`
        select pv.id from platform_plan_versions pv join platform_price_plans pp on pp.id=pv.plan_id
        where pp.code=$1 and pv.status='active' order by pv.version_number desc limit 1`,
      [parent ? 'addon_' + extra : plan])).rows[0].id
      const checkout = randomUUID()
      const session = 'cs_' + randomUUID()
      const id = 'sub_' + randomUUID()
      const priceId = 'price_' + randomUUID()
      const metadata = { nordklart_company_id: companyId, nordklart_checkout_id: checkout,
        nordklart_checkout_kind: kind, nordklart_plan_version_id: version,
        ...(parent && { nordklart_parent_subscription_id: parent }) }
      await db.query(`insert into billing_checkout_sessions
        (id,company_id,plan_version_id,checkout_kind,stripe_checkout_session_id,stripe_customer_id,status,
         amount_excl_vat,metadata,parent_subscription_id) values ($1,$2,$3,$4,$5,$6,'open',$7,$8,$9)`,
      [checkout, companyId, version, kind, session, customer, price, { checkout_quote: {
        stripe_price_id: priceId, price_excl_vat: price, vat_rate: 25, tax_behavior: 'exclusive', trial_days: parent ? 0 : 14,
      } }, parent ?? null])
      const period = start + (parent ? 123 : 0)
      const end = period + (parent ? 31 : 14) * 86400
      const subscription = { id, customer, metadata, object: 'subscription', currency: 'sek',
        status: parent ? 'active' : 'trialing', cancel_at_period_end: false,
        trial_start: parent ? null : period, trial_end: parent ? null : end,
        items: { data: [{ quantity: 1, current_period_start: period, current_period_end: end,
          price: { id: priceId, unit_amount: price * 100, currency: 'sek' } }] } }
      vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
        if (input !== 'https://api.stripe.com/v1/subscriptions/' + id || init?.method !== 'GET') {
          throw new Error('Unexpected provider request')
        }
        return Response.json(subscription)
      })
      const created = event('customer.subscription.created', subscription, parent ? 125 : 1)
      const completed = event('checkout.session.completed', {
        object: 'checkout.session', id: session, mode: 'subscription', customer, client_reference_id: checkout,
        metadata, status: 'complete', invoice: 'in_' + randomUUID(), subscription: id, payment_intent: null,
        payment_status: 'paid', amount_subtotal: amount, amount_total: amount, currency: 'sek',
        automatic_tax: { enabled: true, status: 'complete' }, adaptive_pricing: { enabled: false },
        total_details: { amount_discount: 0, amount_tax: 0, amount_shipping: 0 },
      }, parent ? 126 : 2)
      expect((await created.send()).status).toBe(500)
      const delayedBase = !parent && extra === 'extra_company_user'
      if (delayedBase) {
        // Only the provider lookup changes. Replay the very same signed
        // checkout after correcting the simulated provider response.
        subscription.status = 'canceled'
        expect((await completed.send()).status).toBe(500)
        expect(await completed.record()).toEqual({
          status: 'failed', attempt_count: 1, processing_error: 'STRIPE_REPLACEMENT_NOT_CONFIRMED',
        })
        expect((await db.query(`select status, completed_at, stripe_subscription_id
          from billing_checkout_sessions where company_id=$1 and id=$2`, [companyId, checkout])).rows)
          .toEqual([{ status: 'open', completed_at: null, stripe_subscription_id: null }])
        expect((await db.query(`select id from company_subscriptions
          where company_id=$1 and external_subscription_id=$2`, [companyId, id])).rows).toEqual([])
        subscription.status = 'trialing'
      }
      expect((await completed.send()).status, JSON.stringify(await completed.record())).toBe(200)
      if (delayedBase) {
        expect(await completed.record()).toEqual({ status: 'processed', attempt_count: 2, processing_error: null })
        expect((await db.query(`select status, stripe_subscription_id
          from billing_checkout_sessions where company_id=$1 and id=$2`, [companyId, checkout])).rows)
          .toEqual([{ status: 'completed', stripe_subscription_id: id }])
      }
      expect((await created.send()).status, JSON.stringify(await created.record())).toBe(200)
      expect((await completed.send()).status).toBe(200)
      const canceled = event('customer.subscription.deleted', { ...subscription, status: 'canceled' }, parent ? 161 : 164)
      return { id, canceled, completed }
    }
    const base = await buy()
    const { rows } = await db.query('select id,status from company_subscriptions where company_id=$1 and external_subscription_id=$2',
      [companyId, base.id])
    expect(rows[0].status).toBe('trialing')
    await check(before)
    const addon = await buy(rows[0].id)
    await check(after)
    expect((await addon.canceled.send()).status).toBe(200)
    expect((await addon.completed.send()).status).toBe(200)
    await check(before)
    expect((await base.canceled.send()).status).toBe(200)
    expect((await base.completed.send()).status).toBe(200)
    await check(false)
    expect((await withServiceRole(client => client.query(
      "select allowed from company_feature_access($1,'bookkeeping.core')", [companyId],
    ))).rows[0].allowed).toBe(false)
  })

  // Six redacted sandbox events, newest first. Identifiers are rebound to
  // the local orders, signatures are local, and the expiry is simulated.
  it('replays two Dahlia payments and one refund newest first, then retries the early credits', async () => {
    const { reserve, access, companyId } = await customer()
    const first = await reserve()
    await first.expire()
    const second = await reserve()
    const refund = 're_' + randomUUID()
    const deliveries = replay.map(({ type, created, api_version, payment, fields, livemode }) => {
      expect(livemode).toBe(false)
      const order = payment === 'first' ? first : second
      const { kind, ...amounts } = fields
      const identifiers = fields.object === 'checkout.session' ? {
        id: order.object.id, customer: order.object.customer, client_reference_id: order.id,
        metadata: { ...order.object.metadata, nordklart_checkout_kind: kind },
      } : fields.object === 'refund' ? { id: refund, charge: order.charge } : { id: order.charge }
      return delivery(type, { ...amounts, ...identifiers, payment_intent: order.intent }, created - deliveryEpoch, api_version)
    })
    expect(deliveries).toHaveLength(6)
    const credits = deliveries.slice(0, 4)
    for (const credit of credits) {
      expect((await credit.send()).status).toBe(500)
      expect(await credit.record()).toMatchObject({ processing_error: 'STRIPE_PURCHASE_NOT_READY' })
    }
    expect((await access()).allowed).toBe(false)
    const [, , , , paid, late] = deliveries
    expect((await paid.send()).status).toBe(200)
    const active = await access()
    expect(active.allowed).toBe(true)
    expect((await late.send()).status).toBe(500)
    expect(await late.record()).toMatchObject({ processing_error: 'STRIPE_PAID_CHECKOUT_WITHOUT_PURCHASE' })
    for (const credit of credits) {
      expect((await credit.send()).status).toBe(200)
      expect(await credit.record()).toEqual({ status: 'processed', processing_error: null, attempt_count: 2 })
      expect(await (await credit.send()).json()).toEqual({ received: true, duplicate: true })
      expect(await access()).toEqual(active)
    }
    expect(await (await paid.send()).json()).toEqual({ received: true, duplicate: true })
    expect(await first.balance()).toEqual({ intent: first.intent, paid: 249500, refunded: 249500, net: 0 })
    expect(await second.balance()).toEqual({ intent: second.intent, paid: 249500, refunded: 0, net: 249500 })
    // A paid checkout with no entitlement of its own stays flagged for
    // review. Redelivery cannot move the surviving purchase to its intent.
    expect((await late.send()).status).toBe(500)
    expect(await late.record()).toMatchObject({ status: 'failed', attempt_count: 2,
      processing_error: 'STRIPE_PAID_CHECKOUT_WITHOUT_PURCHASE' })
    expect(await access()).toEqual(active)
    expect((await getPool().query(
      'select id,stripe_payment_intent_id from one_time_purchases where company_id=$1', [companyId])).rows)
      .toEqual([{ id: active.purchase_id, stripe_payment_intent_id: second.intent }])
  })

  it.each(['012', '021', '102', '120', '201', '210'])('reconciles a failed full refund in delivery order %s', async order => {
    const { reserve, access } = await customer()
    const paid = await reserve(9500)
    expect((await delivery('checkout.session.completed', paid.object, 0).send()).status).toBe(200)
    const active = await access()
    expect(active.allowed).toBe(true)
    const refund = { object: 'refund', id: 're_' + randomUUID(), payment_intent: paid.intent, charge: paid.charge,
      currency: 'sek', amount: paid.gross }
    const events = [
      delivery('refund.created', { ...refund, status: 'succeeded' }, 1),
      delivery('charge.refunded', { object: 'charge', id: paid.charge, payment_intent: paid.intent, amount: paid.gross,
        currency: 'sek', amount_refunded: paid.gross, refunded: true, status: 'succeeded' }, 2),
      delivery('refund.failed', { ...refund, status: 'failed' }, 3),
    ]
    for (const index of order) expect((await events[Number(index)].send()).status).toBe(200)
    expect(await paid.balance()).toEqual({ intent: paid.intent, paid: 300000, refunded: 0, net: 300000 })
    expect(await access()).toEqual(active)
    const row = await getPool().query(`
      select r.status, p.refunded_minor::int as refunded, p.revocation_reason
      from stripe_one_time_refunds r join one_time_purchases p on p.id=r.purchase_id where r.stripe_refund_id=$1`,
    [refund.id])
    expect(row.rows).toEqual([{ status: 'failed', refunded: 0, revocation_reason: null }])
  })

  it('claims a simultaneous delivery once and acknowledges a later replay', async () => {
    const { reserve, access, companyId } = await customer()
    const original = await reserve()
    const paid = delivery('checkout.session.completed', original.object, 1)
    const responses = await Promise.all([paid.send(), paid.send()])
    // Both can be 200 when the second delivery observes a processed event.
    // A competing insert or an in-flight event instead produces 409.
    expect([[200, 200], [200, 409]]).toContainEqual(responses.map(r => r.status).sort())
    expect(await (await paid.send()).json()).toEqual({ received: true, duplicate: true })
    expect(await paid.record()).toEqual({ status: 'processed', attempt_count: 1, processing_error: null })
    expect((await access()).allowed).toBe(true)
    const receipts = await getPool().query(`select source_id from billing_events
      where company_id=$1 and event_type='stripe.checkout.completed'`, [companyId])
    expect(receipts.rows).toEqual([{ source_id: original.id }])
  })

  it.each([
    { extra: true, first: 100000 }, { extra: true, first: 311875 },
    { extra: false, first: 100000 }, { extra: false, first: 300000 },
  ])('keeps a later full charge credit after a delayed failure, extra=$extra first=$first', async ({ extra, first }) => {
    const { reserve, access } = await customer()
    const original = await reserve()
    await original.expire()
    const retained = await reserve(9500)
    expect((await delivery('checkout.session.completed', retained.object, 2).send()).status).toBe(200)
    const active = await access()
    const late = delivery('checkout.session.async_payment_succeeded', original.object, 1)
    expect((await late.send()).status).toBe(500)
    const target = extra ? original : retained
    // The creation time of a Charge or Refund is not the event time. The
    // newer aggregate covers a replacement refund whose own event is late.
    const charge = { id: target.charge, object: 'charge', amount: target.gross, amount_captured: target.gross,
      currency: 'sek', payment_intent: target.intent, created: 1782900001, status: 'succeeded', paid: true }
    const refund = { id: 're_' + randomUUID(), object: 'refund', amount: first, charge: target.charge,
      currency: 'sek', payment_intent: target.intent, created: 1782900010, status: 'succeeded', reason: 'duplicate' }
    const failure = delivery('refund.failed', { ...refund, status: 'failed',
      failure_reason: 'declined', failure_balance_transaction: 'txn_' + randomUUID() }, 20)
    const total = delivery('charge.refunded', { ...charge, amount_refunded: target.gross, refunded: true }, 31)
    const check = async () => {
      expect(await target.balance()).toEqual({ intent: target.intent, paid: target.gross, refunded: target.gross, net: 0 })
      if (extra) expect(await access()).toEqual(active)
      else expect((await access()).allowed).toBe(false)
      expect((await (extra ? retained : original).balance()).refunded).toBe(0)
    }
    const credit = delivery('refund.created', refund, 10)
    expect((await credit.send()).status).toBe(extra && first < target.gross ? 500 : 200)
    expect((await total.send()).status).toBe(200)
    await check()
    expect((await failure.send()).status).toBe(extra ? 500 : 200)
    await check()
    expect((await total.send()).status).toBe(200)
    expect((await late.send()).status).toBe(500)
    await check()
    const replacement = { ...refund, id: 're_' + randomUUID(), amount: target.gross, created: 1782900030 }
    expect((await delivery('refund.created', replacement, 30).send()).status).toBe(200)
    await check()
  })

  it('retries a committed checkout and an early refund without reviving access on late success', async () => {
    const { reserve, access, companyId } = await customer()
    const original = await reserve()
    const refund = delivery('refund.created', {
      object: 'refund', id: 're_' + randomUUID(), payment_intent: original.intent, charge: original.charge,
      currency: 'sek', amount: original.gross, status: 'succeeded',
    }, 3)
    expect((await refund.send()).status).toBe(500)
    expect(await refund.record()).toMatchObject({ status: 'failed', processing_error: 'STRIPE_PURCHASE_NOT_READY' })
    const paid = delivery('checkout.session.async_payment_succeeded', original.object, 2)
    loseFinalizationResponse = true
    expect((await paid.send()).status).toBe(500)
    expect(await paid.record()).toMatchObject({ status: 'failed', attempt_count: 1 })
    expect((await paid.send()).status).toBe(200)
    expect(await paid.record()).toEqual({ status: 'processed', attempt_count: 2, processing_error: null })
    expect((await access()).allowed).toBe(true)
    expect((await refund.send()).status).toBe(200)
    expect(await refund.record()).toEqual({ status: 'processed', attempt_count: 2, processing_error: null })
    expect(await (await paid.send()).json()).toEqual({ received: true, duplicate: true })
    expect((await delivery('checkout.session.completed', original.object, 1).send()).status).toBe(200)
    expect((await access()).allowed).toBe(false)
    expect(await original.balance()).toEqual({ intent: original.intent, paid: 311875, refunded: 311875, net: 0 })
    expect((await getPool().query('select id from one_time_purchases where company_id=$1', [companyId])).rows).toHaveLength(1)
  })

  it.each([true, false])('keeps the first confirmed purchase and reconciles each payment, original first=%s', async originalFirst => {
    const { reserve, access, companyId } = await customer()
    const original = await reserve()
    expect((await delivery('checkout.session.expired', { ...original.object, payment_intent: null, payment_status: 'unpaid' }, 0).send()).status).toBe(200)
    const replacement = await reserve(9500)
    const [linked, extra] = originalFirst ? [original, replacement] : [replacement, original]
    const paid = delivery('checkout.session.async_payment_succeeded', linked.object, 2)
    expect((await paid.send()).status).toBe(200)
    const active = await access()
    expect(active.allowed).toBe(true)
    const late = delivery('checkout.session.completed', extra.object, 1)
    expect((await late.send()).status).toBe(500)
    expect((await late.send()).status).toBe(500)
    expect(await late.record()).toEqual({ status: 'failed', attempt_count: 2, processing_error: 'STRIPE_PAID_CHECKOUT_WITHOUT_PURCHASE' })
    expect((await delivery('checkout.session.completed', { ...linked.object, payment_status: 'unpaid' }, 2).send()).status).toBe(200)
    expect(await access()).toEqual(active)
    expect(await original.balance()).toEqual({ intent: original.intent, paid: 311875, refunded: 0, net: 311875 })
    expect(await replacement.balance()).toEqual({ intent: replacement.intent, paid: 300000, refunded: 0, net: 300000 })
    const rows = await getPool().query('select id,stripe_payment_intent_id,payment_status from one_time_purchases where company_id=$1', [companyId])
    expect(rows.rows).toEqual([{ id: active.purchase_id, stripe_payment_intent_id: linked.intent, payment_status: 'paid' }])

    const credit = (payment: typeof original) => delivery('charge.refund.updated', {
      object: 'refund', id: 're_' + randomUUID(), payment_intent: payment.intent, charge: payment.charge,
      amount: payment.gross, currency: 'sek', status: 'succeeded',
    }, 3)
    const extraRefund = originalFirst ? credit(extra) : delivery('charge.refunded', {
      object: 'charge', id: extra.charge, payment_intent: extra.intent, amount: extra.gross,
      currency: 'sek', amount_refunded: extra.gross, refunded: true, status: 'succeeded',
    }, 3)
    const settleExtra = async () => {
      expect((await extraRefund.send()).status).toBe(200)
      expect(await extraRefund.record()).toEqual({ status: 'processed', processing_error: null, attempt_count: 1 })
      expect((await extra.balance()).net).toBe(0)
    }
    if (!originalFirst) {
      await settleExtra()
      expect(await access()).toEqual(active)
      expect((await linked.balance()).net).toBe(linked.gross)
    }
    expect((await credit(linked).send()).status).toBe(200)
    expect((await access()).allowed).toBe(false)
    if (originalFirst) {
      await expect(reserve()).rejects.toMatchObject({ code: '23505', detail: 'STRIPE_UNRECONCILED_YEAR_END_PAYMENT' })
      await settleExtra()
    }
    await settleExtra()
    expect((await late.send()).status).toBe(500)
    expect((await original.balance()).net).toBe(0)
    expect((await replacement.balance()).net).toBe(0)
    expect((await access()).allowed).toBe(false)
    expect((await reserve()).id).toBeTruthy()
  })

  it('only acknowledges successful extra credits after the entire payment is accounted for', async () => {
    const { reserve, access } = await customer()
    const original = await reserve()
    expect((await delivery('checkout.session.expired', { ...original.object, payment_intent: null, payment_status: 'unpaid' }, 0).send()).status).toBe(200)
    const replacement = await reserve(9500)
    expect((await delivery('checkout.session.completed', replacement.object, 2).send()).status).toBe(200)
    const active = await access()
    expect((await delivery('checkout.session.completed', original.object, 1).send()).status).toBe(500)
    const first = { object: 'refund', id: 're_' + randomUUID(), payment_intent: original.intent, charge: original.charge,
      amount: 100000, currency: 'sek', status: 'succeeded' }
    const partial = delivery('refund.created', first, 3)
    expect((await partial.send()).status).toBe(500)
    expect((await original.balance()).net).toBe(211875)
    const final = { ...first, id: 're_' + randomUUID(), amount: 211875 }
    expect((await delivery('refund.updated', final, 4).send()).status).toBe(200)
    expect((await original.balance()).net).toBe(0)
    expect((await partial.send()).status).toBe(200)
    expect(await partial.record()).toEqual({ status: 'processed', processing_error: null, attempt_count: 2 })
    expect((await delivery('refund.failed', { ...final, status: 'failed' }, 5).send()).status).toBe(500)
    expect((await original.balance()).net).toBe(211875)
    expect(await access()).toEqual(active)
    expect((await replacement.balance()).net).toBe(300000)
  })
})

describe('KÖP-6 / two distinct payments for one year', () => {
  it.each([
    { time: 4, expected: 0 },
    { time: 5, expected: 200000 },
  ])('does not infer a replacement credit from a same-second charge total, minute $time', async ({ time, expected }) => {
    const { reserve, access } = await customer()
    const charged = await reserve(9500)
    const { purchase_id } = await charged.pay()
    const ref = 're_' + randomUUID()
    await charged.refund(300000, 1, ref, 'succeeded', 'refund.created')
    await charged.refund(200000, time, null)
    await charged.refund(300000, 4, ref, 'failed', 'refund.failed')
    expect((await charged.balance()).refunded).toBe(expected)
    expect(await access()).toEqual({ allowed: true, purchase_id })
  })

  it('deducts a different confirmed reversal from the later total even on delayed failure', async () => {
    const { reserve } = await customer()
    const paid = await reserve(9500)
    await paid.pay()
    const earlier = 're_' + randomUUID()
    const later = 're_' + randomUUID()
    await paid.refund(50000, 1, earlier, 'succeeded', 'refund.created')
    await paid.refund(100000, 4, later, 'succeeded', 'refund.created')
    await paid.refund(300000, 5, null)
    await paid.refund(100000, 6, later, 'failed', 'refund.failed')
    expect((await paid.balance()).refunded).toBe(200000)
    await paid.refund(50000, 2, earlier, 'failed', 'refund.failed')
    expect((await paid.balance()).refunded).toBe(200000)
  })

  it('uses the corrected partial total when the original success arrives last', async () => {
    const { reserve, access } = await customer()
    const paid = await reserve(9500)
    const { purchase_id } = await paid.pay()
    const ref = 're_' + randomUUID()
    await paid.refund(300000, 2, null)
    await paid.refund(300000, 3, ref, 'failed', 'refund.failed')
    await paid.refund(200000, 5, null)
    await paid.refund(300000, 1, ref, 'succeeded', 'refund.created')
    expect((await paid.balance()).refunded).toBe(200000)
    expect(await access()).toEqual({ allowed: true, purchase_id })
  })

  it.each([
    '120', '201', '210',
    // Include a repeated success with a later timestamp, in all 24 orders.
    '0123', '0132', '0213', '0231', '0312', '0321',
    '1023', '1032', '1203', '1230', '1302', '1320',
    '2013', '2031', '2103', '2130', '2301', '2310',
    '3012', '3021', '3102', '3120', '3201', '3210',
  ])('preserves the other partial refund on a duplicate payment in delivery order %s', async order => {
    const { reserve, access } = await customer()
    const extra = await reserve()
    await extra.expire()
    const retained = await reserve(9500)
    const { purchase_id } = await retained.pay()
    await extra.pay()
    const ref = 're_' + randomUUID()
    const events = [
      () => extra.refund(100000, 1, ref, 'succeeded', 'refund.created'),
      () => extra.refund(extra.gross, 2, null),
      () => extra.refund(100000, 4, ref, 'failed', 'refund.failed'),
      () => extra.refund(100000, 3, ref, 'succeeded', 'refund.updated'),
    ]
    for (const index of order) await events[Number(index)]()
    // The aggregate includes a second refund whose individual event is delayed.
    const expected = { intent: extra.intent, paid: extra.gross, refunded: extra.gross - 100000, net: 100000 }
    expect(await extra.balance()).toEqual(expected)
    for (const replay of events) await replay()
    expect(await extra.balance()).toEqual(expected)
    expect(await retained.balance()).toEqual({ intent: retained.intent, paid: 300000, refunded: 0, net: 300000 })
    expect(await access()).toEqual({ allowed: true, purchase_id })
  })

  it('does not replace a confirmed payment with unpaid completion from the same second', async () => {
    const { reserve, access, companyId } = await customer()
    const original = await reserve()
    await original.expire()
    const replacement = await reserve(9500)
    const { purchase_id } = await replacement.pay()
    await original.pay()
    const check = async () => {
      const { rows } = await getPool().query(`
        select c.status, c.payment_status, p.payment_status as linked
        from billing_checkout_sessions c left join one_time_purchases p
          on p.stripe_checkout_session_id=c.stripe_checkout_session_id
        where c.company_id=$1 order by linked nulls last`, [companyId])
      expect(rows).toEqual([
        { status: 'completed', payment_status: 'paid', linked: 'paid' },
        { status: 'completed', payment_status: 'paid', linked: null },
      ])
      expect(await access()).toEqual({ allowed: true, purchase_id })
    }
    await Promise.all([replacement.lateUnpaid(), original.lateUnpaid()])
    await check()
    await replacement.pay()
    await original.pay()
    await check()
  })

  it.each([
    { linked: true, full: true, createdLate: false },
    { linked: false, full: true, createdLate: false },
    { linked: true, full: false, createdLate: true },
    { linked: false, full: false, createdLate: true },
  ])('reverses an updated refund, linked=$linked, full=$full, createdLate=$createdLate', async ({ linked, full, createdLate }) => {
    const { reserve, access, companyId } = await customer()
    const original = await reserve()
    await original.expire()
    const replacement = await reserve(9500)
    const { purchase_id } = await replacement.pay()
    await original.pay()
    const target = linked ? replacement : original
    const ref = 're_' + randomUUID()
    const total = full ? target.gross : target.gross - 50000
    const event = 'evt_' + randomUUID()
    const create = () => target.refund(100000, 1, ref, 'succeeded', 'refund.created', event)
    if (!createdLate) await create()
    // The charge summary includes a second refund whose details are delayed.
    await target.refund(total, 2, null)
    expect((await access()).allowed).toBe(!linked || !full)
    await target.refund(100000, 3, ref, 'succeeded', 'refund.updated')
    if (createdLate) await create()
    await target.refund(100000, 2, ref, 'failed', 'refund.failed')
    expect((await target.balance()).refunded).toBe(total)
    await target.refund(100000, 4, ref, 'failed', 'refund.failed')
    expect((await target.balance()).refunded).toBe(total - 100000)
    await target.refund(total, 2, null)
    await target.refund(total - 100000, 2, 're_' + randomUUID())
    await create()
    await target.pay()
    expect(await target.balance()).toEqual({
      intent: target.intent, paid: target.gross, refunded: total - 100000, net: target.gross - total + 100000,
    })
    expect((await getPool().query(`
      select id, refunded_minor::int as refunded from one_time_purchases where company_id=$1`, [companyId])).rows)
      .toEqual([{ id: purchase_id, refunded: linked ? total - 100000 : 0 }])
    expect(await access()).toEqual({ allowed: true, purchase_id })
    if (!linked) {
      await replacement.refund(replacement.gross, 5, 're_' + randomUUID())
      await expect(reserve()).rejects.toMatchObject({ code: '23505', detail: 'STRIPE_UNRECONCILED_YEAR_END_PAYMENT' })
    }
  })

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

  it.each([true, false])('keeps both payments settled after out-of-order and concurrent refunds, original first=%s', async originalFirst => {
    const { reserve, access, companyId } = await customer()
    const original = await reserve()
    await original.expire()
    const replacement = await reserve(9500)
    const [linked, extra] = originalFirst ? [original, replacement] : [replacement, original]
    const { purchase_id } = await linked.pay()
    await extra.pay()
    expect(await access()).toEqual({ allowed: true, purchase_id })
    const extraRef = 're_' + randomUUID()
    const linkedRef = 're_' + randomUUID()
    const event = 'evt_' + randomUUID()
    const settle = () => linked.refund(linked.gross, 4, linkedRef, 'succeeded', 'refund.updated', event)
    // The total for the extra charge arrives before its individual refund.
    await extra.refund(extra.gross, 3, null)
    expect(await access()).toEqual({ allowed: true, purchase_id })
    await Promise.all([settle(), settle(), extra.refund(extra.gross, 2, extraRef)])
    await Promise.all([
      linked.refund(linked.gross, 1, linkedRef, 'pending', 'refund.created'),
      extra.refund(extra.gross, 1, extraRef, 'pending', 'refund.created'),
    ])
    await extra.pay()
    await linked.pay()
    await settle()
    expect((await access()).allowed).toBe(false)
    for (const payment of [linked, extra]) {
      expect(await payment.balance()).toEqual({
        intent: payment.intent, paid: payment.gross, refunded: payment.gross, net: 0,
      })
    }
    const { rows } = await getPool().query(`
      select purchase_id,checkout_id,status,amount_minor::int as amount
      from stripe_one_time_refunds where company_id=$1 order by purchase_id nulls last`, [companyId])
    expect(rows).toEqual([
      { purchase_id, checkout_id: null, status: 'succeeded', amount: linked.gross },
      { purchase_id: null, checkout_id: extra.id, status: 'succeeded', amount: extra.gross },
    ])
    expect((await getPool().query(`
      select id,status from one_time_purchases where company_id=$1`, [companyId])).rows)
      .toEqual([{ id: purchase_id, status: 'refunded' }])
    const repurchase = await reserve(19500)
    expect((await access()).allowed).toBe(false)
    const current = await repurchase.pay()
    expect(current.purchase_id).not.toBe(purchase_id)
    expect(await access()).toEqual({ allowed: true, purchase_id: current.purchase_id })
    // Late totals for both original charges must not attach to the new purchase.
    await Promise.all([linked.refund(linked.gross, 5, null), extra.refund(extra.gross, 5, null)])
    await linked.pay()
    await extra.pay()
    expect(await repurchase.balance()).toEqual({
      intent: repurchase.intent, paid: 287500, refunded: 0, net: 287500,
    })
    expect(await access()).toEqual({ allowed: true, purchase_id: current.purchase_id })
    await expect(reserve()).rejects.toMatchObject({ code: '23505' })
  })

  it('retains the review hold when an earlier refund update follows a failed refund and a refunded repurchase', async () => {
    const { reserve, access } = await customer()
    const original = await reserve()
    const first = await original.pay()
    const ref = 're_' + randomUUID()
    await original.refund(original.gross, 1, ref)
    const replacement = await reserve(9500)
    const second = await replacement.pay()
    expect(await original.refund(original.gross, 3, ref, 'failed', 'refund.failed'))
      .toMatchObject({ purchase_id: first.purchase_id, revocation_reason: 'stripe_repurchase_review' })
    expect(await access()).toEqual({ allowed: true, purchase_id: second.purchase_id })
    await replacement.refund(replacement.gross, 4, 're_' + randomUUID())
    expect((await access()).allowed).toBe(false)
    await expect(reserve()).rejects.toMatchObject({ code: '23505' })
    // A different delivery for the first refund predates its definitive failure.
    const late = await original.refund(original.gross, 2, ref)
    expect(late).toMatchObject({
      stale_event: true, status: 'cancelled', revocation_reason: 'stripe_repurchase_review', refunded_minor: 0,
    })
    expect((await original.balance()).net).toBe(original.gross)
    expect((await replacement.balance()).net).toBe(0)
    expect((await access()).allowed).toBe(false)
    await expect(reserve()).rejects.toMatchObject({ code: '23505' })
    await original.refund(original.gross, 5, 're_' + randomUUID())
    expect((await reserve()).id).toBeTruthy()
  })
})
