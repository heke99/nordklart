/**
 * Stripe webhook: signature enforcement + event-id idempotency. A duplicate
 * delivery of a processed event must be acknowledged without re-running any
 * finalization RPC (no duplicate purchases/subscription writes).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  parseJsonResponse,
  supabaseServerMock,
} from '@/tests/helpers'

const verifySignatureMock = vi.fn()
const retrieveSubscriptionMock = vi.fn()
const cancelSubscriptionMock = vi.fn()
vi.mock('@/lib/billing/stripe', async () => {
  const actual = await vi.importActual<typeof import('@/lib/billing/stripe')>('@/lib/billing/stripe')
  return {
    verifyStripeWebhookSignature: (...args: unknown[]) => verifySignatureMock(...args),
    retrieveStripeSubscription: (...args: unknown[]) => retrieveSubscriptionMock(...args),
    cancelStripeSubscription: (...args: unknown[]) => cancelSubscriptionMock(...args),
    retrieveStripeChargeInvoice: vi.fn().mockResolvedValue('in_1'),
    isStripeLiveMode: actual.isStripeLiveMode,
    stripeSubscriptionPeriod: actual.stripeSubscriptionPeriod,
  }
})

let existingEventRow: Record<string, unknown> | null = null
let recordedSubscription: string | null = 'sub_1'
let claimSucceeds = true
let liveBaseSubscriptions: Array<{ external_subscription_id: string }> = []
let rpcResult: unknown = null
const rpcCalls: Array<{ fn: string; args: Record<string, unknown> }> = []
const eventWrites: Array<Record<string, unknown>> = []

const mockService = {
  from: (table: string) => {
    const chain: Record<string, unknown> = {}
    chain.select = () => chain
    chain.eq = () => chain
    chain.in = async () => ({ data: table === 'company_subscriptions' ? liveBaseSubscriptions : [], error: null })
    chain.maybeSingle = async () => ({ data: table === 'stripe_webhook_events' ? existingEventRow
      : table === 'billing_checkout_sessions' ? {superseded_stripe_ids:liveBaseSubscriptions.map(row=>row.external_subscription_id)}
      : table === 'stripe_invoice_records' && recordedSubscription ? { stripe_subscription_id: recordedSubscription } : null, error: null })
    chain.insert = (row: Record<string, unknown>) => {
      eventWrites.push({ table, kind: 'insert', ...row })
      return Promise.resolve({ data: null, error: null })
    }
    chain.update = (row: Record<string, unknown>) => {
      eventWrites.push({ table, kind: 'update', ...row })
      const updateChain: Record<string, unknown> = {}
      updateChain.eq = () => updateChain
      updateChain.or = () => updateChain
      updateChain.select = () => updateChain
      updateChain.maybeSingle = async () => ({ data: claimSucceeds ? { id: 'row-1' } : null, error: null })
      updateChain.then = (resolve: (v: unknown) => void) => resolve({ data: null, error: null })
      return updateChain
    }
    return chain
  },
  rpc: (fn: string, args: Record<string, unknown>) => {
    rpcCalls.push({ fn, args })
    return { throwOnError: async () => ({ data: rpcResult, error: null }) }
  },
}

vi.mock('@/lib/supabase/server', () => supabaseServerMock({ serviceClient: () => mockService }))

import { POST } from '../route'

function webhookRequest(event: Record<string, unknown>) {
  return new Request('http://localhost:3000/api/stripe/webhook', {
    method: 'POST',
    headers: { 'stripe-signature': 't=1,v1=abc', 'content-type': 'application/json' },
    body: JSON.stringify(event),
  })
}

const completedEvent = {
  id: 'evt_1',
  type: 'checkout.session.completed',
  data: { object: { id: 'cs_1', customer: 'cus_1', payment_status: 'paid', metadata: { nordklart_company_id: '33333333-3333-4333-8333-333333333333' } } },
}

describe('POST /api/stripe/webhook', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    existingEventRow = null
    recordedSubscription = 'sub_1'
    claimSucceeds = true
    liveBaseSubscriptions = []
    rpcResult = null
    retrieveSubscriptionMock.mockRejectedValue(new Error('offline'))
    cancelSubscriptionMock.mockResolvedValue({})
    rpcCalls.length = 0
    eventWrites.length = 0
    verifySignatureMock.mockReturnValue(true)
  })

  it('rejects requests with an invalid signature', async () => {
    verifySignatureMock.mockReturnValue(false)
    const response = await POST(webhookRequest(completedEvent))
    expect(response.status).toBe(400)
    expect(rpcCalls).toHaveLength(0)
  })

  it.each([
    ['checkout.session.expired', 'stripe_mark_checkout_expired'],
    ['checkout.session.completed', 'stripe_finalize_checkout_v2'],
    ['checkout.session.async_payment_failed', 'stripe_apply_one_time_purchase_event'],
    ['checkout.session.async_payment_succeeded', 'stripe_finalize_checkout_v2'],
  ])('KÖP-6 recovers a missing checkout reference before %s', async (type, action) => {
    const object = completedEvent.data.object
    const response = await POST(webhookRequest({
      id: 'evt_recover', type,
      data: { object: { ...object, metadata: { ...object.metadata, nordklart_checkout_id: 'checkout' } } },
    }))
    expect(response.status).toBe(200)
    expect(rpcCalls[0]).toEqual({
      fn: 'stripe_recover_checkout_reference', args: { p_stripe_event_id: 'evt_recover' },
    })
    expect(rpcCalls[1].fn).toBe(action)
  })

  it('finalizes a completed checkout exactly once', async () => {
    const response = await POST(webhookRequest(completedEvent))
    const { status, body } = await parseJsonResponse<{ received: boolean }>(response)

    expect(status).toBe(200)
    expect(body.received).toBe(true)
    // A completed checkout runs finalization and then the one-time purchase
    // lifecycle, each exactly once and in that order.
    expect(rpcCalls.map((call) => call.fn)).toEqual([
      'stripe_finalize_checkout_v2',
      'stripe_apply_one_time_purchase_event',
    ])
    expect(rpcCalls[0].args).toMatchObject({
      p_stripe_event_id: 'evt_1',
      p_stripe_checkout_session_id: 'cs_1',
      p_payment_status: 'paid',
    })
    expect(rpcCalls[1].args).toMatchObject({
      p_stripe_event_id: 'evt_1',
      p_event_type: 'checkout.session.completed',
      p_checkout_session_id: 'cs_1',
      p_payment_status: 'paid',
    })
  })

  it.each([
    ['checkout.session.completed', 'CHECKOUT_AMOUNT_MISMATCH'],
    ['checkout.session.async_payment_succeeded', 'CHECKOUT_AMOUNT_MISMATCH'],
    ['charge.refunded', 'PURCHASE_AMOUNT_MISMATCH'],
  ])('keeps %s pending reconciliation on a rejected amount', async (type, message) => {
    const rejected = vi.spyOn(mockService, 'rpc').mockReturnValueOnce({
      throwOnError: async () => { throw new Error(message) },
    })
    try {
      const event = { ...completedEvent, type }
      const response = await POST(webhookRequest(event))
      expect(response.status).toBe(500)
      expect(eventWrites.at(-1)).toMatchObject({ status: 'failed', processing_error: message })
      expect(rejected).toHaveBeenCalledTimes(1)
      expect(cancelSubscriptionMock).not.toHaveBeenCalled()
    } finally {
      rejected.mockRestore()
    }
  })

  it('acknowledges a duplicate processed event WITHOUT re-running finalization', async () => {
    existingEventRow = { id: 'row-1', status: 'processed', attempt_count: 1 }

    const response = await POST(webhookRequest(completedEvent))
    const { status, body } = await parseJsonResponse<{ duplicate?: boolean }>(response)

    expect(status).toBe(200)
    expect(body.duplicate).toBe(true)
    expect(rpcCalls).toHaveLength(0)
    expect(eventWrites).toHaveLength(0)
  })

  it('retries a previously failed event (attempt count bumped, RPC re-run)', async () => {
    existingEventRow = { id: 'row-1', status: 'failed', attempt_count: 1 }

    const response = await POST(webhookRequest(completedEvent))
    const { status } = await parseJsonResponse(response)

    expect(status).toBe(200)
    expect(rpcCalls.map((call) => call.fn)).toEqual([
      'stripe_finalize_checkout_v2',
      'stripe_apply_one_time_purchase_event',
    ])
    const retryWrite = eventWrites.find((w) => w.kind === 'update' && w.attempt_count === 2)
    expect(retryWrite).toBeTruthy()
  })

  it('marks unknown event types as ignored without side effects', async () => {
    const response = await POST(webhookRequest({ id: 'evt_2', type: 'charge.updated', data: { object: { id: 'ch_1' } } }))
    const { status } = await parseJsonResponse(response)

    expect(status).toBe(200)
    expect(rpcCalls).toHaveLength(0)
    const finalWrite = eventWrites.find((w) => w.kind === 'update' && w.status === 'ignored')
    expect(finalWrite).toBeTruthy()
  })

  it('routes subscription events through stripe_sync_subscription_v3 with the event time', async () => {
    rpcResult = { applied: true }
    const response = await POST(webhookRequest({
      id: 'evt_3',
      type: 'customer.subscription.updated',
      created: 1790000000,
      data: { object: { id: 'sub_1', customer: 'cus_1', status: 'incomplete' } },
    }))
    const { status } = await parseJsonResponse(response)

    expect(status).toBe(200)
    expect(rpcCalls[0].fn).toBe('stripe_sync_subscription_v3')
    expect(rpcCalls[0].args).toMatchObject({
      p_stripe_status: 'incomplete',
      p_event_created_at: new Date(1790000000 * 1000).toISOString(),
    })
  })

  it('syncs the subscription as Stripe has it now, with the post-basil period shape', async () => {
    rpcResult = { applied: true }
    retrieveSubscriptionMock.mockResolvedValue({
      id: 'sub_1', customer: 'cus_1', status: 'active', cancel_at_period_end: false,
      items: { data: [{ id: 'si_1', price: { id: 'price_1' }, current_period_start: 1790000000, current_period_end: 1792592000 }] },
    })
    await POST(webhookRequest({
      id: 'evt_4', type: 'customer.subscription.updated', created: 1790000000,
      data: { object: { id: 'sub_1', customer: 'cus_1', status: 'past_due' } },
    }))
    expect(rpcCalls[0].args).toMatchObject({
      p_stripe_status: 'active',
      p_stripe_price_id: 'price_1',
      p_current_period_end: new Date(1792592000 * 1000).toISOString(),
    })
  })

  it('fails (so Stripe retries) when a Nordklart subscription is not recorded yet', async () => {
    rpcResult = { applied: false, reason: 'subscription_not_found' }
    const response = await POST(webhookRequest({
      id: 'evt_5', type: 'customer.subscription.created',
      data: { object: { id: 'sub_9', status: 'active', metadata: { nordklart_company_id: '33333333-3333-4333-8333-333333333333' } } },
    }))
    expect(response.status).toBe(500)
  })

  it('ignores a subscription Nordklart never sold', async () => {
    rpcResult = { applied: false, reason: 'subscription_not_found' }
    const response = await POST(webhookRequest({
      id: 'evt_6', type: 'customer.subscription.created',
      data: { object: { id: 'sub_9', status: 'active' } },
    }))
    expect(response.status).toBe(200)
    expect(eventWrites.find((w) => w.kind === 'update' && w.status === 'ignored')).toBeTruthy()
  })

  it('answers 409 while another delivery of the same event is in flight', async () => {
    existingEventRow = { id: 'row-1', status: 'received', attempt_count: 1, updated_at: new Date().toISOString() }
    claimSucceeds = false
    const response = await POST(webhookRequest(completedEvent))
    expect(response.status).toBe(409)
    expect(rpcCalls).toHaveLength(0)
  })

  it('ignores events from the other Stripe mode', async () => {
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_live_x')
    const response = await POST(webhookRequest({ ...completedEvent, livemode: false }))
    vi.unstubAllEnvs()
    expect(response.status).toBe(200)
    expect(rpcCalls).toHaveLength(0)
  })

  it('cancels a superseded base subscription in Stripe after a new base checkout', async () => {
    liveBaseSubscriptions = [{ external_subscription_id: 'sub_old' }]
    await POST(webhookRequest({
      id: 'evt_7', type: 'checkout.session.completed',
      data: { object: {
        id: 'cs_2', customer: 'cus_1', payment_status: 'paid', subscription: 'sub_new',
        metadata: { nordklart_company_id: '33333333-3333-4333-8333-333333333333', nordklart_checkout_kind: 'subscription' },
      } },
    }))
    expect(cancelSubscriptionMock).toHaveBeenCalledWith(expect.objectContaining({ subscriptionId: 'sub_old' }))
    expect(cancelSubscriptionMock).not.toHaveBeenCalledWith(expect.objectContaining({ subscriptionId: 'sub_new' }))
  })
})


describe('payment corrections', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    verifySignatureMock.mockReturnValue(true)
    liveBaseSubscriptions = [{ external_subscription_id:'sub_old' }]
    existingEventRow = null
    recordedSubscription = 'sub_1'
    rpcResult = null
    rpcCalls.length = 0
    eventWrites.length = 0
  })
  const checkout = (payment_status:string) => webhookRequest({
    id:'evt_sub',type:'checkout.session.completed',data:{object:{
      id:'cs_2',payment_status,subscription:'sub_new',
      metadata:{nordklart_company_id:'33333333-3333-4333-8333-333333333333',nordklart_checkout_kind:'subscription'},
    }},
  })
  it.each(['checkout.session.completed','checkout.session.async_payment_succeeded'])(
    'keeps a second paid year-end checkout visible for reconciliation (%s)',async type=>{
      rpcResult={applied:false,reason:'purchase_not_found'}
      const response=await POST(webhookRequest({id:'evt_second',type,data:{object:{
        id:'cs_second',payment_status:'paid',customer:'cus_1',
        metadata:{nordklart_company_id:'33333333-3333-4333-8333-333333333333',nordklart_checkout_kind:'one_time'},
      }}}))
      expect(response.status).toBe(500)
      expect(eventWrites.at(-1)).toMatchObject({status:'failed',processing_error:'STRIPE_PAID_CHECKOUT_WITHOUT_PURCHASE'})
      expect(cancelSubscriptionMock).not.toHaveBeenCalled()
    })
  it('keeps unpaid one-time checkouts pending without requiring a purchase',async()=>{
    rpcResult={applied:false,reason:'purchase_not_found'}
    const response=await POST(webhookRequest({id:'evt_pending',type:'checkout.session.completed',data:{object:{
      id:'cs_pending',payment_status:'unpaid',customer:'cus_1',
      metadata:{nordklart_company_id:'33333333-3333-4333-8333-333333333333',nordklart_checkout_kind:'one_time'},
    }}}))
    expect(response.status).toBe(200)
  })
  it('KÖP-6 never reopens a failed checkout or counts unpaid totals when completion arrives late', async () => {
    rpcResult = { applied: false, reason: 'purchase_not_found' }
    const object = {
      id: 'cs_pending', customer: 'cus_1', payment_intent: 'pi_pending', mode: 'payment',
      payment_status: 'unpaid', amount_total: 311875, total_details: { amount_tax: 62375 }, currency: 'sek',
      metadata: { nordklart_checkout_id: 'checkout', nordklart_checkout_kind: 'one_time' },
    }
    for (const [type, created] of [
      ['checkout.session.async_payment_failed', 1800000060],
      ['checkout.session.completed', 1800000000],
    ] as const) {
      const response = await POST(webhookRequest({ id: 'evt_' + created, type, created, data: { object } }))
      expect(response.status).toBe(200)
    }
    // Finalization sets unpaid sessions to open before the lifecycle RPC can
    // recognize an older event. Only send the timestamped lifecycle updates.
    expect(rpcCalls.map(call => call.fn)).toEqual([
      'stripe_recover_checkout_reference', 'stripe_apply_one_time_purchase_event',
      'stripe_recover_checkout_reference', 'stripe_apply_one_time_purchase_event',
    ])
    for (const call of [rpcCalls[1], rpcCalls[3]]) {
      expect(call.args).toMatchObject({
        p_checkout_session_id: 'cs_pending', p_payment_intent_id: 'pi_pending',
        p_payment_status: 'unpaid', p_gross_paid_minor: null,
      })
    }
    expect(rpcCalls[3].args.p_event_created_at).toBe(new Date(1800000000000).toISOString())
  })

  it('Å1 records the gross order amount only when delayed checkout payment succeeds', async () => {
    const object = { id: 'cs_delayed', mode: 'payment', payment_intent: 'pi_delayed', currency: 'sek',
      amount_total: 311875, amount_subtotal: 249500, total_details: { amount_tax: 62375 } }
    for (const [type, payment_status] of [
      ['checkout.session.completed', 'unpaid'],
      ['checkout.session.async_payment_succeeded', 'paid'],
    ]) {
      const response = await POST(webhookRequest({ id: 'evt_' + payment_status, type, data: { object: { ...object, payment_status } } }))
      expect(response.status).toBe(200)
    }
    expect(rpcCalls.map(call => call.fn)).toEqual([
      'stripe_apply_one_time_purchase_event', 'stripe_finalize_checkout_v2', 'stripe_apply_one_time_purchase_event',
    ])
    expect(rpcCalls[0].args.p_gross_paid_minor).toBeNull()
    expect(rpcCalls[1].args).toMatchObject({
      p_amount_subtotal_minor: 249500, p_amount_tax_minor: 62375, p_amount_total_minor: 311875,
    })
    expect(rpcCalls[2].args).toMatchObject({ p_payment_intent_id: 'pi_delayed', p_gross_paid_minor: 311875 })
  })
  it('BET-3 leaves the active subscription alone until paid', async () => {
    expect((await POST(checkout('unpaid'))).status).toBe(200)
    expect(cancelSubscriptionMock).not.toHaveBeenCalled()
  })
  it('Å1 still finalizes a zero-due trial with no payment required', async () => {
    const response = await POST(webhookRequest({
      id: 'evt_trial', type: 'checkout.session.completed', data: { object: {
        id: 'cs_trial', subscription: 'sub_trial', mode: 'subscription', payment_status: 'no_payment_required',
        amount_subtotal: 0, amount_total: 0, total_details: { amount_tax: 0 },
        metadata: { nordklart_company_id: '33333333-3333-4333-8333-333333333333', nordklart_checkout_kind: 'subscription' },
      } },
    }))
    expect(response.status).toBe(200)
    expect(rpcCalls[0]).toMatchObject({ fn: 'stripe_finalize_checkout_v2', args: {
      p_stripe_subscription_id: 'sub_trial', p_payment_status: 'no_payment_required',
      p_amount_subtotal_minor: 0, p_amount_tax_minor: 0, p_amount_total_minor: 0,
    } })
    expect(rpcCalls[1].args.p_gross_paid_minor).toBe(0)
  })
  it('BET-4 keeps a failed cancellation retryable', async () => {
    cancelSubscriptionMock.mockRejectedValueOnce(new Error('timeout')).mockResolvedValue({})
    expect((await POST(checkout('paid'))).status).toBe(500)
    expect(eventWrites.at(-1)?.status).toBe('failed')
    existingEventRow={id:'row',status:'failed',attempt_count:1}
    expect((await POST(checkout('paid'))).status).toBe(200)
    expect(cancelSubscriptionMock).toHaveBeenCalledTimes(2)
    expect(cancelSubscriptionMock.mock.calls[0]).toEqual(cancelSubscriptionMock.mock.calls[1])
  })
  it.each([12500, 10000])('Å1 records net after discounts for checkout subtotal %i', async subtotal => {
    await POST(webhookRequest({ id: 'evt_net', type: 'checkout.session.completed', data: { object: {
      id: 'cs_net', amount_subtotal: subtotal, amount_total: 11250, total_details: { amount_tax: 2250 },
      payment_status: 'paid',
    } } }))
    expect(rpcCalls[0].args).toMatchObject({
      p_amount_subtotal_minor: 9000, p_amount_tax_minor: 2250, p_amount_total_minor: 11250,
    })
  })
  it('BET-5 records invoice value before customer credit', async () => {
    await POST(webhookRequest({id:'evt_in',type:'invoice.paid',data:{object:{
      id:'in_1',subtotal:10000,total:12500,total_taxes:[{amount:2500}],amount_due:7500,
    }}}))
    expect(rpcCalls[0].args).toMatchObject({p_amount_subtotal_minor:10000,p_amount_total_minor:12500,p_amount_tax_minor:2500})
  })
  it('BET-7 uses the charge ID, never the dispute ID or disputed amount', async () => {
    await POST(webhookRequest({id:'evt_dp',type:'charge.dispute.created',data:{object:{id:'dp_1',charge:'ch_1',amount:2500}}}))
    expect(rpcCalls[0].args).toMatchObject({p_charge_id:'ch_1',p_gross_paid_minor:null})
  })
  it.each(['refund.created', 'refund.updated', 'charge.refund.updated'])(
    'BET-8 distinguishes a known subscription invoice from a missing purchase for %s', async (type) => {
      rpcResult = { applied: false, reason: 'purchase_not_found' }
      const response = await POST(webhookRequest({
        id: 'evt_re', type, data: { object: { id: 're_1', charge: 'ch_1', amount: 2500 } },
      }))
      expect(response.status).toBe(200)
      expect(rpcCalls[0].fn).toBe('stripe_apply_one_time_purchase_event')
      expect(eventWrites.at(-1)?.status).toBe('ignored')
    },
  )

  it.each(['refund.created', 'refund.updated', 'charge.refund.updated'])(
    'retries an individual %s before the purchase is available and skips the processed duplicate', async (type) => {
      const refund = {
        id: 'evt_re', type, data: { object: {
          id: 're_1', charge: 'ch_1', payment_intent: 'pi_1', amount: 123750, status: 'succeeded',
        } },
      }
      recordedSubscription = null
      rpcResult = { applied: false, reason: 'purchase_not_found' }
      expect((await POST(webhookRequest(refund))).status).toBe(500)
      expect(eventWrites.at(-1)).toMatchObject({ status: 'failed', processing_error: 'STRIPE_PURCHASE_NOT_READY' })
      expect(rpcCalls[0].args).toMatchObject({
        p_event_type: type, p_charge_id: 'ch_1', p_payment_intent_id: 'pi_1', p_refund_id: 're_1',
        p_gross_paid_minor: null, p_refunded_minor: 123750,
      })
      existingEventRow = { id: 'row-1', status: 'failed', attempt_count: 1 }
      rpcResult = { applied: true }
      expect((await POST(webhookRequest(refund))).status).toBe(200)
      expect(eventWrites.at(-1)?.status).toBe('processed')
      existingEventRow = { id: 'row-1', status: 'processed', attempt_count: 2 }
      expect((await POST(webhookRequest(refund))).status).toBe(200)
      expect(rpcCalls).toHaveLength(2)
    },
  )

  it.each(['legacy', 'parent'])('retries an early subscription invoice with %s details', async (format) => {
    const metadata = { nordklart_company_id: '33333333-3333-4333-8333-333333333333' }
    const details = format === 'legacy'
      ? { subscription: 'sub_1', subscription_details: { metadata } }
      : { parent: { subscription_details: { subscription: 'sub_1', metadata } } }
    const invoice = { id: 'evt_in', type: 'invoice.paid', data: { object: {
      id: 'in_1', customer: 'cus_1', status: 'paid', total: 12500, ...details,
    } } }
    recordedSubscription = null
    expect((await POST(webhookRequest(invoice))).status).toBe(500)
    expect(eventWrites.at(-1)).toMatchObject({
      status: 'failed', processing_error: 'STRIPE_SUBSCRIPTION_INVOICE_NOT_READY',
    })
    existingEventRow = { id: 'row-1', status: 'failed', attempt_count: 1 }
    recordedSubscription = 'sub_1'
    expect((await POST(webhookRequest(invoice))).status).toBe(200)
    expect(eventWrites.at(-1)?.status).toBe('processed')
    existingEventRow = { id: 'row-1', status: 'processed', attempt_count: 2 }
    expect((await POST(webhookRequest(invoice))).status).toBe(200)
    expect(rpcCalls).toHaveLength(2)
    expect(rpcCalls[1].args).toMatchObject({ p_stripe_subscription_id: 'sub_1', p_amount_total_minor: 12500 })
  })
})
