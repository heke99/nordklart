import 'server-only'

import { addonWindowTooShort, ADDON_SHORT_WINDOW_MESSAGE } from './trial'
import { roundOre } from '@/lib/money'
import { createHmac, timingSafeEqual } from 'crypto'

type StripeErrorBody = {
  error?: {
    message?: string
    type?: string
    code?: string
  }
}

export class StripeRequestError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
  ) {
    super(message)
    this.name = 'StripeRequestError'
  }
}

export type StripeProduct = {
  id: string
  name: string
  tax_code?: string | null
}

export type StripePrice = {
  id: string
  product: string
  currency: string
  unit_amount: number | null
  tax_behavior?: 'exclusive' | 'inclusive' | 'unspecified' | null
}

export type StripeCheckoutSession = {
  payment_status?: string
  currency?: string | null
  adaptive_pricing?: { enabled: boolean } | null
  expires_at?: number
  id: string
  url: string | null
  customer: string | null
  subscription: string | null
  status: string | null
}

export type StripePortalSession = {
  id: string
  url: string
}

export type StripeCustomer = {
  id: string
  email: string | null
  name: string | null
}

export type StripeSubscriptionSchedule = {
  id: string
  status: string
  subscription: string | null
}

export type StripeSubscription = {
  id: string
  customer: string | null
  status: string
  cancel_at_period_end: boolean
  trial_end?: number | null
  /** Top-level before API version 2025-03-31.basil; on the item after. */
  current_period_start?: number | null
  current_period_end?: number | null
  metadata?: Record<string, string | undefined>
  items: {
    data: Array<{
      id: string
      quantity?: number | null
      current_period_start?: number | null
      current_period_end?: number | null
      price?: { id?: string | null; recurring?: { interval?: 'month' | 'year' | 'week' | 'day' | null } | null } | null
    }>
  }
}

/**
 * The billing period of a subscription, wherever the API version puts it:
 * on the subscription (up to 2025-02-24.acacia) or on its first item
 * (2025-03-31.basil and later). Webhook payloads follow the endpoint's API
 * version, which is configured in Stripe, so both shapes must be read.
 */
export function stripeSubscriptionPeriod(subscription: {
  current_period_start?: number | null
  current_period_end?: number | null
  items?: { data?: Array<{ current_period_start?: number | null; current_period_end?: number | null }> }
}): { start: number | null; end: number | null } {
  const item = subscription.items?.data?.[0]
  return {
    start: subscription.current_period_start ?? item?.current_period_start ?? null,
    end: subscription.current_period_end ?? item?.current_period_end ?? null,
  }
}

/**
 * API version for outgoing Stripe requests. Unset means the account default;
 * the code reads both pre- and post-basil shapes (see
 * stripeSubscriptionPeriod), so either works. Set STRIPE_API_VERSION to pin.
 */
export function stripeApiVersion(): string | null {
  return process.env.STRIPE_API_VERSION?.trim() || null
}

/** True when the configured secret key is a live-mode key. */
export function isStripeLiveMode(): boolean {
  return (process.env.STRIPE_SECRET_KEY?.trim() ?? '').startsWith('sk_live_')
    || (process.env.STRIPE_SECRET_KEY?.trim() ?? '').startsWith('rk_live_')
}

export type StripeTaxSettings = {
  automaticTax: { enabled: true }
  taxIdCollection: { enabled: true }
  customerUpdate: { address: 'auto'; name: 'auto' }
}

function stripeSecretKey() {
  const key = process.env.STRIPE_SECRET_KEY?.trim()
  if (!key) throw new StripeRequestError('Stripe är inte konfigurerat. Lägg in STRIPE_SECRET_KEY i miljön.', 503)
  return key
}

export function isStripeConfigured() {
  return Boolean(process.env.STRIPE_SECRET_KEY?.trim())
}

export function isStripeCheckoutConfigured() {
  if (!isStripeConfigured()) return false
  try {
    getStripeTaxSettings()
    return true
  } catch {
    return false
  }
}

/**
 * Nordklart never silently charges prices without a defined tax strategy.
 * Stripe Tax is the only supported live payment mode because it derives tax
 * from the customer location and preserves Stripe's tax evidence on invoices.
 */
export function getStripeTaxSettings(): StripeTaxSettings {
  const enabled = process.env.STRIPE_TAX_ENABLED?.trim().toLowerCase() === 'true'
  const mode = process.env.STRIPE_TAX_MODE?.trim().toLowerCase() || 'automatic'
  if (!enabled || mode !== 'automatic') {
    throw new StripeRequestError(
      'Moms är inte redo för betalning. Aktivera Stripe Tax och sätt STRIPE_TAX_ENABLED=true samt STRIPE_TAX_MODE=automatic.',
      503,
    )
  }

  return {
    automaticTax: { enabled: true },
    taxIdCollection: { enabled: true },
    customerUpdate: { address: 'auto', name: 'auto' },
  }
}

function appendFormValue(params: URLSearchParams, key: string, value: unknown) {
  if (value === undefined || value === null) return
  if (Array.isArray(value)) {
    value.forEach((item, index) => appendFormValue(params, `${key}[${index}]`, item))
    return
  }
  if (typeof value === 'object') {
    Object.entries(value as Record<string, unknown>).forEach(([childKey, childValue]) => {
      appendFormValue(params, `${key}[${childKey}]`, childValue)
    })
    return
  }
  params.append(key, typeof value === 'boolean' ? String(value) : String(value))
}

function toStripeForm(data: Record<string, unknown>) {
  const params = new URLSearchParams()
  Object.entries(data).forEach(([key, value]) => appendFormValue(params, key, value))
  return params
}

async function stripeRequest<T>(
  path: string,
  body?: Record<string, unknown>,
  options?: { idempotencyKey?: string; method?: 'POST' | 'GET' | 'DELETE'; signal?: AbortSignal },
): Promise<T> {
  const key = stripeSecretKey()
  const method = options?.method ?? (body ? 'POST' : 'GET')
  const response = await fetch(`https://api.stripe.com${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      ...(stripeApiVersion() ? { 'Stripe-Version': stripeApiVersion()! } : {}),
      ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
      ...(options?.idempotencyKey ? { 'Idempotency-Key': options.idempotencyKey } : {}),
    },
    body: body ? toStripeForm(body).toString() : undefined,
    cache: 'no-store',
    signal: options?.signal,
  })

  const raw = await response.text()
  const data = raw ? JSON.parse(raw) as T | StripeErrorBody : {} as T
  if (!response.ok) {
    const error = data as StripeErrorBody
    throw new StripeRequestError(
      error.error?.message || 'Stripe kunde inte slutföra begäran.',
      response.status,
      error.error?.code,
    )
  }

  return data as T
}

export function amountToMinorUnits(amount: number | string) {
  const numeric = typeof amount === 'number' ? amount : Number(amount)
  if (!Number.isFinite(numeric) || numeric < 0) throw new StripeRequestError('Ogiltigt pris för Stripe.', 422)
  return Math.round(numeric * 100)
}

export async function createStripeCustomer(input: {
  email?: string | null
  name?: string | null
  metadata: Record<string, string>
  idempotencyKey?: string
}) {
  return stripeRequest<StripeCustomer>('/v1/customers', {
    email: input.email || undefined,
    name: input.name || undefined,
    metadata: input.metadata,
  }, { idempotencyKey: input.idempotencyKey })
}

export async function createStripeProduct(input: {
  name: string
  description?: string | null
  taxCode: string
  metadata: Record<string, string>
  idempotencyKey?: string
}) {
  return stripeRequest<StripeProduct>('/v1/products', {
    name: input.name,
    description: input.description || undefined,
    tax_code: input.taxCode,
    metadata: input.metadata,
  }, { idempotencyKey: input.idempotencyKey })
}

export async function updateStripeProductTaxCode(input: {
  productId: string
  taxCode: string
  metadata: Record<string, string>
  idempotencyKey?: string
}) {
  return stripeRequest<StripeProduct>(`/v1/products/${encodeURIComponent(input.productId)}`, {
    tax_code: input.taxCode,
    metadata: input.metadata,
  }, { idempotencyKey: input.idempotencyKey })
}

// Catalogue amounts are always net. Stripe expects gross for inclusive
// prices. Use integer basis points to preserve half-öre ties.
function catalogueUnitAmount(net: number | string, behavior: string, rate?: number | string) {
  const minor = amountToMinorUnits(roundOre(Number(net)))
  if (behavior === 'exclusive') return minor
  if (behavior !== 'inclusive' || !/^\d+(?:\.\d{1,2})?$/.test(String(rate)) || Number(rate) > 100) {
    return null
  }
  const basisPoints = BigInt(amountToMinorUnits(Number(rate)))
  const tax = (BigInt(minor) * basisPoints + BigInt(5000)) / BigInt(10000)
  return minor + Number(tax)
}

// Price publication and the settlement RPC both use hundredths. A price
// returned by Stripe can match our integer exactly but charge 100 times the
// offer for a zero-decimal currency. ISK and UGX retain the ×100 wire
// format for whole units only (https://docs.stripe.com/currencies).
function supportsCheckoutAmount(currency: string, unitAmount?: number) {
  if (!/^[a-z]{3}$/i.test(currency)) return false
  const code = currency.toUpperCase()
  if (code === 'SEK') return true
  if (code === 'ISK' || code === 'UGX') return unitAmount === undefined || unitAmount % 100 === 0
  return new Intl.NumberFormat('sv-SE', { style: 'currency', currency: code })
    .resolvedOptions().maximumFractionDigits === 2
}

function requireCheckoutAmount(currency: string, unitAmount?: number) {
  if (!supportsCheckoutAmount(currency, unitAmount)) {
    throw new StripeRequestError('Priset kan inte anges med rätt antal decimaler för den valda valutan.', 422)
  }
}

export async function createStripePrice(input: {
  productId: string
  amountExclVat: number | string
  vatRate: number | string
  currency: string
  billingInterval: 'month' | 'year' | 'one_time'
  taxBehavior: 'exclusive' | 'inclusive'
  metadata: Record<string, string>
  idempotencyKey?: string
}) {
  const unitAmount = catalogueUnitAmount(input.amountExclVat, input.taxBehavior, input.vatRate)
  if (unitAmount == null) throw new StripeRequestError('Ogiltig moms för Stripe-priset.', 422)
  requireCheckoutAmount(input.currency, unitAmount)
  return stripeRequest<StripePrice>('/v1/prices', {
    product: input.productId,
    currency: input.currency.toLowerCase(),
    unit_amount: unitAmount,
    tax_behavior: input.taxBehavior,
    recurring: input.billingInterval === 'one_time' ? undefined : { interval: input.billingInterval },
    metadata: input.metadata,
  }, { idempotencyKey: input.idempotencyKey })
}

// The dashboard can bind an existing price. Verify its actual terms before
// reserving a checkout, even when both local Stripe references are populated.
type StripePlanPrice = {
  priceId: string | null
  productId: string | null
  amount: number | string
  currency: string
  interval: string
  taxCode: string | null
  taxBehavior: string
  vatRate?: number | string
}

// Existing agreements may predate the current product or its Stripe binding.
export function catalogueVat(amount: number | string, behavior: string, rate?: number | string) {
  if (!/^\d+(?:\.\d{1,2})?$/.test(String(amount))) return null
  const gross = catalogueUnitAmount(amount, 'inclusive', rate)
  return gross === null ? null : { gross: gross / 100, rate: Number(rate), inclusive: behavior === 'inclusive' }
}

// Use the same price and rounding for the offer and the server-side comparison.
// For exclusive prices the gross amount is only an example at the catalogue rate.
export function stripeCataloguePrice(input: StripePlanPrice) {
  if (!input.productId?.trim() || !input.priceId?.trim() || !input.taxCode?.trim() ||
      !['exclusive', 'inclusive'].includes(input.taxBehavior) ||
      !['month', 'year', 'one_time'].includes(input.interval) ||
      !/^\d+(?:\.\d{1,2})?$/.test(String(input.amount))) return null
  const unitAmount = catalogueUnitAmount(input.amount, input.taxBehavior, input.vatRate)
  if (unitAmount == null || !supportsCheckoutAmount(input.currency, unitAmount)) return null
  return { unitAmount, vat: catalogueVat(input.amount, input.taxBehavior, input.vatRate) }
}

export async function stripePriceMatchesPlan(input: StripePlanPrice & { priceId: string; versionId: string }): Promise<boolean> {
  const catalogue = stripeCataloguePrice(input)
  if (!catalogue) return false
  const { unitAmount } = catalogue
  getStripeTaxSettings()
  type Snapshot = Omit<StripePrice, 'product'> & {
    active: boolean
    livemode: boolean
    billing_scheme: string
    transform_quantity?: unknown
    custom_unit_amount?: unknown
    metadata?: { nordklart_plan_version_id?: string }
    type: string
    recurring: { interval: string; interval_count: number; usage_type: string } | null
    product: StripeProduct & { active: boolean }
  }
  const price = await stripeRequest<Snapshot>(
    `/v1/prices/${encodeURIComponent(input.priceId)}?expand[]=product`,
    undefined, { signal: AbortSignal.timeout(8000) },
  )
  const boundVersion = price.metadata?.nordklart_plan_version_id
  if (price.id !== input.priceId || price.active !== true || price.livemode !== isStripeLiveMode() ||
      price.product?.id !== input.productId || price.product.active !== true ||
      price.product.tax_code !== input.taxCode || price.tax_behavior !== input.taxBehavior ||
      price.currency !== input.currency.toLowerCase() || price.billing_scheme !== 'per_unit' ||
      price.custom_unit_amount != null || price.transform_quantity != null ||
      !Number.isSafeInteger(price.unit_amount) || price.unit_amount !== unitAmount ||
      (boundVersion != null && boundVersion !== input.versionId)) return false
  if (input.interval === 'one_time') return price.type === 'one_time' && price.recurring === null
  return price.type === 'recurring' && price.recurring?.interval === input.interval &&
    price.recurring.interval_count === 1 && price.recurring.usage_type === 'licensed'
}

// Never lengthen an add-on link past the base agreement. Repeat the check
// here in case a reservation crossed the minimum while being persisted.
function addonCheckoutExpiry(endMs: number | undefined) {
  if (endMs == null) return undefined
  const now = Date.now()
  if (addonWindowTooShort(endMs, now)) {
    throw new StripeRequestError(ADDON_SHORT_WINDOW_MESSAGE, 409, 'addon_window_too_short')
  }
  const end = Math.floor(endMs / 1000)
  // The provider default starts at provider creation time, after transit.
  return Math.min(end, Math.floor(now / 1000) + 24 * 60 * 60)
}

export async function createStripeCheckoutSession(input: {
  customerId: string
  priceId: string
  currency: string
  mode: 'subscription' | 'payment'
  successUrl: string
  cancelUrl: string
  clientReferenceId: string
  metadata: Record<string, string>
  quantity?: number
  trialPeriodDays?: number
  addonPeriodEnd?: number
  idempotencyKey?: string
}) {
  const tax = getStripeTaxSettings()
  requireCheckoutAmount(input.currency)
  const currency = input.currency.toLowerCase()
  const session = await stripeRequest<StripeCheckoutSession>('/v1/checkout/sessions', {
    mode: input.mode,
    // A multi-currency Price can otherwise select a different local amount.
    // Adaptive Pricing can separately convert what the customer sees.
    currency,
    adaptive_pricing: { enabled: false },
    expires_at: input.mode === 'subscription' && input.metadata.nordklart_checkout_kind === 'addon'
      ? addonCheckoutExpiry(input.addonPeriodEnd) : undefined,
    customer: input.customerId,
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
    client_reference_id: input.clientReferenceId,
    billing_address_collection: 'required',
    automatic_tax: tax.automaticTax,
    tax_id_collection: tax.taxIdCollection,
    customer_update: tax.customerUpdate,
    line_items: [{ price: input.priceId, quantity: input.quantity ?? 1 }],
    metadata: input.metadata,
    subscription_data: input.mode === 'subscription'
      ? {
          metadata: input.metadata,
          ...(input.trialPeriodDays && input.trialPeriodDays > 0 ? { trial_period_days: input.trialPeriodDays } : {}),
        }
      : undefined,
  }, { idempotencyKey: input.idempotencyKey })
  if (session.url && (session.currency?.toLowerCase() !== currency || session.adaptive_pricing?.enabled === true)) {
    // The provider may already have created a payable link. Retain the
    // reservation so a retry reconciles it instead of creating another.
    throw new StripeRequestError(
      'Betalningslänkens valuta kunde inte bekräftas. Kontrollera status på faktureringssidan eller kontakta Nordklart.',
      502, 'checkout_currency_mismatch',
    )
  }
  return session
}

export async function createStripePortalSession(input: {
  customerId: string
  returnUrl: string
}) {
  return stripeRequest<StripePortalSession>('/v1/billing_portal/sessions', {
    customer: input.customerId,
    return_url: input.returnUrl,
    configuration: process.env.STRIPE_BILLING_PORTAL_CONFIGURATION_ID?.trim() || undefined,
  })
}

export async function retrieveStripeSubscription(subscriptionId: string) {
  return stripeRequest<StripeSubscription>(`/v1/subscriptions/${encodeURIComponent(subscriptionId)}`)
}

export async function updateStripeSubscriptionPlan(input: {
  subscriptionId: string
  subscriptionItemId: string
  targetPriceId: string
  metadata: Record<string, string>
  idempotencyKey: string
}) {
  return stripeRequest<StripeSubscription>(`/v1/subscriptions/${encodeURIComponent(input.subscriptionId)}`, {
    items: [{ id: input.subscriptionItemId, price: input.targetPriceId }],
    proration_behavior: 'none',
    billing_cycle_anchor: 'unchanged',
    metadata: input.metadata,
  }, { idempotencyKey: input.idempotencyKey })
}


export async function createStripeSubscriptionScheduleFromSubscription(input: {
  subscriptionId: string
  idempotencyKey: string
}) {
  return stripeRequest<StripeSubscriptionSchedule>('/v1/subscription_schedules', {
    from_subscription: input.subscriptionId,
  }, { idempotencyKey: input.idempotencyKey })
}

export async function updateStripeSubscriptionSchedule(input: {
  scheduleId: string
  currentPeriodStart: number
  currentPeriodEnd: number
  currentTrialEnd?: number
  currentPriceId: string
  targetPriceId: string
  metadata: Record<string, string>
  idempotencyKey: string
}) {
  return stripeRequest<StripeSubscriptionSchedule>(`/v1/subscription_schedules/${encodeURIComponent(input.scheduleId)}`, {
    end_behavior: 'release',
    // Updating the existing phase and later entering the new phase have
    // separate proration settings. Neither should adjust the current bill.
    proration_behavior: 'none',
    metadata: input.metadata,
    phases: [
      {
        start_date: input.currentPeriodStart,
        end_date: input.currentPeriodEnd,
        trial_end: input.currentTrialEnd,
        proration_behavior: 'none',
        items: [{ price: input.currentPriceId, quantity: 1 }],
      },
      {
        start_date: input.currentPeriodEnd,
        iterations: 1,
        proration_behavior: 'none',
        items: [{ price: input.targetPriceId, quantity: 1 }],
      },
    ],
  }, { idempotencyKey: input.idempotencyKey })
}

export async function scheduleStripeSubscriptionCancellation(input: {
  subscriptionId: string
  metadata: Record<string, string>
  idempotencyKey: string
}) {
  return stripeRequest<StripeSubscription>(`/v1/subscriptions/${encodeURIComponent(input.subscriptionId)}`, {
    cancel_at_period_end: true,
    metadata: input.metadata,
  }, { idempotencyKey: input.idempotencyKey })
}

export async function cancelStripeSubscription(input: {
  subscriptionId: string
  idempotencyKey: string
}) {
  return stripeRequest<StripeSubscription>(`/v1/subscriptions/${encodeURIComponent(input.subscriptionId)}`, undefined, {
    method: 'DELETE',
    idempotencyKey: input.idempotencyKey,
  })
}

function parseSignatureHeader(value: string) {
  const entries = value.split(',').map((part) => part.trim().split('='))
  const timestamp = entries.find(([key]) => key === 't')?.[1]
  const signatures = entries.filter(([key]) => key === 'v1').map(([, signature]) => signature).filter(Boolean)
  return { timestamp, signatures }
}

export function verifyStripeWebhookSignature(rawBody: string, signatureHeader: string | null, toleranceSeconds = 300) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim()
  if (!secret || !signatureHeader) return false

  const { timestamp, signatures } = parseSignatureHeader(signatureHeader)
  if (!timestamp || signatures.length === 0) return false

  const issuedAt = Number(timestamp)
  if (!Number.isFinite(issuedAt) || Math.abs(Math.floor(Date.now() / 1000) - issuedAt) > toleranceSeconds) return false

  const expected = createHmac('sha256', secret).update(`${timestamp}.${rawBody}`, 'utf8').digest('hex')
  return signatures.some((signature) => {
    const received = Buffer.from(signature, 'utf8')
    const candidate = Buffer.from(expected, 'utf8')
    return received.length === candidate.length && timingSafeEqual(received, candidate)
  })
}

export function expireStripeCheckoutSession(sessionId: string) {
  return stripeRequest<StripeCheckoutSession>(
    `/v1/checkout/sessions/${encodeURIComponent(sessionId)}/expire`,
    {},
    { idempotencyKey: `nordklart-expire-${sessionId}` },
  )
}

export async function retrieveStripeChargeInvoice(chargeId: string, expectedIntent?: string | null) {
  type Reference = string | { id: string } | null
  const reference = (value?: Reference) => typeof value === 'string' ? value : value?.id ?? null
  const charge = await stripeRequest<{ id: string; invoice?: Reference; payment_intent?: Reference }>(
    `/v1/charges/${encodeURIComponent(chargeId)}`,
  )
  const intent = reference(charge.payment_intent)
  if (charge.id !== chargeId || (expectedIntent && expectedIntent !== intent)) return null
  if ('invoice' in charge) return reference(charge.invoice)
  // Basil removed Charge.invoice. A PaymentIntent may now cover several
  // invoices. Only one unambiguous paid allocation can identify a credit.
  if (!intent) return null
  const query = new URLSearchParams({
    'payment[type]': 'payment_intent', 'payment[payment_intent]': intent, status: 'paid', limit: '2',
  })
  const result = await stripeRequest<{
    has_more: boolean
    data: { status: string; invoice: Reference; payment?: { type: string; payment_intent?: Reference } }[]
  }>(`/v1/invoice_payments?${query}`)
  if (result.has_more !== false || result.data?.length !== 1) return null
  const [row] = result.data
  if (row.status !== 'paid' || row.payment?.type !== 'payment_intent' ||
      reference(row.payment.payment_intent) !== intent) return null
  return reference(row.invoice)
}

// A lost response from Checkout can leave a local reservation without a
// provider ID. Reconcile by reading only. A partial list cannot prove that
// one and only one session has the local reference.
export async function reconcileCheckout(input: {
  checkoutId: string
  sessionId: string | null
  customerId: string
  companyId: string
  planVersionId: string
  kind: 'subscription' | 'addon' | 'one_time'
  periodId: string | null
  parentSubscriptionId?: string | null
  priceId: string
  currency: string
  forAddonExpiry?: boolean
  requireExpiredPrice?: boolean
}) {
  type Snapshot = StripeCheckoutSession & {
    client_reference_id: string
    metadata: Record<string,string> | null
    mode: string
    payment_status: string
    currency: string
    automatic_tax?: { enabled: boolean; status: string | null }
    tax_id_collection?: { enabled: boolean }
    billing_address_collection?: string
    line_items?: {has_more: boolean; data: {quantity:number; price?:{id:string}}[]}
  }
  let id = input.sessionId
  if (!id) {
    const query = new URLSearchParams({customer:input.customerId, limit:'100'})
    for (let page=0; page<3; page++) {
      const result = await stripeRequest<{data:Snapshot[];has_more:boolean}>(`/v1/checkout/sessions?${query}`)
      for (const item of result.data) {
        if (item.client_reference_id !== input.checkoutId && item.metadata?.nordklart_checkout_id !== input.checkoutId) continue
        if (id || !item.id) return null
        id = item.id
      }
      if (result.has_more === false) break
      const last = result.data.at(-1)?.id
      if (!last || page === 2 || result.has_more !== true) return null
      query.set('starting_after', last)
    }
  }
  if (!id) return null
  const session = await stripeRequest<Snapshot>(`/v1/checkout/sessions/${encodeURIComponent(id)}?expand[]=line_items`)
  const meta = session.metadata
  if (session.id !== id || session.customer !== input.customerId ||
      session.client_reference_id !== input.checkoutId ||
      session.mode !== (input.kind === 'one_time' ? 'payment' : 'subscription') ||
      meta?.nordklart_checkout_id !== input.checkoutId ||
      meta.nordklart_company_id !== input.companyId ||
      meta.nordklart_checkout_kind !== input.kind ||
      meta.nordklart_plan_version_id !== input.planVersionId ||
      (meta.nordklart_fiscal_period_id ?? null) !== input.periodId) return null

  // A completed session or an asynchronous payment belongs to the webhook.
  if (session.payment_status !== 'unpaid') return null
  if (input.kind === 'addon' && meta.nordklart_parent_subscription_id != null &&
      meta.nordklart_parent_subscription_id !== input.parentSubscriptionId) return null
  if (session.status === 'expired' && input.kind !== 'addon' && !input.requireExpiredPrice) return {id,status:'expired' as const}
  if (session.currency?.toLowerCase() !== input.currency.toLowerCase() ||
      session.line_items?.has_more !== false || session.line_items.data.length !== 1 ||
      session.line_items.data[0].quantity !== 1 || session.line_items.data[0].price?.id !== input.priceId) return null
  if (session.status === 'expired') return {id,status:'expired' as const}
  if (session.status !== 'open' || !session.url) return null
  // Only resume links with the currency and tax settings of a new checkout.
  // An obsolete add-on link must still be identifiable for cancellation.
  if (!(input.kind === 'addon' && input.forAddonExpiry) &&
      (session.adaptive_pricing?.enabled === true ||
       session.automatic_tax?.enabled !== true || session.automatic_tax.status === 'failed' ||
       session.tax_id_collection?.enabled !== true || session.billing_address_collection !== 'required')) return null
  const expiresAt = input.kind === 'addon' && session.expires_at != null && Number.isSafeInteger(session.expires_at)
    ? session.expires_at * 1000 : undefined
  return {id,status:'open' as const,url:session.url, ...(expiresAt != null && { expiresAt })}
}
