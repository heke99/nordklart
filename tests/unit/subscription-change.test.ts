// KÖP-8. Exercise the request, admin decision, schedule payload, invoice
// ingestion and customer view. No network or provider account is used.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Children, isValidElement, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { BillingActions } from '@/components/billing/BillingActions'
import { POST as requestChange } from '@/app/api/billing/subscription-changes/route'
import { processSubscriptionChangeRequestAction } from '@/app/(dashboard)/platform/price-plans/actions'
import { POST as recordEvent } from '@/app/api/stripe/webhook/route'
import BillingPage from '@/app/(dashboard)/settings/billing/page'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/navigation', () => ({ redirect: (url: string) => { throw Error(decodeURIComponent(url)) } }))
vi.mock('@/lib/auth/require-auth', () => ({ requireAuth: async () => ({ user, supabase: db }) }))
vi.mock('@/lib/auth/platform', () => ({ requirePlatformAdmin: async () => ({ user, supabase: db }) }))
vi.mock('@/lib/company/context', () => ({ getActiveCompanyId: async () => 'company' }))
vi.mock('@/lib/billing/access', () => ({ canManageCompanyBilling: async () => billingManager }))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => db, createServiceClient: () => db }))
vi.mock('@/lib/billing/stripe', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/billing/stripe')>(),
  verifyStripeWebhookSignature: () => true,
  retrieveStripeSubscription: async (id: string) => id === 'sub' ? remote : addons.get(id),
  createStripeSubscriptionScheduleFromSubscription: () => newSchedule(),
}))

const user = { id: 'owner' }
const subscriptionId = '11111111-1111-4111-8111-111111111111'
const target = '22222222-2222-4222-8222-222222222222'
const requestedAt = '2026-06-15T12:00:00Z'
const boundary = '2026-06-30T22:00:00.000Z' // July 1 in Sweden
const end = Date.parse(boundary) / 1000
const newSchedule = vi.fn(() => ({ id: 'schedule' }))
type Row = Record<string, unknown>
let remote: Row
const addons = new Map<string, Row>()
const cancellations: string[] = []
const cancelReplies = new Map<string, Row>()
const beforeRead = vi.fn<(table: string) => void>()
let tables: Record<string, Row[]>
let submitted: URLSearchParams
let expectedAddonRows: number | undefined
let checkoutReadError = false
let eventRead: 'ok' | 'error' | 'missing' = 'ok'
let invoiceRead: 'ok' | 'error' | 'missing' = 'ok'
let billingManager = true
let historyCap = 1000
let interruptedHistory: 'fiscal_periods' | 'one_time_purchases' | null = null
const db = {
  auth: { getUser: async () => ({ data: { user } }) },
  from(table: string) {
    beforeRead(table)
    let rows = tables[table] ?? []
    let selected = ''
    const history = table === 'fiscal_periods' || table === 'one_time_purchases'
    let exact = false
    let from = 0
    let to = Number.MAX_SAFE_INTEGER
    const order: Array<(a: Row, b: Row) => number> = []
    const result = () => {
      if (table === 'stripe_invoice_records' && invoiceRead !== 'ok') {
        return { data: null, error: invoiceRead === 'error' ? { message: 'Unavailable' } : null }
      }
      if (table === 'billing_events' && eventRead !== 'ok') {
        return { data: null, error: eventRead === 'error' ? { message: 'Unavailable' } : null }
      }
      if (table === interruptedHistory && from > 0) return { data: null, count: null, error: { message: 'Unavailable' } }
      const page = history ? rows.slice(from, Math.min(from + historyCap, to + 1)) : rows
      const data = table === 'one_time_purchases' || table === 'stripe_invoice_records'
        ? page.map(row => Object.fromEntries(selected.split(',').map(key => [key.trim(), row[key.trim()]])))
        : page
      if (history) return { data, count: exact ? rows.length : null, error: null }
      return { data, count: table === 'company_subscription_items' ? expectedAddonRows ?? rows.length : rows.length, error: null }
    }
    return {
      select(columns: string, options?: { count?: string }) { selected = columns; exact = options?.count === 'exact'; return this }, not() { return this },
      order(key: string, options: { ascending: boolean; nullsFirst?: boolean }) {
        if (table === 'stripe_invoice_records' || history) {
          // PostgreSQL DESC defaults to NULLS FIRST. Keep each order term
          // ahead of subsequent terms, as PostgREST does.
          const nullFirst = options.nullsFirst ?? !options.ascending
          order.push((a, b) => {
            if (a[key] === b[key]) return 0
            if (a[key] == null) return nullFirst ? -1 : 1
            if (b[key] == null) return nullFirst ? 1 : -1
            return String(a[key]).localeCompare(String(b[key])) * (options.ascending ? 1 : -1)
          })
          rows = [...rows].sort((a, b) => order.reduce((result, compare) => result || compare(a, b), 0))
        }
        if (key === 'requested_at' && !options.ascending) {
          rows = [...rows].sort((a, b) => Date.parse(String(b[key])) - Date.parse(String(a[key])))
        }
        return this
      },
      limit(n: number) { rows = rows.slice(0, n); return this },
      range(start: number, end: number) {
        if (history) { from = start; to = end } else rows = rows.slice(start, end + 1)
        return this
      },
      lte(key: string, value: string) {
        if (table === 'fiscal_periods') rows = rows.filter(r => String(r[key]) <= value)
        return this
      }, or() { return this }, update() { return this },
      insert: async (row: Row) => {
        if (table === 'stripe_webhook_events') {
          tables[table] = [...rows, { id: row.stripe_event_id, attempt_count: 1, status: 'received', ...row }]
        }
        return { error: null }
      },
      eq(key: string, value: unknown) {
        if (key !== 'arsredovisning_narratives.company_id') rows = rows.filter(r => r[key] === value)
        return this
      },
      in(key: string, values: unknown[]) { rows = rows.filter(r => values.includes(r[key])); return this },
      maybeSingle: async () => {
        if (table !== 'billing_checkout_sessions') return { data: rows[0], error: null }
        if (checkoutReadError) return { data: null, error: { message: 'Unavailable' } }
        // The return handler must request the actual payment state from the database.
        const data = rows[0] && Object.fromEntries(selected.split(',').map(k => [k.trim(), rows[0][k.trim()]]))
        return { data, error: null }
      },
      then: (resolve: (v: unknown) => void) => resolve(result()),
    }
  },
  rpc(name: string, p: Row) {
    if (name === 'company_request_subscription_change') {
      tables.company_subscription_change_requests.push({
        id: 'request', status: 'requested', request_type: p.p_request_type, requested_at: requestedAt,
        subscription_id: p.p_subscription_id, target_plan_version_id: p.p_target_plan_version_id, company_id: 'company',
      })
      return { data: 'request', error: null }
    }
    if (name === 'platform_mark_subscription_change_request') {
      Object.assign(tables.company_subscription_change_requests[0], { status: p.p_status, effective_at: p.p_effective_at })
      return { error: null }
    }
    if (name === 'platform_set_subscription_cancellation_state') {
      Object.assign(tables.company_subscriptions[0], {
        cancel_at_period_end: p.p_cancel_at_period_end, cancelled_at: p.p_effective_at,
      })
      return { error: null }
    }
    if (name === 'stripe_sync_subscription_v3') {
      // Model only the successful database mapping of price -> plan version.
      const version = tables.platform_plan_versions.find(v => v.stripe_price_id === p.p_stripe_price_id)
      const sub = tables.company_subscriptions.find(s => s.external_subscription_id === p.p_stripe_subscription_id)
      if (!version || !sub) throw Error('Unknown price or subscription')
      Object.assign(sub, { plan_version_id: version.id, current_period_end: p.p_current_period_end })
      const change = tables.company_subscription_change_requests[0]
      if (change.target_plan_version_id === version.id && change.status === 'scheduled') change.status = 'applied'
      return { throwOnError: async () => ({ data: { applied: true } }) }
    }
    if (name === 'stripe_record_invoice_event_v2') {
      const invoiceAmount = (minor: unknown) => minor == null ? null : Number(minor) / 100
      tables.stripe_invoice_records.push({
        id: p.p_stripe_invoice_id, company_id: 'company', invoice_date: p.p_invoice_date,
        status: p.p_invoice_status, currency: 'SEK', amount_excl_vat: invoiceAmount(p.p_amount_subtotal_minor),
        tax_amount: invoiceAmount(p.p_amount_tax_minor), amount_incl_vat: invoiceAmount(p.p_amount_total_minor),
      })
      return { throwOnError: async () => ({ error: null }) }
    }
    throw Error(name)
  },
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(requestedAt))
  vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_offline')
  vi.stubEnv('STRIPE_WEBHOOK_SECRET', 'whsec_offline')
  vi.stubEnv('STRIPE_TAX_ENABLED', 'true')
  vi.stubEnv('STRIPE_TAX_MODE', 'automatic')
  addons.clear()
  beforeRead.mockReset()
  cancellations.length = 0
  cancelReplies.clear()
  expectedAddonRows = undefined
  checkoutReadError = false
  eventRead = 'ok'
  invoiceRead = 'ok'
  billingManager = true
  historyCap = 1000
  interruptedHistory = null
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (new URL(url).pathname === '/v1/prices/new_price') {
      const row = tables.platform_plan_versions[1]
      return Response.json({
        id: 'new_price', active: true, livemode: false, tax_behavior: 'exclusive',
        billing_scheme: 'per_unit', type: 'recurring', currency: 'sek',
        unit_amount: row.billing_interval === 'year' ? 240000 : row.price_excl_vat === 99 ? 9900 : 34960,
        product: { id: 'prod_plus', active: true, tax_code: 'txcd_10103001' },
        recurring: { interval: row.billing_interval, interval_count: 1, usage_type: 'licensed' },
      })
    }
    submitted = new URLSearchParams(String(init.body))
    if (submitted.get('cancel_at_period_end') === 'true') {
      const id = new URL(url).pathname.split('/').at(-1)!
      cancellations.push(id)
      return Response.json({ id, cancel_at_period_end: true, current_period_end: end, ...cancelReplies.get(id) })
    }
    return Response.json({ id: 'schedule' })
  })
  newSchedule.mockClear()
  remote = { id: 'sub', status: 'active', items: { data: [{
    quantity: 1, price: { id: 'old_price' }, current_period_start: Date.parse('2026-05-31T22:00:00Z') / 1000,
    current_period_end: end,
  }] } }
  tables = {
    company_subscriptions: [{ id: subscriptionId, company_id: 'company', status: 'active', current_period_end: boundary,
      external_provider: 'stripe', external_subscription_id: 'sub', plan_version_id: 'old' }],
    company_subscription_change_requests: [],
    stripe_invoice_records: [],
    platform_plan_versions: [
      { id: 'old', plan_id: 'current', stripe_price_id: 'old_price', status: 'retired', price_excl_vat: 199, currency: 'SEK', billing_interval: 'month' },
      { id: target, plan_id: 'new', status: 'active', stripe_price_id: 'new_price',
        stripe_tax_behavior: 'exclusive', stripe_product_id: 'prod_plus',
        plan: { status: 'active', is_public: true, audience_type: 'company', product: { status: 'active', product_type: 'subscription', stripe_tax_code: 'txcd_10103001' } }, price_excl_vat: 349.60, currency: 'SEK', billing_interval: 'month' },
    ],
    platform_price_plans: [{ id: 'current', name: 'Start' }, { id: 'new', name: 'Plus' }],
  }
})
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.useRealTimers() })

async function customerView() {
  const page = await BillingPage({ searchParams: Promise.resolve({}) })
  return renderToStaticMarkup(page).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
}

async function submit(requestType: 'change_plan' | 'cancel_subscription' = 'change_plan') {
  const res = await requestChange(new Request('http://localhost/api/billing/subscription-changes', {
    method: 'POST', body: JSON.stringify({
      subscriptionId, requestType, targetPlanVersionId: requestType === 'change_plan' ? target : undefined,
    }),
  }))
  expect(res.status).toBe(201)
  const data = new FormData()
  data.set('request_id', (await res.json()).requestId)
  return data
}

it.each([
  { price: 34960, tax: 8740, gross: 43700, label: '349,60', interval: 'month', period: 'månad', trial: false },
  { price: 9900, tax: 2475, gross: 12375, label: '99,00', interval: 'month', period: 'månad', trial: false },
  { price: 240000, tax: 60000, gross: 300000, label: '2 400,00', interval: 'year', period: 'år', trial: true },
])('KÖP-8 request to sample invoice at $price öre', async ({price, tax, gross, label, interval, period, trial}) => {
  if (trial) Object.assign(remote, { status: 'trialing', trial_end: end })
  Object.assign(tables.platform_plan_versions[1], { price_excl_vat: price / 100, billing_interval: interval })
  const data = await submit()
  const pending = await customerView()
  expect(pending).toContain('Datum har ännu inte bekräftats')
  expect(pending).toContain('nuvarande period slutar 2026-07-01')
  expect(pending).toContain('behåller du nuvarande pris perioden ut')
  expect(pending).toContain('Start')
  await expect(processSubscriptionChangeRequestAction(data)).rejects.toThrow(/notice=/)
  expect(submitted.get('proration_behavior')).toBe('none')
  expect(submitted.get('metadata[nordklart_target_plan_version_id]')).toBe(target)
  for (const phase of [0, 1]) expect(submitted.get(`phases[${phase}][proration_behavior]`)).toBe('none')
  expect(submitted.get('phases[0][items][0][price]')).toBe('old_price')
  expect(submitted.get('phases[0][end_date]')).toBe(String(end))
  expect(submitted.get('phases[0][trial_end]')).toBe(trial ? String(end) : null)
  expect(submitted.get('phases[1][start_date]')).toBe(String(end))
  expect(submitted.get('phases[1][items][0][price]')).toBe('new_price')
  const scheduled = await customerView()
  expect(scheduled).toContain('Schemalagt till 2026-07-01')
  expect(scheduled).toContain(`Plus · ${label} kr / ${period} exkl. moms`)
  expect(tables.company_subscriptions[0].plan_version_id).toBe('old')
  expect(tables.stripe_invoice_records).toHaveLength(0)
  vi.setSystemTime(new Date(boundary))
  const next = interval === 'year' ? '2027-07-01' : '2026-08-01'
  remote = { id: 'sub', status: 'active', items: { data: [{
    price: { id: submitted.get('phases[1][items][0][price]') },
    current_period_start: end, current_period_end: Date.parse(next + 'T00:00:00+02:00') / 1000,
  }] } }
  const changed = await recordEvent(new Request('http://localhost/api/stripe/webhook', {
    method: 'POST', body: JSON.stringify({ id: 'renewal', type: 'customer.subscription.updated',
      created: end, data: { object: { id: 'sub' } } }),
  }))
  expect(changed.status).toBe(200)
  expect(tables.company_subscriptions[0].plan_version_id).toBe(target)
  const renewed = await customerView()
  expect(renewed).toContain(`Basplan Plus ${label} kr exkl. moms`)
  expect(renewed).toContain(`nuvarande period slutar ${next}`)
  expect(renewed).not.toContain('Schemalagt till')
  const response = await recordEvent(new Request('http://localhost/api/stripe/webhook', {
    method: 'POST', body: JSON.stringify({ id: 'event', type: 'invoice.paid', data: { object: {
      id: 'invoice', status: 'paid', subscription: 'sub', created: end - 7200,
      effective_at: trial ? null : end, status_transitions: { finalized_at: trial ? end : end + 86400 },
      total: gross, total_taxes: [{ amount: tax }], currency: 'sek',
    } } }),
  }))
  expect(response.status).toBe(200)
  expect(tables.stripe_invoice_records).toEqual([expect.objectContaining({
    invoice_date: boundary, amount_excl_vat: price / 100, tax_amount: tax / 100, amount_incl_vat: gross / 100,
  })])
  expect(await customerView()).toContain(`Betald · Fakturadatum 2026-07-01 Exkl. moms ${label} kr`)
})

it.each([
  ['draft', 'Utkast'], ['open', 'Öppen'], ['paid', 'Betald'], ['void', 'Makulerad'],
  ['uncollectible', 'Osäker fordran'], [null, 'Status okänd'], ['updated', 'Status okänd'],
])('Å1 distinguishes stored invoice status %s without changing amounts or following a stale notification', async (status, label) => {
  tables.stripe_invoice_records = [{
    id: 'invoice', company_id: 'company', status, invoice_date: boundary, currency: 'SEK',
    amount_excl_vat: '100.00', tax_amount: '25.00', amount_incl_vat: '125.00',
  }]
  tables.billing_events = [{
    id: 'late', company_id: 'company', event_type: 'stripe.invoice.draft', created_at: boundary,
    amount_excl_vat: '80.00', currency: 'SEK',
  }]
  const text = await customerView()
  expect(text).toContain(`Fakturor och moms ${label}${status === 'draft' ? '' : ' · Fakturadatum 2026-07-01'} Exkl. moms 100,00 kr · Moms 25,00 kr · Inkl. moms 125,00 kr`)
  expect(text).toContain('Fakturautkast')
})

it('Å1 reads the cumulative refund for the linked purchase once, independently of its event history', async () => {
  tables.one_time_purchases = [{
    id: 'purchase', company_id: 'company', purchase_type: 'year_end', status: 'paid',
    paid_at: requestedAt, created_at: requestedAt, price_excl_vat: '792.00', currency: 'SEK',
    gross_paid_minor: '99000', refunded_minor: '20000',
    access_starts_at: null, access_expires_at: null, access_revoked_at: null, permanent_access: false,
  }]
  tables.billing_events = ['refund.created', 'refund.updated', 'charge.refunded'].map(event_type => ({
    id: event_type, event_type, company_id: 'company', amount_excl_vat: null, currency: 'SEK', created_at: boundary,
  }))
  const text = await customerView()
  expect(text).toContain('792,00 kr exkl. moms')
  expect(text).toContain('Debiterat 990,00 kr · Återbetalat −200,00 kr · Efter återbetalning 790,00 kr')
  expect(text.match(/−200,00 kr/g)).toHaveLength(1)
  tables.one_time_purchases[0].refunded_minor = 0
  expect(await customerView()).not.toContain('Efter återbetalning')
})

function purchaseRecords(newer: number) {
  const purchase = {
    company_id: 'company', purchase_type: 'year_end', created_at: requestedAt, paid_at: requestedAt,
    currency: 'SEK', price_excl_vat: '990.00', gross_paid_minor: 123750, refunded_minor: 0,
    access_revoked_at: null, access_starts_at: null, access_expires_at: null, permanent_access: false,
  }
  tables.one_time_purchases = [
    { ...purchase, id: '0000', status: 'paid', fiscal_period_id: 'older' },
    ...Array.from({ length: newer }, (_, index) => ({
      ...purchase, id: String(index + 1).padStart(4, '0'), status: index === 0 ? 'pending_payment' : 'failed',
      fiscal_period_id: 'recent', paid_at: null, gross_paid_minor: 0,
    })),
  ]
  tables.fiscal_periods = ['older', 'recent', 'future'].map((id, index) => ({
    company_id: 'company', id, name: id, arsredovisning_narratives: [],
    period_start: (2024 + index) + '-01-01', period_end: (2024 + index) + '-12-31',
  }))
}

async function purchaseSection(purchase_page?: string) {
  const page = await BillingPage({ searchParams: Promise.resolve({ purchase_page }) })
  const actions = Children.toArray(page.props.children).find(child =>
    isValidElement(child) && child.type === BillingActions)
  if (!isValidElement<ComponentProps<typeof BillingActions>>(actions)) throw Error('Missing billing actions')
  const html = renderToStaticMarkup(page).split('Köp och fakturering')[1].split('</section>')[0]
  return { html, props: actions.props }
}

it('Å1 keeps a paid year and a pending reservation in checkout even beyond 1,000 newer purchases', async () => {
  purchaseRecords(1001)
  const { html, props } = await purchaseSection()
  expect(props.yearEndUnavailable).toBe(false)
  expect(props.yearEndPurchasedPeriodIds).toEqual(['older'])
  expect(props.yearEndReservedPeriodIds).toEqual(['recent'])
  expect(html.match(/<article/g)).toHaveLength(20)
  expect(html).toContain('href="/settings/billing?purchase_page=2#kop"')
  const last = await purchaseSection('51')
  expect(last.html.match(/<article/g)).toHaveLength(2)
  expect(last.html).toContain('Väntar på betalning')
  expect(last.html).toContain('href="/bookkeeping/year-end?period=older&amp;company_id=company"')
  expect(last.html).toContain('Nyare köp')
  expect(last.html).not.toContain('Äldre köp')
})

it('Å1 reads the older fiscal period even when a gateway returns only one row', async () => {
  purchaseRecords(0)
  historyCap = 1
  const { html, props } = await purchaseSection()
  expect(props.fiscalPeriods.map(period => period.id)).toEqual(['recent', 'older'])
  expect(html).toContain('2024-01-01 – 2024-12-31')
  expect(html).toContain('Öppna bokslut 2024')
})

it.each(['one_time_purchases', 'fiscal_periods'] as const)('Å1 treats a missing second %s page as incomplete', async table => {
  purchaseRecords(1)
  historyCap = 1
  interruptedHistory = table
  const { html, props } = await purchaseSection()
  expect(props.yearEndUnavailable).toBe(true)
  expect(html).toContain('Köphistoriken kunde inte hämtas i sin helhet')
  expect(html).not.toMatch(/Inga engångsköp ännu|Öppna bokslut/)
})

async function invoiceSection(invoice_page?: string) {
  const page = await BillingPage({ searchParams: Promise.resolve({ invoice_page }) })
  return renderToStaticMarkup(page).split('Fakturor och moms')[1].split('</section>')[0].replace(/\s+/g, ' ')
}

it.each([
  { net: null, tax: null, total: 71910, expected: 'Exkl. moms – · Moms – · Inkl. moms 719,10 kr' },
  { net: 71910, tax: 0, total: 71910, expected: 'Exkl. moms 719,10 kr · Moms 0,00 kr · Inkl. moms 719,10 kr' },
  { net: 0, tax: 0, total: 0, expected: 'Exkl. moms 0,00 kr · Moms 0,00 kr · Inkl. moms 0,00 kr' },
  { net: null, tax: null, total: null, expected: 'Exkl. moms – · Moms – · Inkl. moms –' },
])('Å1 distinguishes unknown invoice amounts from confirmed zero in the customer view %#', async ({ net, tax, total, expected }) => {
  db.rpc('stripe_record_invoice_event_v2', {
    p_stripe_invoice_id: 'invoice', p_invoice_status: 'paid', p_invoice_date: boundary,
    p_amount_subtotal_minor: net, p_amount_tax_minor: tax, p_amount_total_minor: total,
  })
  const section = await invoiceSection()
  expect(section).toContain(expected)
  expect(section).not.toContain('NaN')
  if (tax === null) expect(section).not.toContain('0,00 kr')
})

it('Å1 keeps the newest dated invoice ahead of undated drafts and makes all older rows reachable', async () => {
  const invoice = {
    company_id: 'company', currency: 'SEK', created_at: requestedAt, invoice_date: boundary, status: 'paid',
    amount_excl_vat: 100, tax_amount: 25, amount_incl_vat: 125,
  }
  tables.stripe_invoice_records = [
    ...Array.from({ length: 20 }, (_, i) => ({
      ...invoice, id: String(i), status: 'draft', invoice_date: null, amount_incl_vat: null,
    })),
    { ...invoice, id: 'current', invoice_pdf_url: 'https://example.invalid/current.pdf' },
    { ...invoice, id: 'other', company_id: 'other', invoice_pdf_url: 'https://example.invalid/other.pdf' },
  ]
  const first = await invoiceSection()
  expect(first).toContain('Betald · Fakturadatum 2026-07-01')
  expect(first).toContain('https://example.invalid/current.pdf')
  expect(first).not.toContain('other.pdf')
  expect(first.match(/Utkast/g)).toHaveLength(19)
  expect(first).toContain('href="/settings/billing?invoice_page=2#fakturor"')
  const second = await invoiceSection('2')
  expect(second.match(/Utkast/g)).toHaveLength(1)
  expect(second).not.toMatch(/\.pdf|Fakturadatum|Äldre fakturor/)
  expect(second).toContain('Nyare fakturor')
  const missing = await invoiceSection('3')
  expect(missing).not.toContain('Inga fakturor ännu')
  expect(missing).toContain('Till första sidan')
})

it('Å1 sorts equal issue dates by record time and id before paging', async () => {
  tables.stripe_invoice_records = Array.from({ length: 21 }, (_, index) => ({
    company_id: 'company', id: String(100 + index), currency: 'SEK', invoice_date: boundary,
    status: 'paid', created_at: index === 0 ? boundary : requestedAt,
    invoice_pdf_url: 'https://example.invalid/' + index + '.pdf',
    amount_excl_vat: null, tax_amount: null, amount_incl_vat: null,
  }))
  const first = await invoiceSection('-1')
  expect(first.indexOf('/0.pdf')).toBeLessThan(first.indexOf('/20.pdf'))
  expect(first).not.toContain('/1.pdf')
  const next = await invoiceSection('2')
  expect(next).toContain('/1.pdf')
  expect(next).not.toMatch(/\/0\.pdf|\/20\.pdf|0,00 kr/)
})

it.each(['error', 'missing', 'ok'] as const)('Å1 distinguishes missing invoice data from an empty list (%s)', async outcome => {
  invoiceRead = outcome
  const section = await invoiceSection()
  expect(section.includes('Fakturorna kunde inte hämtas')).toBe(outcome !== 'ok')
  expect(section.includes('Inga fakturor ännu')).toBe(outcome === 'ok')
})

it('Å1 does not report empty invoice history when the viewer cannot manage billing', async () => {
  billingManager = false
  const section = await invoiceSection()
  expect(section).toContain('behörighet')
  expect(section).not.toContain('Inga fakturor ännu')
  expect(beforeRead).not.toHaveBeenCalledWith('stripe_invoice_records')
})

it.each([
  { price_excl_vat: 349.61 }, { stripe_product_id: 'prod_wrong' }, { stripe_tax_behavior: 'inclusive' },
  { plan: { status: 'retired' } },
])('KÖP-8 refuses to schedule changed terms %#', async patch => {
  const data = await submit()
  Object.assign(tables.platform_plan_versions[1], patch)
  await expect(processSubscriptionChangeRequestAction(data)).rejects.toThrow(/error=/)
  expect(newSchedule).not.toHaveBeenCalled()
  expect(tables.company_subscription_change_requests[0].status).toBe('failed')
})

it.each(['unrelated_price', 'new_price', null])('Å1 refuses to overwrite a stale existing price binding %s', async price => {
  const request = await submit()
  tables.platform_plan_versions[0].stripe_price_id = price
  await expect(processSubscriptionChangeRequestAction(request)).rejects.toThrow(/nuvarande pris/i)
  expect(newSchedule).not.toHaveBeenCalled()
  expect(tables.company_subscription_change_requests[0].status).toBe('failed')
})

it.each([{ is_public: false }, { audience_type: 'agency' }, { audience_type: 'internal' }])(
  'Å1 rechecks that a target is still sold to this company %#', async patch => {
    const request = await submit()
    Object.assign(tables.platform_plan_versions[1].plan as Row, patch)
    await expect(processSubscriptionChangeRequestAction(request)).rejects.toThrow(/inte tillgänglig/)
    expect(newSchedule).not.toHaveBeenCalled()
  },
)

it.each(['agency', 'both'])('Å1 permits an agency to switch from a retired price to %s', async audience => {
  tables.agencies = [{ id: 'agency', company_id: 'company' }]
  Object.assign(tables.platform_plan_versions[1].plan as Row, { audience_type: audience })
  const request = await submit()
  await expect(processSubscriptionChangeRequestAction(request)).rejects.toThrow(/notice=/)
  expect(newSchedule).toHaveBeenCalledOnce()
  expect(submitted.get('phases[0][items][0][price]')).toBe('old_price')
  expect(submitted.get('phases[1][items][0][price]')).toBe('new_price')
})

it('does not silently defer a late review to a different period', async () => {
  const data = await submit()
  vi.setSystemTime(new Date(boundary))
  await expect(processSubscriptionChangeRequestAction(data)).rejects.toThrow(/Faktureringsperioden har ändrats/)
  expect(newSchedule).not.toHaveBeenCalled()
  const view = await customerView()
  expect(view).toContain('Din begäran om planbyte från 2026-06-15 kunde inte bekräftas.')
  expect(view).not.toContain('Schemalagt till')
})

it('shows only the latest outcome for the current subscription', async () => {
  await submit()
  const request = tables.company_subscription_change_requests[0]
  request.status = 'failed'
  tables.company_subscription_change_requests.push({
    ...request, id: 'newer', requested_at: '2026-06-16T12:00:00Z', status: 'applied',
  })
  expect(await customerView()).not.toContain('kunde inte bekräftas')
})

function addItem(id: string, periodEnd = end) {
  tables.company_subscription_items ??= []
  tables.company_subscription_items.push({
    id, subscription_id: subscriptionId, status: 'active', item_type: 'addon', external_provider: 'stripe',
    external_subscription_item_id: id, current_period_end: boundary,
  })
  addons.set(id, {
    id, status: 'active', current_period_start: Date.parse('2026-06-01T10:00:00Z') / 1000,
    current_period_end: periodEnd, items: { data: [{ id: 'item-' + id }] },
  })
}

it.each([false, true])('stops a cancellation reviewed after renewal, with add-on: %s', async withAddon => {
  if (withAddon) addItem('addon')
  const data = await submit('cancel_subscription')
  vi.setSystemTime(new Date('2026-07-02T10:00:00Z'))
  const next = '2026-07-31T22:00:00.000Z'
  tables.company_subscriptions[0].current_period_end = next
  Object.assign(remote, { current_period_start: end, current_period_end: Date.parse(next) / 1000 })
  await expect(processSubscriptionChangeRequestAction(data)).rejects.toThrow(/Faktureringsperioden har ändrats/)
  expect(cancellations).toEqual([])
  expect(tables.company_subscriptions[0].cancel_at_period_end).toBeUndefined()
  expect(tables.company_subscription_change_requests[0]).toMatchObject({ status: 'failed', effective_at: null })
  const view = await customerView()
  expect(view).toContain('Din begäran om uppsägning från 2026-06-15 kunde inte bekräftas.')
  expect(view).toContain('Stäm av datum och eventuell debitering med Nordklart')
  expect(view).not.toContain('Schemalagt till')
})

it('checks all add-on dates before scheduling even the first cancellation', async () => {
  addItem('first')
  addItem('second', end + 86400)
  const data = await submit('cancel_subscription')
  await expect(processSubscriptionChangeRequestAction(data)).rejects.toThrow(/Faktureringsperioden har ändrats/)
  expect(cancellations).toEqual([])
  expect(tables.company_subscription_change_requests[0].status).toBe('failed')
})

it.each(['cancel_subscription', 'change_plan'] as const)(
  'rechecks the boundary when the last database read for %s spans renewal', async type => {
    const data = await submit(type)
    const lastRead = type === 'cancel_subscription' ? 'company_subscription_items' : 'platform_plan_versions'
    beforeRead.mockImplementation(table => {
      if (table === lastRead) vi.setSystemTime(new Date(boundary))
    })
    await expect(processSubscriptionChangeRequestAction(data)).rejects.toThrow(/Faktureringsperioden har ändrats/)
    expect(cancellations).toEqual([])
    expect(newSchedule).not.toHaveBeenCalled()
    expect(tables.company_subscription_change_requests[0].status).toBe('failed')
  },
)

it.each([
  { id: 'first', patch: { cancel_at_period_end: false }, attempted: ['first'] },
  { id: 'first', patch: { id: 'some_other_addon' }, attempted: ['first'] },
  { id: 'second', patch: { current_period_end: end + 86400 }, attempted: ['first', 'second'] },
  { id: 'sub', patch: { cancel_at_period_end: false }, attempted: ['first', 'second', 'sub'] },
])('Å1 halts dependent cancellations on an unconfirmed reply for $id %#', async ({ id, patch, attempted }) => {
  addItem('first')
  addItem('second')
  const request = await submit('cancel_subscription')
  cancelReplies.set(id, patch)
  await expect(processSubscriptionChangeRequestAction(request)).rejects.toThrow(/kunde inte bekräftas/)
  expect(cancellations).toEqual(attempted)
  expect(tables.company_subscriptions[0].cancel_at_period_end).toBeUndefined()
  expect(tables.company_subscription_change_requests[0]).toMatchObject({ status: 'failed', effective_at: null })
})

it('schedules the base and matching add-ons once at the requested boundary', async () => {
  addItem('first')
  addItem('second')
  const data = await submit('cancel_subscription')
  await expect(processSubscriptionChangeRequestAction(data)).rejects.toThrow(/notice=/)
  expect(cancellations).toEqual(['first', 'second', 'sub'])
  expect(tables.company_subscriptions[0]).toMatchObject({ cancel_at_period_end: true, cancelled_at: boundary })
  expect(tables.company_subscription_change_requests[0]).toMatchObject({ status: 'scheduled', effective_at: boundary })
  const view = await customerView()
  expect(view).toContain('Abonnemanget avslutas 2026-07-01')
  expect(view).not.toContain('Tillgång upphör')
})

it('displays a request only for the current subscription', async () => {
  await submit()
  tables.company_subscription_change_requests[0].subscription_id = 'former'
  expect(await customerView()).toContain('Begär planbyte')
})

it.each([
  { status: 'trialing', trial_end: end - 86400 },
  { cancel_at_period_end: true },
  { current_period_start: end, current_period_end: end + 86400 },
  { current_period_start: end - 2592000, current_period_end: end,
    items: { data: [{ quantity: 2, price: { id: 'old_price' } }] } },
])('requires review instead of replacing an incompatible subscription %j', async patch => {
  const data = await submit()
  Object.assign(remote, patch)
  await expect(processSubscriptionChangeRequestAction(data)).rejects.toThrow(/error=/)
  expect(newSchedule).not.toHaveBeenCalled()
  expect(tables.company_subscription_change_requests[0].status).toBe('failed')
})

it('Å1 disables the offer when only the Stripe product reference is missing', async () => {
  const { checkFeatureAccess } = await import('@/lib/platform/entitlements')
  for (let i = 0; i < 4; i++) vi.mocked(checkFeatureAccess).mockResolvedValueOnce({ allowed: false, reason: 'missing_entitlement' })
  tables.company_subscriptions = []
  tables.platform_products = [{
    id: 'base', product_type: 'subscription', status: 'active', stripe_tax_code: 'txcd_10103001',
  }]
  Object.assign(tables.platform_price_plans[1], {
    product_id: 'base', code: 'company_plus', status: 'active', audience_type: 'company', is_public: true,
  })
  Object.assign(tables.platform_plan_versions[1], { trial_days: 14, stripe_product_id: ' ' })
  expect(await customerView()).toContain('Inte redo för betalning')
  tables.platform_plan_versions[1].stripe_product_id = 'prod_plus'
  expect(await customerView()).toContain('Välj plan')
})

// Prices mirror the seven documented Stripe test prices (stripe-test-75.tsv).
// The 25% rate below is a synthetic catalogue example, not a Stripe Tax result.
async function offerFixture(code: string, net: number, days: number, history?: string) {
  const { checkFeatureAccess } = await import('@/lib/platform/entitlements')
  for (let i = 0; i < 2; i++) vi.mocked(checkFeatureAccess).mockResolvedValueOnce({ allowed: false, reason: 'missing_entitlement' })
  const oneTime = code === 'year_end_one_time'
  const agency = code.startsWith('agency_')
  tables.company_subscriptions = history ? [{ ...tables.company_subscriptions[0], status: history }] : []
  tables.agencies = agency ? [{ id: 'agency', company_id: 'company' }] : []
  tables.platform_products = [{
    id: 'base', code: oneTime ? 'year_end' : 'base', product_type: oneTime ? 'one_time' : 'subscription',
    status: 'active', stripe_tax_code: 'txcd_10103001',
  }]
  Object.assign(tables.platform_price_plans[1], {
    product_id: 'base', code, name: code, status: 'active', audience_type: agency ? 'agency' : 'company', is_public: true,
  })
  Object.assign(tables.platform_plan_versions[1], {
    trial_days: days, price_excl_vat: net, vat_rate: 25, billing_interval: oneTime ? 'one_time' : 'month',
  })
}

it.each([
  ['company_start', 799, '998,75'], ['company_plus', 999, '1 248,75'], ['company_pro', 1399, '1 748,75'],
  ['agency_start', 799, '998,75'], ['agency_plus', 1999, '2 498,75'], ['agency_pro', 3999, '4 998,75'],
  ['year_end_one_time', 2495, '3 118,75'],
] as const)('Å1 shows terms for %s without asserting that tax is collected', async (code, net, gross) => {
  const once = code === 'year_end_one_time'
  await offerFixture(code, net, once ? 0 : 14)
  const html = await customerView()
  expect(html).toContain(code)
  expect(html).toContain(net.toLocaleString('sv-SE').replace(/\s/g, ' ') + ',00 kr' + (once ? '' : ' / månad') + ' exkl. moms')
  expect(html).toContain('Vid 25 % moms blir priset ' + gross + ' kr')
  if (once) expect(html).not.toContain('kostnadsfri provperiod')
  else expect(html).toContain('14 dagars kostnadsfri provperiod')
})

it.each([[14, 'cancelled'], [0, undefined]] as const)('Å1 no trial for %i days and history %s', async (days, status) => {
  await offerFixture('company_start', 799, days, status)
  const html = await customerView()
  expect(html).toContain('Ingen provperiod')
  expect(html).not.toContain('kostnadsfri provperiod')
})

it.each(['secret', 'webhook', 'tax', 'mode', 'behavior', 'product', 'trial'] as const)('Å1 offers support when blocked by %s', async block => {
  await offerFixture('company_start', 799, 14)
  if (block === 'secret') vi.stubEnv('STRIPE_SECRET_KEY', '')
  if (block === 'webhook') vi.stubEnv('STRIPE_WEBHOOK_SECRET', undefined)
  if (block === 'tax') vi.stubEnv('STRIPE_TAX_ENABLED', 'false')
  if (block === 'mode') vi.stubEnv('STRIPE_TAX_MODE', 'manual')
  const version = tables.platform_plan_versions[1]
  if (block === 'behavior') version.stripe_tax_behavior = 'unspecified'
  if (block === 'product') version.stripe_product_id = null
  if (block === 'trial') version.trial_days = -1
  const html = await customerView()
  expect(html).toContain('Inte redo för betalning')
  expect(html).toContain('Kontakta Nordklart')
  expect(html).not.toContain('kostnadsfri provperiod')
  expect(html).not.toContain('Välj plan')
})

it('Å1 uses the inclusive price and the same half-öre rounding as price creation', async () => {
  await offerFixture('company_start', 100.02, 1)
  tables.platform_plan_versions[1].stripe_tax_behavior = 'inclusive'
  const html = await customerView()
  expect(html).toContain('125,03 kr / månad inkl. moms')
  expect(html).toContain('100,02 kr exkl. moms vid 25 % moms')
  expect(html).toContain('1 dags kostnadsfri provperiod')
})

it.each(['past_due', 'paused'])('Å1 prevents a second base offer when a subscription is %s', async status => {
  await offerFixture('company_start', 799, 14, status)
  const html = await customerView()
  expect(html).not.toContain('Välj plan')
  expect(html).toContain('Kontakta Nordklart')
})

it('Å1 does not guess VAT for exclusive sales or allow undefined inclusive amounts', async () => {
  await offerFixture('company_start', 799, 14)
  const version = tables.platform_plan_versions[1]
  version.vat_rate = null
  const exclusive = await customerView()
  expect(exclusive).toContain('Välj plan')
  expect(exclusive).not.toContain('% moms blir priset')
  await offerFixture('company_start', 799, 14)
  Object.assign(version, { vat_rate: null, stripe_tax_behavior: 'inclusive' })
  const inclusive = await customerView()
  expect(inclusive).toContain('Inte redo för betalning')
  expect(inclusive).toContain('Pris inklusive moms behöver bekräftas')
  expect(inclusive).not.toContain('799,00 kr / månad exkl. moms')
  expect(inclusive).not.toContain('Välj plan')
})

it('Å1 retains the gross annual price in the catalogue currency even when checkout is unavailable', async () => {
  await offerFixture('company_start', 100.02, 14)
  Object.assign(tables.platform_plan_versions[1], {
    stripe_price_id: null, stripe_tax_behavior: 'inclusive', billing_interval: 'year', currency: 'EUR',
  })
  const html = await customerView()
  expect(html).toContain('125,03 € / år inkl. moms')
  expect(html).not.toContain('100,02 € / år exkl. moms')
  expect(html).toContain('Inte redo för betalning')
  expect(html).not.toContain('Välj plan')
})

it('Å1 does not replace the inclusive amount of a pending change with a net price', async () => {
  await submit()
  Object.assign(tables.platform_plan_versions[1], { stripe_tax_behavior: 'inclusive', vat_rate: null })
  const html = await customerView()
  expect(html).toContain('Plus · Pris inklusive moms behöver bekräftas')
  expect(html).not.toContain('Plus · 349,60 kr / månad exkl. moms')
})

it('Å1 preserves subscription controls when a legacy agreement has an invalid currency', async () => {
  tables.platform_plan_versions[0].currency = ''
  const html = await customerView()
  expect(html).toContain('Basplan Start Pris saknas')
  expect(html).toContain('Begär uppsägning')
})

it('Å1 keeps registration choices with the provisioned company', async () => {
  for (const provisioned_company_id of ['other', null, 'company']) {
    await offerFixture('company_start', 799, 14)
    tables.signup_drafts = [{ claimed_by_user_id: user.id, provisioned_company_id, selected_plan_version_id: target }]
    expect((await customerView()).includes('vid registreringen')).toBe(provisioned_company_id === 'company')
  }
})

it.each([
  { enabled: false, ready: true },
  { enabled: true, ready: false },
  { enabled: true, ready: true },
])('a year-end feature link only recommends a purchasable matching offer %j', async ({ enabled, ready }) => {
  const { checkFeatureAccess } = await import('@/lib/platform/entitlements')
  await offerFixture('company_start', 799, 14)
  for (let i = 0; i < 2; i++) vi.mocked(checkFeatureAccess).mockResolvedValueOnce({ allowed: false, reason: 'missing_entitlement' })
  tables.signup_drafts = [{ claimed_by_user_id: user.id, provisioned_company_id: 'company', selected_plan_version_id: target }]
  tables.platform_features = [{ id: 'year-end', code: 'year_end.projects', name: 'Bokslut' }]
  tables.platform_plan_version_features = [{ feature_id: 'year-end', plan_version_id: target, enabled }]
  if (!ready) tables.platform_plan_versions[1].stripe_price_id = null
  const matches = enabled && ready
  const html = renderToStaticMarkup(await BillingPage({ searchParams: Promise.resolve({ feature: 'year_end.projects' }) }))
  expect(html.includes('rekommenderas <strong>company_start</strong>')).toBe(matches)
  expect(html.includes('ingen publicerad köpbar tjänst')).toBe(!matches)
  expect(beforeRead).not.toHaveBeenCalledWith('signup_drafts')
})

it('Å1 links blocked offers to support and does not advertise an unavailable checkout for the signup selection', async () => {
  await offerFixture('company_start', 799, 14)
  tables.signup_drafts = [{ claimed_by_user_id: user.id, provisioned_company_id: 'company', selected_plan_version_id: target }]
  tables.platform_plan_versions[1].stripe_price_id = null
  const html = renderToStaticMarkup(await BillingPage({ searchParams: Promise.resolve({}) }))
  expect(html).toContain('href="mailto:hej@nordklart.se"')
  expect(html).toContain('kan inte beställas')
  expect(html).not.toContain('Du kan granska villkoren i kassan')
  expect(html).toMatch(/<button[^>]*disabled[^>]*>.*Inte redo för betalning/)
})

it('Å1 grants alone cannot satisfy the checkout requirement for an active subscription on add-ons', async () => {
  await offerFixture('bankgiro', 299, 0)
  tables.platform_products[0].product_type = 'addon'
  tables.commercial_access_grants = [{ company_id: 'company', status: 'active', grant_type: 'complimentary_full_access' }]
  const html = await customerView()
  expect(html).toContain('Kräver aktivt basabonnemang')
  expect(html).not.toContain('Lägg till tjänst')
  expect(html).not.toContain('Ingen provperiod')
})

it('Å1 retains the agreed gross price for a retired plan and the pending change, even after its product is archived', async () => {
  for (const version of tables.platform_plan_versions) Object.assign(version, {
    stripe_tax_behavior: 'inclusive', vat_rate: 25, stripe_product_id: null,
  })
  Object.assign(tables.platform_plan_versions[1], { price_excl_vat: 100.02, billing_interval: 'year' })
  await submit()
  const html = await customerView()
  expect(html).toContain('Basplan Start 248,75 kr inkl. moms · månadsvis')
  expect(html).toContain('Plus · 125,03 kr / år inkl. moms')
  expect(html).not.toContain('Plus · 100,02 kr / år exkl. moms')
})

it('Å1 distinguishes a scheduled inclusive list price from the existing contract', async () => {
  tables.platform_plan_versions.push({
    id: 'later', plan_id: 'current', status: 'scheduled', price_excl_vat: 100.02, currency: 'SEK',
    stripe_tax_behavior: 'inclusive', vat_rate: 25, billing_interval: 'year', effective_from: boundary,
  })
  const html = await customerView()
  expect(html).toContain('Basplan Start 199,00 kr exkl. moms · månadsvis')
  expect(html).toContain('Nytt listpris 125,03 kr inkl. moms · årsvis från 2026-07-01')
})

it.each([
  { trial: boundary, period: null }, { trial: null, period: boundary }, { trial: boundary, period: boundary },
])('Å1 shows an actual trial boundary in Swedish time, without adding catalogue days %#', async ({ trial, period }) => {
  Object.assign(tables.company_subscriptions[0], { status: 'trialing', trial_ends_at: trial, current_period_end: period })
  tables.platform_plan_versions[0].trial_days = 99
  const html = await customerView()
  expect(html).toContain('Provperioden slutar 2026-07-01')
  expect(html).not.toContain('nuvarande period slutar –')
  expect(html).not.toContain('99 dagars')
})

it('Å1 does not guess a trial boundary from inconsistent local dates', async () => {
  Object.assign(tables.company_subscriptions[0], { status: 'trialing', trial_ends_at: '2026-06-29T22:00:00Z' })
  const html = await customerView()
  expect(html).toContain('Provperiodens slutdatum behöver bekräftas')
  expect(html).not.toContain('Provperioden slutar')
})

it('Å1 finds an existing subscription even after more than ten cancelled rows', async () => {
  await offerFixture('company_start', 799, 14, 'active')
  tables.company_subscriptions.unshift(...Array.from({ length: 11 }, (_, i) => ({
    id: 'ended-' + i, company_id: 'company', status: 'cancelled',
  })))
  const html = await customerView()
  expect(html).toContain('Basplan Start')
  expect(html).not.toContain('Ingen aktiv basplan')
  expect(html).not.toContain('Välj plan')
})

it('Å1 prevents a new change or repeat cancellation on an already ending subscription', async () => {
  await offerFixture('company_start', 799, 14, 'active')
  tables.company_subscriptions[0].cancel_at_period_end = true
  const html = await customerView()
  expect(html).toContain('Abonnemanget avslutas 2026-07-01')
  expect(html).not.toContain('Begär planbyte')
  expect(html).not.toContain('Begär uppsägning')
})

it('Å1 never describes a missing current price as an absent subscription', async () => {
  tables.platform_plan_versions.shift()
  const html = await customerView()
  expect(html).not.toContain('Ingen aktiv basplan')
  expect(html).toContain('Avtalspriset kunde inte hämtas')
  expect(html).toContain('nuvarande period slutar 2026-07-01')
})

it.each([
  { status: 'trialing', trial: requestedAt, period: boundary, open: false },
  { status: 'trialing', trial: null, period: requestedAt, open: false },
  { status: 'trialing', trial: requestedAt, period: null, open: false },
  { status: 'trialing', trial: null, period: null, open: true },
  { status: 'trialing', trial: boundary, period: null, open: true },
  { status: 'active', trial: requestedAt, period: boundary, open: true },
  { status: 'active', trial: null, period: requestedAt, open: false },
  { status: 'active', trial: null, period: boundary, starts: boundary, open: false },
])('Å1 checks the current subscription window before offering an add-on %#', async ({ status, trial, period, starts, open }) => {
  await offerFixture('bankgiro', 299, 0, status)
  tables.platform_products[0].product_type = 'addon'
  Object.assign(tables.company_subscriptions[0], {
    starts_at: starts ?? '2026-06-01T00:00:00Z', trial_ends_at: trial, current_period_end: period,
  })
  const html = await customerView()
  expect(html.includes('Lägg till tjänst')).toBe(open)
  if (status === 'trialing' && !trial && !period) expect(html).toContain('Provperiodens slutdatum behöver bekräftas')
  if (status === 'trialing' && trial === requestedAt && !period) expect(html).toContain('Provperioden slutade 2026-06-15')
  if (status === 'active' && period === requestedAt) expect(html).toContain('senast registrerade period slutade 2026-06-15')
  if (!open) {
    expect(html).toContain('Kräver aktivt basabonnemang')
    expect(html).not.toContain('pausat eller saknar betalning')
    expect(html).toContain('Begär uppsägning')
  }
})

it('Å1 an expired subscription allows a new base plan without repeating its trial', async () => {
  await offerFixture('company_start', 799, 14, 'expired')
  const html = await customerView()
  expect(html).toContain('Välj plan')
  expect(html).toContain('Ingen provperiod')
  expect(html).not.toContain('kostnadsfri provperiod')
})

it.each([
  ['addon_ai_automation', 'active', false],
  ['addon_api_webhooks', 'past_due', false],
  ['addon_api_webhooks', 'paused', false],
  ['addon_api_webhooks', 'cancelled', true],
  ['addon_extra_company_user', 'active', true],
] as const)('Å1 applies repeat purchase rules to %s with a %s earlier version', async (code, status, available) => {
  await offerFixture(code, 199, 0, 'active')
  tables.platform_products[0].product_type = 'addon'
  tables.company_subscriptions[0].starts_at = '2026-06-01T00:00:00Z'
  tables.platform_plan_versions.push({ ...tables.platform_plan_versions[1], id: 'previous', status: 'retired' })
  tables.company_subscription_items = [{ id: 'addon', item_type: 'addon', company_id: 'company', plan_version_id: 'previous',
    status, quantity: 1, current_period_end: boundary }]
  const html = await customerView()
  expect(html.includes('Lägg till tjänst')).toBe(available)
  if (status === 'paused') {
    expect(html).toContain('Pausat. Kontakta Nordklart')
    expect(html).toContain('Aktiva tillägg 0')
  } else if (status !== 'cancelled') expect(html).toContain('Aktiva tillägg 1 ' + code)
})

it.each(['active', 'cancelled'])('Å1 recognises the former Bankgiro plan when %s', async status => {
  await offerFixture('addon_bankgiro_operations', 99, 0, 'active')
  const { checkFeatureAccess } = await import('@/lib/platform/entitlements')
  vi.mocked(checkFeatureAccess).mockResolvedValueOnce({ allowed: false, reason: 'missing_entitlement' })
  tables.platform_products[0].product_type = 'addon'
  tables.company_subscriptions[0].starts_at = '2026-06-01T00:00:00Z'
  tables.platform_price_plans.push({ id: 'legacy', name: 'Äldre Bankgiro', code: 'bankgiro_addon_monthly', status: 'archived' })
  tables.platform_plan_versions.push({ ...tables.platform_plan_versions[1], id: 'previous', plan_id: 'legacy', status: 'retired' })
  tables.company_subscription_items = [{ id: 'addon', item_type: 'addon', company_id: 'company', plan_version_id: 'previous',
    status, quantity: 1, current_period_end: boundary }]
  const html = await customerView()
  expect(html.includes('Lägg till tjänst')).toBe(status === 'cancelled')
  if (status === 'active') expect(html).toContain('Aktiva tillägg 1 Äldre Bankgiro')
})

it('Å1 lists only actual add-ons after a base row and twenty ended agreements', async () => {
  tables.platform_price_plans.push({ id: 'payments', name: 'Bankgiro' })
  tables.platform_plan_versions.push({
    id: 'historical', plan_id: 'payments', status: 'retired', price_excl_vat: 100.02, currency: 'SEK',
    stripe_tax_behavior: 'inclusive', vat_rate: 25, billing_interval: 'year',
  })
  const common = { company_id: 'company', subscription_id: subscriptionId, quantity: 1, current_period_end: boundary }
  tables.company_subscription_items = [
    { ...common, id: 'base', plan_version_id: 'old', item_type: 'base_plan', status: 'active' },
    ...Array.from({ length: 20 }, (_, i) => ({ ...common, id: 'ended-' + i, item_type: 'addon', status: 'cancelled' })),
    { ...common, id: 'live', plan_version_id: 'historical', item_type: 'addon', status: 'active', quantity: '2.000' },
  ]
  const html = await customerView()
  expect(html).toContain('Aktiva tillägg 1 Bankgiro')
  expect(html).toContain('Antal 2 · Pris per enhet 125,03 kr inkl. moms · årsvis')
  expect(html).not.toContain('Aktiva tillägg 1 Start')
})

it('Å1 does not claim there are no add-ons when the register is truncated', async () => {
  expectedAddonRows = 1
  const html = await customerView()
  expect(html).toContain('Tilläggen kunde inte hämtas fullständigt')
  expect(html).not.toContain('Inga aktiva tillägg')
  expect(html).toContain('Begär uppsägning')
})

const checkoutRow = {
  id: target, company_id: 'company', status: 'open', payment_status: null,
  gross_paid_minor: 0, refunded_minor: 0, base_replacement_review: false,
}

async function checkoutReturn(checkout: string, checkout_id: string | undefined) {
  return renderToStaticMarkup(await BillingPage({ searchParams: Promise.resolve({ checkout, checkout_id }) }))
}

it('Å1 prioritizes a checkout awaiting reconciliation even outside the last twelve events', async () => {
  tables.billing_events = Array.from({ length: 14 }, (_, i) => ({
    id: 'event-' + i, company_id: 'company', event_type: 'invoice_paid', created_at: requestedAt,
  }))
  const returned = () => checkoutReturn('success', target)
  tables.billing_checkout_sessions = [
    { ...checkoutRow, status: 'completed', payment_status: 'paid', gross_paid_minor: 100 },
    { company_id: 'other', base_replacement_review: true },
  ]
  expect(await returned()).toContain('Betalningen är registrerad')
  tables.billing_checkout_sessions.push({ id: 'review', company_id: 'company', base_replacement_review: true })
  expect(await returned()).not.toContain('Betalningen är registrerad')
  expect(await returned()).toContain('Ett abonnemangsköp behöver stämmas av')
  expect(await customerView()).toContain('Kontakta Nordklart innan du betalar igen')
})

it.each(['success', 'cancelled'])('Å1 shows a checkout return only for the active company (%s)', async checkout => {
  const returned = (id?: string) => checkoutReturn(checkout, id)
  tables.billing_checkout_sessions = [{ ...checkoutRow, company_id: 'other' }]
  for (const id of [undefined, 'invalid', target]) {
    const html = await returned(id)
    expect(html).toContain('kunde inte kopplas till det aktiva företaget')
    expect(html).not.toMatch(/Tjänsten aktiveras|Du lämnade betalningen/)
  }
  tables.billing_checkout_sessions[0].company_id = 'company'
  const html = await returned(target)
  expect(html).toContain(checkout === 'success' ? 'Vi väntar på besked' : 'Du lämnade betalningen')
})

for (const checkout of ['success', 'cancelled']) {
  it.each([
    ['998.75', '99875', 0, 'Betalningen är registrerad'],
    [998.75, 99875, 99875, 'Hela beloppet har återbetalats'],
    [998.75, 99874, 99874, null],
    ['998.75', 99876, 25, null],
    ['3118.75', 249500, 0, null],
    ['125.005', 12501, 0, null],
    ['not a total', 100, 0, null],
  ] as const)('Å1 checks returned payments against the original total on ' + checkout + ' (%s, %s, %s)',
    async (amount_incl_vat, gross_paid_minor, refunded_minor, message) => {
      tables.billing_checkout_sessions = [{
        ...checkoutRow, status: 'completed', payment_status: 'paid', amount_incl_vat, gross_paid_minor, refunded_minor,
      }]
      const html = await checkoutReturn(checkout, target)
      expect(html).toContain(message ?? 'Betalningsstatus kunde inte kontrolleras')
      if (!message) expect(html).not.toMatch(/Betalningen är registrerad|har återbetalats|Du lämnade betalningen/)
    })

  // Stripe may mark the zero-total first checkout as paid, as in the
  // signed trial replay in duplicate-checkout-refunds.pg.test.ts.
  it.each([
    ['paid', 0, '0', true],
    ['paid', '0.00', '0', true],
    ['paid', null, '0', false],
    ['paid', '', '0', false],
    ['paid', '0.01', '0', false],
    ['paid', 0, '1', false],
    ['no_payment_required', 799, '0', false],
  ] as const)('Å1 confirms a zero checkout on ' + checkout + ' only with consistent totals (%s, %s, %s)',
    async (payment_status, amount_incl_vat, gross_paid_minor, confirmed) => {
      tables.billing_checkout_sessions = [{
        ...checkoutRow, status: 'completed', payment_status, amount_incl_vat, gross_paid_minor, refunded_minor: '0',
      }]
      const html = await checkoutReturn(checkout, target)
      expect(html.includes('Ingen betalning krävdes i kassan')).toBe(confirmed)
      expect(html.includes('Betalningsstatus kunde inte kontrolleras')).toBe(!confirmed)
      expect(html).not.toMatch(/Betalningen är registrerad|Hela beloppet har återbetalats|Du lämnade betalningen/)
    })

  it.each([
    ['created', null, 0, 0, 'Vi väntar på besked'],
    ['open', 'unpaid', 0, 0, 'Vi väntar på besked'],
    ['completed', 'paid', 100, 0, 'Betalningen är registrerad'],
    ['completed', 'no_payment_required', 0, 0, 'Ingen betalning krävdes i kassan'],
    ['completed', 'paid', '100', '100', 'Hela beloppet har återbetalats'],
    ['completed', 'paid', 100, 99, 'En del av beloppet har återbetalats'],
    ['expired', null, 0, 0, 'Betalningslänken har löpt ut'],
    ['failed', 'unpaid', 0, 0, 'Betalningsförsöket misslyckades'],
    ['failed', 'paid', 100, 0, 'Betalningsstatus kunde inte kontrolleras'],
    ['expired', null, 100, 0, 'Betalningsstatus kunde inte kontrolleras'],
    ['completed', 'paid', 100, 101, 'Betalningsstatus kunde inte kontrolleras'],
    ['completed', 'paid', 100, null, 'Betalningsstatus kunde inte kontrolleras'],
    ['completed', 'no_payment_required', 100, 0, 'Betalningsstatus kunde inte kontrolleras'],
    ['completed', null, 0, 0, 'Betalningsstatus kunde inte kontrolleras'],
    ['unknown', null, 0, 0, 'Betalningsstatus kunde inte kontrolleras'],
  ] as const)('Å1 uses stored checkout state on ' + checkout + ' (%s, %s, %s, %s)', async (
    status, payment_status, gross_paid_minor, refunded_minor, message,
  ) => {
    tables.billing_checkout_sessions = [{ ...checkoutRow, status, payment_status, gross_paid_minor, refunded_minor }]
    const html = await checkoutReturn(checkout, target)
    expect(html).toContain(message)
    expect(html).not.toMatch(/Tjänsten aktiveras|Du lämnade betalningen|återupptas/)
  })

  it('Å1 keeps the result uncertain on a lookup error for ' + checkout, async () => {
    checkoutReadError = true
    const html = await checkoutReturn(checkout, target)
    expect(html).toContain('Betalningsstatus kunde inte kontrolleras')
    expect(html).not.toMatch(/kunde inte kopplas|Tjänsten aktiveras|Du lämnade betalningen/)
  })
}

it('Å1 rereads an old cancellation after the same link was used, paid and refunded', async () => {
  const visit = () => checkoutReturn('cancelled', target)
  const row: Row = { ...checkoutRow }
  tables.billing_checkout_sessions = [row]
  expect(await visit()).toContain('Du lämnade betalningen')
  row.payment_status = 'unpaid'
  expect(await visit()).toContain('Vi väntar på besked')
  Object.assign(row, { status: 'completed', payment_status: 'paid', gross_paid_minor: 100 })
  expect(await visit()).toContain('Betalningen är registrerad')
  row.refunded_minor = 100
  expect(await visit()).toContain('Hela beloppet har återbetalats')
})

// These are the stored billing_events names, not necessarily the original
// webhook names. In particular an invoice can remain open after a failed attempt.
const billingEvent = (event_type: string) => ({
  id: event_type, company_id: 'company', event_type, created_at: requestedAt, amount_excl_vat: null, currency: 'SEK',
})
const eventList = async () => (await customerView()).split('Senaste betalningshändelser')[1]

it.each([
  ['refund.created', 'Återbetalning skapad'],
  ['refund.updated', 'Återbetalning uppdaterad'],
  ['charge.refund.updated', 'Återbetalning uppdaterad'],
  ['refund.failed', 'Återbetalning misslyckades'],
  ['charge.refunded', 'Besked om återbetalning'],
  ['charge.dispute.created', 'Betalningstvist öppnad'],
  ['charge.dispute.closed', 'Betalningstvist avslutad'],
  ['checkout.session.completed', 'Kassans status uppdaterad'],
  ['checkout.session.async_payment_failed', 'Fördröjd betalning misslyckades'],
  ['checkout.session.async_payment_succeeded', 'Fördröjd betalning bekräftad'],
  ['stripe.checkout.completed', 'Beställning registrerad'],
  ['stripe.checkout.expired', 'Betalningslänk utgången'],
  ['stripe.invoice.paid', 'Faktura betald'],
  ['stripe.invoice.payment_failed', 'Fakturabetalning misslyckades'],
  ['stripe.invoice.open', 'Öppen faktura'],
  ['stripe.subscription.past_due', 'Förfallen abonnemangsbetalning'],
  ['invoice_paid', 'Faktura betald'],
  ['unknown', 'Betalningshändelse'],
])('Å1 shows the stored event %s without inferring another outcome', async (name, expected) => {
  tables.billing_events = [billingEvent(name)]
  const list = await eventList()
  expect(list).toContain(expected)
  expect(list).not.toMatch(/tvisten vanns|tvisten förlorades|Hela beloppet|Återbetald|Åtkomst återkallad/i)
  if (name === 'stripe.invoice.open') expect(list).not.toContain('misslyckades')
})

it.each(['error', 'missing', 'ok'] as const)('Å1 distinguishes unreadable billing history from an empty list (%s)', async outcome => {
  eventRead = outcome
  tables.billing_events = [{ ...billingEvent('refund.failed'), company_id: 'other' }]
  const list = await eventList()
  expect(list.includes('Betalningshändelserna kunde inte hämtas')).toBe(outcome !== 'ok')
  expect(list.includes('Inga betalningshändelser ännu')).toBe(outcome === 'ok')
  expect(list).not.toContain('Återbetalning misslyckades')
})

it('Å1 labels a stored net amount and leaves events without amounts unpriced', async () => {
  tables.billing_events = [{ ...billingEvent('stripe.checkout.completed'), amount_excl_vat: 100.02 }, billingEvent('refund.updated')]
  const list = await eventList()
  expect(list).toContain('100,02 kr exkl. moms')
  expect(list).not.toContain('0,00 kr')
})
