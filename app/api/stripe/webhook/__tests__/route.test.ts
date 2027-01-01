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
let baseReplacementReview = false
let checkoutCompleted = false
let liveBaseSubscriptions: Array<{ external_subscription_id: string }> = []
let rpcResult: unknown = null
const rpcCalls: Array<{ fn: string; args: Record<string, unknown> }> = []
const eventWrites: Array<Record<string, unknown>> = []

const updateFilters: Array<Record<string, unknown>> = []
const mockService = {
  from: (table: string) => {
    const chain: Record<string, unknown> = {}
    chain.select = () => chain
    chain.eq = () => chain
    chain.in = async () => ({ data: table === 'company_subscriptions' ? liveBaseSubscriptions : [], error: null })
    chain.maybeSingle = async () => ({ data: table === 'stripe_webhook_events' ? existingEventRow
      : table === 'billing_checkout_sessions' && checkoutCompleted ? {
        base_replacement_review: baseReplacementReview,
        superseded_stripe_ids: liveBaseSubscriptions.map(row => row.external_subscription_id),
      }
      : table === 'stripe_invoice_records' && recordedSubscription ? { stripe_subscription_id: recordedSubscription } : null, error: null })
    chain.insert = (row: Record<string, unknown>) => {
      eventWrites.push({ table, kind: 'insert', ...row })
      return Promise.resolve({ data: null, error: null })
    }
    chain.update = (row: Record<string, unknown>) => {
      eventWrites.push({ table, kind: 'update', ...row })
      const updateChain: Record<string, unknown> = {}
      const filters: Record<string, unknown> = {}
      updateFilters.push(filters)
      updateChain.eq = (key: string, value: unknown) => {
        filters[key] = value
        return updateChain
      }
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
    if (fn === 'stripe_finalize_checkout_v2') checkoutCompleted = true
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

const settledAmounts = { currency: 'sek', amount_total: 12500, total_details: { amount_tax: 2500 } }
const completedEvent = {
  id: 'evt_1',
  type: 'checkout.session.completed',
  data: { object: { id: 'cs_1', customer: 'cus_1', payment_status: 'paid', ...settledAmounts, metadata: { nordklart_company_id: '33333333-3333-4333-8333-333333333333' } } },
}

describe('POST /api/stripe/webhook', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    existingEventRow = null
    recordedSubscription = 'sub_1'
    baseReplacementReview = false
    checkoutCompleted = false
    claimSucceeds = true
    liveBaseSubscriptions = []
    rpcResult = null
    retrieveSubscriptionMock.mockRejectedValue(new Error('offline'))
    cancelSubscriptionMock.mockResolvedValue({ id: 'sub_old', status: 'canceled' })
    rpcCalls.length = 0
    updateFilters.length = 0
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

    // A previously processed legacy event can lack totals. A repeat
    // delivery must leave its existing agreement intact.
    const response = await POST(webhookRequest({
      ...completedEvent, data: { object: { id: 'cs_1', customer: 'cus_1', payment_status: 'paid' } },
    }))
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

  it.each(['offline', 'wrong id', 'missing status', 'other customer'])(
    'keeps a subscription event retryable when the current subscription is unavailable (%s)', async failure => {
      const delivery = { id: 'evt_late', type: 'customer.subscription.updated', created: 1790000000,
        data: { object: { id: 'sub_1', customer: 'cus_1', status: 'active', cancel_at_period_end: false } } }
      if (failure !== 'offline') retrieveSubscriptionMock.mockResolvedValueOnce({
        id: failure === 'wrong id' ? 'sub_other' : 'sub_1',
        customer: failure === 'other customer' ? 'cus_other' : 'cus_1',
        status: failure === 'missing status' ? undefined : 'active',
      })
      expect((await POST(webhookRequest(delivery))).status).toBe(500)
      expect(rpcCalls).toHaveLength(0)
      expect(eventWrites.at(-1)?.status).toBe('failed')
      existingEventRow = { id: 'row-1', status: 'failed', attempt_count: 1 }
      retrieveSubscriptionMock.mockResolvedValueOnce({
        id: 'sub_1', customer: 'cus_1', status: 'past_due', cancel_at_period_end: true,
      })
      expect((await POST(webhookRequest(delivery))).status).toBe(200)
      expect(rpcCalls[0].args).toMatchObject({ p_stripe_status: 'past_due', p_cancel_at_period_end: true })
      existingEventRow = { id: 'row-1', status: 'processed', attempt_count: 2 }
      expect((await POST(webhookRequest(delivery))).status).toBe(200)
      expect(rpcCalls).toHaveLength(1)
      expect(retrieveSubscriptionMock).toHaveBeenCalledTimes(2)
    },
  )

  it('accepts a terminal deletion without a subscription read', async () => {
    const event = { id: 'evt_deleted', type: 'customer.subscription.deleted', created: 1790000000,
      data: { object: { id: 'sub_1', customer: 'cus_1', status: 'canceled' } } }
    expect((await POST(webhookRequest(event))).status).toBe(200)
    expect(retrieveSubscriptionMock).not.toHaveBeenCalled()
    expect(rpcCalls[0].args.p_stripe_status).toBe('canceled')
  })

  it('routes subscription events through stripe_sync_subscription_v3 with the event time', async () => {
    rpcResult = { applied: true }
    retrieveSubscriptionMock.mockResolvedValueOnce({ id: 'sub_1', customer: 'cus_1', status: 'incomplete' })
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
    retrieveSubscriptionMock.mockResolvedValueOnce({ id: 'sub_9', status: 'active' })
    const response = await POST(webhookRequest({
      id: 'evt_5', type: 'customer.subscription.created',
      data: { object: { id: 'sub_9', status: 'active', metadata: { nordklart_company_id: '33333333-3333-4333-8333-333333333333' } } },
    }))
    expect(response.status).toBe(500)
  })

  it('ignores a subscription Nordklart never sold', async () => {
    rpcResult = { applied: false, reason: 'subscription_not_found' }
    retrieveSubscriptionMock.mockResolvedValueOnce({ id: 'sub_9', status: 'active' })
    const response = await POST(webhookRequest({
      id: 'evt_6', type: 'customer.subscription.created',
      data: { object: { id: 'sub_9', status: 'active' } },
    }))
    expect(response.status).toBe(200)
    expect(eventWrites.find((w) => w.kind === 'update' && w.status === 'ignored')).toBeTruthy()
  })

  it('does not acknowledge an event if a newer attempt took over before completion', async () => {
    claimSucceeds = false
    const response = await POST(webhookRequest(completedEvent))
    expect(response.status).toBe(409)
    expect(updateFilters.at(-1)).toMatchObject({ stripe_event_id: 'evt_1', status: 'received', attempt_count: 1 })
  })

  it('only marks the failing attempt and cannot overwrite a newer successful retry', async () => {
    existingEventRow = { id: 'row-1', status: 'failed', attempt_count: 2 }
    const response = await POST(webhookRequest({
      ...completedEvent, data: { object: { ...completedEvent.data.object, amount_total: null } },
    }))
    expect(response.status).toBe(500)
    expect(updateFilters[0]).toMatchObject({ id: 'row-1', attempt_count: 2 })
    expect(updateFilters.at(-1)).toMatchObject({ stripe_event_id: 'evt_1', status: 'received', attempt_count: 3 })
    expect(eventWrites.at(-1)?.status).toBe('failed')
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
    retrieveSubscriptionMock.mockResolvedValueOnce({ id: 'sub_new', customer: 'cus_1', status: 'active' })
    await POST(webhookRequest({
      id: 'evt_7', type: 'checkout.session.completed',
      data: { object: {
        id: 'cs_2', customer: 'cus_1', payment_status: 'paid', subscription: 'sub_new', ...settledAmounts,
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
    retrieveSubscriptionMock.mockReset().mockImplementation(async (id: string) => {
      if (id === 'sub_old') throw new Error('offline')
      return { id, customer: 'cus_1', status: id === 'sub_trial' ? 'trialing' : 'active' }
    })
    cancelSubscriptionMock.mockResolvedValue({ id: 'sub_old', status: 'canceled' })
    liveBaseSubscriptions = [{ external_subscription_id:'sub_old' }]
    existingEventRow = null
    recordedSubscription = 'sub_1'
    baseReplacementReview = false
    checkoutCompleted = false
    rpcResult = null
    rpcCalls.length = 0
    updateFilters.length = 0
    eventWrites.length = 0
  })
  const checkout = (payment_status:string) => webhookRequest({
    id:'evt_sub',type:'checkout.session.completed',data:{object:{
      id:'cs_2',customer:'cus_1',payment_status,subscription:'sub_new', ...settledAmounts,
      metadata:{nordklart_company_id:'33333333-3333-4333-8333-333333333333',nordklart_checkout_kind:'subscription'},
    }},
  })
  const companyId = '33333333-3333-4333-8333-333333333333'
  const checkoutId = '44444444-4444-4444-8444-444444444444'
  const metadata = {
    nordklart_company_id: companyId, nordklart_checkout_id: checkoutId,
    nordklart_plan_version_id: '55555555-5555-4555-8555-555555555555', nordklart_checkout_kind: 'subscription',
  }
  const session = {
    object: 'checkout.session', id: 'cs_test_quote', customer: 'cus_1', client_reference_id: checkoutId, currency: 'sek',
    mode: 'subscription', status: 'complete', payment_status: 'paid', subscription: 'sub_new', invoice: 'in_trial',
    payment_intent: null, automatic_tax: { enabled: true, status: 'complete' }, metadata,
    amount_subtotal: 79900, amount_total: 89888,
    total_details: { amount_discount: 7990, amount_tax: 17978, amount_shipping: 0 },
  }

  it.each([
    ['checkout.session.completed', { id: 'sub_new', customer: 'cus_1', status: 'canceled' }],
    ['checkout.session.async_payment_succeeded', { id: 'sub_new', customer: 'cus_1', status: 'canceled' }],
    ['checkout.session.completed', { id: 'sub_new', customer: 'cus_1', status: 'incomplete_expired' }],
    ['checkout.session.completed', { id: 'sub_new', customer: 'cus_1', status: 'unpaid' }],
    ['checkout.session.completed', { id: 'sub_new', customer: 'cus_other', status: 'active' }],
    ['checkout.session.completed', { id: 'sub_other', customer: 'cus_1', status: 'active' }],
    ['checkout.session.completed', null],
  ] as const)('Å1 / BET-3 holds a delayed %s before replacing the existing base when Stripe returns %o', async (type, current) => {
    if (current) retrieveSubscriptionMock.mockResolvedValueOnce(current)
    else retrieveSubscriptionMock.mockRejectedValueOnce(new Error('offline'))
    const deliver = () => POST(webhookRequest({ id: 'evt_delayed_base', type, data: { object: session } }))
    expect((await deliver()).status).toBe(500)
    expect(eventWrites.at(-1)).toMatchObject({ status: 'failed', processing_error: 'STRIPE_REPLACEMENT_NOT_CONFIRMED' })
    expect(rpcCalls.map(call => call.fn)).toEqual(['stripe_recover_checkout_reference'])
    expect(cancelSubscriptionMock).not.toHaveBeenCalled()
    if (!current) {
      existingEventRow = { id: 'row-1', status: 'failed', attempt_count: 1 }
      expect((await deliver()).status).toBe(200)
      expect(cancelSubscriptionMock).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ subscriptionId: 'sub_old' }))
    }
  })

  it('Å1 / BET-4 finishes a committed replacement even after the next base has superseded it', async () => {
    const deliver = () => POST(webhookRequest({ id: 'evt_ab', type: 'checkout.session.completed', data: { object: session } }))
    cancelSubscriptionMock.mockRejectedValueOnce(new Error('offline'))
    expect((await deliver()).status).toBe(500)
    expect(checkoutCompleted).toBe(true)
    existingEventRow = { id: 'row-1', status: 'failed', attempt_count: 1 }
    // B has since been superseded by C. Only the saved A cancellation remains.
    retrieveSubscriptionMock.mockResolvedValue({ id: 'sub_new', customer: 'cus_1', status: 'canceled' })
    expect((await deliver()).status).toBe(200)
    expect(retrieveSubscriptionMock.mock.calls).toEqual([['sub_new'], ['sub_old']])
    expect(cancelSubscriptionMock.mock.calls.map(([args]) => args.subscriptionId)).toEqual(['sub_old', 'sub_old'])
    expect(eventWrites.at(-1)?.status).toBe('processed')
  })

  it.each(['checkout.session.completed', 'checkout.session.async_payment_succeeded'])(
    'Å1 stops before cancelling any base subscription while a late checkout is under review (%s)', async type => {
      baseReplacementReview = true
      const deliver = () => POST(webhookRequest({ id: 'evt_review', type, data: { object: session } }))
      expect((await deliver()).status).toBe(500)
      existingEventRow = { id: 'row-1', status: 'failed', attempt_count: 1 }
      expect((await deliver()).status).toBe(500)
      expect(rpcCalls.map(call => call.fn)).toEqual([
        'stripe_recover_checkout_reference', 'stripe_finalize_checkout_v2',
        'stripe_recover_checkout_reference', 'stripe_finalize_checkout_v2',
      ])
      expect(cancelSubscriptionMock).not.toHaveBeenCalled()
      expect(eventWrites.at(-1)).toMatchObject({ status: 'failed', processing_error: 'STRIPE_BASE_REPLACEMENT_REVIEW' })
    })

  it.each(['checkout.session.completed', 'checkout.session.async_payment_succeeded'])(
    'Å1 still finalizes a paid add-on reported after its link expired (%s)', async type => {
      const object = {
        ...session, expires_at: 1799999900,
        subscription: 'sub_addon', metadata: { ...metadata, nordklart_checkout_kind: 'addon',
          nordklart_parent_subscription_id: '77777777-7777-4777-8777-777777777777' },
      }
      const response = await POST(webhookRequest({
        id: 'evt_paid_addon', type, created: 1800000000, data: { object },
      }))
      expect(response.status).toBe(200)
      expect(rpcCalls.map(call => call.fn)).toEqual([
        'stripe_recover_checkout_reference', 'stripe_finalize_checkout_v2', 'stripe_apply_one_time_purchase_event',
      ])
      expect(rpcCalls[1].args).toMatchObject({
        p_stripe_checkout_session_id: session.id, p_payment_status: 'paid', p_stripe_subscription_id: 'sub_addon',
      })
      expect(cancelSubscriptionMock).not.toHaveBeenCalled()
      expect(eventWrites.at(-1)).toMatchObject({ status: 'processed' })
    })

  it.each(['failed', 'requires_location_inputs'])('Å1 holds a paid checkout when automatic tax reports %s', async status => {
    const response = await POST(webhookRequest({
      id: 'evt_failed_tax', type: 'checkout.session.completed', data: { object: {
        ...session, amount_total: 71910, total_details: { ...session.total_details, amount_tax: 0 },
        automatic_tax: { enabled: true, status },
      } },
    }))
    expect(response.status).toBe(500)
    expect(rpcCalls.map(call => call.fn)).toEqual(['stripe_recover_checkout_reference'])
    expect(eventWrites.at(-1)).toMatchObject({ status: 'failed', processing_error: 'STRIPE_CHECKOUT_TAX_UNRESOLVED' })
    expect(cancelSubscriptionMock).not.toHaveBeenCalled()
  })

  it.each([null, 'upcoming_in_trial'])('Å1 acknowledges an upcoming preview %s without creating a real invoice', async id => {
    const response = await POST(webhookRequest({
      id: 'evt_upcoming', type: 'invoice.upcoming', data: { object: {
        object: 'invoice', id, customer: 'cus_1', status: 'draft', subscription: 'sub_1',
        subscription_details: { metadata }, subtotal: 79900, total: 89888, currency: 'sek',
        total_discount_amounts: [{ amount: 7990, discount: 'di_1' }], total_tax_amounts: [{ amount: 17978 }],
      } },
    }))
    expect(response.status).toBe(200)
    expect(rpcCalls).toHaveLength(0)
    expect(eventWrites.at(-1)).toMatchObject({ status: 'ignored' })
  })

  it('still requires a persistent id for a paid invoice', async () => {
    const response = await POST(webhookRequest({
      id: 'evt_paid', type: 'invoice.paid', data: { object: { object: 'invoice', customer: 'cus_1', id: null } },
    }))
    expect(response.status).toBe(400)
    expect(rpcCalls).toHaveLength(0)
    expect(eventWrites).toHaveLength(0)
  })

  it.each([
    ['invoice.paid', 'sek', 'failed'],
    ['invoice.payment_succeeded', 'sek', 'requires_location_inputs'],
    ['invoice.updated', 'sek', 'failed'],
    ['invoice.paid', null, 'complete'],
    ['invoice.paid', '  ', 'complete'],
    ['invoice.updated', 'EUR1', 'complete'],
    ['invoice.payment_succeeded', 123, 'complete'],
  ] as const)('Å1 holds a paid renewal with unresolved evidence (%s, %s, %s)', async (type, currency, status) => {
    const response = await POST(webhookRequest({ id: 'evt_renewed', type, data: { object: {
      id: 'in_renewal', status: 'paid', customer: 'cus_1', subscription: 'sub_1', billing_reason: 'subscription_cycle',
      automatic_tax: { enabled: true, status }, currency, total: 79900, total_excluding_tax: 79900,
      total_taxes: [{ amount: 0 }], subscription_details: { metadata },
    } } }))
    expect(response.status).toBe(500)
    expect(rpcCalls).toHaveLength(0)
    expect(eventWrites.at(-1)).toMatchObject({ status: 'failed', processing_error: status === 'complete'
      ? 'STRIPE_INVOICE_CURRENCY_UNRESOLVED' : 'STRIPE_INVOICE_TAX_UNRESOLVED' })
  })

  it.each([
    ['invoice.paid', 'paid', 'complete'],
    ['invoice.created', 'draft', 'requires_location_inputs'],
  ])('Å1 accepts a renewal with an explicit currency and appropriate tax state (%s)', async (type, status, taxStatus) => {
    const response = await POST(webhookRequest({ id: 'evt_renewed', type, data: { object: {
      id: 'in_renewal', status, customer: 'cus_1', subscription: 'sub_1', billing_reason: 'subscription_cycle',
      automatic_tax: { enabled: true, status: taxStatus }, currency: 'eur', total: 79900, total_excluding_tax: 79900,
      total_taxes: [{ amount: 0 }], subscription_details: { metadata },
    } } }))
    expect(response.status).toBe(200)
    expect(rpcCalls[0].args).toMatchObject({ p_amount_total_minor: 79900, p_amount_tax_minor: 0, p_currency: 'eur' })
  })

  it.each([
    { fields: {}, net: null, tax: null },
    { fields: { total_taxes: [] }, net: null, tax: null },
    { fields: { total_taxes: [], total_excluding_tax: 57528 }, net: 57528, tax: 14382 },
    { fields: { total_taxes: [], total_tax_amounts: [{ amount: 14382 }] }, net: 57528, tax: 14382 },
    { fields: { total_tax_amounts: [], tax: 14382 }, net: 57528, tax: 14382 },
    { fields: { tax: 0 }, net: 71910, tax: 0 },
    { fields: { total_taxes: [{ amount: 0 }] }, net: 71910, tax: 0 },
  ])('Å1 distinguishes missing invoice tax from zero after discounts %#', async ({ fields, net, tax }) => {
    const response = await POST(webhookRequest({ id: 'evt_discount', type: 'invoice.paid', data: { object: {
      id: 'in_discount', currency: 'sek', subtotal: 79900, total: 71910, total_discount_amounts: [{ amount: 7990 }], ...fields,
    } } }))
    expect(response.status).toBe(200)
    expect(rpcCalls[0].args).toMatchObject({
      p_amount_subtotal_minor: net, p_amount_tax_minor: tax, p_amount_total_minor: 71910,
    })
  })

  it.each([
    { total_excluding_tax: 57528, tax: 0 },
    { total_taxes: [{ amount: 14382 }], total_tax_amounts: [{ amount: 0 }] },
    { total_taxes: [{ amount: null }] },
    { total: 71910.5 },
  ])('Å1 holds inconsistent invoice amounts for review %#', async fields => {
    const response = await POST(webhookRequest({ id: 'evt_bad', type: 'invoice.paid', data: { object: {
      id: 'in_bad', total: 71910, ...fields,
    } } }))
    expect(response.status).toBe(500)
    expect(rpcCalls).toHaveLength(0)
    expect(eventWrites.at(-1)).toMatchObject({ status: 'failed', processing_error: 'STRIPE_INVOICE_AMOUNTS_UNRESOLVED' })
  })

  it.each([
    { amount_subtotal: 79900, amount_total: 71910 },
    { amount_total: 71910, total_details: { amount_tax: null } },
    { amount_subtotal: 79900, total_details: { amount_tax: 14382 } },
  ])('Å1 holds partial checkout totals instead of substituting the list price %#', async fields => {
    const response = await POST(webhookRequest({ id: 'evt_missing_tax', type: 'checkout.session.completed', data: { object: {
      id: 'cs_discount', payment_status: 'paid', currency: 'sek', ...fields,
    } } }))
    expect(response.status).toBe(500)
    expect(rpcCalls).toHaveLength(0)
    expect(eventWrites.at(-1)).toMatchObject({ status: 'failed', processing_error: 'STRIPE_CHECKOUT_TAX_UNRESOLVED' })
  })

  it.each([
    ['checkout.session.completed', 'paid'],
    ['checkout.session.async_payment_succeeded', 'paid'],
    ['checkout.session.completed', 'no_payment_required'],
  ])('Å1 keeps a legacy %s without amounts retryable before changing any plan (%s)', async (type, payment_status) => {
    const response = await POST(webhookRequest({ id: 'evt_no_amounts', type, data: { object: {
      id: 'cs_legacy', payment_status, subscription: 'sub_new', currency: 'sek',
      metadata: { nordklart_company_id: companyId, nordklart_checkout_kind: 'subscription' },
    } } }))
    expect(response.status).toBe(500)
    expect(eventWrites.at(-1)).toMatchObject({ status: 'failed', processing_error: 'STRIPE_CHECKOUT_TAX_UNRESOLVED' })
    expect(rpcCalls).toHaveLength(0)
    expect(cancelSubscriptionMock).not.toHaveBeenCalled()
  })

  it.each([
    { amount_total: null, total_details: { amount_tax: null } },
    { amount_total: -1 }, { amount_total: 100.5 }, { amount_total: Number.MAX_SAFE_INTEGER + 1 },
    { amount_total: '12500' }, { total_details: { amount_tax: -1 } }, { total_details: { amount_tax: 0.5 } },
    { total_details: { amount_tax: Number.MAX_SAFE_INTEGER + 1 } },
    { total_details: { amount_tax: 12501 } }, { total_details: { amount_tax: '2500' } },
    { payment_status: 'no_payment_required' }, { currency: null }, { currency: 'se' }, { currency: 'sekr' },
    { currency: '12s' }, { currency: ['sek'] },
  ])('Å1 requires a coherent settlement and a three-letter currency before activating a purchase %#', async fields => {
    const object = { id: 'cs_legacy', mode: 'payment', payment_status: 'paid', ...settledAmounts, ...fields }
    const response = await POST(webhookRequest({ id: 'evt_invalid', type: 'checkout.session.completed', data: { object } }))
    expect(response.status).toBe(500)
    expect(eventWrites.at(-1)).toMatchObject({ status: 'failed', processing_error: 'STRIPE_CHECKOUT_TAX_UNRESOLVED' })
    expect(rpcCalls).toHaveLength(0)
  })

  it.each([
    ['paid', 89888, 17978], ['paid', 0, 0], ['no_payment_required', 0, 0],
  ] as const)('Å1 keeps a complete legacy %s checkout for %i without a pre-discount subtotal', async (payment_status, total, tax) => {
    const response = await POST(webhookRequest({ id: 'evt_legacy', type: 'checkout.session.completed', data: { object: {
      id: 'cs_legacy', mode: 'payment', payment_status, currency: 'SEK', amount_total: total, total_details: { amount_tax: tax },
    } } }))
    expect(response.status).toBe(200)
    expect(rpcCalls[0]).toMatchObject({ fn: 'stripe_finalize_checkout_v2', args: {
      p_amount_subtotal_minor: total - tax, p_amount_tax_minor: tax, p_amount_total_minor: total, p_currency: 'SEK',
    } })
    expect(rpcCalls[1].args.p_gross_paid_minor).toBe(total)
  })

  it.each([
    { tax: 17978 }, { total_excluding_tax: 71910 },
    { total_tax_amounts: [{ amount: 17978 }] }, { total_taxes: [{ amount: 17500 }, { amount: 478 }] },
  ])('Å1 reconciles an invoice after discount with the tax fields in snapshot %#', async taxes => {
    const response = await POST(webhookRequest({
      id: 'evt_paid_invoice', type: 'invoice.paid', data: { object: {
        object: 'invoice', id: 'in_1', customer: 'cus_1', status: 'paid', subscription: 'sub_1',
        subscription_details: { metadata }, currency: 'sek', subtotal: 79900, total: 89888,
        amount_due: 69888, amount_paid: 69888, total_discount_amounts: [{ discount: 'di_1', amount: 7990 }],
        ...taxes,
      } },
    }))
    expect(response.status).toBe(200)
    expect(rpcCalls[0]).toMatchObject({ fn: 'stripe_record_invoice_event_v2', args: {
      p_stripe_subscription_id: 'sub_1', p_amount_subtotal_minor: 71910, p_amount_tax_minor: 17978,
      p_amount_total_minor: 89888, p_currency: 'sek',
    } })
  })

  it.each([
    { title: 'trial', mode: 'subscription', subtotal: 0, discount: 0, tax: 0, net: 0, total: 0 },
    { title: 'subscriber discount', mode: 'subscription', subtotal: 79900, discount: 7990, tax: 17978, net: 71910, total: 89888 },
    { title: 'full discount', mode: 'payment', subtotal: 249500, discount: 249500, tax: 0, net: 0, total: 0 },
    { title: 'reported zero tax', mode: 'payment', subtotal: 249500, discount: 9500, tax: 0, net: 240000, total: 240000 },
    { title: 'delayed payment', mode: 'payment', subtotal: 249500, discount: 9500, tax: 28800, net: 240000, total: 268800 },
    { title: 'inclusive', mode: 'payment', subtotal: 311875, discount: 11875, tax: 60000, net: 240000, total: 300000 },
  ])('Å1 / KÖP-6 preserves the original checkout fields for migration 572 and sends the settled net for $title',
    async ({ title, mode, subtotal, discount, tax, net, total }) => {
      liveBaseSubscriptions = []
      const subscription = mode === 'subscription'
      const type = title === 'delayed payment' ? 'checkout.session.async_payment_succeeded' : 'checkout.session.completed'
      const object = {
        ...session, mode, amount_subtotal: subtotal, amount_total: total,
        payment_status: total ? 'paid' : 'no_payment_required',
        payment_intent: !subscription && total ? 'pi_paid' : null,
        subscription: subscription ? 'sub_new' : null, invoice: subscription ? 'in_trial' : null,
        metadata: subscription ? metadata : {
          ...metadata, nordklart_checkout_kind: 'one_time', nordklart_fiscal_period_id: '66666666-6666-4666-8666-666666666666',
        },
        total_details: { amount_discount: discount, amount_tax: tax, amount_shipping: 0 },
      }
      const event = { id: 'evt_checkout', object: 'event', created: 1800000000, type, data: { object } }
      const response = await POST(webhookRequest(event))
      expect(response.status).toBe(200)
      expect(eventWrites[0]).toMatchObject({ company_id: companyId, stripe_event_id: event.id, event_type: type, payload: event })
      expect(rpcCalls.map(call => call.fn)).toEqual([
        'stripe_recover_checkout_reference', 'stripe_finalize_checkout_v2', 'stripe_apply_one_time_purchase_event',
      ])
      expect(rpcCalls[1].args).toMatchObject({
        p_stripe_event_id: event.id, p_stripe_checkout_session_id: session.id, p_stripe_customer_id: session.customer,
        p_payment_status: object.payment_status, p_stripe_subscription_id: object.subscription, p_stripe_invoice_id: object.invoice,
        p_amount_subtotal_minor: net, p_amount_tax_minor: tax, p_amount_total_minor: total, p_currency: 'sek',
      })
      expect(rpcCalls[2].args).toMatchObject({ p_payment_intent_id: object.payment_intent, p_gross_paid_minor: total })
      expect(eventWrites.at(-1)).toMatchObject({ status: 'processed' })
    })

  it('KÖP-6 handles a delayed discounted payment and distinguishes the last refund from the charge total', async () => {
    const object = {
      ...session, mode: 'payment', subscription: null, invoice: null, payment_intent: 'pi_delayed',
      amount_subtotal: 249500, amount_total: 300000,
      total_details: { amount_discount: 9500, amount_tax: 60000, amount_shipping: 0 },
      metadata: { ...metadata, nordklart_checkout_kind: 'one_time', nordklart_fiscal_period_id: '66666666-6666-4666-8666-666666666666' },
    }
    const deliver = async (id: string, type: string, payload: object) => {
      const response = await POST(webhookRequest({ id, type, data: { object: payload } }))
      expect(response.status).toBe(200)
      return rpcCalls.at(-1)?.args
    }
    expect(await deliver('evt_pending', 'checkout.session.completed', {
      ...object, payment_status: 'unpaid', automatic_tax: { enabled: true, status: 'requires_location_inputs' },
    })).toMatchObject({ p_gross_paid_minor: null, p_payment_intent_id: 'pi_delayed' })
    expect(await deliver('evt_done', 'checkout.session.async_payment_succeeded', object))
      .toMatchObject({ p_gross_paid_minor: 300000, p_payment_intent_id: 'pi_delayed' })
    expect(rpcCalls.filter(call => call.fn === 'stripe_finalize_checkout_v2')).toHaveLength(1)
    const refund = {
      object: 'refund', id: 're_second', payment_intent: 'pi_delayed', charge: 'ch_delayed',
      currency: 'sek', amount: 250000, status: 'succeeded',
    }
    expect(await deliver('evt_refund', 'refund.updated', refund)).toMatchObject({
      p_charge_id: 'ch_delayed', p_gross_paid_minor: null, p_refunded_minor: 250000, p_refund_id: 're_second',
    })
    expect(await deliver('evt_charge', 'charge.refunded', {
      object: 'charge', id: 'ch_delayed', amount: 300000, amount_captured: 300000, amount_refunded: 300000,
      payment_intent: 'pi_delayed', status: 'succeeded', currency: 'sek', refunded: true,
      refunds: { object: 'list', data: [refund, { ...refund, id: 're_first', amount: 50000 }] },
    })).toMatchObject({
      p_charge_id: 'ch_delayed', p_gross_paid_minor: 300000, p_refunded_minor: 300000, p_refund_id: null,
    })
  })

  it.each(['checkout.session.completed','checkout.session.async_payment_succeeded'])(
    'keeps a second paid year-end checkout visible for reconciliation (%s)',async type=>{
      rpcResult={applied:false,reason:'purchase_not_found'}
      const response=await POST(webhookRequest({id:'evt_second',type,data:{object:{
        id:'cs_second',payment_status:'paid',customer:'cus_1', ...settledAmounts,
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
        id: 'cs_trial', customer: 'cus_1', subscription: 'sub_trial', mode: 'subscription', payment_status: 'no_payment_required',
        currency: 'sek', amount_subtotal: 0, amount_total: 0, total_details: { amount_tax: 0 },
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
    cancelSubscriptionMock.mockRejectedValueOnce(new Error('timeout'))
    expect((await POST(checkout('paid'))).status).toBe(500)
    expect(eventWrites.at(-1)?.status).toBe('failed')
    existingEventRow={id:'row',status:'failed',attempt_count:1}
    expect((await POST(checkout('paid'))).status).toBe(200)
    expect(cancelSubscriptionMock).toHaveBeenCalledTimes(2)
    expect(cancelSubscriptionMock.mock.calls[0]).toEqual(cancelSubscriptionMock.mock.calls[1])
  })
  it.each([
    ['empty response', {}],
    ['wrong subscription', { id: 'sub_new', status: 'canceled' }],
    ['scheduled cancellation', { id: 'sub_old', status: 'active', cancel_at_period_end: true }],
  ])('Å1 / BET-4 keeps an unconfirmed cancellation retryable (%s)', async (_, result) => {
    cancelSubscriptionMock.mockResolvedValueOnce(result)
    expect((await POST(checkout('paid'))).status).toBe(500)
    expect(eventWrites.at(-1)).toMatchObject({ status: 'failed', processing_error: 'STRIPE_CANCELLATION_NOT_CONFIRMED' })
    expect(rpcCalls.map(call => call.fn)).toEqual(['stripe_finalize_checkout_v2'])
  })
  it.each([
    ['sub_old', 'canceled', 200],
    ['sub_new', 'canceled', 500],
    ['sub_old', 'active', 500],
  ] as const)('Å1 / BET-4 checks a lost cancellation response against %s (%s)', async (id, status, expected) => {
    checkoutCompleted = true
    cancelSubscriptionMock.mockRejectedValueOnce(new Error('timeout'))
    retrieveSubscriptionMock.mockResolvedValueOnce({ id, status })
    const response = await POST(checkout('paid'))
    expect(response.status).toBe(expected)
    expect(retrieveSubscriptionMock).toHaveBeenCalledExactlyOnceWith('sub_old')
    expect(eventWrites.at(-1)?.status).toBe(expected === 200 ? 'processed' : 'failed')
    expect(rpcCalls.some(call => call.fn === 'stripe_apply_one_time_purchase_event')).toBe(expected === 200)
  })
  it.each([12500, 10000])('Å1 records net after discounts for checkout subtotal %i', async subtotal => {
    await POST(webhookRequest({ id: 'evt_net', type: 'checkout.session.completed', data: { object: {
      id: 'cs_net', currency: 'sek', amount_subtotal: subtotal, amount_total: 11250, total_details: { amount_tax: 2250 },
      payment_status: 'paid',
    } } }))
    expect(rpcCalls[0].args).toMatchObject({
      p_amount_subtotal_minor: 9000, p_amount_tax_minor: 2250, p_amount_total_minor: 11250,
    })
  })
  it('BET-5 records invoice value before customer credit', async () => {
    await POST(webhookRequest({id:'evt_in',type:'invoice.paid',data:{object:{
      id:'in_1',currency:'sek',subtotal:10000,total:12500,total_taxes:[{amount:2500}],amount_due:7500,
    }}}))
    expect(rpcCalls[0].args).toMatchObject({p_amount_subtotal_minor:10000,p_amount_total_minor:12500,p_amount_tax_minor:2500})
  })
  it('BET-7 uses the charge ID, never the dispute ID or disputed amount', async () => {
    await POST(webhookRequest({id:'evt_dp',type:'charge.dispute.created',data:{object:{id:'dp_1',charge:'ch_1',amount:2500}}}))
    expect(rpcCalls[0].args).toMatchObject({p_charge_id:'ch_1',p_gross_paid_minor:null})
  })
  it.each(['legacy', 'basil', 'missing', 'wrong intent', 'wrong charge', 'unpaid', 'ambiguous', 'incomplete'])(
    'KÖP-6 / BET-8 only acknowledges a delayed subscription credit with a confirmed invoice (%s)', async scenario => {
      const stripe = await import('@/lib/billing/stripe')
      const actual = await vi.importActual<typeof stripe>('@/lib/billing/stripe')
      vi.mocked(stripe.retrieveStripeChargeInvoice).mockImplementationOnce(actual.retrieveStripeChargeInvoice)
      rpcResult = { applied: false, reason: 'purchase_not_found' }
      const payment = {
        invoice: 'in_1', status: scenario === 'unpaid' ? 'open' : 'paid',
        payment: { type: 'payment_intent', payment_intent: scenario === 'wrong intent' ? 'pi_other' : 'pi_1' },
      }
      const request = vi.fn()
        .mockResolvedValueOnce(Response.json({
          id: scenario === 'wrong charge' ? 'ch_other' : 'ch_1', payment_intent: 'pi_1',
          ...(scenario === 'legacy' && { invoice: 'in_1' }),
        }))
        .mockResolvedValueOnce(Response.json({
          has_more: scenario === 'incomplete', data: scenario === 'missing' ? [] :
            scenario === 'ambiguous' ? [payment, { ...payment, invoice: 'in_other' }] : [payment],
        }))
      vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_local')
      vi.stubGlobal('fetch', request)
      try {
        const response = await POST(webhookRequest({
          id: 'evt_late_credit', type: 'refund.updated', data: { object: {
            id: 're_1', charge: 'ch_1', payment_intent: 'pi_1', amount: 2500, status: 'succeeded',
          } },
        }))
        const known = scenario === 'legacy' || scenario === 'basil'
        expect(response.status).toBe(known ? 200 : 500)
        expect(eventWrites.at(-1)?.status).toBe(known ? 'ignored' : 'failed')
        expect(request).toHaveBeenCalledTimes(['legacy', 'wrong charge'].includes(scenario) ? 1 : 2)
        if (scenario === 'basil') {
          const url = new URL(request.mock.calls[1][0])
          expect(url.pathname).toBe('/v1/invoice_payments')
          expect(url.searchParams.get('payment[type]')).toBe('payment_intent')
          expect(url.searchParams.get('payment[payment_intent]')).toBe('pi_1')
        }
      } finally {
        vi.unstubAllEnvs()
        vi.unstubAllGlobals()
      }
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

  it.each([
    ['refund.created', 'succeeded', 0, 0],
    ['refund.updated', 'succeeded', 12500, 12499],
    ['refund.updated', 'succeeded', 12500, 12501],
    ['refund.updated', 'succeeded', 12500.5, 12500.5],
    ['refund.updated', 'succeeded', '12500', '12500'],
    ['refund.created', 'pending', 12500, 12500],
    ['refund.failed', 'failed', 12500, 12500],
    ['charge.dispute.closed', 'lost', 12500, 12500],
    ['charge.refunded', 'succeeded', 12500, 12500],
    ['charge.refunded', 'failed', 12500, 12500],
  ] as const)('KÖP-6 requires a confirmed credit and a matching full balance, case %#',
    async (type, status, gross_paid_minor, refunded_minor) => {
      recordedSubscription = null
      rpcResult = { applied: false, reason: 'purchase_not_found', gross_paid_minor, refunded_minor }
      const response = await POST(webhookRequest({
        id: 'evt_review', type, data: { object: {
          id: 'event_object', payment_intent: 'pi_test', amount: 12500,
          amount_refunded: status === 'succeeded' ? 12499 : 12500, status,
        } },
      }))
      expect(response.status).toBe(500)
      expect(eventWrites.at(-1)).toMatchObject({ status: 'failed', processing_error: 'STRIPE_PURCHASE_NOT_READY' })
    })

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
      id: 'in_1', customer: 'cus_1', status: 'paid', currency: 'sek', total: 12500, ...details,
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
