import { equivalentAddonCodes, isFeatureAddon } from '@/lib/billing/addon-offer'
import { bankgiroPurchaseProblem, isBankgiroOffer } from '@/lib/billing/bankgiro-offer'
import { isDeepStrictEqual } from 'node:util'
import { frameworkHistoryProblem } from '@/lib/bokslut/arsredovisning/framework-history'
import { ADDON_SHORT_WINDOW_MESSAGE, addonPeriodEnd, addonWindowTooShort, allowsAddonPurchase, validTrialDays, type AddonBasePeriod } from '@/lib/billing/trial'
import { assessFramework, FrameworkAssessmentSchema } from '@/lib/bokslut/arsredovisning/framework-assessment'
import { stockholmToday } from '@/lib/dates/stockholm'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { canManageCompanyBilling } from '@/lib/billing/access'
import { checkFeatureAccess } from '@/lib/platform/entitlements'
import { expiredYearEndPurchase, purchaseFramework } from '@/lib/billing/year-end-purchase'
import { stripePriceMatchesPlan, reconcileCheckout, expireStripeCheckoutSession, createStripeCheckoutSession, createStripeCustomer, isStripeCheckoutConfigured, StripeRequestError } from '@/lib/billing/stripe'
import { getActiveCompanyId } from '@/lib/company/context'
import { createServiceClient } from '@/lib/supabase/server'
import { requireAuth } from '@/lib/auth/require-auth'
import { checkDurableRateLimit } from '@/lib/auth/rate-limit-durable'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const CheckoutRequest = z.object({
  companyId: z.string().uuid(),
  planVersionId: z.string().uuid(),
  externalCompletion: z.literal(true).optional(),
  frameworkAssessment: FrameworkAssessmentSchema.optional(),
  fiscalPeriodId: z.string().uuid().optional(),
  newFiscalPeriod: z.object({start: z.iso.date(), end: z.iso.date(), confirmCreation: z.literal(true)}).optional(),
}).refine(value => !(value.fiscalPeriodId && value.newFiscalPeriod))
  .refine(value => !(value.externalCompletion && value.frameworkAssessment))

type YearEndConclusion =
  | { completion: 'external'; version: null; audit_required: null }
  | { completion: 'k2'; version: 'new' | 'previous'; audit_required: boolean }
type YearEndReview = YearEndConclusion & {
  period_id: string
  period_start: string
  period_end: string
}

// Settlement checks the saved quote. A matching live Stripe price alone
// cannot make an inconsistent reservation safe to pay. Older reservations
// without a quote still go through the normal provider checks.
function matchesReservedPrice(quote: unknown, version: {
  stripe_price_id: string
  stripe_tax_behavior: string
  price_excl_vat: number | string
  vat_rate?: number | string | null
}) {
  if (quote === undefined) return true
  if (!quote || typeof quote !== 'object' || Array.isArray(quote)) return false
  const saved = quote as Record<string, unknown>
  const matchesAmount = (value: unknown, expected: unknown) =>
    (typeof value === 'number' || (typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value))) &&
    expected != null && Number.isFinite(Number(value)) && Number(value) === Number(expected)
  return saved.stripe_price_id === version.stripe_price_id &&
    saved.tax_behavior === version.stripe_tax_behavior &&
    matchesAmount(saved.price_excl_vat, version.price_excl_vat) &&
    // Only inclusive unit prices depend on the catalogue VAT rate.
    (saved.tax_behavior !== 'inclusive' || matchesAmount(saved.vat_rate, version.vat_rate))
}

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status })
}

function trialTerms(days: number) {
  if (days === 0) return 'ingen provtid'
  return days === 1 ? '1 dags provtid' : `${days} dagars provtid`
}

function paymentReviewRequired() {
  return jsonError('En tidigare betalning för räkenskapsåret behöver stämmas av. Kontakta Nordklart innan du köper på nytt.', 409)
}

function confirmedExpiry(session: Awaited<ReturnType<typeof expireStripeCheckoutSession>>, sessionId: string, customerId: string) {
  return Boolean(sessionId && customerId) && session?.id === sessionId && session.customer === customerId &&
    session.status === 'expired' && session.payment_status === 'unpaid'
}

function billingAppOrigin(request: Request) {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim() || process.env.APP_URL?.trim()
  if (configured) {
    try {
      return new URL(configured).origin
    } catch {
      // A malformed configuration must not make a browser-provided Origin trusted.
    }
  }
  return new URL(request.url).origin
}

export async function POST(request: Request) {
  const auth = await requireAuth()
  if (auth.error) return auth.error
  const { supabase, user } = auth
  const limit = await checkDurableRateLimit({
    prefix: 'billing:checkout',
    identifier: user.id,
    maxRequests: 20,
    windowMs: 60 * 60 * 1000,
  })
  if (!limit.ok) return limit.response!
  if (!isStripeCheckoutConfigured()) return jsonError('Betalning är inte konfigurerad ännu. Kontakta Nordklart.', 503)

  const parsed = CheckoutRequest.safeParse(await request.json().catch(() => ({})))
  if (!parsed.success) return jsonError('Kontrollera valt företag och vald plan. Ladda om sidan och försök igen.', 422)

  const companyId = await getActiveCompanyId(supabase, user.id)
  if (!companyId) return jsonError('Välj ett företag innan du startar betalning.', 409)
  // The same owner can switch active company on another device. The
  // submitted id is a precondition, never a way to select the billing target.
  if (parsed.data.companyId !== companyId) {
    return jsonError('Du har bytt aktivt företag. Ladda om sidan och kontrollera företaget innan du fortsätter.', 409)
  }
  if (!await canManageCompanyBilling(supabase, user.id, companyId)) {
    return jsonError('Endast företagets ägare eller administratör kan hantera abonnemang.', 403)
  }

  const service = createServiceClient()
  const { data: version, error: versionError } = await service
    .from('platform_plan_versions')
    .select('id, plan_id, status, price_excl_vat, vat_rate, currency, billing_interval, stripe_price_id, stripe_product_id, stripe_tax_behavior, trial_days')
    .eq('id', parsed.data.planVersionId)
    .eq('status', 'active')
    .maybeSingle()
  if (versionError || !version) return jsonError('Den valda planversionen är inte tillgänglig.', 404)
  if (!version.stripe_price_id?.trim()) return jsonError('Planen saknar ett publicerat Stripe-pris. Kontakta Nordklart.', 409)

  const { data: plan, error: planError } = await service
    .from('platform_price_plans')
    .select('id, code, name, product_id, status, is_public, audience_type')
    .eq('id', version.plan_id)
    .maybeSingle()
  if (planError || !plan || plan.status !== 'active') return jsonError('Planen är inte tillgänglig.', 409)
  if (plan.audience_type === 'internal') return jsonError('Planen är inte tillgänglig.', 409)

  const { data: product, error: productError } = await service
    .from('platform_products')
    .select('id, code, product_type, status, stripe_tax_code')
    .eq('id', plan.product_id)
    .maybeSingle()
  if (productError || !product || product.status !== 'active') return jsonError('Produkten är inte tillgänglig.', 409)
  if (!product.stripe_tax_code?.trim()) return jsonError('Produkten saknar momsinställning och kan inte säljas ännu. Kontakta Nordklart.', 409)

  const checkoutKind = product.product_type === 'subscription'
    ? 'subscription'
    : product.product_type === 'addon'
      ? 'addon'
      : 'one_time'

  if (checkoutKind === 'addon' && isBankgiroOffer(plan.code)) {
    const problem = bankgiroPurchaseProblem(await checkFeatureAccess(supabase, companyId, 'bankgiro.operations'))
    if (problem) return jsonError(problem.message, problem.status)
  }

  // A new price version cannot make an existing feature add-on stackable.
  // Check the contract even when its entitlement has temporarily lapsed.
  const featureAddon = checkoutKind === 'addon' && isFeatureAddon(plan.code)
  const addonPurchaseProblem = async () => {
    const { data: item, error } = await service.from('company_subscription_items')
      .select('id,platform_plan_versions!inner(platform_price_plans!inner(code))')
      .eq('company_id', companyId).eq('item_type', 'addon')
      .in('platform_plan_versions.platform_price_plans.code', equivalentAddonCodes(plan.code))
      .in('status', ['trialing', 'active', 'past_due', 'paused']).limit(1).maybeSingle()
    if (error) return jsonError('Företagets tillägg kunde inte kontrolleras. Försök igen senare.', 503)
    if (item) return jsonError('Företaget har redan ett avtal för det här tillägget. Kontrollera tilläggen på faktureringssidan eller kontakta Nordklart.', 409)
    return null
  }
  if (featureAddon) {
    const problem = await addonPurchaseProblem()
    if (problem) return problem
  }

  // Same rule as the billing page: base plans are sold only when public and
  // meant for this buyer (an agency's own company buys agency plans).
  if (checkoutKind === 'subscription') {
    const { data: agencyRow, error: agencyRowError } = await service
      .from('agencies')
      .select('id')
      .eq('company_id', companyId)
      .maybeSingle()
    if (agencyRowError) return jsonError('Betalningsunderlaget kunde inte kontrolleras. Försök igen senare.', 503)
    const buyerAudience = agencyRow ? 'agency' : 'company'
    if (plan.is_public !== true || (plan.audience_type !== buyerAudience && plan.audience_type !== 'both')) {
      return jsonError('Planen är inte tillgänglig för det här företaget.', 409)
    }
  }

  // Trial terms belong to the purchased version. A catalog default can
  // differ after publication and must never override an explicit zero.
  if (checkoutKind === 'subscription' && !validTrialDays(version.trial_days)) {
    return jsonError('Planversionens provtid är ogiltig. Kontakta Nordklart.', 409)
  }

  const basePurchaseProblem = async () => {
    const { data: currentBase, error: currentBaseError } = await service
      .from('company_subscriptions')
      .select('id')
      .eq('company_id', companyId)
      .in('status', ['trialing', 'active', 'past_due', 'paused'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (currentBaseError) return jsonError('Betalningsunderlaget kunde inte kontrolleras. Försök igen senare.', 503)
    if (currentBase) {
      // The Stripe customer portal only covers invoices and payment method.
      // Plan changes go through the reviewed change-request flow on the
      // billing page — point the user there instead of at the portal.
      return jsonError('Det finns redan ett basabonnemang. Begär planbyte eller uppsägning under Abonnemang och tillägg på faktureringssidan.', 409)
    }
    // The billing page may predate a manual entitlement or Full Access grant.
    // These can include bookkeeping without a paid subscription on file.
    const access = await checkFeatureAccess(supabase, companyId, 'bookkeeping.core')
    if (access.reason === 'database_error') {
      return jsonError('Bokföringsåtkomsten kunde inte kontrolleras. Försök igen senare.', 503)
    }
    if (access.allowed) {
      return jsonError('Företaget har redan tillgång till löpande bokföring. Kontrollera din åtkomst på faktureringssidan eller kontakta Nordklart om du behöver en annan plan.', 409)
    }
    return null
  }
  if (checkoutKind === 'subscription') {
    const problem = await basePurchaseProblem()
    if (problem) return problem
  }

  // A returning subscriber is offered zero days even if this plan includes
  // a trial. Keep the comparison and new-checkout calculation identical.
  const offeredTrialDays = async (): Promise<number | null> => {
    if (checkoutKind !== 'subscription' || version.trial_days === 0) return 0
    const { data: previous, error } = await service.from('company_subscriptions')
      .select('id').eq('company_id', companyId).limit(1).maybeSingle()
    if (error) return null
    return previous ? 0 : version.trial_days
  }

  let addonBase: (AddonBasePeriod & { id: string }) | null = null
  const shortWindow = () => jsonError(ADDON_SHORT_WINDOW_MESSAGE, 409)
  const addonUnavailable = () => jsonError('Ett aktivt basabonnemang krävs innan ett tillägg kan beställas. Kontrollera abonnemangsperioden eller kontakta Nordklart.', 409)
  const priceMatches = () => stripePriceMatchesPlan({
    priceId: version.stripe_price_id,
    productId: version.stripe_product_id,
    versionId: version.id,
    amount: version.price_excl_vat,
    vatRate: version.vat_rate,
    currency: version.currency,
    interval: version.billing_interval,
    taxCode: product.stripe_tax_code,
    taxBehavior: version.stripe_tax_behavior,
  })
  // The buyer may already have the URL. A local timeout or period boundary
  // is never enough to release a reservation or infer a failed payment.
  const closeInvalidAddon = async (expectedId?: string) => {
    const pending = () => jsonError('Kontrollera status för den tidigare tilläggsbetalningen med Nordklart innan du beställer igen.', 409)
    try {
      const { data: row, error } = await service.from('billing_checkout_sessions')
        .select('id,company_id,created_by,status,updated_at,checkout_kind,plan_version_id,parent_subscription_id,fiscal_period_id,stripe_checkout_session_id,stripe_customer_id,amount_excl_vat,currency,metadata')
        .eq('company_id', companyId).eq('created_by', user.id).eq('checkout_kind', 'addon')
        .eq('plan_version_id', version.id).is('fiscal_period_id', null).in('status', ['created', 'open']).maybeSingle()
      if (error) return pending()
      if (!row) return expectedId ? pending() : addonUnavailable()
      if (!row.id || (expectedId && row.id !== expectedId) || !row.updated_at || row.company_id !== companyId || row.created_by !== user.id ||
          !['created', 'open'].includes(row.status) || row.checkout_kind !== 'addon' ||
          row.plan_version_id !== version.id || row.fiscal_period_id !== null ||
          !row.parent_subscription_id || (addonBase && row.parent_subscription_id !== addonBase.id) ||
          row.currency !== version.currency || Number(row.amount_excl_vat) !== Number(version.price_excl_vat) ||
          (row.metadata?.checkout_quote?.stripe_price_id != null && row.metadata.checkout_quote.stripe_price_id !== version.stripe_price_id)) {
        return pending()
      }
      const profile = await service.from('company_billing_profiles')
        .select('stripe_customer_id').eq('company_id', companyId).maybeSingle()
      if (profile.error || !row.stripe_customer_id || row.stripe_customer_id !== profile.data?.stripe_customer_id ||
          version.billing_interval === 'one_time' || !await priceMatches()) return pending()
      const prior = await reconcileCheckout({
        checkoutId: row.id, sessionId: row.stripe_checkout_session_id,
        customerId: row.stripe_customer_id, companyId, planVersionId: version.id,
        periodId: null, parentSubscriptionId: row.parent_subscription_id, forAddonExpiry: true,
        priceId: version.stripe_price_id, currency: version.currency, kind: 'addon',
      })
      if (!prior || (row.stripe_checkout_session_id && row.stripe_checkout_session_id !== prior.id)) return pending()

      // A renewal may have arrived while checking the price and the session.
      const { data: parent, error: parentError } = await service.from('company_subscriptions')
        .select('id,company_id,status,starts_at,current_period_end,trial_ends_at')
        .eq('company_id', companyId).eq('id', row.parent_subscription_id).maybeSingle()
      if (parentError || parent?.company_id !== companyId || parent.id !== row.parent_subscription_id) return pending()
      const end = addonPeriodEnd(parent)
      if (prior.status === 'open') {
        const overlong = end != null && prior.expiresAt != null && prior.expiresAt > end
        const ended = ['expired', 'cancelled'].includes(parent.status) || (end != null && end <= Date.now())
        if (!ended && !overlong) return pending()
        const result = await expireStripeCheckoutSession(prior.id)
        if (!confirmedExpiry(result, prior.id, row.stripe_customer_id)) return pending()
      }
      const saved = await service.from('billing_checkout_sessions')
        .update({ status: 'expired', stripe_checkout_session_id: prior.id })
        .eq('company_id', companyId).eq('id', row.id).eq('parent_subscription_id', parent.id)
        .eq('status', row.status).eq('updated_at', row.updated_at).select('id').maybeSingle()
      if (saved.error || saved.data?.id !== row.id) return pending()
      if (allowsAddonPurchase(parent)) {
        if (addonWindowTooShort(end)) return shortWindow()
        return jsonError('Den tidigare länken är inte längre giltig. Du kan nu starta ett nytt tilläggsköp.', 409)
      }
      return jsonError('Den tidigare betalningslänken för tillägget har löpt ut. Kontrollera basabonnemanget innan du beställer igen.', 409)
    } catch {
      return jsonError('Den tidigare tilläggsbetalningen kunde inte kontrolleras. Kontrollera status innan du försöker igen.', 503)
    }
  }

  if (checkoutKind === 'addon') {
    const { data: activeBase, error: activeBaseError } = await service
      .from('company_subscriptions')
      .select('id,status,starts_at,current_period_end,trial_ends_at')
      .eq('company_id', companyId)
      .in('status', ['trialing', 'active', 'past_due', 'paused'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (activeBaseError) return jsonError('Betalningsunderlaget kunde inte kontrolleras. Försök igen senare.', 503)
    addonBase = activeBase
    if (!addonBase || !allowsAddonPurchase(addonBase)) return closeInvalidAddon()
  }
  const parentSubscriptionId = addonBase?.id ?? null
  const baseEnd = addonBase ? addonPeriodEnd(addonBase) : undefined

  // Check before creating a new fiscal period, customer or local reservation.
  try {
    if ((checkoutKind === 'one_time') !== (version.billing_interval === 'one_time') ||
        !await priceMatches()) {
      return jsonError('Priset eller momsinställningen stämmer inte med vald plan. Kontakta Nordklart.', 409)
    }
  } catch {
    return jsonError('Priset och momsinställningen kunde inte verifieras hos Stripe. Försök igen senare.', 503)
  }

  // A slow price lookup can cross the trial or renewal boundary.
  if (addonBase && !allowsAddonPurchase(addonBase)) return closeInvalidAddon()

  let fiscalPeriodId: string | null = null
  let yearEndReview: YearEndReview | undefined
  if (checkoutKind === 'one_time' && product.code === 'year_end') {
    const requestedYear = parsed.data.newFiscalPeriod
    let selectedId = parsed.data.fiscalPeriodId
    if (!selectedId && !requestedYear) return jsonError('Välj vilket räkenskapsår bokslutet gäller.', 422)
    const access = await checkFeatureAccess(supabase, companyId, 'year_end.projects')
    if (access.reason === 'database_error') return jsonError('Bokslutsåtkomsten kunde inte kontrolleras.', 503)
    if (access.allowed) return jsonError('Företaget har redan tillgång till bokslut.', 409)

    const { data: company, error: companyError } = await supabase.from('companies')
      .select('entity_type,accounting_framework').eq('id', companyId).maybeSingle()
    if (companyError || !company?.entity_type) return jsonError('Företagsformen kunde inte kontrolleras.', 503)
    // Validate before creating an empty period. No financial answers go to Stripe.
    if (company.entity_type !== 'aktiebolag' && (parsed.data.frameworkAssessment || parsed.data.externalCompletion)) {
      return jsonError('Årsredovisningsvalet avser ett aktiebolag. Kontrollera vilket företag som är aktivt före köp.', 422)
    }
    const needsAssessment = company.entity_type === 'aktiebolag' && !parsed.data.externalCompletion
    const assessment = parsed.data.frameworkAssessment
    let conclusion: YearEndConclusion | undefined
    if (needsAssessment) {
      const decision = assessment && assessFramework(assessment)
      if ((requestedYear && company.accounting_framework !== 'k2') || assessment?.entity !== 'private_ab' ||
          decision?.status !== 'eligible' || !decision.version ||
          (requestedYear && (assessment.periodStart !== requestedYear.start || assessment.periodEnd !== requestedYear.end))) {
        return jsonError('Kontrollera K2 för valt räkenskapsår eller bekräfta extern färdigställning.', 422)
      }
      if (decision.auditRequired === null) {
        return jsonError('Komplettera revisionsprövningen för bolaget och eventuell koncern eller bekräfta extern färdigställning.', 422)
      }
      conclusion = { completion: 'k2', version: decision.version, audit_required: decision.auditRequired }
    } else if (parsed.data.externalCompletion) {
      conclusion = { completion: 'external', version: null, audit_required: null }
    }

    if (requestedYear) {
      if (requestedYear.start > requestedYear.end || requestedYear.end > stockholmToday()) {
        return jsonError('Kontrollera årens datum. Slutdatum får inte ligga i framtiden.', 422)
      }
      if (needsAssessment && assessment) {
        const problem = await frameworkHistoryProblem(service, companyId, assessment)
        if (problem) return jsonError(problem.reason, problem.status)
      }
      const {data: preparedId, error: prepareError} = await service.rpc('prepare_purchase_year', {
        p_company_id:companyId, p_user_id:user.id, p_start:requestedYear.start, p_end:requestedYear.end,
      })
      if (prepareError?.code === '23P01') return jsonError('Året överlappar ett befintligt räkenskapsår.', 409)
      if (prepareError?.code === '55000') return jsonError('Kontrollera låsning och årskopplingar i bokföringen innan du lägger till året.', 409)
      if (prepareError?.code === '22023') return jsonError('Kontrollera räkenskapsårets längd, månadsgränser och att åren följer på varandra.', 422)
      if (prepareError || !preparedId) return jsonError('Kunde inte förbereda räkenskapsåret.', 503)
      selectedId = preparedId
    }
    const { data: period, error: periodError } = await service
      .from('fiscal_periods')
      .select('id,period_start,period_end,previous_period_id,arsredovisning_narratives(report_framework)')
      .eq('arsredovisning_narratives.company_id', companyId)
      .eq('id', selectedId)
      .eq('company_id', companyId)
      .maybeSingle()
    if (periodError) return jsonError('Betalningsunderlaget kunde inte kontrolleras. Försök igen senare.', 503)
    if (!period) return jsonError('Det valda räkenskapsåret tillhör inte företaget.', 403)

    if (needsAssessment && (assessment?.periodStart !== period.period_start || assessment?.periodEnd !== period.period_end)) {
      return jsonError('Kontrollen av K2 gäller ett annat räkenskapsår.', 422)
    }
    // prepare_purchase_year can return an existing period on a retry.
    if (needsAssessment) {
      const framework = purchaseFramework(period.arsredovisning_narratives, company.accounting_framework)
      if (framework === 'unavailable') return jsonError('Årets regelverk kunde inte kontrolleras. Försök igen senare.', 503)
      if (framework === 'k3') return jsonError('K3 gäller för det valda året. Bekräfta ansvaret för inlämning och eventuell extern färdigställning före köpet.', 422)
      if (!framework) return jsonError('Välj regelverk för året eller bekräfta extern färdigställning.', 422)
    }
    if (needsAssessment && assessment?.history === 'first' && period.previous_period_id) {
      return jsonError('Bolaget har ett tidigare räkenskapsår. Kontrollera svaret om första året i K2-prövningen.', 422)
    }
    if (!requestedYear && needsAssessment && assessment) {
      const problem = await frameworkHistoryProblem(service, companyId, assessment)
      if (problem) return jsonError(problem.reason, problem.status)
    }
    if (!period.period_end || period.period_end > stockholmToday()) {
      return jsonError('Bokslut kan köpas från räkenskapsårets sista dag.', 422)
    }
    if (conclusion) {
      if (!period.period_start || !period.id || period.id !== selectedId?.toLowerCase() ||
          (requestedYear && (requestedYear.start !== period.period_start || requestedYear.end !== period.period_end))) {
        return jsonError('Räkenskapsåret kunde inte bekräftas. Kontrollera datumen innan du fortsätter.', 409)
      }
      yearEndReview = {
        period_id: period.id, period_start: period.period_start, period_end: period.period_end,
        ...conclusion,
      }
    }
    const { data: existingPurchase, error: existingPurchaseError } = await service
      .from('one_time_purchases')
      .select('id,status,permanent_access,access_starts_at,access_expires_at,access_revoked_at,revocation_reason')
      .eq('company_id', companyId)
      .eq('purchase_type', 'year_end')
      .eq('fiscal_period_id', period.id)
      .or('status.in.(pending_payment,paid,active,fulfilled),revocation_reason.eq.stripe_repurchase_review')
      // The earlier charge awaiting reconciliation can coexist with a later purchase.
      .order('revocation_reason', { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle()
    if (existingPurchaseError) return jsonError('Betalningsunderlaget kunde inte kontrolleras. Försök igen senare.', 503)
    if (existingPurchase?.revocation_reason === 'stripe_repurchase_review') return paymentReviewRequired()
    if (existingPurchase && (existingPurchase.status === 'pending_payment' || !expiredYearEndPurchase(existingPurchase))) return jsonError('Det finns redan ett pågående eller aktivt bokslutsköp för räkenskapsåret.', 409)
    fiscalPeriodId = period.id
  }

  const { data: existingProfile, error: existingProfileError } = await service
    .from('company_billing_profiles')
    .select('stripe_customer_id, billing_email, billing_name')
    .eq('company_id', companyId)
    .maybeSingle()
  if (existingProfileError) return jsonError('Betalningsunderlaget kunde inte kontrolleras. Försök igen senare.', 503)

  let stripeCustomerId = existingProfile?.stripe_customer_id || null
  if (!stripeCustomerId) {
    if (addonWindowTooShort(baseEnd)) return shortWindow()
    try {
      const customer = await createStripeCustomer({
        email: existingProfile?.billing_email || user.email || null,
        name: existingProfile?.billing_name || null,
        metadata: { nordklart_company_id: companyId },
        idempotencyKey: `nordklart-customer-${companyId}`,
      })
      stripeCustomerId = customer.id
      const { error: profileError } = await service.from('company_billing_profiles').upsert({
        company_id: companyId,
        stripe_customer_id: customer.id,
        billing_email: customer.email || user.email || null,
        billing_name: customer.name,
        created_by: user.id,
        metadata: { created_via: 'stripe_checkout' },
      }, { onConflict: 'company_id' })
      if (profileError) return jsonError('Kundprofilen för betalning kunde inte sparas.', 500)
    } catch (error) {
      const message = error instanceof StripeRequestError ? error.message : 'Stripe kunde inte skapa kundprofilen.'
      return jsonError(message, error instanceof StripeRequestError ? error.status : 502)
    }
  }

  // One open payment per service. For base plans that means any base plan:
  // two parallel checkouts for different plans would both bill the company.
  const reservationFields = 'id,created_by,updated_at,status,checkout_kind,stripe_checkout_session_id,stripe_customer_id,plan_version_id,parent_subscription_id,fiscal_period_id,amount_excl_vat,currency,metadata' as const
  const sessions = service.from('billing_checkout_sessions')
  const reservations = checkoutKind === 'addon'
    ? sessions.select(`${reservationFields},platform_plan_versions!inner(platform_price_plans!inner(code))`)
    : sessions.select(reservationFields)
  let openCheckoutQuery = reservations.eq('company_id', companyId)
    .in('status', ['created', 'open'])
    .limit(1)
  if (checkoutKind === 'subscription') {
    openCheckoutQuery = openCheckoutQuery.eq('checkout_kind', 'subscription')
  } else if (checkoutKind === 'addon') {
    // Older links may predate metadata.plan_code. Never send a new payment
    // link while a different price version of the same offer is still open.
    openCheckoutQuery = openCheckoutQuery.eq('checkout_kind', 'addon')
      .in('platform_plan_versions.platform_price_plans.code', equivalentAddonCodes(plan.code))
  } else if (fiscalPeriodId) {
    // The unique reservation covers the year, including retired prices.
    openCheckoutQuery = openCheckoutQuery.eq('checkout_kind', 'one_time')
  } else {
    openCheckoutQuery = openCheckoutQuery.eq('plan_version_id', version.id)
  }
  if (checkoutKind !== 'subscription') {
    openCheckoutQuery = fiscalPeriodId
      ? openCheckoutQuery.eq('fiscal_period_id', fiscalPeriodId)
      : openCheckoutQuery.is('fiscal_period_id', null)
  }
  const { data: existingCheckout, error: existingCheckoutError } = await openCheckoutQuery.maybeSingle()
  if (existingCheckoutError) return jsonError('Betalningsunderlaget kunde inte kontrolleras. Försök igen senare.', 503)
  if (addonBase && !allowsAddonPurchase(addonBase)) return closeInvalidAddon(existingCheckout?.id)
  if (existingCheckout) {
    const pending = () => jsonError('Det finns en pågående betalning. Kontrollera status på faktureringssidan eller kontakta Nordklart innan du försöker igen.', 409)
    if (existingCheckout.created_by !== user.id || existingCheckout.checkout_kind !== checkoutKind ||
        existingCheckout.stripe_customer_id !== stripeCustomerId || existingCheckout.fiscal_period_id !== fiscalPeriodId ||
        existingCheckout.parent_subscription_id !== parentSubscriptionId) return pending()

    const differentVersion = existingCheckout.plan_version_id !== version.id
    const quote = existingCheckout.metadata?.checkout_quote
    let reservedPriceId = version.stripe_price_id
    if (differentVersion) {
      // A missed expiry webhook must not strand the reservation indefinitely.
      // Compare against the original offer. Never reissue its URL as today's offer.
      if (!existingCheckout.plan_version_id || !existingCheckout.id || !existingCheckout.updated_at ||
          !['created', 'open'].includes(existingCheckout.status)) return pending()
      const { data: original, error } = await service.from('platform_plan_versions')
        .select('id,price_excl_vat,vat_rate,currency,billing_interval,stripe_price_id,stripe_tax_behavior')
        .eq('id', existingCheckout.plan_version_id).maybeSingle()
      if (error) return jsonError('Det tidigare prisunderlaget kunde inte kontrolleras. Försök igen senare.', 503)
      if (!original || original.id !== existingCheckout.plan_version_id || !original.stripe_price_id?.trim() ||
          (original.billing_interval === 'one_time') !== (checkoutKind === 'one_time') ||
          existingCheckout.currency !== original.currency ||
          Number(existingCheckout.amount_excl_vat) !== Number(original.price_excl_vat) ||
          !matchesReservedPrice(quote, original)) return pending()
      reservedPriceId = original.stripe_price_id
    } else if (Number(existingCheckout.amount_excl_vat) !== Number(version.price_excl_vat) ||
               existingCheckout.currency !== version.currency) return pending()
    try {
      const prior = await reconcileCheckout({
        checkoutId:existingCheckout.id, sessionId:existingCheckout.stripe_checkout_session_id,
        customerId:stripeCustomerId, companyId, planVersionId:existingCheckout.plan_version_id, periodId:fiscalPeriodId,
        priceId:reservedPriceId, currency:existingCheckout.currency, kind:checkoutKind, parentSubscriptionId,
        ...(differentVersion && { requireExpiredPrice: true }),
      })
      if (!prior) return pending()
      if (differentVersion && prior.status === 'open') {
        return jsonError('Den tidigare betalningslänken gäller en annan plan eller prisversion. Vänta tills länken löpt ut eller kontakta Nordklart innan du beställer igen.', 409)
      }
      if (prior.status === 'open' && !matchesReservedPrice(quote, version)) {
        return jsonError('Det sparade prisunderlaget stämmer inte med den valda planen. Använd inte den tidigare betalningslänken. Kontakta Nordklart innan du försöker igen.', 409)
      }
      if (prior.status === 'open' && checkoutKind === 'subscription') {
        // A subscription or a grant may have arrived during reconciliation.
        const problem = await basePurchaseProblem()
        if (problem) return problem
        // Never retrofit today's offer onto an existing Stripe session.
        // Settlement still uses the original quote, including an explicit 0.
        if (quote !== undefined) {
          if (!validTrialDays(quote.trial_days)) {
            return jsonError('Provtiden i den tidigare betalningslänken kunde inte bekräftas. Använd inte den tidigare betalningslänken. Kontakta Nordklart innan du försöker igen.', 409)
          }
          const currentDays = await offeredTrialDays()
          if (currentDays === null) return jsonError('Företagets provtid kunde inte kontrolleras. Försök igen senare.', 503)
          if (quote.trial_days !== currentDays) {
            return jsonError(`Den tidigare betalningslänken har ${trialTerms(quote.trial_days)}. Nu erbjuds ${trialTerms(currentDays)}. Använd inte den tidigare betalningslänken. Vänta tills den löpt ut eller kontakta Nordklart innan du försöker igen.`, 409)
          }
        }
      }
      // Older reservations have no decision. Recover the verified link as is,
      // never retroactively attach today's answers or create a second charge.
      const savedReview = existingCheckout.metadata?.year_end_review
      if (prior.status === 'open' && fiscalPeriodId && savedReview !== undefined &&
          !isDeepStrictEqual(savedReview, yearEndReview)) {
        return jsonError('Underlaget för årsredovisningen har ändrats. Använd inte den tidigare betalningslänken. Vänta tills den löpt ut eller kontakta Nordklart innan du försöker igen.', 409)
      }
      if (prior.status === 'open' && addonBase) {
        if (baseEnd != null && prior.expiresAt == null) return pending()
        if (prior.expiresAt != null) {
          if (prior.expiresAt <= Date.now()) return pending()
          if (baseEnd != null && prior.expiresAt > baseEnd) return closeInvalidAddon(existingCheckout.id)
        }
        // A cancellation, pause or shorter trial may have arrived while
        // looking up the open session. Check the original parent again.
        const { data: current, error: parentError } = await service.from('company_subscriptions')
          .select('id,company_id,status,starts_at,current_period_end,trial_ends_at')
          .eq('company_id', companyId).eq('id', addonBase.id).maybeSingle()
        if (parentError) return jsonError('Basabonnemanget kunde inte kontrolleras. Försök igen senare.', 503)
        if (!current || current.company_id !== companyId || current.id !== addonBase.id) return pending()
        const currentEnd = addonPeriodEnd(current)
        if (!allowsAddonPurchase(current) || (currentEnd != null && prior.expiresAt != null && prior.expiresAt > currentEnd)) {
          return closeInvalidAddon(existingCheckout.id)
        }
        if (currentEnd != null && prior.expiresAt == null) return pending()
        addonBase = current
      }
      // A webhook may have won the race during the provider lookup.
      const {data:saved,error} = await service.from('billing_checkout_sessions')
        .update({status:prior.status, stripe_checkout_session_id:prior.id})
        .eq('company_id',companyId).eq('id',existingCheckout.id)
        .eq('plan_version_id',existingCheckout.plan_version_id)
        .eq('status',existingCheckout.status).eq('updated_at',existingCheckout.updated_at)
        .select('id').maybeSingle()
      if (error) return jsonError('Betalningsstatus kunde inte sparas. Försök igen senare.',503)
      if (!saved) return pending()
      if (prior.status === 'expired' && addonWindowTooShort(baseEnd)) return shortWindow()
      if (prior.status === 'expired') return jsonError('Den tidigare betalningslänken har löpt ut. Du kan nu starta ett nytt köp.',409)
      if (addonBase && !allowsAddonPurchase(addonBase)) return closeInvalidAddon(existingCheckout.id)
      if (prior.expiresAt != null && prior.expiresAt <= Date.now()) return pending()
      return NextResponse.json({url:prior.url})
    } catch {
      return jsonError('Den tidigare betalningen kunde inte kontrolleras. Försök igen senare.',503)
    }
  }

  // Only new links need a full 30-minute window. A previous link with a
  // verified earlier expiry remains usable until that instant.
  if (addonWindowTooShort(baseEnd)) return shortWindow()

  const trialPeriodDays = await offeredTrialDays()
  if (trialPeriodDays === null) return jsonError('Företagets provtid kunde inte kontrolleras. Försök igen senare.', 503)

  const checkoutId = crypto.randomUUID()
  const { error: checkoutInsertError } = await service.from('billing_checkout_sessions').insert({
    id: checkoutId,
    company_id: companyId,
    plan_version_id: version.id,
    checkout_kind: checkoutKind,
    stripe_customer_id: stripeCustomerId,
    parent_subscription_id: parentSubscriptionId,
    fiscal_period_id: fiscalPeriodId,
    amount_excl_vat: version.price_excl_vat,
    currency: version.currency,
    created_by: user.id,
    // Keep the offer including the trial actually granted to this company.
    // A delayed payment must not be evaluated against today's catalogue.
    metadata: {
      plan_code: plan.code, initiated_by: user.id, stripe_mode: checkoutKind === 'one_time' ? 'payment' : 'subscription',
      ...(yearEndReview && { year_end_review: yearEndReview }),
      checkout_quote: {
        stripe_price_id: version.stripe_price_id,
        price_excl_vat: version.price_excl_vat,
        tax_behavior: version.stripe_tax_behavior,
        vat_rate: version.vat_rate,
        trial_days: trialPeriodDays,
      },
    },
  })
  if (checkoutInsertError?.code === '23505') {
    if (checkoutInsertError.details === 'STRIPE_UNRECONCILED_YEAR_END_PAYMENT') return paymentReviewRequired()
    return jsonError('Det finns redan en pågående betalning för den här tjänsten. Avsluta eller avbryt den i Stripe innan du försöker igen.', 409)
  }
  if (checkoutInsertError) return jsonError('Betalningen kunde inte förberedas.', 500)

  // A previous payment could have settled between the first read and
  // obtaining our own reservation. Recheck before sending it to Stripe.
  const addonProblem = featureAddon ? await addonPurchaseProblem() : null
  if (addonProblem || (addonBase && (!allowsAddonPurchase(addonBase) || addonWindowTooShort(baseEnd)))) {
    // This local reservation has never been sent to Stripe.
    await service.from('billing_checkout_sessions').update({ status: 'failed' })
      .eq('company_id', companyId).eq('id', checkoutId).eq('status', 'created').is('stripe_checkout_session_id', null)
    return addonProblem ?? (addonBase && allowsAddonPurchase(addonBase) ? shortWindow() : addonUnavailable())
  }

  const origin = billingAppOrigin(request)
  let createdAtStripe = false
  try {
    const stripeSession = await createStripeCheckoutSession({
      customerId: stripeCustomerId,
      priceId: version.stripe_price_id,
      currency: version.currency,
      mode: checkoutKind === 'one_time' ? 'payment' : 'subscription',
      successUrl: `${origin}/settings/billing?checkout=success&checkout_id=${checkoutId}`,
      // A browser return does not establish that the payment expired.
      cancelUrl: `${origin}/settings/billing?checkout=cancelled&checkout_id=${checkoutId}`,
      clientReferenceId: checkoutId,
      trialPeriodDays,
      addonPeriodEnd: baseEnd,
      metadata: {
        nordklart_checkout_id: checkoutId,
        nordklart_company_id: companyId,
        nordklart_plan_version_id: version.id,
        nordklart_checkout_kind: checkoutKind,
        ...(parentSubscriptionId ? { nordklart_parent_subscription_id: parentSubscriptionId } : {}),
        ...(fiscalPeriodId ? { nordklart_fiscal_period_id: fiscalPeriodId } : {}),
      },
      idempotencyKey: `nordklart-checkout-${checkoutId}`,
    })


    createdAtStripe = true
    const addonLinkInvalid = () => {
      if (!addonBase) return false
      if (!allowsAddonPurchase(addonBase)) return true
      const expiry = stripeSession.expires_at
      if (expiry == null) return baseEnd != null
      return !Number.isSafeInteger(expiry) || expiry * 1000 <= Date.now() ||
        (baseEnd != null && expiry * 1000 > baseEnd)
    }
    const { error: sessionUpdateError } = await service
      .from('billing_checkout_sessions')
      .update({
        stripe_checkout_session_id: stripeSession.id,
        stripe_customer_id: stripeCustomerId,
        status: 'open',
      })
      .eq('company_id', companyId).eq('id', checkoutId)
      .eq('status', 'created')
      .select('id')
      .single()
    if (sessionUpdateError || !stripeSession.url) {
      // A retry can already have reconciled and returned this exact link.
      if (sessionUpdateError && stripeSession.url) {
        const {data:current,error} = await service.from('billing_checkout_sessions')
          .select('status,stripe_checkout_session_id').eq('company_id',companyId).eq('id',checkoutId).maybeSingle()
        if (error) return jsonError('Betalningsstatus kunde inte kontrolleras. Försök igen senare.',503)
        if (current?.status === 'open' && current.stripe_checkout_session_id === stripeSession.id) {
          if (addonLinkInvalid()) return closeInvalidAddon(checkoutId)
          return NextResponse.json({url:stripeSession.url})
        }
        if (current && current.status !== 'created') return jsonError('Betalningsstatus har ändrats. Kontrollera faktureringssidan.',409)
      }
      // Only a confirmed expiry releases this attempt for another checkout.
      const expired = await expireStripeCheckoutSession(stripeSession.id)
      if (confirmedExpiry(expired, stripeSession.id, stripeCustomerId)) {
        await service.from('billing_checkout_sessions').update({ status: 'expired', stripe_checkout_session_id: stripeSession.id })
          .eq('company_id', companyId).eq('id', checkoutId).in('status', ['created', 'open'])
      }
      return jsonError('Betalningslänken kunde inte sparas. Kontrollera betalningsstatus.', 500)
    }

    if (addonLinkInvalid()) return closeInvalidAddon(checkoutId)
    return NextResponse.json({ url: stripeSession.url })
  } catch (error) {
    // A timeout may leave a payable session. Only release definitive rejections.
    if (!createdAtStripe && error instanceof StripeRequestError &&
        ([400, 401, 403, 404, 422].includes(error.status) || error.code === 'addon_window_too_short')) {
      await service.from('billing_checkout_sessions').update({ status: 'failed' })
        .eq('company_id', companyId).eq('id', checkoutId).eq('status', 'created')
    }
    const message = error instanceof StripeRequestError ? error.message : 'Stripe kunde inte starta betalningen.'
    return jsonError(message, error instanceof StripeRequestError ? error.status : 502)
  }
}
