import { NextResponse } from 'next/server'
import {
  cancelStripeSubscription,
  isStripeLiveMode,
  retrieveStripeSubscription,
  retrieveStripeChargeInvoice,
  stripeSubscriptionPeriod,
  verifyStripeWebhookSignature,
} from '@/lib/billing/stripe'
import { createServiceClient } from '@/lib/supabase/server'

/** A delivery still marked 'received' this long is treated as abandoned. */
const IN_FLIGHT_STALE_MS = 5 * 60 * 1000

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type StripeObject = {
  mode?: string | null
  id?: string
  customer?: string | null
  subscription?: string | null
  invoice?: string | null
  payment_intent?: string | null
  charge?: string | { id?: string | null } | null
  payment_status?: string | null
  subtotal?: number | null
  total?: number | null
  total_excluding_tax?: number | null
  tax?: number | null
  total_taxes?: Array<{ amount: number }> | null
  total_tax_amounts?: Array<{ amount: number }> | null
  automatic_tax?: { enabled?: boolean; status?: string | null } | null
  amount_subtotal?: number | null
  amount_total?: number | null
  total_details?: { amount_tax?: number | null } | null
  currency?: string | null
  metadata?: Record<string, string | undefined>
  status?: string | null
  current_period_start?: number | null
  current_period_end?: number | null
  items?: { data?: Array<{ price?: { id?: string | null } | null; current_period_start?: number | null; current_period_end?: number | null }> }
  subscription_details?: { metadata?: Record<string, string | undefined> } | null
  parent?: {
    subscription_details?: { subscription?: string | null; metadata?: Record<string, string | undefined> } | null
  } | null
  amount_paid?: number | null
  amount_due?: number | null
  amount?: number | null
  amount_refunded?: number | null
  hosted_invoice_url?: string | null
  invoice_pdf?: string | null
  effective_at?: number | null
  status_transitions?: { finalized_at?: number | null } | null
  created?: number | null
  cancel_at_period_end?: boolean | null
}

type StripeEvent = {
  id: string
  type: string
  created?: number | null
  livemode?: boolean
  api_version?: string | null
  data?: { object?: StripeObject }
}

// Stripe subtotals precede discounts and can include VAT. Customer credit
// also affects amount_due. Only use post-discount totals and explicit taxes.
function invoiceAmounts(object: StripeObject) {
  const unresolved = () => { throw new Error('STRIPE_INVOICE_AMOUNTS_UNRESOLVED') }
  const minor = (value: number) => Number.isSafeInteger(value) ? value : unresolved()
  const total = object.total ?? object.amount_total ?? null
  const net = object.total_excluding_tax ?? null
  if (total != null) minor(total)
  if (net != null) minor(net)

  const reported = [object.tax, object.total_details?.amount_tax]
  for (const rows of [object.total_taxes, object.total_tax_amounts]) {
    if (rows?.length) reported.push(rows.reduce((sum, row) => minor(sum + minor(row.amount)), 0))
  }
  if (total != null && net != null) reported.push(minor(total - net))
  const taxes = reported.filter(value => value != null)
  const tax = taxes[0] ?? null
  if (taxes.some(value => minor(value) !== tax)) unresolved()
  return { total, tax, net: net ?? (total != null && tax != null ? minor(total - tax) : null) }
}

function companyIdFromMetadata(metadata?: Record<string, string | undefined>) {
  const candidate = metadata?.nordklart_company_id || null
  return candidate && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(candidate)
    ? candidate
    : null
}

function toIso(value: number | null | undefined) {
  return typeof value === 'number' && Number.isFinite(value) ? new Date(value * 1000).toISOString() : null
}

function subscriptionIdFromObject(object: StripeObject) {
  return object.subscription || object.parent?.subscription_details?.subscription || null
}

function chargeIdFromObject(object: StripeObject) {
  return typeof object.charge === 'string' ? object.charge : object.charge?.id || null
}

// charge.refund.updated carries a Refund, unlike the cumulative charge.refunded.
function isIndividualRefund(type: string) {
  return type.startsWith('refund.') || type === 'charge.refund.updated'
}

function isSettledCheckout(event: StripeEvent, object: StripeObject) {
  return (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') &&
    (object.payment_status === 'paid' || object.payment_status === 'no_payment_required')
}

function automaticTaxFailed(object: StripeObject) {
  const tax = object.automatic_tax
  return tax?.enabled && (tax.status === 'failed' || tax.status === 'requires_location_inputs')
}

async function applyOneTimeLifecycle(
  service: ReturnType<typeof createServiceClient>,
  event: StripeEvent,
  object: StripeObject,
) {
  const isCheckoutEvent = event.type.startsWith('checkout.session.')
  const { data } = await service.rpc('stripe_apply_one_time_purchase_event', {
    p_stripe_event_id: event.id,
    p_event_type: event.type,
    p_event_created_at: toIso(event.created) || toIso(object.created) || new Date().toISOString(),
    p_checkout_session_id: event.type.startsWith('checkout.session.') ? object.id || null : null,
    p_payment_intent_id: object.payment_intent || null,
    p_charge_id: event.type === 'charge.refunded' ? object.id || null : chargeIdFromObject(object),
    p_refund_id: isIndividualRefund(event.type) ? object.id || null : null,
    p_payment_status: object.payment_status || object.status || null,
    // Checkout amount_total also exists before payment and on failed attempts.
    p_gross_paid_minor: isIndividualRefund(event.type) || event.type.startsWith('charge.dispute.') ||
      (isCheckoutEvent && !isSettledCheckout(event, object))
      ? null
      : object.amount_total ?? object.amount_paid ?? object.amount ?? null,
    // For refund.* this is the individual refund amount. PostgreSQL stores it
    // per refund id and sums only successful rows. For charge.refunded it is
    // Stripe's cumulative amount_refunded.
    p_refunded_minor: isIndividualRefund(event.type)
      ? object.amount ?? null
      : object.amount_refunded ?? null,
    p_currency: object.currency || null,
    p_dispute_status: event.type.startsWith('charge.dispute.') ? object.status || null : null,
  }).throwOnError()

  const result = data as {
    applied?: boolean; reason?: string; gross_paid_minor?: number; refunded_minor?: number
  } | null
  // A second payment for a period with an existing purchase cannot be
  // attached to the first payment. Retain the failed event for review.
  if (isSettledCheckout(event, object) &&
      (object.metadata?.nordklart_checkout_kind === 'one_time' || object.mode === 'payment') &&
      result?.applied === false && result.reason === 'purchase_not_found') {
    throw new Error('STRIPE_PAID_CHECKOUT_WITHOUT_PURCHASE')
  }
  if (!isCheckoutEvent && result?.applied === false && result.reason === 'purchase_not_found') {
    // The RPC only returns both amounts here after it has recorded a credit
    // against a completed one-time checkout without its own entitlement.
    // A refund arriving before payment has no such confirmation. Partial,
    // failed and disputed payments still require reconciliation.
    const gross = result.gross_paid_minor
    if (typeof gross === 'number' && Number.isSafeInteger(gross) && gross > 0 && result.refunded_minor === gross) {
      const chargeRefunded = event.type === 'charge.refunded' && object.status === 'succeeded' &&
        object.amount === gross && object.amount_refunded === gross
      const refundSucceeded = ['refund.created', 'refund.updated', 'charge.refund.updated'].includes(event.type) &&
        object.status === 'succeeded' && typeof object.amount === 'number' &&
        Number.isSafeInteger(object.amount) && object.amount > 0 && object.amount <= gross
      if (chargeRefunded || refundSucceeded) return result
    }
    const charge = event.type === 'charge.refunded' ? object.id : chargeIdFromObject(object)
    const invoice = object.invoice || (charge ? await retrieveStripeChargeInvoice(charge, object.payment_intent) : null)
    if (invoice) {
      const { data: record, error } = await service.from('stripe_invoice_records')
        .select('stripe_subscription_id').eq('stripe_invoice_id', invoice).maybeSingle()
      if (error) throw error
      if (record?.stripe_subscription_id) return { applied: false, reason: 'subscription_invoice' }
    }
    // Refund/dispute events may arrive before the checkout event that creates
    // the local purchase. Fail deliberately so Stripe retries instead of
    // permanently marking an economically relevant event as processed.
    throw new Error('STRIPE_PURCHASE_NOT_READY')
  }
  return result
}

async function syncSubscription(
  service: ReturnType<typeof createServiceClient>,
  event: StripeEvent,
  object: StripeObject,
) {
  // Stripe delivers events out of order. Read the subscription as it is now
  // and let the RPC drop anything older than what it already applied.
  let current: StripeObject = object
  if (event.type !== 'customer.subscription.deleted') {
    try {
      current = await retrieveStripeSubscription(object.id!)
    } catch {
      // A stale event could re-enable access or undo a scheduled cancellation.
      // Keep the delivery retryable until Stripe confirms the current state.
      throw new Error('STRIPE_SUBSCRIPTION_READ_FAILED')
    }
    if (!current || current.id !== object.id || !current.status ||
        (object.customer && current.customer !== object.customer)) {
      throw new Error('STRIPE_SUBSCRIPTION_NOT_CONFIRMED')
    }
  }
  const period = stripeSubscriptionPeriod(current)
  const { data } = await service.rpc('stripe_sync_subscription_v3', {
    p_stripe_event_id: event.id,
    p_event_created_at: toIso(event.created),
    p_stripe_subscription_id: object.id,
    p_stripe_customer_id: current.customer || object.customer || null,
    p_stripe_status: current.status || object.status || 'incomplete',
    p_stripe_price_id: current.items?.data?.[0]?.price?.id || null,
    p_current_period_start: toIso(period.start),
    p_current_period_end: toIso(period.end),
    p_cancel_at_period_end: current.cancel_at_period_end === true,
  }).throwOnError()

  const result = data as { applied?: boolean; reason?: string } | null
  if (result?.applied === false && result.reason === 'subscription_not_found') {
    // A Nordklart subscription whose checkout has not been recorded yet:
    // fail so Stripe retries once checkout.session.completed has landed.
    // Subscriptions Stripe knows but Nordklart never sold are ignored.
    if (companyIdFromMetadata(object.metadata) || companyIdFromMetadata(current.metadata)) {
      throw new Error('STRIPE_SUBSCRIPTION_NOT_READY')
    }
    return { ignored: true }
  }
  return { ignored: false }
}

export async function POST(request: Request) {
  const rawBody = await request.text()
  if (!verifyStripeWebhookSignature(rawBody, request.headers.get('stripe-signature'))) {
    return NextResponse.json({ error: 'Invalid Stripe signature.' }, { status: 400 })
  }

  let event: StripeEvent
  try {
    event = JSON.parse(rawBody) as StripeEvent
  } catch {
    return NextResponse.json({ error: 'Invalid payload.' }, { status: 400 })
  }
  if (!event.id || !event.type) return NextResponse.json({ error: 'Invalid Stripe event.' }, { status: 400 })

  const service = createServiceClient()
  const object = event.data?.object || {}
  // An upcoming invoice is a preview and may have no persistent invoice id.
  const invoicePreview = event.type === 'invoice.upcoming'
  if (!event.data?.object || (!object.id && !invoicePreview)) {
    return NextResponse.json({ error: 'Stripe event object is missing an id.' }, { status: 400 })
  }
  // Subscription metadata is copied to the invoice's subscription details.
  // The invoice itself need not carry the Nordklart checkout metadata.
  const companyId = companyIdFromMetadata(object.metadata) ?? (event.type.startsWith('invoice.')
    ? companyIdFromMetadata(object.parent?.subscription_details?.metadata)
      ?? companyIdFromMetadata(object.subscription_details?.metadata)
    : null)

  // Events from the other Stripe mode (test vs live) never touch this
  // environment's data.
  if (typeof event.livemode === 'boolean' && process.env.STRIPE_SECRET_KEY && event.livemode !== isStripeLiveMode()) {
    return NextResponse.json({ received: true, ignored: 'livemode_mismatch' })
  }

  const { data: existing, error: existingError } = await service
    .from('stripe_webhook_events')
    .select('id, status, attempt_count, updated_at')
    .eq('stripe_event_id', event.id)
    .maybeSingle()
  if (existingError) return NextResponse.json({ error: 'Webhook storage unavailable.' }, { status: 500 })

  if (existing?.status === 'processed' || existing?.status === 'ignored') {
    return NextResponse.json({ received: true, duplicate: true })
  }

  // Claim the event so two concurrent deliveries cannot both process it. A
  // retry may take over a failed attempt, or one abandoned mid-flight.
  // Match this attempt again on completion. A slow handler can outlive
  // its claim and must never overwrite the new handler's result.
  const attempt = existing ? existing.attempt_count + 1 : 1
  if (existing) {
    const staleBefore = new Date(Date.now() - IN_FLIGHT_STALE_MS).toISOString()
    const { data: claimed, error } = await service
      .from('stripe_webhook_events')
      .update({ status: 'received', processing_error: null, attempt_count: attempt, payload: event, company_id: companyId })
      .eq('id', existing.id)
      .eq('attempt_count', existing.attempt_count)
      .or(`status.eq.failed,and(status.eq.received,updated_at.lt.${staleBefore})`)
      .select('id')
      .maybeSingle()
    if (error) return NextResponse.json({ error: 'Webhook retry could not be recorded.' }, { status: 500 })
    if (!claimed) return NextResponse.json({ error: 'Event is already being processed.' }, { status: 409 })
  } else {
    const { error } = await service.from('stripe_webhook_events').insert({
      stripe_event_id: event.id,
      event_type: event.type,
      livemode: event.livemode ?? null,
      stripe_api_version: event.api_version ?? null,
      company_id: companyId,
      payload: event,
    })
    if (error?.code === '23505') {
      return NextResponse.json({ error: 'Event is already being processed.' }, { status: 409 })
    }
    if (error) return NextResponse.json({ error: 'Webhook could not be stored.' }, { status: 500 })
  }

  try {
    let ignored = false
    if (object.metadata?.nordklart_checkout_id && [
      'checkout.session.expired', 'checkout.session.completed',
      'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed',
    ].includes(event.type)) {
      await service.rpc('stripe_recover_checkout_reference', { p_stripe_event_id: event.id }).throwOnError()
    }
    if (isSettledCheckout(event, object)) {
      // A reported zero tax can be correct. An explicit calculation failure
      // needs reconciliation before granting access or replacing a plan.
      if (automaticTaxFailed(object)) {
        throw new Error('STRIPE_CHECKOUT_TAX_UNRESOLVED')
      }
      // Older checkouts may lack a pre-discount subtotal. They still need
      // the actual total and tax, including explicit zeroes for a free trial.
      const tax = object.total_details?.amount_tax
      const total = object.amount_total
      if (total == null || tax == null || !Number.isSafeInteger(total) || !Number.isSafeInteger(tax) ||
          tax < 0 || tax > total || (object.payment_status === 'no_payment_required' && total !== 0) ||
          typeof object.currency !== 'string' || !/^[a-z]{3}$/i.test(object.currency)) {
        throw new Error('STRIPE_CHECKOUT_TAX_UNRESOLVED')
      }
      const newSubscriptionId = subscriptionIdFromObject(object)
      const isBaseCheckout = object.metadata?.nordklart_checkout_kind === 'subscription'
      const completedBase = async () => {
        if (!companyId || !newSubscriptionId || !object.customer) throw new Error('STRIPE_REPLACEMENT_NOT_CONFIRMED')
        const { data, error } = await service.from('billing_checkout_sessions')
          .select('superseded_stripe_ids,base_replacement_review')
          .eq('company_id', companyId)
          .eq('stripe_checkout_session_id', object.id)
          .eq('stripe_subscription_id', newSubscriptionId)
          .eq('stripe_customer_id', object.customer)
          .eq('checkout_kind', 'subscription')
          .eq('status', 'completed')
          .maybeSingle()
        if (error) throw new Error('STRIPE_REPLACEMENT_NOT_CONFIRMED')
        return data
      }
      // A delayed paid event can describe a replacement already canceled at
      // Stripe. Verify it before the RPC retires the existing local base.
      // After a committed A -> B, still finish A's cancellation even if B
      // itself was later replaced by C. The stored targets belong to A -> B.
      const committed = isBaseCheckout ? await completedBase() : null
      if (isBaseCheckout && !committed) {
        const current = await retrieveStripeSubscription(newSubscriptionId!).catch(() => null)
        if (!current || current.id !== newSubscriptionId || current.customer !== object.customer ||
            (current.status !== 'active' && current.status !== 'trialing')) {
          throw new Error('STRIPE_REPLACEMENT_NOT_CONFIRMED')
        }
      }
      await service.rpc('stripe_finalize_checkout_v2', {
        p_stripe_event_id: event.id,
        p_stripe_checkout_session_id: object.id,
        p_stripe_customer_id: object.customer || null,
        p_stripe_subscription_id: newSubscriptionId,
        p_payment_status: object.payment_status || null,
        // Stripe's subtotal may include tax and precedes discounts. This RPC stores net.
        p_amount_subtotal_minor: total - tax,
        p_amount_tax_minor: tax,
        p_amount_total_minor: total,
        p_currency: object.currency,
        p_stripe_invoice_id: typeof object.invoice === 'string' ? object.invoice : null,
      }).throwOnError()
      if (isBaseCheckout) {
        // Only cancel subscriptions captured when this specific checkout replaced them.
        // On failure the stored event is retryable with the same cancellation targets.
        const checkout = committed ?? await completedBase()
        if (!checkout) throw new Error('STRIPE_REPLACEMENT_NOT_CONFIRMED')
        if (checkout.base_replacement_review) throw new Error('STRIPE_BASE_REPLACEMENT_REVIEW')
        for (const id of checkout.superseded_stripe_ids ?? []) {
          if (!id || id === newSubscriptionId) continue
          // A previous DELETE may already have succeeded even if its reply
          // was lost. Confirm the same subscription on every delivery.
          const previous = await cancelStripeSubscription({
            subscriptionId: id, idempotencyKey: `nordklart-supersede-${id}`,
          }).catch(() => retrieveStripeSubscription(id))
          if (previous?.id !== id || previous.status !== 'canceled') {
            throw new Error('STRIPE_CANCELLATION_NOT_CONFIRMED')
          }
        }
      }
      await applyOneTimeLifecycle(service, event, object)
    } else if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_failed' ||
               event.type === 'checkout.session.async_payment_succeeded') {
      // Finalizing an unpaid checkout sets it back to open, even after a
      // newer failure. Only the lifecycle RPC checks the event timestamp.
      await applyOneTimeLifecycle(service, event, object)
    } else if (event.type === 'checkout.session.expired') {
      await service.rpc('stripe_mark_checkout_expired', {
        p_stripe_event_id: event.id,
        p_stripe_checkout_session_id: object.id,
      }).throwOnError()
    } else if (event.type.startsWith('customer.subscription.')) {
      ignored = (await syncSubscription(service, event, object)).ignored
    } else if (
      isIndividualRefund(event.type) ||
      event.type === 'charge.refunded' ||
      event.type === 'charge.dispute.created' ||
      event.type === 'charge.dispute.closed'
    ) {
      const lifecycle = await applyOneTimeLifecycle(service, event, object)
      ignored = lifecycle?.reason === 'subscription_invoice'
    } else if (event.type.startsWith('invoice.') && !invoicePreview) {
      const subscriptionId = subscriptionIdFromObject(object)
      const { total, tax, net } = invoiceAmounts(object)
      const paid = object.status === 'paid' || event.type === 'invoice.paid' || event.type === 'invoice.payment_succeeded'
      // Do not let the RPC default a missing currency to SEK. A draft can
      // still need customer details, but a paid invoice must be reconciled.
      if ((paid || total != null || tax != null || net != null) &&
          (typeof object.currency !== 'string' || !/^[a-z]{3}$/i.test(object.currency))) {
        throw new Error('STRIPE_INVOICE_CURRENCY_UNRESOLVED')
      }
      if (paid && automaticTaxFailed(object)) throw new Error('STRIPE_INVOICE_TAX_UNRESOLVED')
      await service.rpc('stripe_record_invoice_event_v2', {
        p_stripe_event_id: event.id,
        p_stripe_invoice_id: object.id,
        p_stripe_customer_id: object.customer || null,
        p_stripe_subscription_id: subscriptionId,
        p_invoice_status: object.status || event.type.replace('invoice.', ''),
        p_amount_subtotal_minor: net,
        p_amount_tax_minor: tax,
        // amount_due may include customer credits and earlier balances.
        p_amount_total_minor: total ?? null,
        p_currency: object.currency || null,
        p_hosted_invoice_url: object.hosted_invoice_url || null,
        p_invoice_pdf_url: object.invoice_pdf || null,
        // The issue date shown on an invoice can differ from both the
        // time its draft was created and the time it was paid.
        p_invoice_date: toIso(object.effective_at ?? object.status_transitions?.finalized_at ?? object.created),
      }).throwOnError()
      // The void RPC can succeed without writing a row before checkout links
      // the customer or subscription. Retry only our own subscription invoices.
      if (companyId && subscriptionId) {
        const { data: record, error } = await service.from('stripe_invoice_records')
          .select('stripe_subscription_id').eq('stripe_invoice_id', object.id).eq('company_id', companyId).maybeSingle()
        if (error) throw error
        if (record?.stripe_subscription_id !== subscriptionId) {
          throw new Error('STRIPE_SUBSCRIPTION_INVOICE_NOT_READY')
        }
      }
    } else {
      ignored = true
    }

    const { data: finished, error } = await service
      .from('stripe_webhook_events')
      .update({ status: ignored ? 'ignored' : 'processed', processed_at: new Date().toISOString(), processing_error: null })
      .eq('stripe_event_id', event.id)
      .eq('attempt_count', attempt)
      .eq('status', 'received')
      .select('id')
      .maybeSingle()
    if (error) throw error
    if (!finished) return NextResponse.json({ error: 'Event processing was superseded.' }, { status: 409 })

    return NextResponse.json({ received: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Webhook processing failed.'
    await service
      .from('stripe_webhook_events')
      .update({ status: 'failed', processing_error: message.slice(0, 1000) })
      .eq('stripe_event_id', event.id)
      .eq('attempt_count', attempt)
      .eq('status', 'received')
    return NextResponse.json({ error: 'Webhook processing failed.' }, { status: 500 })
  }
}
