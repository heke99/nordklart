import { PurchaseHistory, type PurchaseRow } from '@/components/billing/PurchaseHistory'
import { activeYearEndPurchase, purchaseFramework, purchaseSnapshot } from '@/lib/billing/year-end-purchase'

import { expect, it, vi } from 'vitest'
import { createElement, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { BillingActions } from '@/components/billing/BillingActions'
import Terms from '@/app/(public)/prisvillkor/page'

vi.mock('@/components/marketing/MarketingInfoPage', () => ({
  MarketingInfoPage: ({ sections }: { sections: unknown }) => JSON.stringify(sections),
}))

function offer(props: Partial<ComponentProps<typeof BillingActions>>) {
  return renderToStaticMarkup(createElement(BillingActions, {
    companyId: 'company',
    plans: [{id:'p', name:'Bokslut', description:null, productCode:'year_end', planCode:'year_end_one_time',
      price:2495, currency:'SEK', stripeReady:true, productType:'one_time', billingInterval:'one_time'}],
    fiscalPeriods:[], hasActiveBaseSubscription:false, hasBaseCommercialAccess:false, hasStripeCustomer:false,
    activeSubscriptionId:null, activePlanVersionId:null, changeRequests:[], ...props,
  }))
}
it('KÖP-1 hides duplicate offers and distinguishes an unavailable lookup', () => {
  expect(offer({ yearEndIncluded:true })).not.toContain('Köp bokslut')
  const failed = offer({ yearEndUnavailable:true })
  expect(failed).not.toContain('Köp bokslut')
  expect(failed).toContain('kunde inte kontrolleras')
})
it('KÖP-7 limits the document list to the selected entity and distinguishes drafts', () => {
  const ab=offer({companyEntity:'aktiebolag'})
  expect(ab).toContain('INK2')
  expect(ab).toContain('K3 kan låsas som PDF för mindre fristående privata aktiebolag')
  expect(ab).not.toContain('NE-bilaga')
  const ef=offer({companyEntity:'enskild_firma'})
  expect(ef).toContain('NE-bilaga för enskild firma')
  expect(ef).toContain('K1-utskrift')
  expect(ef).toContain('Ordinarie årsbokslut färdigställs externt')
  expect(ef).not.toContain('INK2')
  expect(offer({})).not.toMatch(/INK2|NE-bilaga/)
})
it('KÖP-8 aligns the timing of a plan change with published terms', () => {
  const ui=offer({hasActiveBaseSubscription:true,hasBaseCommercialAccess:true})
  const terms=renderToStaticMarkup(createElement(Terms))
  for (const text of [ui,terms]) {
    expect(text).toContain('nästa faktureringsperiod')
    expect(text).toMatch(/granskas?\b|granskar\b/)
    expect(text).toContain('behåller du nuvarande pris perioden ut')
    expect(text).toContain('Det nya priset faktureras i förskott från nästa period.')
    expect(text).toContain('provperioden')
    expect(text).toContain('stämma av datum och eventuell debitering')
    expect(text).not.toContain('aktiveras direkt')
  }
})

it('KÖP-8 a recommended plan is a request, not an activation after a new payment', () => {
  const text = offer({
    hasActiveBaseSubscription: true, hasBaseCommercialAccess: true, activePlanVersionId: 'old',
    plans: [{ id: 'target', name: 'Plus', description: null, productCode: 'company', planCode: 'company_plus',
      price: 999, currency: 'SEK', stripeReady: true, productType: 'subscription', billingInterval: 'month' }],
    preselectedPlanVersionId: 'target', requestedFeatureName: 'Lön',
  })
  expect(text).toContain('Planen är förvald i planbytesfältet.')
  expect(text).not.toContain('bekräftar köpet eller planbytet')
  expect(text).not.toContain('först efter verifierad betalning')
})

const paid: PurchaseRow = {
  id: 'purchase', fiscal_period_id: 'period', purchase_type: 'year_end', status: 'paid',
  created_at: '2025-12-30T12:00:00Z', paid_at: '2025-12-31T23:30:00Z', price_excl_vat: 990, currency: 'SEK',
  gross_paid_minor: 0, refunded_minor: 0,
  permanent_access: false, access_revoked_at: null, access_starts_at: null, access_expires_at: null,
}
const now = Date.parse('2026-02-01T00:00:00Z')
function history(row: PurchaseRow, unavailable = false) {
  return renderToStaticMarkup(createElement(PurchaseHistory, {
    purchases: [row], companyId: 'company', companyName: 'Provfirma', entity: 'enskild_firma', now, unavailable,
    periods: [{ id:'period', period_start:'2025-01-01', period_end:'2025-12-31', name:'År' }],
  }))
}

it('KÖP-7 uses the Swedish payment date, period, net price and document limitations', () => {
  const html = history(paid)
  expect(html).toContain('Betalt 2026-01-01')
  expect(html).toMatch(/990.*exkl. moms/)
  expect(html).toContain('2025-01-01 – 2025-12-31')
  expect(html).toContain('äldre räkenskapsår')
  expect(html).not.toMatch(/INK2|K1-utskrift/)
  expect(html).toContain('href="/bookkeeping/year-end?period=period&amp;company_id=company"')
  expect(history({ ...paid, fiscal_period_id:'unavailable' })).not.toMatch(/>Aktiv<|Öppna bokslut/)
  expect(history(paid,true)).not.toMatch(/>Aktiv<|Öppna bokslut/)
})

it.each([
  ['SEK', 123750, 1, '1 237,50', '0,01', '1 237,49'],
  ['JPY', 990, 200, '990', '200', '790'],
  ['KWD', 123450, 12250, '123,450', '12,250', '111,200'],
  ['ISK', 99000, 20000, '990', '200', '790'],
  ['UGX', 99000, 20000, '990', '200', '790'],
] as const)('Å1 keeps partial refunds separate from access and uses the payment unit for %s',
  (currency, gross_paid_minor, refunded_minor, gross, refund, balance) => {
    const text = history({ ...paid, price_excl_vat: null, currency, gross_paid_minor, refunded_minor }).replace(/\s+/g, ' ')
    expect(text).toContain('>Aktiv<')
    expect(text).toContain('Öppna bokslut')
    expect(text).toContain(`Debiterat ${gross} `)
    expect(text).toContain(`Återbetalat −${refund} `)
    expect(text).toContain(`Efter återbetalning ${balance} `)
    expect(text).not.toContain('exkl. moms')
  })

it('Å1 shows a full refund without offering access or a negative zero balance', () => {
  const text = history({ ...paid, status: 'refunded', gross_paid_minor: 123750, refunded_minor: 123750 }).replace(/\s+/g, ' ')
  expect(text).toContain('Återbetalat −1 237,50 kr · Efter återbetalning 0,00 kr')
  expect(text).not.toContain('Öppna bokslut')
})

it.each([
  {}, { gross_paid_minor: 100 }, { gross_paid_minor: 100, refunded_minor: 101 },
  { gross_paid_minor: 100, refunded_minor: '0.5' }, { gross_paid_minor: '9007199254740993', refunded_minor: 1 },
  { gross_paid_minor: 100, refunded_minor: 1, currency: 'ISK' }, { gross_paid_minor: 100, refunded_minor: 1, paid_at: null },
  { gross_paid_minor: 100, refunded_minor: 1, currency: 'bad-code' },
])('Å1 does not invent a refund breakdown for incomplete, unsettled or inconsistent amounts %j', fields => {
  expect(history({ ...paid, ...fields })).not.toMatch(/Debiterat|Återbetalat −|Efter återbetalning|NaN/)
})

it.each([
  { status:'pending_payment', paid_at:null }, { status:'refunded' }, { paid_at:null },
  { access_starts_at:'2026-02-01T00:00:01Z' }, { access_expires_at:'2026-02-01T00:00:00Z' },
  { permanent_access:true, access_revoked_at:'2026-01-01T00:00:00Z' },
])('does not present an active year for %j', change => {
  const row = { ...paid,...change }
  expect(activeYearEndPurchase(row,now)).toBe(false)
  expect(history(row)).not.toMatch(/>Aktiv<|Öppna bokslut/)
})

it.each([
  ['stripe_dispute_open', 'Pågående betalningstvist'],
  ['stripe_dispute_lost', 'Avslutad betalningstvist'],
])('KÖP-6 distinguishes %s from an ordinary cancellation and from a refund', (revocation_reason, message) => {
  const html = history({ ...paid, status: 'cancelled', access_revoked_at: '2026-01-10T00:00:00Z', revocation_reason })
  expect(html).toContain(message)
  expect(html).toContain('Åtkomst återkallad')
  expect(html).not.toMatch(/Återbetald|Öppna bokslut|>Aktiv<|>Avbruten</)
  expect(history({ ...paid, revocation_reason: null })).toContain('Öppna bokslut')
})

it('KÖP-6 shows a reversed payment for review without offering another checkout or claiming a refund', () => {
  const review = { ...paid, status: 'cancelled', access_revoked_at: '2026-01-01T10:00:00Z', revocation_reason: 'stripe_repurchase_review' }
  const html = history(review)
  expect(html).toContain('Betalning behöver stämmas av')
  expect(html).toContain('Kontakta Nordklart')
  expect(html).not.toMatch(/Återbetald|Öppna bokslut|>Aktiv</)
  expect(purchaseSnapshot([review], now)).toEqual({ now, purchased: [], reserved: ['period'] })
  expect(purchaseSnapshot([review, { ...paid, id: 'later' }], now).purchased).toEqual(['period'])
})

it('keeps pending purchases out of both active access and duplicate checkout at expiry', () => {
  const snapshot = purchaseSnapshot([
    paid,
    { ...paid, fiscal_period_id:'pending', status:'pending_payment', paid_at:null },
    { ...paid, fiscal_period_id:'unknown', paid_at:null },
    { ...paid, fiscal_period_id:'expired', access_expires_at:new Date(now).toISOString() },
    { ...paid, fiscal_period_id:'permanent', permanent_access:true, access_expires_at:new Date(now).toISOString() },
  ],now)
  expect(snapshot).toEqual({now, purchased:['period','permanent'], reserved:['pending','unknown']})
})

const subscription = {
  id: 'target', name: 'Företag Plus', description: 'Bokföring och bokslut', productCode: 'company', planCode: 'company_plus',
  price: 999, currency: 'SEK', stripeReady: true, productType: 'subscription' as const, billingInterval: 'month',
}

it('Å4 discloses draft-only liquidation support before purchase, subscription and plan change', () => {
  const company = { companyEntity: 'aktiebolag', companyFramework: 'k2' }
  const plan = { ...company, plans: [subscription] }
  for (const [html, action] of [
    [offer(company), 'Köp bokslut'],
    [offer(plan), 'Välj plan'],
    [offer({ ...plan, hasActiveBaseSubscription: true, hasBaseCommercialAccess: true,
      activeSubscriptionId: 'current', activePlanVersionId: 'old' }), 'Begär planbyte'],
  ]) {
    expect(html).toMatch(/Vid likvidation[^.]*endast utkast.*likvidatorn utanför Nordklart/)
    expect(html.indexOf('Vid likvidation')).toBeLessThan(html.indexOf(action))
  }
  for (const plans of [undefined, [subscription]]) {
    expect(offer({ companyEntity: 'enskild_firma', ...(plans && { plans }) })).not.toContain('likvidatorn')
  }
})

it.each([false, true])('Å3 explains K3 limits before subscription or plan change (active=%s)', active => {
  const ui = offer({ plans: [subscription], companyEntity: 'aktiebolag', companyFramework: 'k3',
    hasActiveBaseSubscription: active, hasBaseCommercialAccess: active, activePlanVersionId: active ? 'old' : null,
    activeSubscriptionId: active ? 'current' : null, preselectedPlanVersionId: subscription.id })
  const action = active ? 'Begär planbyte' : 'Välj plan'
  expect(ui).toContain(action)
  expect(ui).toContain('K3 kan låsas som PDF för mindre fristående privata aktiebolag')
  expect(ui).toContain('lämnas in utanför Nordklart')
  expect(ui.indexOf('K3 kan låsas som PDF för mindre fristående privata aktiebolag')).toBeLessThan(ui.indexOf(action))
  expect(ui).not.toContain('Köp bokslut')
})

it('Å3 offers an annual check before subscription without promising a completed K3 or a regular sole trader statement', () => {
  const ab = offer({ plans: [subscription], companyEntity: 'aktiebolag', companyFramework: 'k2' })
  expect(ab).toContain('Pröva K2 före planvalet')
  expect(ab).toContain('varje räkenskapsår')
  expect(ab).toContain('K3 kan låsas som PDF för mindre fristående privata aktiebolag')
  const ef = offer({ plans: [subscription], companyEntity: 'enskild_firma' })
  expect(ef).toContain('Ordinarie årsbokslut färdigställs externt')
  expect(ef).not.toMatch(/Pröva K2|K3 kan låsas/)
  const addon = offer({ plans: [{ ...subscription, productType: 'addon' }], companyEntity: 'aktiebolag' })
  expect(addon).not.toContain('Pröva K2')
})

it('Å3 offers an annual K2 review for a saved K2 year after changing the default to K3', () => {
  const ui = offer({ plans: [subscription], companyEntity: 'aktiebolag', companyFramework: 'k3',
    fiscalPeriods: [{ id:'2025', name:'2025', periodStart:'2025-01-01', periodEnd:'2025-12-31',
      reportFramework:purchaseFramework([{report_framework:'k2'}], 'k3') }] })
  expect(ui).toContain('Pröva K2 före planvalet')
  expect(ui).toContain('2025-01-01 – 2025-12-31')
})

it('Å3 distinguishes no annual choice from an unreadable or ambiguous period', () => {
  expect(purchaseFramework([], 'k3')).toBe('k3')
  expect(purchaseFramework([{ report_framework: null }], 'k2')).toBe('k2')
  expect(purchaseFramework([{ report_framework: 'k3' }], 'k2')).toBe('k3')
  expect(purchaseFramework([{ report_framework: 'k2' }], null)).toBe('k2')
  expect(purchaseFramework([], null)).toBeNull()
  for (const invalid of [undefined, null, [{}], [{ report_framework: 'unknown' }], [{report_framework:'k2'}, {report_framework:'k3'}]]) {
    expect(purchaseFramework(invalid, 'k2')).toBe('unavailable')
  }
})
