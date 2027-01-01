'use client'

import { useMemo, useState, useTransition } from 'react'
import { CreditCard, ExternalLink, Loader2, RotateCcw, XCircle } from 'lucide-react'
import { stockholmToday } from '@/lib/dates/stockholm'
import { Button } from '@/components/ui/button'

type PurchasablePlan = {
  id: string
  name: string
  description: string | null
  productType: 'subscription' | 'addon' | 'one_time'
  productCode: string
  planCode: string
  billingInterval: string
  price: number
  currency: string
  stripeReady: boolean
  trialDays?: number | null
  priceIncludesVat?: boolean
  vat?: { gross: number; rate: number; inclusive: boolean } | null
}

type FiscalPeriod = {
  id: string
  name: string
  periodStart: string
  periodEnd: string
  reportFramework?: 'k2' | 'k3' | 'unavailable' | null
}
type PlanPrice = Pick<PurchasablePlan, 'name' | 'price' | 'currency' | 'billingInterval' | 'priceIncludesVat' | 'vat'>
type ChangeRequest = {
  id: string
  requestType: 'change_plan' | 'cancel_subscription'
  status: string
  requestedAt: string
  targetPlanVersionId: string | null
  target: PlanPrice | null
  effectiveAt: string | null
}

import { FrameworkReview } from '@/components/bookkeeping/year-end/FrameworkReview'
import { fiscalPeriodProblem } from '@/lib/bookkeeping/validate-period-duration'
import { annualReportScope, yearEndDescription, soleTraderScope } from '@/lib/billing/year-end-purchase'
import { assessFramework, type FrameworkAssessmentInput } from '@/lib/bokslut/arsredovisning/framework-assessment'

type Props = {
  companyId: string
  companyEntity?: string | null
  companyFramework?: string | null
  plans: PurchasablePlan[]
  fiscalPeriods: FiscalPeriod[]
  hasActiveBaseSubscription: boolean
  cancelAtPeriodEnd?: boolean
  canOrderAddon?: boolean
  /** Includes access from grants. Add-ons require an actual active subscription. */
  hasBaseCommercialAccess: boolean
  hasComplimentaryFullAccess?: boolean
  hasStripeCustomer: boolean
  activeSubscriptionId: string | null
  activePlanVersionId: string | null
  /** Recommended plan/add-on/one-time version — highlighted, never auto-charged. */
  preselectedPlanVersionId?: string | null
  requestedFeatureName?: string | null
  changeRequests: ChangeRequest[]
  changeRequestsUnavailable?: boolean
  /** Name of the active company — shown on the one-time purchase card so the buyer always sees WHICH company the purchase binds to. */
  companyName?: string | null
  /** Fiscal periods that already have an active/paid year-end purchase. */
  yearEndIncluded?: boolean
  yearEndUnavailable?: boolean
  yearEndPurchasedPeriodIds?: string[]
  yearEndReservedPeriodIds?: string[]
}

function money(value: number, currency: string) {
  return new Intl.NumberFormat('sv-SE', { style: 'currency', currency, maximumFractionDigits: 2 }).format(value)
}

function formatPrice(plan: PlanPrice) {
  if (!Number.isFinite(plan.price) || !/^[a-z]{3}$/i.test(plan.currency)) return 'Pris saknas'
  if (plan.priceIncludesVat && !plan.vat) return 'Pris inklusive moms behöver bekräftas'
  const amount = plan.vat?.inclusive ? plan.vat.gross : plan.price
  const interval = plan.billingInterval === 'month' ? ' / månad' : plan.billingInterval === 'year' ? ' / år' : ''
  return money(amount, plan.currency) + interval + (plan.vat?.inclusive ? ' inkl. moms' : ' exkl. moms')
}

function SupportLink() {
  return <a className="underline" href="mailto:hej@nordklart.se">Kontakta Nordklart</a>
}

function OfferTerms({ plan }: { plan: PurchasablePlan }) {
  if (!plan.stripeReady) return (
    <p className="mt-2 text-sm">Köpet kan inte startas just nu. <SupportLink /> för hjälp.</p>
  )
  const { vat, trialDays } = plan
  return (
    <div className="mt-2 space-y-1 text-sm">
      {vat && <p>{vat.inclusive
        ? `${money(plan.price, plan.currency)} exkl. moms vid ${vat.rate.toLocaleString('sv-SE')} % moms.`
        : `Vid ${vat.rate.toLocaleString('sv-SE')} % moms blir priset ${money(vat.gross, plan.currency)} inkl. moms.`}</p>}
      {plan.productType === 'subscription' && trialDays != null && <p>{trialDays === 0
        ? 'Ingen provperiod. Abonnemanget börjar gälla när beställningen har bekräftats.'
        : `${trialDays} ${trialDays === 1 ? 'dags' : 'dagars'} kostnadsfri provperiod. Därefter gäller ordinarie pris.`}</p>}
    </div>
  )
}

function previousYears(periods: FiscalPeriod[], start: string) {
  const count = periods.filter(period => period.periodEnd < start).length
  return { hasPrior: count >= 1, hasTwoPrior: count >= 2 }
}

function periodByDates(periods: FiscalPeriod[], start: string, end: string) {
  return periods.find(period => period.periodStart === start && period.periodEnd === end)
}

// Show date errors before asking for a K2 review or permission to create
// a missing period. prepare_purchase_year still checks the full history.
function missingYearProblem(periods: FiscalPeriod[], start: string, end: string, soleTrader: boolean) {
  const problem = fiscalPeriodProblem(start, end)
  if (problem === 'dates') return 'Kontrollera räkenskapsårets startdatum och slutdatum.'
  if (problem === 'length') return 'Räkenskapsåret får omfatta högst 18 månader.'
  const next = new Date(end)
  next.setUTCDate(next.getUTCDate() + 1)
  if (next.getUTCDate() !== 1) return 'Välj sista dagen i en månad som slutdatum.'
  if (soleTrader && !end.endsWith('-12-31')) return 'För enskild firma ska räkenskapsåret sluta den 31 december.'
  if (periods.some(period => period.periodStart <= end && period.periodEnd >= start)) {
    return 'Datumen överlappar ett befintligt räkenskapsår. Kontrollera datumen eller välj året i listan.'
  }
  return null
}

// A base plan covers more than one year. Keep this optional review separate
// from both the subscription payload and the one-time purchase confirmation.
function SubscriptionReview({ periods, companyName, companyFramework }: { companyName: string | null; periods: FiscalPeriod[]; companyFramework?: string | null }) {
  const [selectedId, setSelectedId] = useState('')
  const [answers, setAnswers] = useState<FrameworkAssessmentInput>({ periodStart: '', periodEnd: '' })
  const { periodStart, periodEnd } = answers
  const invalid = fiscalPeriodProblem(periodStart, periodEnd)
  const period = periodByDates(periods, periodStart, periodEnd)
  const framework = period?.reportFramework ?? companyFramework
  return (
    <details className="mt-4 rounded-lg border p-4 text-sm">
      <summary className="cursor-pointer font-semibold">Pröva K2 före planvalet</summary>
      <div className="mt-3 grid gap-3">
        <p>Kontrollen är frivillig och preliminär. Svaren sparas inte. Du kan hämta bedömningen före planvalet. Gör den slutliga prövningen i årsredovisningen för respektive år.</p>
        <label>Räkenskapsår för K2-kontrollen
          <select className="mt-1 block w-full rounded border bg-card p-2" value={selectedId} onChange={event => {
            const id = event.target.value
            const period = periods.find(item => item.id === id)
            setSelectedId(id)
            setAnswers({ periodStart: period?.periodStart ?? '', periodEnd: period?.periodEnd ?? '' })
          }}>
            <option value="">Välj räkenskapsår</option>
            {periods.map(period => <option key={period.id} value={period.id}>{period.periodStart} – {period.periodEnd}</option>)}
            <option value="custom">Ange egna datum utan att skapa ett år</option>
          </select>
        </label>
        {selectedId === 'custom' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <label>Startdatum för K2<input className="block w-full rounded border p-2" type="date" value={periodStart}
              onChange={e => setAnswers({ periodStart: e.target.value, periodEnd })} /></label>
            <label>Slutdatum för K2<input className="block w-full rounded border p-2" type="date" value={periodEnd}
              onChange={e => setAnswers({ periodStart, periodEnd: e.target.value })} /></label>
          </div>
        )}
        {periodStart && periodEnd && invalid && (
          <p role="alert">Kontrollera datumen. Räkenskapsåret får omfatta högst 18 månader.</p>
        )}
        {!invalid && framework === 'k3' && <p>K3 gäller för det valda året. Kontrollera villkoren för slutlig PDF i årsredovisningen.</p>}
        {!invalid && framework === 'unavailable' && <p role="alert">Årets regelverk kunde inte kontrolleras. Ladda om sidan.</p>}
        {!invalid && framework !== 'k3' && framework !== 'unavailable' && (
          <FrameworkReview purchase={companyName ? {company:companyName, type:'Abonnemang'} : undefined} {...previousYears(periods, periodStart)} value={answers} onChange={setAnswers} />
        )}
      </div>
    </details>
  )
}

export function BillingActions({ companyId, companyEntity, companyFramework, plans, fiscalPeriods, hasActiveBaseSubscription, canOrderAddon = hasActiveBaseSubscription, cancelAtPeriodEnd = false, hasBaseCommercialAccess, hasComplimentaryFullAccess = false, hasStripeCustomer, activeSubscriptionId, activePlanVersionId, preselectedPlanVersionId = null, requestedFeatureName = null, changeRequests, changeRequestsUnavailable, companyName = null, yearEndIncluded = false, yearEndUnavailable = false, yearEndPurchasedPeriodIds = [], yearEndReservedPeriodIds = [] }: Props) {
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [yearEndPeriodId, setYearEndPeriodId] = useState('')
  const [yearStart, setYearStart] = useState('')
  const [yearEnd, setYearEnd] = useState('')
  const [confirmYear, setConfirmYear] = useState(false)
  const [review, setReview] = useState<FrameworkAssessmentInput>()
  const [external, setExternal] = useState(false)
  // An exact date match may already have a saved framework or a purchase.
  // Send its ID even if the buyer entered the dates in the missing-year form.
  const selected = yearEndPeriodId === 'new'
    ? periodByDates(fiscalPeriods, yearStart, yearEnd)
    : fiscalPeriods.find(period => period.id === yearEndPeriodId)
  const checkoutPeriodId = selected?.id ?? yearEndPeriodId
  const start = selected?.periodStart ?? yearStart
  const end = selected?.periodEnd ?? yearEnd
  const assessment = review?.periodStart === start && review.periodEnd === end ? review : { periodStart:start, periodEnd:end }
  const decision = assessFramework(assessment)
  const futureYear = Boolean(yearEndPeriodId && end && end > stockholmToday())
  const dateError = checkoutPeriodId === 'new' && start && end
    ? missingYearProblem(fiscalPeriods, start, end, companyEntity === 'enskild_firma') : null
  const isAB = companyEntity === 'aktiebolag'
  const reportFramework = selected?.reportFramework ?? companyFramework
  const k2Ready = isAB && reportFramework === 'k2' && review?.entity === 'private_ab' && decision.status === 'eligible' && decision.auditRequired !== null

  const subscriptionScope = companyEntity === 'enskild_firma' ? soleTraderScope() : annualReportScope
  const needsSubscriptionHelp = Boolean(activeSubscriptionId && !hasActiveBaseSubscription)
  const ending = hasActiveBaseSubscription && cancelAtPeriodEnd
  const recommendedPlan = useMemo(() => plans.find((plan) => plan.id === preselectedPlanVersionId
    && !((needsSubscriptionHelp || ending) && plan.productType === 'subscription')) ?? null,
  [plans, preselectedPlanVersionId, needsSubscriptionHelp, ending])
  const [targetPlanVersionId, setTargetPlanVersionId] = useState(
    hasActiveBaseSubscription && recommendedPlan?.productType === 'subscription' && recommendedPlan.stripeReady ? recommendedPlan.id : '',
  )
  const [changeNote, setChangeNote] = useState('')
  const [submittedFor, setSubmittedFor] = useState<string | null>(null)
  const openRequest = useMemo(() => changeRequests.find((request) => ['requested', 'approved', 'processing', 'scheduled'].includes(request.status)) ?? null, [changeRequests])
  const lastFailure = changeRequests[0]?.status === 'failed' ? changeRequests[0] : null
  const alternativeBasePlans = useMemo(() => plans.filter((plan) => plan.productType === 'subscription' && plan.id !== activePlanVersionId && plan.stripeReady), [plans, activePlanVersionId])

  const openCheckout = (planVersionId: string, fiscalPeriodId?: string) => {
    setError(null); setNotice(null)
    startTransition(async () => {
      const response = await fetch('/api/billing/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ companyId, planVersionId,
        ...(fiscalPeriodId && isAB ? (external ? { externalCompletion: true } : { frameworkAssessment: assessment }) : {}),
        ...(fiscalPeriodId === 'new'
        ? {newFiscalPeriod:{start:yearStart,end:yearEnd,confirmCreation:confirmYear}}
        : fiscalPeriodId ? { fiscalPeriodId } : {}) }) }).catch(() => null)
      if (!response) {
        setError('Kontakten med kassan bröts. Försök igen med samma val för att kontrollera en eventuell pågående betalning.')
        return
      }
      const body = await response.json().catch(() => ({})) as { url?: string; error?: string }
      if (!response.ok || !body.url) { setError(body.error || 'Betalningen kunde inte startas.'); return }
      window.location.assign(body.url)
    })
  }

  const openPortal = () => {
    setError(null); setNotice(null)
    startTransition(async () => {
      const response = await fetch('/api/billing/portal', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ companyId }),
      }).catch(() => null)
      if (!response) {
        setError('Kundportalen kunde inte öppnas. Kontrollera anslutningen och försök igen.')
        return
      }
      const body = await response.json().catch(() => ({})) as { url?: string; error?: string }
      if (!response.ok || !body.url) { setError(body.error || 'Kundportalen kunde inte öppnas.'); return }
      window.location.assign(body.url)
    })
  }

  const requestChange = (requestType: 'change_plan' | 'cancel_subscription') => {
    if (!activeSubscriptionId || openRequest || submittedFor === activeSubscriptionId || changeRequestsUnavailable) return
    if (requestType === 'change_plan' && !alternativeBasePlans.some(plan => plan.id === targetPlanVersionId)) { setError('Välj den plan du vill byta till.'); return }
    setError(null); setNotice(null)
    startTransition(async () => {
      const response = await fetch('/api/billing/subscription-changes', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscriptionId: activeSubscriptionId, requestType, ...(requestType === 'change_plan' ? { targetPlanVersionId } : {}), note: changeNote || undefined }),
      }).catch(() => null)
      if (!response) {
        setError('Vi kunde inte bekräfta begäran. Ladda om sidan för att kontrollera status.')
        return
      }
      const body = await response.json().catch(() => ({})) as { message?: string; error?: string }
      if (!response.ok) { setError(body.error || 'Begäran kunde inte registreras.'); return }
      setSubmittedFor(activeSubscriptionId)
      setNotice(body.message || 'Begäran är registrerad.')
    })
  }

  return (
    <section id="plans" className="scroll-mt-24 rounded-[1.75rem] border bg-card p-6 shadow-sm md:p-8">
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div><p className="text-sm font-medium text-primary">Abonnemang och tillägg</p><h2 className="mt-1 text-2xl font-semibold">Välj rätt tjänster</h2><p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">Slutlig moms, eventuella rabatter och belopp att betala visas i kassan innan du beställer.</p></div>
        {hasStripeCustomer ? <Button variant="secondary" onClick={openPortal} disabled={pending}>{pending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ExternalLink className="mr-2 h-4 w-4" />}Fakturor och betalmetod</Button> : null}
      </div>
      {error ? <div role="alert" className="mt-5 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</div> : null}
      {notice ? <div className="mt-5 rounded-xl border border-success/30 bg-success/10 px-4 py-3 text-sm text-success">{notice}</div> : null}
      {needsSubscriptionHelp && <p className="mt-4 text-sm">
        Företaget har redan ett abonnemang som är pausat eller saknar betalning. <SupportLink /> innan du väljer en ny plan.
      </p>}
      {preselectedPlanVersionId && recommendedPlan ? (
        <div className="mt-5 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm">
          {!recommendedPlan.stripeReady ? <>
            <strong>{recommendedPlan.name}</strong> kan inte beställas just nu. <SupportLink /> för hjälp.
          </> : requestedFeatureName ? <>
            För att få <strong>{requestedFeatureName}</strong> rekommenderas <strong>{recommendedPlan.name}</strong>. {hasActiveBaseSubscription && recommendedPlan.productType === 'subscription' ? 'Planen är förvald i planbytesfältet.' : 'Rätt tjänst är markerad nedan.'}
          </> : <>
            Du valde <strong>{recommendedPlan.name}</strong> vid registreringen. Planen är markerad nedan. Du kan granska villkoren i kassan innan du beställer.
          </>}
        </div>
      ) : requestedFeatureName && !needsSubscriptionHelp && !ending ? (
        <div className="mt-5 rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-warning-foreground">
          Din nuvarande åtkomst saknar <strong>{requestedFeatureName}</strong>, men ingen publicerad köpbar tjänst med funktionen kunde hittas. Kontakta Nordklart eller företagets administratör.
        </div>
      ) : null}

      {!ending && !needsSubscriptionHelp && isAB && (companyFramework !== 'k3' || fiscalPeriods.some(period => period.reportFramework === 'k2')) &&
        (hasActiveBaseSubscription ? alternativeBasePlans.length > 0 : !hasBaseCommercialAccess && plans.some(plan => plan.productType === 'subscription')) &&
        <SubscriptionReview companyName={companyName} periods={fiscalPeriods} companyFramework={companyFramework} />}

      {ending && <p className="mt-4 text-sm">
        Abonnemanget är redan uppsagt. <SupportLink /> om du vill ändra uppsägningen.
      </p>}
      {hasActiveBaseSubscription && !ending && (
        <div className="mt-6 rounded-2xl border bg-background/70 p-5">
          <h3 className="font-semibold">Planbyte eller uppsägning</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Nordklart granskar din begäran. Ett godkänt planbyte gäller från nästa faktureringsperiod.
            Vid planbyte behåller du nuvarande pris perioden ut. Det nya priset faktureras i förskott från nästa period.
            Om du provar tjänsten gäller provperioden till samma datum som tidigare.
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Vid uppsägning kontrollerar vi även tilläggen. Om perioden hinner löpa ut före handläggningen
            behöver vi stämma av datum och eventuell debitering med dig.
          </p>
          {alternativeBasePlans.length > 0 && <p className="mt-2 text-sm">Om bokslut ingår i den nya planen gäller följande. {subscriptionScope}</p>}
          {changeRequestsUnavailable ? (
            <p role="alert">Pågående ändringar kunde inte hämtas. Ladda om sidan.</p>
          ) : openRequest ? (
            <div className="mt-4 rounded-lg bg-muted px-3 py-2 text-sm">
              <strong>{openRequest.requestType === 'change_plan' ? 'Planbyte' : 'Uppsägning'}</strong>
              {openRequest.target && <p>{openRequest.target.name} · {formatPrice(openRequest.target)}</p>}
              <p>{openRequest.status === 'scheduled' && openRequest.effectiveAt
                ? `Schemalagt till ${stockholmToday(new Date(openRequest.effectiveAt))}.`
                : 'Begäran behandlas. Datum har ännu inte bekräftats.'}</p>
            </div>
          ) : submittedFor && submittedFor === activeSubscriptionId ? (
            <p className="mt-3 text-sm">Ladda om sidan för aktuell status.</p>
          ) : (
            <>
              {lastFailure && (
                <p role="alert" className="mt-3 text-sm text-destructive">
                  Din begäran om {lastFailure.requestType === 'change_plan' ? 'planbyte' : 'uppsägning'} från {stockholmToday(new Date(lastFailure.requestedAt))} kunde inte bekräftas.
                  {' '}Stäm av datum och eventuell debitering med Nordklart innan du gör en ny begäran.
                </p>
              )}
              {!alternativeBasePlans.length && <p className="mt-2 text-sm">Inga andra planer är tillgängliga just nu. <SupportLink /> för hjälp med planbyte.</p>}
              <div className="mt-4 grid gap-3 lg:grid-cols-[1fr_auto_auto]">
                <select aria-label="Välj ny plan" disabled={pending || !alternativeBasePlans.length} value={targetPlanVersionId} onChange={(event) => setTargetPlanVersionId(event.target.value)} className="h-10 rounded-lg border bg-card px-3 text-sm">
                  <option value="">Välj ny plan</option>
                  {alternativeBasePlans.map(plan => <option key={plan.id} value={plan.id}>{plan.name} · {formatPrice(plan)}</option>)}
                </select>
                <Button variant="secondary" disabled={pending || !alternativeBasePlans.length} onClick={() => requestChange('change_plan')}>
                  <RotateCcw className="mr-2 h-4 w-4" />Begär planbyte
                </Button>
                <Button variant="outline" disabled={pending} onClick={() => requestChange('cancel_subscription')}>
                  <XCircle className="mr-2 h-4 w-4" />Begär uppsägning
                </Button>
              </div>
              <textarea value={changeNote} onChange={(event) => setChangeNote(event.target.value)} maxLength={1000} placeholder="Valfri kommentar till Nordklart" className="mt-3 min-h-20 w-full rounded-lg border bg-card px-3 py-2 text-sm" />
            </>
          )}
        </div>
      )}

      <div className="mt-6 grid gap-4 lg:grid-cols-3">{plans.map((plan) => {
        const isBase = plan.productType === 'subscription'; const isAddon = plan.productType === 'addon'; const isYearEnd = plan.productType === 'one_time' && plan.productCode === 'year_end'
        if (isBase && (hasBaseCommercialAccess || needsSubscriptionHelp)) return null
        if (isYearEnd && (hasComplimentaryFullAccess || yearEndIncluded)) return null
        if (isYearEnd && yearEndUnavailable) return <p key={plan.id}>Bokslutsåtkomsten kunde inte kontrolleras. Ladda om sidan.</p>
        if (isAddon && hasComplimentaryFullAccess && !plan.planCode.includes('bankgiro')) return null
        const isPreselected = plan.id === preselectedPlanVersionId
        const selectedPeriodPurchased = isYearEnd && Boolean(checkoutPeriodId) && yearEndPurchasedPeriodIds.includes(checkoutPeriodId)
        const reserved = isYearEnd && !selectedPeriodPurchased && yearEndReservedPeriodIds.includes(checkoutPeriodId)
        const disabled = reserved || pending || !plan.stripeReady || (isAddon && !canOrderAddon) || (isYearEnd && (!checkoutPeriodId || futureYear || selectedPeriodPurchased || (isAB && (reportFramework === 'unavailable' || (!external && !k2Ready))) || (checkoutPeriodId === 'new' && (!yearStart || !yearEnd || Boolean(dateError) || !confirmYear))))
        const label = reserved ? 'Kontrollera befintligt köp' : !plan.stripeReady ? 'Inte redo för betalning' : isAddon && !canOrderAddon ? 'Kräver aktivt basabonnemang' : isYearEnd ? (selectedPeriodPurchased ? 'Redan köpt för räkenskapsåret' : 'Köp bokslut') : isAddon ? 'Lägg till tjänst' : 'Välj plan'
        const anchorId = isYearEnd ? 'year-end' : plan.planCode.includes('bankgiro') ? 'bankgiro' : undefined
        return <article id={anchorId} key={plan.id} className={`scroll-mt-24 rounded-2xl border bg-background/70 p-5${isPreselected ? ' border-primary shadow-sm ring-1 ring-primary/30' : ''}`}><p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">{isYearEnd ? 'Engångsköp' : isAddon ? 'Tillägg' : isPreselected ? 'Ditt planval' : 'Abonnemang'}</p><h3 className="mt-2 text-xl font-semibold">{plan.name}</h3><p className="mt-2 min-h-14 text-sm leading-6 text-muted-foreground">{isYearEnd ? yearEndDescription(companyEntity) : plan.description || 'Produktinformation saknas.'}</p><div className="mt-5 text-lg font-semibold tabular-nums">{formatPrice(plan)}</div>
          <OfferTerms plan={plan} />
          {isAddon && hasActiveBaseSubscription && !canOrderAddon && (
            <p className="mt-2 text-sm">Kontrollera basabonnemangets period eller <SupportLink /> för hjälp.</p>
          )}
          {isBase && <p className="mt-3 text-sm leading-6">Om bokslut ingår i planen gäller följande. {subscriptionScope}</p>}
          {isYearEnd ? <fieldset disabled={pending} className="min-w-0">
          {companyName ? <p className="mt-3 text-sm"><span className="text-muted-foreground">Företag:</span> <strong>{companyName}</strong></p> : null}
          <label className="mt-3 block text-sm font-medium">Räkenskapsår<select className="mt-2 flex h-10 w-full rounded-lg border bg-card px-3 text-sm" value={yearEndPeriodId} onChange={(event) => { setError(null); setYearEndPeriodId(event.target.value); setConfirmYear(false); setReview(undefined); setExternal(false) }}><option value="">{fiscalPeriods.length ? 'Välj räkenskapsår' : 'Inget räkenskapsår tillgängligt'}</option>{fiscalPeriods.map((period) => <option key={period.id} value={period.id}>{period.name} · {period.periodStart}–{period.periodEnd}{yearEndPurchasedPeriodIds.includes(period.id) ? ' · redan köpt' : ''}</option>)}<option value="new">Lägg till ett saknat räkenskapsår</option></select></label>
          {yearEndPeriodId === 'new' && <div className="mt-3 space-y-3 text-sm">
            <label className="block">Första dagen<input className="block w-full rounded border p-2" type="date" value={yearStart} onChange={e => { setYearStart(e.target.value); setConfirmYear(false); setReview(undefined); setExternal(false) }} /></label>
            <label className="block">Sista dagen<input className="block w-full rounded border p-2" type="date" value={yearEnd} onChange={e => { setYearEnd(e.target.value); setConfirmYear(false); setReview(undefined); setExternal(false) }} /></label>
            {dateError && <p role="alert">{dateError}</p>}
            {!dateError && start && end && !futureYear && (selected
              ? <p role="status">Räkenskapsåret {yearStart} – {yearEnd} finns redan. Köpet gäller det befintliga året.</p>
              : <label className="block"><input type="checkbox" checked={confirmYear} onChange={e => setConfirmYear(e.target.checked)} /> Skapa räkenskapsåret {yearStart} – {yearEnd} före betalning. Året finns kvar även om jag avbryter köpet.</label>)}
          </div>}
          {futureYear && <p role="status" className="mt-2 text-sm">Bokslut kan köpas från räkenskapsårets sista dag, {end}.</p>}
          {isAB && !dateError && !futureYear && yearEndPeriodId && start && end && !reserved && !selectedPeriodPurchased && <div className="mt-3 space-y-3 text-sm">
            {reportFramework === 'unavailable' && <p role="alert">Årets regelverk kunde inte kontrolleras. Ladda om sidan före köp.</p>}
            {reportFramework === 'k3' && <p>K3 gäller för det valda året. Köpet omfattar bokslut och K3-granskning. En slutlig PDF kräver att bolaget och årets transaktioner omfattas av stödet.</p>}
            {reportFramework === 'k2' && <>
              <FrameworkReview purchase={companyName && !fiscalPeriodProblem(start, end) ? {company:companyName, type:'Engångsköp'} : undefined} {...previousYears(fiscalPeriods, start)} value={assessment} onChange={next=>{setReview(next); setExternal(false)}} />
              {decision.auditRequired === true && <p>Revision krävs. Färdigställ årsredovisningen med revisorn utanför Nordklart. Revisorns hänvisning och revisionsberättelse behöver hanteras separat.</p>}
              <p>Vid beställning sparar vi året och ditt val av K2 eller externt färdigställande. För K2 sparar vi också regelversion och revisionsbesked. Svaren sparas inte här. Gör den slutliga prövningen i årsredovisningen.</p>
            </>}
            {reportFramework !== 'unavailable' && !k2Ready && <label className="flex items-start gap-2"><input type="checkbox" checked={external} onChange={e=>setExternal(e.target.checked)} />
              Jag vill köpa bokslut och ansvarar för att lämna in årsredovisningen utanför Nordklart. Om årsredovisningen inte kan färdigställas här ansvarar jag även för att färdigställa den externt.</label>}
          </div>}
          {companyEntity === 'enskild_firma' && <p className="mt-3 text-sm">{soleTraderScope(yearEndPeriodId ? start : undefined)}</p>}
          {reserved && <p role="status">Det finns redan ett köp för året. Kontrollera status under Köp och fakturering innan du försöker igen.</p>}
          {selectedPeriodPurchased ? <p className="mt-2 rounded-lg bg-success/10 px-3 py-2 text-xs text-success">Bokslutsåtkomst är redan aktiv för det valda räkenskapsåret.</p> : null}
          <p className="mt-3 text-xs leading-5 text-muted-foreground">Köpet gäller endast det valda räkenskapsåret för företaget ovan. Underlagen skapas för din granskning — ingenting lämnas in automatiskt utan ditt godkännande. Ingår inte: löpande bokföring, bank, fakturering och lön (kräver abonnemang).</p>
        </fieldset> : null}<Button className="mt-5 w-full" disabled={disabled} onClick={() => openCheckout(plan.id, isYearEnd ? checkoutPeriodId : undefined)}>{pending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CreditCard className="mr-2 h-4 w-4" />}{label}</Button></article>
      })}</div>
    </section>
  )
}
