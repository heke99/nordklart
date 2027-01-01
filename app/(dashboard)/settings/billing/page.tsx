import { equivalentAddonCodes, isFeatureAddon } from '@/lib/billing/addon-offer'
import { bankgiroPurchaseProblem, isBankgiroOffer } from '@/lib/billing/bankgiro-offer'
import { amountToMinorUnits, catalogueVat, isStripeCheckoutConfigured, stripeCataloguePrice } from '@/lib/billing/stripe'
import { allowsAddonPurchase, validTrialDays } from '@/lib/billing/trial'
import { minorUnits, PurchaseHistory, type PurchaseRow } from '@/components/billing/PurchaseHistory'
import { stockholmToday } from '@/lib/dates/stockholm'
import { purchaseFramework, purchaseSnapshot } from '@/lib/billing/year-end-purchase'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { CheckCircle2, CircleAlert, ReceiptText } from 'lucide-react'
import { createClient, createServiceClient } from '@/lib/supabase/server'
import { countedRows } from '@/lib/supabase/counted-rows'
import { getActiveCompanyId } from '@/lib/company/context'
import { canManageCompanyBilling } from '@/lib/billing/access'
import { BillingActions } from '@/components/billing/BillingActions'
import { Button } from '@/components/ui/button'
import Link from 'next/link'
import { checkFeatureAccess, NORDKLART_FEATURES } from '@/lib/platform/entitlements'

export const dynamic = 'force-dynamic'

type PlanRow = { id: string; product_id: string; code: string; name: string; description: string | null; status: string; is_public: boolean | null; audience_type: string | null }
type ProductRow = { stripe_tax_code: string | null; id: string; code: string; product_type: 'subscription' | 'addon' | 'one_time'; status: string }
type VersionRow = { vat_rate: number | string; stripe_tax_behavior: string; trial_days: number; id: string; plan_id: string; price_excl_vat: number | string; currency: string; billing_interval: string; stripe_price_id: string | null; stripe_product_id: string | null; status: string; effective_from: string; grace_days: number }
type SubscriptionRow = { starts_at: string; trial_ends_at: string | null; id: string; plan_version_id: string | null; status: string; current_period_end: string | null; grace_ends_at: string | null; external_provider: string | null; cancel_at_period_end: boolean }
type ItemRow = { id: string; plan_version_id: string; status: string; current_period_end: string | null; grace_ends_at: string | null; quantity: number | string }
type GrantRow = { id: string; grant_type: string; status: string; starts_at: string; expires_at: string | null }
type PeriodRow = { id: string; name: string; period_start: string; period_end: string; arsredovisning_narratives: unknown }
type BillingEventRow = { id: string; event_type: string; amount_excl_vat: number | string | null; currency: string; created_at: string }
type ChangeRequestRow = { id: string; subscription_id: string; effective_at: string | null; request_type: 'change_plan' | 'cancel_subscription'; status: string; requested_at: string; target_plan_version_id: string | null }
type StripeInvoiceRow = { id: string; status: string | null; currency: string; amount_excl_vat: number | string | null; tax_amount: number | string | null; amount_incl_vat: number | string | null; hosted_invoice_url: string | null; invoice_pdf_url: string | null; invoice_date: string | null }
type BankgiroRow = { id: string; status: string; provider_setup_status: string | null; documents_status: string | null; updated_at: string }

const money = (value: number | string, currency = 'SEK') => new Intl.NumberFormat('sv-SE', { style: 'currency', currency, maximumFractionDigits: 2 }).format(Number(value))
const date = (value: string | null) => value ? stockholmToday(new Date(value)) : '–'

function versionVat(version: VersionRow) {
  return catalogueVat(version.price_excl_vat, version.stripe_tax_behavior, version.vat_rate)
}

function versionPrice(version: VersionRow) {
  if (!/^[a-z]{3}$/i.test(version.currency) || !Number.isFinite(Number(version.price_excl_vat))) return 'Pris saknas'
  const vat = versionVat(version)
  if (version.stripe_tax_behavior === 'inclusive' && !vat) return 'Pris inklusive moms behöver bekräftas'
  const amount = vat?.inclusive ? vat.gross : version.price_excl_vat
  const interval = version.billing_interval === 'year' ? 'årsvis' : 'månadsvis'
  return `${money(amount, version.currency)} ${vat?.inclusive ? 'inkl.' : 'exkl.'} moms · ${interval}`
}

function periodLabel(subscription: SubscriptionRow, now: number) {
  const period = subscription.current_period_end
  if (subscription.status !== 'trialing') {
    if (period && Date.parse(period) <= now) return `senast registrerade period slutade ${date(period)}`
    return period ? `nuvarande period slutar ${date(period)}` : 'periodens slutdatum behöver bekräftas'
  }
  // The Stripe sync records the trial boundary as current_period_end. Other
  // subscriptions can have a separate trial_ends_at. Never add list-price days.
  const trial = subscription.trial_ends_at
  if ((!trial && !period) || (trial && period && Date.parse(trial) !== Date.parse(period))) {
    return 'Provperiodens slutdatum behöver bekräftas. Kontakta Nordklart.'
  }
  const end = trial ?? period
  return end && Date.parse(end) <= now
    ? `Provperioden slutade ${date(end)}. Kontrollera att abonnemanget har uppdaterats.`
    : `Provperioden slutar ${date(end)}`
}

const statusLabel = (status?: string | null) => {
  const labels: Record<string, string> = {
    active: 'Aktiv',
    paid: 'Betald',
    fulfilled: 'Slutförd',
    pending: 'Väntar',
    past_due: 'Betalning saknas',
    paused: 'Pausad',
    trialing: 'Provperiod',
    cancelled: 'Avslutad',
    failed: 'Misslyckad',
    submitted: 'Inskickad',
    under_review: 'Under granskning',
    needs_information: 'Behöver kompletteras',
    provider_setup: 'Aktivering',
  }
  return labels[status ?? ''] ?? status ?? '–'
}

const grantLabel = (grantType: string) => {
  if (grantType === 'complimentary_full_access') return 'Full Access · kostnadsfri'
  if (grantType === 'complimentary_bankgiro') return 'Kostnadsfri Bankgiroåtkomst'
  return 'Särskild åtkomst'
}

const invoicesPerPage = 20
const purchasesPerPage = 20

function historyPage(value?: string) {
  return typeof value === 'string' && /^[1-9]\d{0,7}$/.test(value) ? Number(value) : 1
}

function invoiceLabel(invoice: StripeInvoiceRow) {
  if (invoice.status === 'draft') return 'Utkast'
  const labels: Record<string, string> = {
    open: 'Öppen',
    paid: 'Betald',
    void: 'Makulerad',
    uncollectible: 'Osäker fordran',
  }
  const status = invoice.status && Object.hasOwn(labels, invoice.status) ? labels[invoice.status] : 'Status okänd'
  return invoice.invoice_date ? `${status} · Fakturadatum ${date(invoice.invoice_date)}` : status
}

// billing_events mixes earlier internal names, normalized subscription
// and invoice statuses and original provider events. A notification in this
// timeline does not determine the current refund balance or access rights.
const billingEventLabels: Record<string, string> = {
  checkout_session_completed: 'Betalning bekräftad',
  customer_subscription_created: 'Abonnemang startat',
  customer_subscription_updated: 'Abonnemang uppdaterat',
  customer_subscription_deleted: 'Abonnemang avslutat',
  invoice_paid: 'Faktura betald',
  invoice_payment_failed: 'Fakturabetalning misslyckades',
  one_time_purchase_paid: 'Engångsköp betalt',
  'stripe.checkout.base_replacement_review': 'Abonnemangsköp markerat för avstämning',
  'stripe.checkout.completed': 'Beställning registrerad',
  'stripe.checkout.expired': 'Betalningslänk utgången',
  'checkout.session.completed': 'Kassans status uppdaterad',
  'checkout.session.async_payment_failed': 'Fördröjd betalning misslyckades',
  'checkout.session.async_payment_succeeded': 'Fördröjd betalning bekräftad',
  'refund.created': 'Återbetalning skapad',
  'refund.updated': 'Återbetalning uppdaterad',
  'refund.failed': 'Återbetalning misslyckades',
  'charge.refund.updated': 'Återbetalning uppdaterad',
  'charge.refunded': 'Besked om återbetalning',
  'charge.dispute.created': 'Betalningstvist öppnad',
  'charge.dispute.closed': 'Betalningstvist avslutad',
  'stripe.invoice.draft': 'Fakturautkast',
  'stripe.invoice.open': 'Öppen faktura',
  'stripe.invoice.paid': 'Faktura betald',
  'stripe.invoice.payment_failed': 'Fakturabetalning misslyckades',
  'stripe.invoice.void': 'Faktura makulerad',
  'stripe.invoice.uncollectible': 'Faktura markerad som osäker fordran',
  'stripe.invoice.updated': 'Faktura uppdaterad',
  'stripe.subscription.trialing': 'Provperiod pågår',
  'stripe.subscription.active': 'Aktivt abonnemang',
  'stripe.subscription.past_due': 'Förfallen abonnemangsbetalning',
  'stripe.subscription.paused': 'Abonnemang pausat',
  'stripe.subscription.cancelled': 'Abonnemang avslutat',
  'stripe.subscription.expired': 'Abonnemang utgånget',
}

type CheckoutReturn = {
  status: string
  payment_status: string | null
  amount_incl_vat: number | string | null
  gross_paid_minor: number | string
  refunded_minor: number | string
}

const uncertainPayment = 'Betalningsstatus kunde inte kontrolleras. Ladda om sidan innan du betalar igen.'

// An old cancellation tab can outlive a successful retry on the same link.
// Report only this checkout's latest settlement, never infer current access.
function checkoutReturnMessage(row: CheckoutReturn, leftCheckout: boolean) {
  const gross = minorUnits(row.gross_paid_minor)
  const refunded = minorUnits(row.refunded_minor)
  if (gross === null || refunded === null || refunded > gross) return uncertainPayment

  if (row.status === 'completed') {
    // Unlike the cumulative refund, the stored gross must still match
    // the original settlement (numeric(12,2)), down to the last öre.
    const total = row.amount_incl_vat
    if (total != null && (!/^\d{1,10}(?:\.\d{1,2})?$/.test(String(total)) || amountToMinorUnits(total) !== gross)) {
      return uncertainPayment
    }
    // The gross counter defaults to zero. A 'paid' trial needs a confirmed total.
    if (gross === 0 && (row.payment_status === 'no_payment_required' || (row.payment_status === 'paid' && total != null))) {
      return 'Beställningen är registrerad. Ingen betalning krävdes i kassan. Kontrollera villkoren för beställningen.'
    }
    if (row.payment_status !== 'paid' || gross === 0) return uncertainPayment
    if (refunded === gross) return 'Hela beloppet har återbetalats enligt det senaste beskedet.'
    if (refunded > 0) return 'En del av beloppet har återbetalats enligt det senaste beskedet.'
    return 'Betalningen är registrerad. Kontrollera beställningen nedan. Kontakta Nordklart om den saknas.'
  }

  if (gross > 0) return uncertainPayment
  const unpaid = row.payment_status === null || row.payment_status === 'unpaid'
  if (row.status === 'failed' && (unpaid || row.payment_status === 'failed')) {
    return 'Betalningsförsöket misslyckades. Kontrollera om du redan har gjort ett nytt köp innan du försöker igen.'
  }
  if (!unpaid) return uncertainPayment
  if (row.status === 'expired') return 'Betalningslänken har löpt ut. Kontrollera om du redan har gjort ett nytt köp innan du försöker igen.'
  if (row.status !== 'open' && row.status !== 'created') return uncertainPayment

  // 'unpaid' can mean an asynchronous payment was submitted. Do not
  // suggest resuming it while waiting for the final provider event.
  if (leftCheckout && row.status === 'open' && row.payment_status === null) {
    return 'Du lämnade betalningen. Kontrollera först om du redan har betalat. Om ingen betalning pågår kan du välja samma tjänst igen för att se om köpet kan återupptas. Vid bokslutsköp väljer du också samma räkenskapsår.'
  }
  return 'Vi väntar på besked om beställningen. Ladda om sidan för att kontrollera status innan du betalar igen.'
}

export default async function BillingSettingsPage({ searchParams }: { searchParams: Promise<{ checkout?: string; checkout_id?: string; feature?: string; return_to?: string; invoice_page?: string; purchase_page?: string }> }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const companyId = await getActiveCompanyId(supabase, user.id)
  if (!companyId) redirect('/onboarding')
  const canManageBilling = await canManageCompanyBilling(supabase, user.id, companyId)
  const query = await searchParams
  const checkoutReturn = query.checkout === 'success' || query.checkout === 'cancelled'
  const checkoutId = checkoutReturn ? z.string().uuid().safeParse(query.checkout_id).data : null
  const requestedFeatureCode = typeof query.feature === 'string' && /^[a-z0-9_.-]{1,120}$/i.test(query.feature)
    ? query.feature
    : null
  const invoicePage = historyPage(query.invoice_page)
  const invoiceOffset = (invoicePage - 1) * invoicesPerPage
  const throughDate = stockholmToday()

  const [
    subscriptionsRes,
    subscriptionHistoryRes,
    itemsRes,
    grantsRes,
    purchasesRes,
    periodsRes,
    eventsRes,
    bankgiroRes,
    profileRes,
    plansRes,
    productsRes,
    versionsRes,
    invoicesRes,
    baseFeatureAccess,
    yearEndAccess,
    bankgiroAccess,
    reviewRes,
    returnedCheckout,
  ] = await Promise.all([
    supabase.from('company_subscriptions')
      .select('id,plan_version_id,status,starts_at,current_period_end,trial_ends_at,grace_ends_at,external_provider,cancel_at_period_end')
      .eq('company_id', companyId).in('status', ['trialing', 'active', 'past_due', 'paused'])
      .order('created_at', { ascending: false }).limit(1),
    supabase.from('company_subscriptions').select('id').eq('company_id', companyId).limit(1),
    // A mirrored base-plan item lives in the same table. Filter before
    // fetching so ended agreements cannot displace an older active add-on.
    supabase.from('company_subscription_items')
      .select('id,plan_version_id,status,current_period_end,grace_ends_at,quantity', { count: 'exact' })
      .eq('company_id', companyId).eq('item_type', 'addon').in('status', ['trialing', 'active', 'past_due', 'paused'])
      .order('created_at', { ascending: false }).order('id', { ascending: true }),
    supabase
      .from('commercial_access_grants')
      .select('id,grant_type,status,starts_at,expires_at')
      .eq('company_id', companyId)
      .in('status', ['active', 'scheduled'])
      .lte('starts_at', 'now')
      .or('expires_at.is.null,expires_at.gt.now')
      .order('created_at', { ascending: false })
      .limit(20),
    // Both the purchase decision and prior-year review need the complete
    // company history, independently of which page of receipts is visible.
    countedRows<PurchaseRow>(({ from, to }) => supabase.from('one_time_purchases')
      .select('id,paid_at,purchase_type,status,access_starts_at,access_expires_at,permanent_access,access_revoked_at,revocation_reason,price_excl_vat,gross_paid_minor,refunded_minor,currency,fiscal_period_id,created_at', { count: 'exact' })
      .eq('company_id', companyId).order('created_at', { ascending: false }).order('id', { ascending: false })
      .range(from, to)).catch(() => null),
    countedRows<PeriodRow>(({ from, to }) => supabase.from('fiscal_periods')
      .select('id,name,period_start,period_end,arsredovisning_narratives(report_framework)', { count: 'exact' })
      .eq('company_id', companyId).eq('arsredovisning_narratives.company_id', companyId)
      .lte('period_end', throughDate).order('period_end', { ascending: false }).order('id', { ascending: false })
      .range(from, to)).catch(() => null),
    supabase.from('billing_events').select('id,event_type,amount_excl_vat,currency,created_at').eq('company_id', companyId).order('created_at', { ascending: false }).limit(12),
    supabase.from('bankgiro_applications').select('id,status,provider_setup_status,documents_status,updated_at').eq('company_id', companyId).order('updated_at', { ascending: false }).limit(1),
    supabase.from('company_billing_profiles').select('stripe_customer_id').eq('company_id', companyId).maybeSingle(),
    // Load the whole catalog (including archived plans) so the CURRENT
    // subscription always renders its plan name — purchase filtering
    // happens separately below.
    supabase.from('platform_price_plans').select('id,product_id,code,name,description,status,is_public,audience_type').order('sort_order', { ascending: true }),
    supabase.from('platform_products').select('id,code,product_type,status,stripe_tax_code').eq('status', 'active').order('sort_order', { ascending: true }),
    supabase.from('platform_plan_versions').select('id,plan_id,price_excl_vat,vat_rate,currency,billing_interval,stripe_price_id,stripe_product_id,stripe_tax_behavior,trial_days,status,effective_from,grace_days').in('status', ['active', 'scheduled', 'retired']).order('effective_from', { ascending: false }),
    // Match the company/date index. Use one extra row to detect another
    // page, with a stable tie-breaker for simultaneous invoices.
    canManageBilling ? supabase.from('stripe_invoice_records')
      .select('id,status,currency,amount_excl_vat,tax_amount,amount_incl_vat,hosted_invoice_url,invoice_pdf_url,invoice_date')
      .eq('company_id', companyId)
      .order('invoice_date', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false }).order('id', { ascending: false })
      .range(invoiceOffset, invoiceOffset + invoicesPerPage) : null,
    checkFeatureAccess(supabase, companyId, NORDKLART_FEATURES.bookkeepingCore),
    checkFeatureAccess(supabase, companyId, NORDKLART_FEATURES.yearEndProjects),
    checkFeatureAccess(supabase, companyId, NORDKLART_FEATURES.bankgiroOperations),
    canManageBilling ? supabase.from('billing_checkout_sessions').select('id')
      .eq('company_id', companyId).eq('base_replacement_review', true).limit(1) : null,
    // A return URL alone establishes neither the active company nor payment.
    canManageBilling && checkoutId ? supabase.from('billing_checkout_sessions')
      .select('status,payment_status,amount_incl_vat,gross_paid_minor,refunded_minor,base_replacement_review')
      .eq('company_id', companyId).eq('id', checkoutId).maybeSingle() : null,
  ])

  const activeSubscription = (subscriptionsRes.data?.[0] ?? null) as SubscriptionRow | null
  const currentItems = (itemsRes.data ?? []) as ItemRow[]
  const activeItems = currentItems.filter(item => item.status !== 'paused')
  const itemsUnavailable = Boolean(itemsRes.error || !itemsRes.data || itemsRes.count !== currentItems.length)
  const itemWarning = 'Tilläggen kunde inte hämtas fullständigt. Ladda om sidan.'
  const grants = (grantsRes.data ?? []) as GrantRow[]
  const purchases = purchasesRes ?? []
  const { purchased, reserved, now } = purchaseSnapshot(purchases)
  const unavailable = purchasesRes === null || periodsRes === null
  const periods = periodsRes ?? []
  const purchasePages = Math.max(1, Math.ceil(purchases.length / purchasesPerPage))
  const purchasePage = Math.min(historyPage(query.purchase_page), purchasePages)
  const purchaseOffset = (purchasePage - 1) * purchasesPerPage
  const historyHref = (anchor: 'fakturor' | 'kop', receipts: number, invoices: number) => {
    const params = new URLSearchParams()
    if (invoices > 1) params.set('invoice_page', String(invoices))
    if (receipts > 1) params.set('purchase_page', String(receipts))
    if (requestedFeatureCode) params.set('feature', requestedFeatureCode)
    return `/settings/billing${params.size ? '?' + params : ''}#${anchor}`
  }
  const invoiceHref = (page: number) => historyHref('fakturor', purchasePage, page)
  const events = eventsRes.error ? null : eventsRes.data as BillingEventRow[] | null
  const bankgiro = ((bankgiroRes.data ?? []) as BankgiroRow[])[0] ?? null
  const plans = (plansRes.data ?? []) as PlanRow[]
  const products = (productsRes.data ?? []) as ProductRow[]
  const versions = (versionsRes.data ?? []) as VersionRow[]
  const invoices = invoicesRes?.error ? null : invoicesRes?.data as StripeInvoiceRow[] | null | undefined

  const planById = new Map(plans.map((plan) => [plan.id, plan]))
  const productById = new Map(products.map((product) => [product.id, product]))
  const versionById = new Map(versions.map((version) => [version.id, version]))
  const currentVersion = activeSubscription?.plan_version_id ? versionById.get(activeSubscription.plan_version_id) : null
  const currentPlan = currentVersion ? planById.get(currentVersion.plan_id) : null
  const activeBase = Boolean(activeSubscription && ['trialing', 'active'].includes(activeSubscription.status))
  // Keep the existing contract and cancellation controls visible while a
  // renewal event is pending. Only offers require the current time window.
  const canOrderAddon = activeSubscription ? allowsAddonPurchase(activeSubscription, now) : false
  // Effective-window filtering is performed by PostgreSQL above. The base
  // capability itself comes from the authoritative resolver so a manual
  // entitlement, partner grant or repaired Full Access grant behaves exactly
  // like the route and navigation gates.
  const activeGrants = grants
  const hasComplimentaryFullAccess = activeGrants.some((grant) => grant.grant_type === 'complimentary_full_access')
  const hasBaseCommercialAccess = activeBase || hasComplimentaryFullAccess || baseFeatureAccess.allowed
  const upcomingVersion = currentVersion
    ? versions.findLast((version) => version.plan_id === currentVersion.plan_id && version.status === 'scheduled' && Date.parse(version.effective_from) > now) ?? null
    : null

  // Base plans are audience-scoped: a byrå's own subscription company buys
  // agency plans, everyone else buys company plans. Add-ons and one-time
  // products are audience-neutral SKUs.
  const [{ data: agencyRow }, { data: companyRow }, changeRequestsRes] = await Promise.all([
    supabase.from('agencies').select('id').eq('company_id', companyId).maybeSingle(),
    supabase.from('companies').select('name,entity_type,accounting_framework').eq('id', companyId).maybeSingle(),
    // Keep the latest outcome even if scheduling failed. An older failure
    // must not resurface after a later request was successfully applied.
    activeSubscription && canManageBilling
      ? supabase.from('company_subscription_change_requests')
        .select('id,subscription_id,request_type,status,requested_at,target_plan_version_id,effective_at')
        .eq('company_id', companyId).eq('subscription_id', activeSubscription.id)
        .order('requested_at', { ascending: false }).limit(1)
      : { data: [], error: null },
  ])
  const changeRequests = (changeRequestsRes.data ?? []) as ChangeRequestRow[]
  const buyerAudience = agencyRow ? 'agency' : 'company'
  const companyName = (companyRow as { name?: string } | null)?.name ?? null

  const checkoutConfigured = isStripeCheckoutConfigured()
  const bankgiroProblem = bankgiroPurchaseProblem(bankgiroAccess)
  const purchasablePlans = versions
    .map((version) => {
      const plan = planById.get(version.plan_id)
      const product = plan ? productById.get(plan.product_id) : null
      if (!plan || !product || version.status !== 'active') return null
      // Only currently sold plans are purchasable — archived/paused plans
      // remain loaded above solely so existing subscriptions render names.
      if (plan.status !== 'active' || plan.audience_type === 'internal') return null
      if (product.product_type === 'addon' && isFeatureAddon(plan.code)) {
        if (isBankgiroOffer(plan.code) && bankgiroProblem) return null
        const codes = equivalentAddonCodes(plan.code)
        if (itemsUnavailable || currentItems.some(item => {
          const contract = versionById.get(item.plan_version_id)
          return contract && codes.includes(planById.get(contract.plan_id)?.code ?? '')
        })) return null
      }
      if (product.product_type === 'subscription') {
        // Public base plans matching the buyer's audience. Plans without an
        // audience (legacy/internal) are not self-service purchasable.
        if (plan.is_public !== true) return null
        if (plan.audience_type !== buyerAudience && plan.audience_type !== 'both') return null
      }
      const subscription = product.product_type === 'subscription'
      const price = stripeCataloguePrice({
        priceId: version.stripe_price_id, productId: version.stripe_product_id,
        amount: version.price_excl_vat, currency: version.currency, interval: version.billing_interval,
        taxBehavior: version.stripe_tax_behavior, vatRate: version.vat_rate, taxCode: product.stripe_tax_code,
      })
      // Checkout checks the entire company history, including ended subscriptions.
      const trialDays = subscription && !subscriptionsRes.error && !subscriptionHistoryRes.error && validTrialDays(version.trial_days)
        ? activeSubscription || subscriptionHistoryRes.data?.length ? 0 : version.trial_days
        : null
      return {
        id: version.id,
        name: plan.name,
        description: plan.description,
        productType: product.product_type,
        productCode: product.code,
        planCode: plan.code,
        billingInterval: version.billing_interval,
        price: Number(version.price_excl_vat),
        currency: version.currency,
        // The catalogue price is independent of payment-provider readiness.
        vat: versionVat(version),
        priceIncludesVat: version.stripe_tax_behavior === 'inclusive',
        trialDays,
        stripeReady: checkoutConfigured && Boolean(price)
          && (product.product_type === 'one_time') === (version.billing_interval === 'one_time')
          && (!subscription || trialDays !== null),
      }
    })
    .filter((plan): plan is NonNullable<typeof plan> => Boolean(plan))

  // A locked feature deep-link recommends a product that actually contains
  // that feature. Full Access is checked through the same authoritative RPC;
  // an already-allowed feature never prompts the company to buy a plan.
  let requestedFeatureName: string | null = null
  let requestedPlanVersionId: string | null = null
  if (requestedFeatureCode) {
    const currentAccess = requestedFeatureCode === NORDKLART_FEATURES.bankgiroOperations
      ? bankgiroAccess : await checkFeatureAccess(supabase, companyId, requestedFeatureCode)
    if (!currentAccess.allowed && currentAccess.reason !== 'database_error' && currentAccess.reason !== 'provisioning_pending') {
      const { data: feature } = await supabase
        .from('platform_features')
        .select('id,name')
        .eq('code', requestedFeatureCode)
        .maybeSingle()

      if (feature) {
        requestedFeatureName = String(feature.name)
        const purchasableVersionIds = purchasablePlans.map((plan) => plan.id)
        if (purchasableVersionIds.length > 0) {
          const { data: featurePlans } = await supabase
            .from('platform_plan_version_features')
            .select('plan_version_id')
            .eq('feature_id', feature.id)
            .eq('enabled', true)
            .in('plan_version_id', purchasableVersionIds)

          const matchingIds = new Set((featurePlans ?? []).map((row) => String(row.plan_version_id)))
          const matchingPlans = purchasablePlans
            .filter(plan => {
              if (!matchingIds.has(plan.id) || !plan.stripeReady) return false
              if (plan.productType === 'subscription') {
                if (!activeSubscription) return !hasBaseCommercialAccess
                return activeBase && !activeSubscription.cancel_at_period_end && plan.id !== activeSubscription.plan_version_id
              }
              if (plan.productType === 'addon') return canOrderAddon && (!hasComplimentaryFullAccess || isBankgiroOffer(plan.planCode))
              return plan.productCode === 'year_end' && !yearEndAccess.allowed && yearEndAccess.reason !== 'database_error'
                && !unavailable && !hasComplimentaryFullAccess
            })
            .sort((a, b) => a.price - b.price)

          const preferredType = requestedFeatureCode.startsWith('bankgiro.')
            ? 'addon'
            : requestedFeatureCode.startsWith('year_end.')
              ? 'one_time'
              : activeBase
                ? 'addon'
                : 'subscription'

          requestedPlanVersionId = matchingPlans.find((plan) => plan.productType === preferredType)?.id
            ?? matchingPlans[0]?.id
            ?? null
        }
      }
    }
  }

  // Signup plan intent: the plan chosen on /priser is stored on the signup
  // draft (signup_drafts.selected_plan_version_id) and honored here — the
  // one place where payment actually happens. Never auto-charges; it only
  // pre-selects the plan in the purchase UI.
  let preselectedPlanVersionId: string | null = requestedPlanVersionId
  // Never label a signup choice as a recommendation for an unrelated
  // locked feature if the feature lookup yields no purchasable match.
  if (!requestedFeatureCode && !hasBaseCommercialAccess && canManageBilling) {
    const { data: draft } = await createServiceClient()
      .from('signup_drafts')
      .select('selected_plan_version_id')
      .eq('claimed_by_user_id', user.id)
      .eq('provisioned_company_id', companyId)
      .not('selected_plan_version_id', 'is', null)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    const draftVersionId = (draft as { selected_plan_version_id?: string | null } | null)?.selected_plan_version_id ?? null
    if (draftVersionId && purchasablePlans.some((plan) => plan.id === draftVersionId)) {
      preselectedPlanVersionId = draftVersionId
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {reviewRes?.data?.length || returnedCheckout?.data?.base_replacement_review ? (
        <div role="alert" className="rounded-2xl border border-warning/30 bg-warning/10 px-5 py-4 text-sm text-warning-foreground">
          Ett abonnemangsköp behöver stämmas av eftersom ett annat abonnemang redan finns. Kontakta Nordklart innan du betalar igen.
        </div>
      ) : reviewRes?.error || returnedCheckout?.error ? (
        <div role="alert" className="rounded-2xl border border-warning/30 bg-warning/10 px-5 py-4 text-sm text-warning-foreground">
          {uncertainPayment}
        </div>
      ) : checkoutReturn && !returnedCheckout?.data ? (
        <div role="alert" className="rounded-2xl border border-warning/30 bg-warning/10 px-5 py-4 text-sm text-warning-foreground">
          Betalningen kunde inte kopplas till det aktiva företaget. Kontrollera företaget och betalningsstatus innan du försöker igen.
        </div>
      ) : returnedCheckout?.data ? (
        <div role="status" className="rounded-2xl border bg-muted px-5 py-4 text-sm">
          {checkoutReturnMessage(returnedCheckout.data, query.checkout === 'cancelled')}
        </div>
      ) : null}

      <section className="rounded-[1.75rem] border bg-card p-6 shadow-sm md:p-8">
        <p className="text-sm font-medium text-primary">Plan och tjänster</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">Hantera Nordklart för ditt företag</h1>
        <p className="mt-3 max-w-3xl text-muted-foreground">Se aktiv plan, tillägg, bokslutsköp och Bankgiro-status på ett ställe. Du ser planerade ändringar och datum under Abonnemang och tillägg.</p>
        <div className="mt-6 grid gap-4 md:grid-cols-3">
          <div className="rounded-2xl border bg-background/70 p-5">
            <p className="text-sm text-muted-foreground">Basplan</p>
            <p className="mt-1 text-lg font-semibold">
              {subscriptionsRes.error ? 'Abonnemanget kunde inte kontrolleras' : activeSubscription
                ? currentPlan?.name ?? 'Befintligt abonnemang'
                : hasComplimentaryFullAccess ? 'Full Access · kostnadsfri' : 'Ingen aktiv basplan'}
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              {subscriptionsRes.error ? 'Ladda om sidan innan du väljer en plan.' : activeSubscription
                ? `${currentVersion ? versionPrice(currentVersion) : 'Avtalspriset kunde inte hämtas'} · ${periodLabel(activeSubscription, now)}`
                : hasComplimentaryFullAccess
                  ? 'Alla ordinarie Nordklart-funktioner är aktiva utan abonnemangsplan. Bankgiro kräver separat åtkomst.'
                  : 'Välj en plan för löpande Nordklart-tjänster.'}
            </p>
            {activeSubscription?.status === 'past_due' && activeSubscription.grace_ends_at && (
              <p className="mt-2 text-xs font-medium text-warning-foreground">Betalning saknas. Tillgång gäller till {date(activeSubscription.grace_ends_at)}.</p>
            )}
            {activeSubscription?.cancel_at_period_end && (
              <p className="mt-2 text-xs font-medium text-warning-foreground">
                Uppsägning är planerad. {activeSubscription.current_period_end
                  ? `Abonnemanget avslutas ${date(activeSubscription.current_period_end)}.`
                  : 'Slutdatum behöver bekräftas av Nordklart.'}
              </p>
            )}
            {upcomingVersion && !activeSubscription?.cancel_at_period_end && (
              <p className="mt-2 text-xs text-muted-foreground">Nytt listpris {versionPrice(upcomingVersion)} från {date(upcomingVersion.effective_from)}. Ändringar av ditt avtalspris meddelas separat.</p>
            )}
          </div>
          <div className="rounded-2xl border bg-background/70 p-5">
            <p className="text-sm text-muted-foreground">Aktiva tillägg</p>
            <p className="mt-1 text-lg font-semibold">{itemsUnavailable ? '–' : activeItems.length}</p>
            <p className="mt-2 text-sm text-muted-foreground">{itemsUnavailable ? itemWarning : activeItems.length
              ? activeItems.map(item => planById.get(versionById.get(item.plan_version_id)?.plan_id ?? '')?.name ?? 'Tillägg').join(', ')
              : 'Exempelvis Bankgiro hanteras separat från bokföringsplanen.'}</p>
          </div>
          <div className="rounded-2xl border bg-background/70 p-5"><p className="text-sm text-muted-foreground">Särskild åtkomst</p><p className="mt-1 text-lg font-semibold">{activeGrants.length ? 'Aktiv' : 'Ordinarie plan'}</p><p className="mt-2 text-sm text-muted-foreground">{activeGrants.length ? activeGrants.map((grant) => grantLabel(grant.grant_type)).join(', ') : 'Bankgiro hanteras som separat tillägg.'}</p></div>
        </div>
      </section>

      {bankgiroProblem && <div id="bankgiro" role="status" className="scroll-mt-24 rounded-2xl border bg-card p-5 text-sm">
        {bankgiroProblem.message}
        {(bankgiroAccess.allowed || bankgiroAccess.reason === 'provisioning_pending') &&
          <Link className="ml-2 underline" href="/payments/bankgiro">Visa Bankgiro</Link>}
      </div>}

      {canManageBilling ? <BillingActions key={companyId} companyId={companyId} companyEntity={companyRow?.entity_type} companyFramework={companyRow?.accounting_framework} plans={purchasablePlans} yearEndIncluded={yearEndAccess.allowed} yearEndUnavailable={yearEndAccess.reason === 'database_error' || unavailable} fiscalPeriods={periods.map((period) => ({ id: period.id, name: period.name, periodStart: period.period_start, periodEnd: period.period_end, reportFramework: purchaseFramework(period.arsredovisning_narratives, companyRow?.accounting_framework) }))} cancelAtPeriodEnd={activeSubscription?.cancel_at_period_end} hasActiveBaseSubscription={activeBase} canOrderAddon={canOrderAddon} hasBaseCommercialAccess={hasBaseCommercialAccess} hasComplimentaryFullAccess={hasComplimentaryFullAccess} hasStripeCustomer={Boolean(profileRes.data?.stripe_customer_id)} activeSubscriptionId={activeSubscription?.id ?? null} activePlanVersionId={activeSubscription?.plan_version_id ?? null} preselectedPlanVersionId={preselectedPlanVersionId} requestedFeatureName={requestedFeatureName} changeRequestsUnavailable={Boolean(changeRequestsRes.error)} changeRequests={changeRequests.filter(request => request.subscription_id === activeSubscription?.id).map(request => {
        const version = request.target_plan_version_id ? versionById.get(request.target_plan_version_id) : null
        const plan = version ? planById.get(version.plan_id) : null
        return {
          id: request.id, requestType: request.request_type, status: request.status,
          requestedAt: request.requested_at, targetPlanVersionId: request.target_plan_version_id,
          effectiveAt: request.effective_at,
          target: version && plan ? {
            name: plan.name, price: Number(version.price_excl_vat), vat: versionVat(version),
            priceIncludesVat: version.stripe_tax_behavior === 'inclusive',
            currency: version.currency, billingInterval: version.billing_interval,
          } : null,
        }
      })} companyName={companyName} yearEndPurchasedPeriodIds={purchased} yearEndReservedPeriodIds={reserved} /> : <section className="rounded-2xl border bg-card p-5 text-sm text-muted-foreground">Endast företagets ägare eller administratör kan ändra abonnemang och betalning.</section>}

      <section className="rounded-3xl border bg-card p-5 shadow-sm"><h2 className="text-xl font-semibold">Aktiva tjänster och åtkomst</h2><div className="mt-4 grid gap-3 lg:grid-cols-2"><div className="rounded-2xl border bg-background/60 p-4"><p className="font-medium">Tillägg</p><div className="mt-3 space-y-2">
        {itemsUnavailable ? <p className="text-sm text-muted-foreground">{itemWarning}</p> : currentItems.map(item => {
          const version = versionById.get(item.plan_version_id)
          const plan = version ? planById.get(version.plan_id) : null
          return (
            <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 text-sm">
              <div>
                <span>{plan?.name ?? 'Tillägg'}</span>
                <p className="text-muted-foreground">
                  Antal {Number(item.quantity).toLocaleString('sv-SE')} · {version
                    ? `Pris per enhet ${versionPrice(version)}` : 'Avtalspriset kunde inte hämtas'}
                </p>
              </div>
              <span className="text-muted-foreground">{item.status === 'paused'
                ? 'Pausat. Kontakta Nordklart för att återuppta tillägget.'
                : item.status === 'past_due' && item.grace_ends_at
                ? `Tillgång till ${date(item.grace_ends_at)}` : `Period till ${date(item.current_period_end)}`}</span>
            </div>
          )
        })}
        {!itemsUnavailable && currentItems.length === 0 ? <p className="text-sm text-muted-foreground">Inga aktiva tillägg.</p> : null}
      </div></div><div className="rounded-2xl border bg-background/60 p-4"><p className="font-medium">Gratis- och partneråtkomst</p><div className="mt-3 space-y-2">{activeGrants.map((grant) => <div key={grant.id} className="flex items-center justify-between gap-3 text-sm"><span>{grantLabel(grant.grant_type)}</span><span className="text-muted-foreground">{grant.expires_at ? `Gäller till ${date(grant.expires_at)}` : 'Utan slutdatum'}</span></div>)}{activeGrants.length === 0 ? <p className="text-sm text-muted-foreground">Ingen separat kostnadsfri åtkomst.</p> : null}</div></div></div></section>

      <div className="grid gap-5 lg:grid-cols-2">
        <PurchaseHistory purchases={purchases.slice(purchaseOffset, purchaseOffset + purchasesPerPage)}
          periods={periods} companyId={companyId} companyName={companyName} entity={companyRow?.entity_type}
          unavailable={unavailable} now={now}
          pagination={purchasePages > 1 ? {
            current: purchasePage, pages: purchasePages,
            newer: purchasePage > 1 ? historyHref('kop', purchasePage - 1, invoicePage) : null,
            older: purchasePage < purchasePages ? historyHref('kop', purchasePage + 1, invoicePage) : null,
          } : undefined} />
        <section className="rounded-3xl border bg-card p-5 shadow-sm"><div className="flex items-center gap-2"><CheckCircle2 className="h-5 w-5 text-primary" /><h2 className="text-xl font-semibold">Bankgiro och Autogiro</h2></div><div className="mt-4 rounded-2xl border bg-background/60 p-4"><p className="font-medium">{bankgiro ? `Ansökan: ${statusLabel(bankgiro.status)}` : 'Ingen ansökan ännu'}</p><p className="mt-1 text-sm text-muted-foreground">{bankgiro ? `Underlag: ${statusLabel(bankgiro.documents_status)} · Aktivering: ${statusLabel(bankgiro.provider_setup_status)}` : 'Bankgiro är ett separat tillägg. Bokföringsplanen aktiverar inte Bankgiro automatiskt.'}</p><Button className="mt-4" asChild variant="secondary"><Link href="/payments/bankgiro">Visa Bankgiro</Link></Button></div></section>
      </div>

      <section id="fakturor" className="scroll-mt-24 rounded-3xl border bg-card p-5 shadow-sm">
        <div className="flex items-center gap-2">
          <ReceiptText className="h-5 w-5 text-primary" />
          <h2 className="text-xl font-semibold">Fakturor och moms</h2>
        </div>
        <div className="mt-4 space-y-3">
          {!canManageBilling ? (
            <p className="text-sm text-muted-foreground">Du behöver behörighet att hantera företagets fakturering för att se fakturorna.</p>
          ) : !invoices ? (
            <p role="alert">Fakturorna kunde inte hämtas. Ladda om sidan.</p>
          ) : invoices.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {invoicePage === 1 ? 'Inga fakturor ännu.' : <>Sidan saknar fakturor. <Link href={invoiceHref(1)} className="underline">Till första sidan</Link></>}
            </p>
          ) : <>
            {invoices.slice(0, invoicesPerPage).map(invoice => (
              <div key={invoice.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-background/60 p-4">
                <div>
                  <p className="font-medium">{invoiceLabel(invoice)}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Exkl. moms {invoice.amount_excl_vat === null ? '–' : money(invoice.amount_excl_vat, invoice.currency)} · Moms {invoice.tax_amount === null ? '–' : money(invoice.tax_amount, invoice.currency)} · Inkl. moms {invoice.amount_incl_vat === null ? '–' : money(invoice.amount_incl_vat, invoice.currency)}
                  </p>
                </div>
                <div className="flex gap-2">
                  {invoice.hosted_invoice_url && <Button size="sm" variant="outline" asChild><a href={invoice.hosted_invoice_url} target="_blank" rel="noreferrer">Visa</a></Button>}
                  {invoice.invoice_pdf_url && <Button size="sm" variant="outline" asChild><a href={invoice.invoice_pdf_url} target="_blank" rel="noreferrer">PDF</a></Button>}
                </div>
              </div>
            ))}
            {(invoicePage > 1 || invoices.length > invoicesPerPage) && (
              <nav aria-label="Fakturasidor" className="flex flex-wrap items-center gap-3 text-sm">
                {invoicePage > 1 && <Link prefetch={false} className="underline" href={invoiceHref(invoicePage - 1)}>Nyare fakturor</Link>}
                <span>Sida {invoicePage}</span>
                {invoices.length > invoicesPerPage && <Link prefetch={false} className="underline" href={invoiceHref(invoicePage + 1)}>Äldre fakturor</Link>}
              </nav>
            )}
          </>}
        </div>
      </section>

      <section className="rounded-3xl border bg-card p-5 shadow-sm">
        <div className="flex items-center gap-2">
          <CircleAlert className="h-5 w-5 text-primary" />
          <h2 className="text-xl font-semibold">Senaste betalningshändelser</h2>
        </div>
        <div className="mt-4 space-y-3">
          {!events ? (
            <p role="alert">Betalningshändelserna kunde inte hämtas. Ladda om sidan.</p>
          ) : events.length === 0 ? (
            <p className="text-sm text-muted-foreground">Inga betalningshändelser ännu.</p>
          ) : events.map(event => (
            <div key={event.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-background/60 p-4">
              <div>
                <span className="text-sm font-medium">
                  {Object.hasOwn(billingEventLabels, event.event_type) ? billingEventLabels[event.event_type] : 'Betalningshändelse'}
                </span>
                <p className="mt-1 text-xs text-muted-foreground">Registrerad {date(event.created_at)}</p>
              </div>
              <span className="text-sm font-medium">
                {event.amount_excl_vat === null ? '–' : money(event.amount_excl_vat, event.currency) + ' exkl. moms'}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
