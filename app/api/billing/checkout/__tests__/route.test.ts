/**
 * Year-end one-time checkout guards: fiscal period required, period must
 * belong to the active company, duplicate/pending purchases blocked, open
 * checkout sessions block a parallel start.
 */
import { readFileSync } from 'node:fs'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createMockRequest, parseJsonResponse, createQueuedMockSupabase } from '@/tests/helpers'

const { supabase: mockUserSupabase, enqueue: enqueueUser, reset: resetUser } = createQueuedMockSupabase()
const { supabase: mockServiceSupabase, enqueue: enqueueService, enqueueFor, reset: resetService } = createQueuedMockSupabase()

const featureAccess = vi.hoisted(() => vi.fn().mockResolvedValue({ allowed: false }))
vi.mock('@/lib/platform/entitlements', () => ({ checkFeatureAccess: featureAccess }))
const requireAuthMock = vi.fn()
vi.mock('@/lib/auth/rate-limit-durable', () => ({
  checkDurableRateLimit: vi.fn().mockResolvedValue({ ok: true }),
}))
vi.mock('@/lib/auth/require-auth', () => ({
  requireAuth: (...args: unknown[]) => requireAuthMock(...args),
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: () => Promise.resolve(mockUserSupabase),
  createServiceClient: () => mockServiceSupabase,
}))

vi.mock('@/lib/company/context', () => ({
  getActiveCompanyId: vi.fn(async () => COMPANY_ID),
}))

const canManageBillingMock = vi.fn()
vi.mock('@/lib/billing/access', () => ({
  canManageCompanyBilling: (...args: unknown[]) => canManageBillingMock(...args),
}))

vi.mock('@/lib/billing/stripe', () => ({
  isStripeCheckoutConfigured: vi.fn(() => true),
  stripePriceMatchesPlan: vi.fn().mockResolvedValue(true),
  reconcileCheckout: vi.fn(),
  expireStripeCheckoutSession: vi.fn().mockResolvedValue({ status: 'expired' }),
  createStripeCustomer: vi.fn().mockResolvedValue({ id: 'cus_1', email: 'a@b.se', name: 'Acme' }),
  createStripeCheckoutSession: vi.fn().mockResolvedValue({ id: 'cs_1', url: 'https://stripe.test/session' }),
  StripeRequestError: class StripeRequestError extends Error {
    status = 502
  },
}))

import { POST } from '../route'

const COMPANY_ID = '33333333-3333-4333-8333-333333333333'
const VERSION_ID = '11111111-1111-4111-8111-111111111111'
const PERIOD_ID = '22222222-2222-4222-8222-222222222222'

const version = { id: VERSION_ID, plan_id: 'plan-1', status: 'active', price_excl_vat: 990, currency: 'SEK', billing_interval: 'one_time', stripe_price_id: 'price_1', stripe_product_id: 'prod_remote', stripe_tax_behavior: 'exclusive' }
const plan = { id: 'plan-1', code: 'year_end_one_time', name: 'Bokslut', product_id: 'prod-1', status: 'active' }
const product = { id: 'prod-1', code: 'year_end', product_type: 'one_time', status: 'active', stripe_tax_code: 'txcd_x' }

function checkoutRequest(body: Record<string, unknown>) {
  return createMockRequest('/api/billing/checkout', { method: 'POST', body: { companyId: COMPANY_ID, ...body } })
}

// Record both local writes without bypassing the queued PostgREST responses.
async function checkoutWithWrites(body: Record<string, unknown>) {
  const from = mockServiceSupabase.from.getMockImplementation()!
  const insert = vi.fn()
  const update = vi.fn()
  const select = vi.fn()
  let response!: Response
  await mockServiceSupabase.from.withImplementation((table: string) => {
    const chain = from(table)
    if (table !== 'billing_checkout_sessions') return chain
    return new Proxy(chain, {
      get(target, key) {
        if (key !== 'insert' && key !== 'update' && key !== 'select') return Reflect.get(target, key)
        return (value: unknown) => {
          if (key === 'insert') insert(value)
          else if (key === 'select') select(value)
          else update(value)
          return target[key](value)
        }
      },
    })
  }, async () => { response = await POST(checkoutRequest(body)) })
  return { response, insert, update, select }
}

describe('POST /api/billing/checkout — year-end one-time', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetService()
    resetUser()
    enqueueUser({data:{entity_type:'enskild_firma'},error:null})
    requireAuthMock.mockResolvedValue({ user: { id: 'user-1', email: 'a@b.se' }, supabase: mockUserSupabase })
    canManageBillingMock.mockResolvedValue(true)
  })

  it.each([
    ['subscription', {}],
    ['year-end', { fiscalPeriodId: PERIOD_ID, externalCompletion: true }],
  ] as const)('blocks %s before reserving a checkout when payment confirmation is unavailable', async (_, selection) => {
    const stripe = await import('@/lib/billing/stripe')
    vi.mocked(stripe.isStripeCheckoutConfigured).mockReturnValueOnce(false)
    const { response, insert } = await checkoutWithWrites({ planVersionId: VERSION_ID, ...selection })
    expect(response.status).toBe(503)
    expect(mockServiceSupabase.from).not.toHaveBeenCalled()
    expect(insert).not.toHaveBeenCalled()
    expect(stripe.createStripeCustomer).not.toHaveBeenCalled()
    expect(stripe.createStripeCheckoutSession).not.toHaveBeenCalled()
  })

  it.each([
    ['subscription', {}],
    ['add-on', {}],
    ['existing year', { fiscalPeriodId: PERIOD_ID, externalCompletion: true }],
    ['new year', { newFiscalPeriod: { start: '2025-01-01', end: '2025-12-31', confirmCreation: true } }],
  ] as const)('Å1 stops a stale offer for a different active company before side effects (%s)', async (kind, selection) => {
    const stripe = await import('@/lib/billing/stripe')
    // The buyer is also an owner of the newly selected company. Without
    // binding the view, that company's own valid offer would be purchased.
    const monthly = { ...version, trial_days: 0, billing_interval: 'month' }
    const offer = kind === 'subscription'
      ? [monthly, { ...plan, code: 'company_start', is_public: true, audience_type: 'company' },
          { ...product, product_type: 'subscription' }, null, null]
      : kind === 'add-on'
        ? [monthly, { ...plan, code: 'addon_extra_company_user' }, { ...product, product_type: 'addon' },
            { id: 'base', status: 'active', starts_at: '2021-01-01', current_period_end: null }]
        : [version, plan, product, ...(kind === 'new year' ? [PERIOD_ID, { id: PERIOD_ID, period_end: '2025-12-31' }, null] : [null])]
    for (const data of [...offer, { stripe_customer_id: 'cus_other' }, null, null, null]) enqueueService({ data })
    const { response, insert } = await checkoutWithWrites({
      companyId: '44444444-4444-4444-8444-444444444444', planVersionId: VERSION_ID, ...selection,
    })
    expect(response.status).toBe(409)
    expect((await response.json()).error).toMatch(/aktivt företag.*ladda om/i)
    expect(mockServiceSupabase.from).not.toHaveBeenCalled()
    expect(mockServiceSupabase.rpc).not.toHaveBeenCalled()
    expect(stripe.stripePriceMatchesPlan).not.toHaveBeenCalled()
    expect(stripe.createStripeCustomer).not.toHaveBeenCalled()
    expect(stripe.reconcileCheckout).not.toHaveBeenCalled()
    expect(stripe.createStripeCheckoutSession).not.toHaveBeenCalled()
    expect(insert).not.toHaveBeenCalled()
  })

  it.each([undefined, null, '', 'invalid'])('Å1 rejects a view with no valid company (%s)', async companyId => {
    const response = await POST(checkoutRequest({ companyId, planVersionId: VERSION_ID }))
    expect(response.status).toBe(422)
    expect((await response.json()).error).toMatch(/ladda om/i)
    expect(mockServiceSupabase.from).not.toHaveBeenCalled()
  })

  const assessment = {
    periodStart: '2025-01-01', periodEnd: '2025-12-31', entity: 'private_ab', history: 'first',
    regulatedMarket: false, specialRegulated: false, groupRole: 'standalone',
    registeredAuditorAtYearEnd: false, voluntaryAuditorForYear: false, articlesRequireAudit: false,
  }
  const reviewedPeriod = { period_id: PERIOD_ID, period_start: assessment.periodStart, period_end: assessment.periodEnd }
  const figures = { employees: 1, balance: 123456, turnover: 234567 }
  const established = { ...assessment, history: 'established', previous: figures, penultimate: figures }

  it.each([
    [false, 'provisioning_pending', 409, 'aktivering'],
    [true, null, 409, 'redan'],
    [false, 'database_error', 503, 'kontrolleras'],
    [false, 'unauthorized', 403, 'behörighet'],
    [false, 'disabled', 409, 'avstängd'],
  ] as const)('does not resell Bankgiro for allowed=%s reason=%s', async (allowed, reason, status, message) => {
    for (const data of [
      { ...version, billing_interval: 'month' }, { ...plan, code: 'addon_bankgiro_operations' },
      { ...product, product_type: 'addon', code: 'commercial_addons' },
    ]) enqueueService({ data })
    featureAccess.mockResolvedValueOnce({ allowed, reason })
    const { response, insert } = await checkoutWithWrites({ planVersionId: VERSION_ID })
    expect(response.status).toBe(status)
    expect(await response.text()).toContain(message)
    expect(featureAccess).toHaveBeenCalledWith(mockUserSupabase, COMPANY_ID, 'bankgiro.operations')
    expect(insert).not.toHaveBeenCalled()
    expect((await import('@/lib/billing/stripe')).createStripeCheckoutSession).not.toHaveBeenCalled()
  })

  it('Å3 rejects simultaneous external completion and K2 before creating a year', async () => {
    resetUser()
    enqueueUser({ data: { entity_type: 'aktiebolag', accounting_framework: 'k2' } })
    for (const data of [version, plan, product]) enqueueService({ data })
    const { response, insert } = await checkoutWithWrites({
      planVersionId: VERSION_ID, externalCompletion: true, frameworkAssessment: assessment,
      newFiscalPeriod: { start: assessment.periodStart, end: assessment.periodEnd, confirmCreation: true },
    })
    expect(response.status).toBe(422)
    expect(mockServiceSupabase.rpc).not.toHaveBeenCalled()
    expect(insert).not.toHaveBeenCalled()
  })

  it.each(['previous', 'new', 'external', 'sole', 'insert-error'])('Å3 stores only the local decision before payment (%s)', async mode => {
    const stripe = await import('@/lib/billing/stripe')
    const current = mode === 'new'
    const period = current ? { ...reviewedPeriod, period_start: '2026-01-01', period_end: '2026-12-31' } : reviewedPeriod
    const external = mode === 'external'
    resetUser()
    enqueueUser({ data: { entity_type: mode === 'sole' ? 'enskild_firma' : 'aktiebolag', accounting_framework: external ? 'k3' : 'k2' } })
    for (const data of [version, plan, product]) enqueueService({ data })
    if (current) enqueueService({ data: PERIOD_ID })
    for (const data of [
      { id: PERIOD_ID, ...period, arsredovisning_narratives: [] }, null, { stripe_customer_id: 'cus_1' }, null,
    ]) enqueueService({ data })
    enqueueService({ error: mode === 'insert-error' ? { message: 'unavailable' } : null })
    enqueueService({ data: { id: 'reservation' } })
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(new Date('2027-01-02T12:00:00Z'))
      const { response, insert } = await checkoutWithWrites({
        planVersionId: VERSION_ID,
        ...(current ? { newFiscalPeriod: { start: period.period_start, end: period.period_end, confirmCreation: true } }
          : { fiscalPeriodId: PERIOD_ID }),
        ...(mode === 'sole' ? {} : external ? { externalCompletion: true } : { frameworkAssessment: {
          ...established, periodStart: period.period_start, periodEnd: period.period_end, voluntaryAuditorForYear: current,
          foreignBranch: false, shareBasedPurchases: false, compoundInstruments: false, crypto: 'none',
        } }),
        year_end_review: { completion: 'external', audit_required: true },
      })
      expect(response.status).toBe(mode === 'insert-error' ? 500 : 200)
      expect(insert).toHaveBeenCalledOnce()
      const row = insert.mock.calls[0][0]
      if (mode === 'sole') expect(row.metadata).not.toHaveProperty('year_end_review')
      else expect(row.metadata.year_end_review).toStrictEqual(external
        ? { ...period, completion: 'external', version: null, audit_required: null }
        : { ...period, completion: 'k2', version: current ? 'new' : 'previous', audit_required: current })
      expect(JSON.stringify(row)).not.toMatch(/balance|turnover|voluntaryAuditorForYear|frameworkAssessment/)
      if (mode === 'insert-error') expect(stripe.createStripeCheckoutSession).not.toHaveBeenCalled()
      else {
        expect(insert).toHaveBeenCalledBefore(vi.mocked(stripe.createStripeCheckoutSession))
        const [request] = vi.mocked(stripe.createStripeCheckoutSession).mock.calls[0]
        expect(request.metadata).toStrictEqual({
          nordklart_checkout_id: row.id, nordklart_company_id: COMPANY_ID, nordklart_plan_version_id: VERSION_ID,
          nordklart_checkout_kind: 'one_time', nordklart_fiscal_period_id: PERIOD_ID,
        })
        expect(JSON.stringify(request)).not.toMatch(/balance|turnover|year_end_review|audit_required|frameworkAssessment/)
      }
    } finally { vi.useRealTimers() }
  })

  it('Å3 checks the confirmed dates even for an external completion on a prepared year', async () => {
    const stripe = await import('@/lib/billing/stripe')
    resetUser()
    enqueueUser({ data: { entity_type: 'aktiebolag', accounting_framework: 'k3' } })
    for (const data of [version, plan, product, PERIOD_ID,
      { id: PERIOD_ID, period_start: '2025-02-01', period_end: assessment.periodEnd }]) enqueueService({ data })
    const { response, insert } = await checkoutWithWrites({
      planVersionId: VERSION_ID, externalCompletion: true,
      newFiscalPeriod: { start: assessment.periodStart, end: assessment.periodEnd, confirmCreation: true },
    })
    expect(response.status).toBe(409)
    expect((await response.json()).error).toMatch(/datumen/)
    expect(insert).not.toHaveBeenCalled()
    expect(stripe.createStripeCheckoutSession).not.toHaveBeenCalled()
  })

  it.each(['same', 'legacy', 'external', 'same-external', 'from-external', 'audit', 'version', 'dates', 'period', 'invalid', 'expired', 'payment'])(
    'Å3 reconciles a previous year-end review without creating a second link (%s)', async mode => {
      const stripe = await import('@/lib/billing/stripe')
      resetUser()
      enqueueUser({ data: { entity_type: 'aktiebolag', accounting_framework: 'k2' } })
      const saved = mode === 'invalid' ? null : {
        audit_required: mode === 'audit', version: mode === 'version' ? 'new' : 'previous',
        completion: 'k2', ...reviewedPeriod,
        ...(['same-external', 'from-external'].includes(mode) && { completion: 'external', version: null, audit_required: null }),
        ...(mode === 'dates' && { period_start: '2025-02-01' }),
        ...(mode === 'period' && { period_id: 'other' }),
      }
      const prior = {
        id: 'reservation', status: 'open', updated_at: '2026-03-01T10:00:00Z', created_by: 'user-1',
        checkout_kind: 'one_time', plan_version_id: VERSION_ID, fiscal_period_id: PERIOD_ID, parent_subscription_id: null,
        stripe_customer_id: 'cus_1', stripe_checkout_session_id: 'cs_1', amount_excl_vat: 990, currency: 'SEK',
        metadata: mode === 'legacy' ? {} : { year_end_review: saved },
      }
      for (const data of [version, plan, product, { id: PERIOD_ID, ...reviewedPeriod, arsredovisning_narratives: [] },
        null, { stripe_customer_id: 'cus_1' }, prior, { id: prior.id }]) enqueueService({ data })
      vi.mocked(stripe.reconcileCheckout).mockReset().mockResolvedValueOnce(mode === 'payment' ? null
        : mode === 'expired' ? { id: 'cs_1', status: 'expired' }
        : { id: 'cs_1', status: 'open', url: 'https://stripe.test/same' })
      const { response, insert, update, select } = await checkoutWithWrites({
        planVersionId: VERSION_ID, fiscalPeriodId: PERIOD_ID,
        ...(['external', 'same-external', 'expired', 'payment'].includes(mode) ? { externalCompletion: true } : { frameworkAssessment: established }),
      })
      const reuse = mode === 'same' || mode === 'same-external' || mode === 'legacy'
      expect(response.status).toBe(reuse ? 200 : 409)
      const body = await response.json()
      expect(body.url).toBe(reuse ? 'https://stripe.test/same' : undefined)
      if (!reuse && mode !== 'expired' && mode !== 'payment') expect(body.error).toMatch(/Använd inte den tidigare betalningslänken/)
      expect(select).toHaveBeenCalledWith(expect.stringContaining('metadata'))
      expect(stripe.reconcileCheckout).toHaveBeenCalledOnce()
      expect(stripe.createStripeCheckoutSession).not.toHaveBeenCalled()
      expect(stripe.expireStripeCheckoutSession).not.toHaveBeenCalled()
      expect(insert).not.toHaveBeenCalled()
      if (mode === 'expired' || reuse) {
        expect(update).toHaveBeenCalledWith({ status: mode === 'expired' ? 'expired' : 'open', stripe_checkout_session_id: 'cs_1' })
      } else expect(update).not.toHaveBeenCalled()
    })
  it.each(['missing', 'wrong_year', 'public', 'external', 'assessed'])('checks AB scope before checkout (%s)', async kind => {
    resetUser()
    enqueueUser({data:{entity_type:'aktiebolag', accounting_framework:kind === 'external' ? 'k3' : 'k2'},error:null})
    for (const data of [version, plan, product, {id:PERIOD_ID,period_start:'2025-01-01',period_end:'2025-12-31',arsredovisning_narratives:[]}]) {
      enqueueService({data,error:null})
    }
    if (kind === 'assessed') enqueueService({data:null,count:0})
    // A valid confirmation must proceed to the existing-purchase check.
    enqueueService({data:{id:'existing'},error:null})
    const frameworkAssessment = kind === 'external' || kind === 'missing' ? undefined : {
      ...assessment, ...(kind === 'wrong_year' && {periodStart:'2025-02-01'}), ...(kind === 'public' && {entity:'public_ab'}),
    }
    const response = await POST(checkoutRequest({
      planVersionId:VERSION_ID, fiscalPeriodId:PERIOD_ID, frameworkAssessment,
      externalCompletion:kind === 'external' ? true : undefined,
    }))
    expect(response.status).toBe(['external','assessed'].includes(kind) ? 409 : 422)
  })

  it.each([
    ['k2', 'k3', 422],
    ['k3', 'k2', 409],
    [null, 'k2', 409],
    ['k3', null, 422],
    ['k2', null, 409],
    ['k2', 'ambiguous', 503],
  ] as const)('Å3 checks the saved year before the company default (%s, year %s)', async (companyFramework, saved, status) => {
    resetUser()
    enqueueUser({data:{entity_type:'aktiebolag', accounting_framework:companyFramework}})
    for (const data of [version, plan, product]) enqueueService({data})
    const choices = saved === 'ambiguous' ? ['k2', 'k3'] : [saved]
    enqueueService({data:{
      id:PERIOD_ID,period_start:'2025-01-01',period_end:'2025-12-31',
      arsredovisning_narratives: choices.map(report_framework => ({ report_framework })),
    }})
    enqueueService({data:null,count:0})
    // Reaching the duplicate check confirms K2 eligibility without initiating payment.
    enqueueService({data:{id:'existing'}})
    const result = await POST(checkoutRequest({
      planVersionId:VERSION_ID, fiscalPeriodId:PERIOD_ID, frameworkAssessment: assessment,
    }))
    expect(result.status).toBe(status)
    if (status === 422) expect((await result.json()).error).toMatch(/K3/)
    if (status === 409) expect((await result.json()).error).toMatch(/pågående eller aktivt/)
    expect(mockServiceSupabase.rpc).not.toHaveBeenCalled()
  })

  it.each([
    ['2025-06-30', '2026-11-30', 'first', 409],
    ['2025-06-30', '2026-12-31', 'first', 422],
    ['2025-07-01', '2026-11-30', 'first', 409],
    ['2025-07-01', '2026-12-31', 'first', 422],
    ['2025-07-01', '2026-12-31', 'second', 409],
    ['2025-07-01', '2026-12-31', null, 422],
    ['2025-08-01', '2027-01-31', 'first', 422],
  ] as const)('Å3 checks the foreign branch at checkout (%s to %s, %s)', async (periodStart, periodEnd, history, status) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(new Date('2027-02-01T12:00:00Z'))
      resetUser()
      enqueueUser({data:{entity_type:'aktiebolag', accounting_framework:'k2'}})
      for (const data of [version, plan, product]) enqueueService({data})
      enqueueService({data:{id:PERIOD_ID,period_start:periodStart,period_end:periodEnd,arsredovisning_narratives:[]}})
      enqueueService({data:null,count:history === 'second' ? 1 : 0})
      // An existing purchase stops the test immediately after the K2 check.
      enqueueService({data:{id:'existing'}})
      const result = await POST(checkoutRequest({
        planVersionId:VERSION_ID, fiscalPeriodId:PERIOD_ID, frameworkAssessment:{
          ...assessment, periodStart, periodEnd, history, foreignBranch:true,
          crypto:'none', shareBasedPurchases:false, compoundInstruments:false,
        },
      }))
      expect(result.status).toBe(status)
      const message = (await result.json()).error
      if (status === 409) expect(message).toMatch(/pågående eller aktivt/)
      else if (periodStart === '2025-06-30') expect(mockServiceSupabase.from).not.toHaveBeenCalled()
      else expect(message).toMatch(/Kontrollera K2/)
      expect(mockServiceSupabase.rpc).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([
    'audit-missing', 'auditor', 'voluntary-missing', 'voluntary-null-missing', 'voluntary',
    'group-missing', 'group-at-limit', 'group-over-limit',
  ])(
    'Å3 separates K2 and audit assessment before purchase (%s)', async scenario => {
      resetUser()
      enqueueUser({data:{entity_type:'aktiebolag', accounting_framework:'k2'}})
      for (const data of [version, plan, product]) enqueueService({data})
      enqueueService({data:{id:PERIOD_ID,period_start:'2025-01-01',period_end:'2025-12-31',arsredovisning_narratives:[]}})
      enqueueService({data:{id:'existing'}})
      const lower = { employees: 3, balance: 1500000, turnover: 3000000 }
      const above = { ...lower, balance: 1500001, turnover: 3000001 }
      const figures = scenario === 'group-over-limit' ? above : lower
      const result = await POST(checkoutRequest({
        planVersionId:VERSION_ID, fiscalPeriodId:PERIOD_ID, frameworkAssessment:{
          ...assessment, history:'established', previous:lower, penultimate:lower,
          registeredAuditorAtYearEnd: scenario === 'audit-missing' ? null : scenario === 'auditor',
          voluntaryAuditorForYear: scenario === 'voluntary-missing' || scenario === 'auditor' ? undefined
            : scenario === 'voluntary-null-missing' ? null : scenario === 'voluntary',
          ...(scenario.startsWith('group-') && {
            groupRole:'parent', groupHistory:'established', groupRegulatedMarket:false,
            groupSpecialRegulated:false, groupConsolidated:true, preparesGroupAccounts:false,
            groupPrevious:figures, groupPenultimate:figures,
            auditGroupPrevious:figures, auditGroupPenultimate:scenario==='group-missing' ? null : figures,
          }),
        },
      }))
      if (scenario.endsWith('missing')) {
        expect(result.status).toBe(422)
        expect((await result.json()).error).toMatch(/revision/i)
      } else {
        expect(result.status).toBe(409)
        expect((await result.json()).error).toMatch(/pågående eller aktivt/)
      }
    },
  )

  it.each([{frameworkAssessment: assessment}, {externalCompletion: true}])(
    'Å3 rejects AB answers for an active sole trader before creating a year (%j)', async fields => {
      for (const data of [version, plan, product]) enqueueService({data})
      const result = await POST(checkoutRequest({
        planVersionId:VERSION_ID, newFiscalPeriod:{start:'2025-01-01',end:'2025-12-31',confirmCreation:true}, ...fields,
      }))
      expect(result.status).toBe(422)
      expect(mockServiceSupabase.rpc).not.toHaveBeenCalled()
    },
  )

  it('Å3 rechecks the saved framework if preparing a new year returns an existing K3 period', async () => {
    resetUser()
    enqueueUser({data:{entity_type:'aktiebolag', accounting_framework:'k2'}})
    for (const data of [version, plan, product]) enqueueService({data})
    enqueueService({ data:null, count:0 })
    enqueueService({ data:PERIOD_ID })
    enqueueService({ data:{
      id:PERIOD_ID,period_start:'2025-01-01',period_end:'2025-12-31',
      arsredovisning_narratives:[{report_framework:'k3'}],
    } })
    const response = await POST(checkoutRequest({
      planVersionId:VERSION_ID, frameworkAssessment:assessment,
      newFiscalPeriod:{start:'2025-01-01',end:'2025-12-31',confirmCreation:true},
    }))
    expect(response.status).toBe(422)
    expect((await response.json()).error).toMatch(/K3/)
    expect(mockServiceSupabase.rpc).toHaveBeenCalledTimes(1)
  })

  it.each(['first', 'unknown', 'new_first'] as const)('Å3 stops inconsistent year history before purchase (%s)', async kind => {
    resetUser()
    enqueueUser({data:{entity_type:'aktiebolag', accounting_framework:'k2'}})
    for (const data of [version, plan, product]) enqueueService({data})
    const figures = {employees:0,balance:10000,turnover:10000}
    const existing = {id:PERIOD_ID,period_start:'2025-01-01',period_end:'2025-12-31',arsredovisning_narratives:[],previous_period_id:'prior'}
    if (kind === 'new_first') enqueueService({data:null,count:1})
    enqueueService({data:existing})
    enqueueService({data:{id:'existing'}})
    const result = await POST(checkoutRequest({
      planVersionId:VERSION_ID,
      ...(kind === 'new_first'
        ? {newFiscalPeriod:{start:'2025-01-01',end:'2025-12-31',confirmCreation:true}}
        : {fiscalPeriodId:PERIOD_ID}),
      frameworkAssessment: kind === 'unknown'
        ? {...assessment,history:null,previous:figures,penultimate:figures}
        : assessment,
    }))
    expect(result.status).toBe(422)
    expect(mockServiceSupabase.rpc).not.toHaveBeenCalled()
  })

  it.each(['existing', 'new'])('Å3 checks two earlier years before a purchase for a supposed second year (%s)', async kind => {
    resetUser()
    enqueueUser({data:{entity_type:'aktiebolag', accounting_framework:'k2'}})
    for (const data of [version, plan, product]) enqueueService({data})
    if (kind === 'existing') enqueueService({data:{id:PERIOD_ID,period_start:'2025-01-01',period_end:'2025-12-31',arsredovisning_narratives:[],previous_period_id:'prior'}})
    enqueueService({data:null,count:2})
    const result = await POST(checkoutRequest({
      planVersionId:VERSION_ID,
      ...(kind === 'new'
        ? {newFiscalPeriod:{start:'2025-01-01',end:'2025-12-31',confirmCreation:true}}
        : {fiscalPeriodId:PERIOD_ID}),
      frameworkAssessment: {...assessment,history:'second'},
    }))
    expect(result.status).toBe(422)
    expect(mockServiceSupabase.rpc).not.toHaveBeenCalled()
  })

  it('requires fiscalPeriodId for the year-end product', async () => {
    enqueueService({ data: version, error: null })
    enqueueService({ data: plan, error: null })
    enqueueService({ data: product, error: null })

    const response = await POST(checkoutRequest({ planVersionId: VERSION_ID }))
    const { status, body } = await parseJsonResponse<{ error: string }>(response)

    expect(status).toBe(422)
    expect(body.error).toContain('räkenskapsår')
  })

  it('rejects a fiscal period that belongs to another company', async () => {
    enqueueService({ data: version, error: null })
    enqueueService({ data: plan, error: null })
    enqueueService({ data: product, error: null })
    enqueueService({ data: null, error: null }) // period lookup scoped to company-1 → not found

    const response = await POST(checkoutRequest({ planVersionId: VERSION_ID, fiscalPeriodId: PERIOD_ID }))
    const { status, body } = await parseJsonResponse<{ error: string }>(response)

    expect(status).toBe(403)
    expect(body.error).toContain('tillhör inte företaget')
  })

  it('KÖP-6 stops another payment while a prior purchase still needs reconciliation', async () => {
    const stripe = await import('@/lib/billing/stripe')
    for (const data of [
      version, plan, product, { id: PERIOD_ID, period_end: '2024-12-31' },
      { status: 'cancelled', access_expires_at: '2025-01-01', revocation_reason: 'stripe_repurchase_review' },
    ]) enqueueService({ data, error: null })
    const response = await POST(checkoutRequest({ planVersionId: VERSION_ID, fiscalPeriodId: PERIOD_ID }))
    expect(response.status).toBe(409)
    expect(await response.text()).toContain('behöver stämmas av')
    expect(stripe.createStripeCheckoutSession).not.toHaveBeenCalled()
  })

  it('KÖP-6 asks for reconciliation of a second paid order instead of cancelling an open link', async () => {
    const stripe = await import('@/lib/billing/stripe')
    for (const data of [
      version, plan, product, { id: PERIOD_ID, period_end: '2024-12-31' }, null, { stripe_customer_id: 'cus_1' }, null,
    ]) enqueueService({ data, error: null })
    enqueueService({ error: { code: '23505', details: 'STRIPE_UNRECONCILED_YEAR_END_PAYMENT' } })
    const response = await POST(checkoutRequest({ planVersionId: VERSION_ID, fiscalPeriodId: PERIOD_ID }))
    const { status, body } = await parseJsonResponse<{ error: string }>(response)
    expect(status).toBe(409)
    expect(body.error).toContain('behöver stämmas av')
    expect(body.error).toContain('Kontakta Nordklart')
    expect(body.error).not.toContain('avbryt')
    expect(stripe.createStripeCheckoutSession).not.toHaveBeenCalled()
  })

  it('blocks a duplicate purchase for the same fiscal period', async () => {
    enqueueService({ data: version, error: null })
    enqueueService({ data: plan, error: null })
    enqueueService({ data: product, error: null })
    enqueueService({ data: { id: PERIOD_ID, period_end: '2024-12-31' }, error: null }) // period ok
    enqueueService({ data: { id: 'purchase-1' }, error: null }) // existing purchase

    const response = await POST(checkoutRequest({ planVersionId: VERSION_ID, fiscalPeriodId: PERIOD_ID }))
    const { status, body } = await parseJsonResponse<{ error: string }>(response)

    expect(status).toBe(409)
    expect(body.error).toContain('redan ett pågående eller aktivt bokslutsköp')
  })

  it('blocks a parallel checkout while a session is still open', async () => {
    enqueueService({ data: version, error: null })
    enqueueService({ data: plan, error: null })
    enqueueService({ data: product, error: null })
    enqueueService({ data: { id: PERIOD_ID, period_end: '2024-12-31' }, error: null }) // period ok
    enqueueService({ data: null, error: null }) // no existing purchase
    enqueueService({ data: { stripe_customer_id: 'cus_1' }, error: null }) // billing profile
    enqueueService({ data: { id: 'checkout-open' }, error: null }) // open checkout exists

    const response = await POST(checkoutRequest({ planVersionId: VERSION_ID, fiscalPeriodId: PERIOD_ID }))
    const { status, body } = await parseJsonResponse<{ error: string }>(response)

    expect(status).toBe(409)
    expect(body.error).toContain('pågående betalning')
  })

  describe.each(['one_time', 'subscription', 'addon'] as const)('Å1 earlier %s price version', kind => {
    it.each(['expired', 'lost-id', 'open', 'paid', 'processing', 'price', 'customer', 'owner', 'quote', 'race', 'read-error'])(
      'releases only a confirmed expired, unpaid session (%s)', async scenario => {
        const stripe = await import('@/lib/billing/stripe')
        const actual = await vi.importActual<typeof import('@/lib/billing/stripe')>('@/lib/billing/stripe')
        const once = kind === 'one_time'
        const parent = kind === 'addon' ? 'base' : null
        const options = { planVersionId: VERSION_ID, ...(once && { fiscalPeriodId: PERIOD_ID }) }
        const current = { ...version, billing_interval: once ? 'one_time' : 'month', trial_days: 0 }
        const old = { ...current, id: 'previous', status: 'retired', stripe_price_id: 'price_old', price_excl_vat: 799 }
        const prior = {
          id: 'reservation', company_id: COMPANY_ID, plan_version_id: old.id, stripe_customer_id: 'cus_1',
          created_by: scenario === 'owner' ? 'other' : 'user-1', updated_at: '2026-03-01T10:00:00Z',
          checkout_kind: kind, fiscal_period_id: once ? PERIOD_ID : null, parent_subscription_id: parent,
          stripe_checkout_session_id: scenario === 'lost-id' ? null : 'cs_old', status: scenario === 'lost-id' ? 'created' : 'open',
          amount_excl_vat: 799, currency: 'SEK', metadata: { checkout_quote: {
            stripe_price_id: scenario === 'quote' ? 'price_another' : old.stripe_price_id,
            price_excl_vat: 799, tax_behavior: 'exclusive', trial_days: 0,
          } },
        }
        const setup = () => {
          enqueueUser({ data: { entity_type: 'enskild_firma' } })
          for (const data of [
            current, { ...plan, is_public: true, audience_type: 'company',
              code: once ? plan.code : parent ? 'addon_extra_company_user' : 'company_start' },
            { ...product, product_type: kind },
            ...(once ? [{ id: PERIOD_ID, period_end: '2024-12-31' }, null]
              : parent ? [{ id: parent, status: 'active', starts_at: '2020-01-01', current_period_end: null }] : [null, null]),
            { stripe_customer_id: 'cus_1' },
          ]) enqueueService({ data })
        }
        setup()
        enqueueService(scenario === 'read-error' ? { error: { code: 'timeout' } } : { data: old })
        const object = {
          id: 'cs_old', customer: scenario === 'customer' ? 'cus_other' : 'cus_1', client_reference_id: prior.id,
          mode: once ? 'payment' : 'subscription', payment_status: scenario === 'paid' ? 'paid' : 'unpaid',
          status: scenario === 'open' ? 'open' : scenario === 'processing' ? 'complete' : 'expired',
          url: 'https://stripe.test/old', currency: 'sek', automatic_tax: { enabled: true },
          billing_address_collection: 'required', tax_id_collection: { enabled: true },
          metadata: { nordklart_checkout_id: prior.id, nordklart_company_id: COMPANY_ID, nordklart_checkout_kind: kind,
            nordklart_plan_version_id: old.id, ...(once && { nordklart_fiscal_period_id: PERIOD_ID }),
            ...(parent && { nordklart_parent_subscription_id: parent }) },
          line_items: { has_more: false, data: [{ quantity: 1, price: { id: scenario === 'price' ? 'price_1' : old.stripe_price_id } }] },
        }
        const http = vi.fn(async (url: string, init: RequestInit) => {
          expect(init.method).toBe('GET')
          if (url.includes('/checkout/sessions?')) return Response.json({ has_more: false, data: [object] })
          expect(url).toContain('/checkout/sessions/cs_old?expand[]=line_items')
          return Response.json(object)
        })
        vi.stubGlobal('fetch', http)
        vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_local')
        const update = vi.fn()
        const insert = vi.fn()
        const from = mockServiceSupabase.from.getMockImplementation()!
        let result!: Response
        try {
          await vi.mocked(stripe.reconcileCheckout).withImplementation(actual.reconcileCheckout, async () => {
            await mockServiceSupabase.from.withImplementation((table: string) => {
              if (table !== 'billing_checkout_sessions') return from(table)
              // Apply the real equality filters. Filtering by today's version
              // alone would miss yesterday's still-reserved fiscal year.
              let match = true
              return {
                select() { return this }, limit() { return this }, in() { return this }, is() { return this },
                eq(k: string, value: unknown) {
                  if (k in prior && prior[k as keyof typeof prior] !== value) match = false
                  return this
                },
                update(value: object) { update(value); return this },
                insert(value: object) { insert(value); return { error: { code: '23505' } } },
                maybeSingle: async () => ({ data: match && !(scenario === 'race' && update.mock.calls.length) ? prior : null }),
              }
            }, async () => { result = await POST(checkoutRequest(options)) })
          })
        } finally {
          vi.unstubAllEnvs()
          vi.unstubAllGlobals()
        }
        expect(result.status).toBe(scenario === 'read-error' ? 503 : 409)
        const body = await result.json()
        expect(body.url).toBeUndefined()
        expect(insert).not.toHaveBeenCalled()
        expect(stripe.createStripeCheckoutSession).not.toHaveBeenCalled()
        expect(stripe.expireStripeCheckoutSession).not.toHaveBeenCalled()
        if (['owner', 'quote', 'read-error'].includes(scenario)) expect(http).not.toHaveBeenCalled()
        else expect(http).toHaveBeenCalledTimes(scenario === 'lost-id' ? 2 : 1)
        if (['expired', 'lost-id', 'race'].includes(scenario)) {
          expect(update).toHaveBeenCalledExactlyOnceWith({ status: 'expired', stripe_checkout_session_id: 'cs_old' })
        } else expect(update).not.toHaveBeenCalled()
        if (scenario === 'expired' || scenario === 'lost-id') {
          expect(body.error).toMatch(/löpt ut.*nytt köp/i)
          setup()
          for (const data of [null, null, { id: 'saved' }]) enqueueService({ data })
          const retry = await checkoutWithWrites(options)
          expect(retry.response.status).toBe(200)
          expect(retry.insert).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ plan_version_id: VERSION_ID }))
          expect(stripe.createStripeCheckoutSession).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ priceId: 'price_1' }))
        } else expect(body.error).not.toContain('nytt köp')
      })
  })

  it.each(['open','expired','changed','unknown','db','offline','price','owner'] as const)(
    'reconciles the existing reservation without a second checkout (%s)',async scenario=>{
      const stripe = await import('@/lib/billing/stripe')
      const pending = {id:'reservation',status:'created',updated_at:'2026-03-01T10:00:00Z',
        checkout_kind:'one_time',plan_version_id:VERSION_ID,fiscal_period_id:PERIOD_ID,parent_subscription_id:null,
        stripe_customer_id:'cus_1',stripe_checkout_session_id:null,created_by:scenario==='owner'?'other':'user-1',
        amount_excl_vat:scenario==='price'?500:990,currency:'SEK'}
      for (const data of [version,plan,product,{id:PERIOD_ID,period_end:'2024-12-31'},null,{stripe_customer_id:'cus_1'},pending]) {
        enqueueService({data,error:null})
      }
      const reconcile = vi.mocked(stripe.reconcileCheckout)
      reconcile.mockReset()
      if (scenario==='offline') reconcile.mockRejectedValueOnce(new Error('timeout'))
      else reconcile.mockResolvedValueOnce(scenario==='expired'?{id:'cs_1',status:'expired'}:
        scenario==='unknown'?null:{id:'cs_1',status:'open',url:'https://stripe.test/same'})
      enqueueService({data:scenario==='changed'?null:{id:pending.id},error:scenario==='db'?{message:'offline'}:null})
      const response=await POST(checkoutRequest({planVersionId:VERSION_ID,fiscalPeriodId:PERIOD_ID}))
      expect(response.status).toBe({open:200,expired:409,changed:409,unknown:409,db:503,offline:503,price:409,owner:409}[scenario])
      const body=await response.json()
      if(scenario==='open') expect(body.url).toBe('https://stripe.test/same')
      else expect(body.url).toBeUndefined()
      if(scenario==='price'||scenario==='owner') expect(reconcile).not.toHaveBeenCalled()
      else expect(reconcile).toHaveBeenCalledWith(expect.objectContaining({companyId:COMPANY_ID,periodId:PERIOD_ID,
        priceId:'price_1',checkoutId:'reservation',customerId:'cus_1',sessionId:null}))
      expect(stripe.createStripeCheckoutSession).not.toHaveBeenCalled()
      expect(stripe.expireStripeCheckoutSession).not.toHaveBeenCalled()
    })

  it.each([
    ['same', {}, 200],
    ['changed price reference', { stripe_price_id: 'price_old' }, 409],
    ['changed amount', { price_excl_vat: '991.00' }, 409],
    ['missing amount', { price_excl_vat: null }, 409],
    ['changed tax treatment', { tax_behavior: 'exclusive' }, 409],
    ['changed inclusive VAT', { vat_rate: 12 }, 409],
    ['invalid quote', null, 409],
    ['expired', { vat_rate: 12 }, 409],
  ] as const)('Å1 compares a recovered year-end link with its saved price (%s)', async (mode, change, status) => {
    const stripe = await import('@/lib/billing/stripe')
    const quote = change && { stripe_price_id: 'price_1', price_excl_vat: '990.00', tax_behavior: 'inclusive', vat_rate: '25.00', trial_days: 0, ...change }
    const prior = {
      id: 'existing', status: 'open', updated_at: '2026-03-01T10:00:00Z', created_by: 'user-1',
      checkout_kind: 'one_time', plan_version_id: VERSION_ID, fiscal_period_id: PERIOD_ID, parent_subscription_id: null,
      stripe_customer_id: 'cus_1', stripe_checkout_session_id: 'cs_1', amount_excl_vat: 990, currency: 'SEK',
      metadata: { checkout_quote: quote },
    }
    for (const data of [{ ...version, vat_rate: 25, stripe_tax_behavior: 'inclusive' }, plan, product,
      { id: PERIOD_ID, period_end: '2024-12-31' }, null, { stripe_customer_id: 'cus_1' }, prior, { id: prior.id }]) {
      enqueueService({ data })
    }
    vi.mocked(stripe.reconcileCheckout).mockReset().mockResolvedValueOnce(mode === 'expired'
      ? { id: 'cs_1', status: 'expired' }
      : { id: 'cs_1', status: 'open', url: 'https://stripe.test/same' })
    const { response, insert, update } = await checkoutWithWrites({ planVersionId: VERSION_ID, fiscalPeriodId: PERIOD_ID })
    expect(response.status).toBe(status)
    const body = await response.json()
    expect(body.url).toBe(status === 200 ? 'https://stripe.test/same' : undefined)
    if (mode === 'expired') expect(update).toHaveBeenCalledWith({ status: 'expired', stripe_checkout_session_id: 'cs_1' })
    else if (status !== 200) {
      expect(body.error).toMatch(/Använd inte den tidigare betalningslänken/)
      expect(update).not.toHaveBeenCalled()
    }
    expect(insert).not.toHaveBeenCalled()
    expect(stripe.createStripeCheckoutSession).not.toHaveBeenCalled()
    expect(stripe.expireStripeCheckoutSession).not.toHaveBeenCalled()
  })

  it.each(['open','completed','unavailable'])('does not expire a link another request may have used (%s)',async state=>{
    const stripe=await import('@/lib/billing/stripe')
    for(const data of [version,plan,product,{id:PERIOD_ID,period_end:'2024-12-31'},null,{stripe_customer_id:'cus_1'},null,null]) {
      enqueueService({data,error:null})
    }
    enqueueService({error:{code:'PGRST116'}})
    enqueueService(state==='unavailable'?{error:{message:'unavailable'}}:{data:{status:state,stripe_checkout_session_id:'cs_1'}})
    const result=await POST(checkoutRequest({planVersionId:VERSION_ID,fiscalPeriodId:PERIOD_ID}))
    expect(result.status).toBe(state==='open'?200:state==='completed'?409:503)
    expect(stripe.expireStripeCheckoutSession).not.toHaveBeenCalled()
  })

  it('rejects non-billing-admins', async () => {
    canManageBillingMock.mockResolvedValue(false)
    const response = await POST(checkoutRequest({ planVersionId: VERSION_ID, fiscalPeriodId: PERIOD_ID }))
    const { status } = await parseJsonResponse(response)
    expect(status).toBe(403)
  })

  it.each(['mismatch', 'unavailable'])('Å1 stops before creating a customer on a price %s', async mode => {
    const stripe = await import('@/lib/billing/stripe')
    for (const data of [version, plan, product, { id: PERIOD_ID, period_end: '2024-12-31' }, null, null, null, null, null]) {
      enqueueService({ data, error: null })
    }
    const compare = vi.mocked(stripe.stripePriceMatchesPlan)
    if (mode === 'mismatch') compare.mockResolvedValueOnce(false)
    else compare.mockRejectedValueOnce(new Error('timeout'))
    const response = await POST(checkoutRequest({ planVersionId: VERSION_ID, fiscalPeriodId: PERIOD_ID }))
    expect(response.status).toBe(mode === 'mismatch' ? 409 : 503)
    expect(compare).toHaveBeenCalledWith(expect.objectContaining({
      priceId: 'price_1', productId: 'prod_remote', amount: 990, currency: 'SEK',
      interval: 'one_time', taxCode: 'txcd_x', taxBehavior: 'exclusive', versionId: VERSION_ID,
    }))
    expect(stripe.createStripeCustomer).not.toHaveBeenCalled()
    expect(stripe.createStripeCheckoutSession).not.toHaveBeenCalled()
  })

  it.each([true,false])('creates the checkout session with the fiscal period bound in metadata, new=%s', async prepare => {
    const { createStripeCheckoutSession } = await import('@/lib/billing/stripe')
    enqueueService({ data: version, error: null })
    enqueueService({ data: plan, error: null })
    enqueueService({ data: product, error: null })
    if (prepare) enqueueService({data:PERIOD_ID,error:null})
    enqueueService({ data: { id: PERIOD_ID, period_end: '2024-12-31' }, error: null }) // period ok
    enqueueService({ data: null, error: null }) // no existing purchase
    enqueueService({ data: { stripe_customer_id: 'cus_1' }, error: null }) // billing profile
    enqueueService({ data: null, error: null }) // no open checkout
    enqueueService({ data: null, error: null }) // insert checkout session
    enqueueService({ data: null, error: null }) // update with stripe session id

    const response = await POST(checkoutRequest({ planVersionId: VERSION_ID, ...(prepare ? {newFiscalPeriod:{start:'2024-01-01',end:'2024-12-31',confirmCreation:true}} : {fiscalPeriodId: PERIOD_ID}) }))
    const { status, body } = await parseJsonResponse<{ url: string }>(response)

    expect(status).toBe(200)
    expect(body.url).toBe('https://stripe.test/session')
    expect(vi.mocked(createStripeCheckoutSession)).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: 'payment',
        metadata: expect.objectContaining({
          nordklart_company_id: COMPANY_ID,
          nordklart_fiscal_period_id: PERIOD_ID,
          nordklart_checkout_kind: 'one_time',
        }),
      }),
    )
    // The local reservation remains identifiable on return. A browser
    // cancellation alone is not proof that the session has expired.
    const args = vi.mocked(createStripeCheckoutSession).mock.calls[0][0] as {
      cancelUrl: string; successUrl: string; clientReferenceId: string
    }
    for (const url of [args.successUrl, args.cancelUrl]) {
      expect(new URL(url).searchParams.get('checkout_id')).toBe(args.clientReferenceId)
    }
    expect(args.cancelUrl).toContain('checkout=cancelled')
    expect(args.cancelUrl).toContain('checkout_id=')
  })
})

const recordedPrices = readFileSync('docs/audits/system/underlag/stripe-test-75.tsv', 'utf8')
  .trim().split('\n').slice(1).map(row => row.split('\t'))

describe.each(recordedPrices)('Å1 purchase stops for %s v%s', (code, _version, lookup, ore, interval, days, taxBehavior, taxCode) => {
  const oneTime = code === 'year_end_one_time'
  const agency = code.startsWith('agency_')
  const selected = {
    ...version, billing_interval: interval, price_excl_vat: Number(ore) / 100, vat_rate: 25,
    trial_days: Number(days), stripe_price_id: 'price_' + lookup, stripe_tax_behavior: taxBehavior,
  }
  const request = { planVersionId: VERSION_ID, ...(oneTime && { fiscalPeriodId: PERIOD_ID }) }
  beforeEach(() => {
    vi.clearAllMocks()
    resetService()
    resetUser()
    enqueueUser({ data: { entity_type: 'enskild_firma' } })
    requireAuthMock.mockResolvedValue({ user: { id: 'user-1' }, supabase: mockUserSupabase })
    canManageBillingMock.mockResolvedValue(true)
    featureAccess.mockReset().mockResolvedValue({ allowed: false })
  })

  it('rejects a missing price before preparing a customer or reservation', async () => {
    const stripe = await import('@/lib/billing/stripe')
    enqueueService({ data: { ...selected, stripe_price_id: null } })
    const { response, insert } = await checkoutWithWrites(request)
    expect(response.status).toBe(409)
    expect((await response.json()).error).toMatch(/publicerat Stripe-pris.*Kontakta Nordklart/)
    expect(insert).not.toHaveBeenCalled()
    expect(stripe.stripePriceMatchesPlan).not.toHaveBeenCalled()
    expect(stripe.createStripeCustomer).not.toHaveBeenCalled()
    expect(stripe.createStripeCheckoutSession).not.toHaveBeenCalled()
  })

  it.each([
    ['commercial_grant', 409], ['manual_entitlement', 409], ['database_error', 503], ['expired', 200],
  ] as const)('checks current access on a stale offer (%s)', async (reason, status) => {
    const stripe = await import('@/lib/billing/stripe')
    featureAccess.mockResolvedValueOnce(status === 409 ? { allowed: true, sourceType: reason } : { allowed: false, reason })
    for (const data of [
      selected, { ...plan, code, is_public: true, audience_type: agency ? 'agency' : 'company' },
      { ...product, code: oneTime ? 'year_end' : 'bookkeeping', product_type: oneTime ? 'one_time' : 'subscription', stripe_tax_code: taxCode },
      oneTime ? { id: PERIOD_ID, period_start: '2025-01-01', period_end: '2025-12-31' } : agency ? { id: 'agency' } : null,
      null, // no paid subscription or year-end purchase
      { stripe_customer_id: 'cus_1' }, null, ...(!oneTime ? [null] : []), null, { id: 'saved' },
    ]) enqueueService({ data })
    const { response, insert } = await checkoutWithWrites(request)
    expect(response.status).toBe(status)
    expect(featureAccess).toHaveBeenCalledExactlyOnceWith(mockUserSupabase, COMPANY_ID, oneTime ? 'year_end.projects' : 'bookkeeping.core')
    if (status === 200) {
      expect(insert).toHaveBeenCalledOnce()
      expect(stripe.createStripeCheckoutSession).toHaveBeenCalledOnce()
      return
    }
    const body = await response.json()
    expect(body.url).toBeUndefined()
    expect(body.error).toMatch(status === 409 ? /redan tillgång/ : /kunde inte kontrolleras/)
    expect(insert).not.toHaveBeenCalled()
    expect(stripe.createStripeCustomer).not.toHaveBeenCalled()
    expect(stripe.createStripeCheckoutSession).not.toHaveBeenCalled()
    expect(stripe.reconcileCheckout).not.toHaveBeenCalled()
  })
})

it.each(recordedPrices)('Å1 passes the selected %s v%s to checkout with its own price, buyer and trial',
  async (code, _version, lookup, ore, interval, days, taxBehavior, taxCode, mode) => {
    vi.clearAllMocks()
    resetService()
    resetUser()
    enqueueUser({ data: { entity_type: 'enskild_firma' }, error: null })
    requireAuthMock.mockResolvedValue({ user: { id: 'user-1' }, supabase: mockUserSupabase })
    canManageBillingMock.mockResolvedValue(true)
    const stripe = await import('@/lib/billing/stripe')
    const agency = code.startsWith('agency_')
    const oneTime = code === 'year_end_one_time'
    const priceId = 'price_' + lookup
    const amount = Number(ore) / 100
    const kind = oneTime ? 'one_time' : 'subscription'
    const buyer = agency ? 'agency' : 'company'
    for (const data of [
      { ...version, billing_interval: interval, price_excl_vat: amount, vat_rate: 25, trial_days: Number(days),
        stripe_price_id: priceId, stripe_tax_behavior: taxBehavior },
      { ...plan, code, is_public: true, audience_type: buyer },
      { ...product, code: oneTime ? 'year_end' : 'bookkeeping', product_type: kind, stripe_tax_code: taxCode },
      oneTime ? { id: PERIOD_ID, period_start: '2025-01-01', period_end: '2025-12-31' } : agency ? { id: 'agency' } : null,
      null, // no purchase for this year or current base subscription
      { stripe_customer_id: 'cus_1' }, null, // billing profile, no open checkout
      ...(!oneTime ? [null] : []), // no previous trial
      null, { id: 'saved' }, // reservation and response
    ]) enqueueService({ data, error: null })
    const { response, insert, update } = await checkoutWithWrites({ planVersionId: VERSION_ID, ...(oneTime && { fiscalPeriodId: PERIOD_ID }) })
    expect(response.status).toBe(200)
    expect(insert).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      amount_excl_vat: amount, currency: 'SEK', plan_version_id: VERSION_ID,
      metadata: expect.objectContaining({ checkout_quote: {
        price_excl_vat: amount, stripe_price_id: priceId, tax_behavior: taxBehavior, vat_rate: 25, trial_days: Number(days),
      } }),
    }))
    expect(update).toHaveBeenCalledTimes(1)
    expect(update.mock.calls[0][0]).not.toHaveProperty('metadata')
    expect(stripe.stripePriceMatchesPlan).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      priceId, versionId: VERSION_ID, amount, interval, currency: 'SEK', taxCode, taxBehavior, vatRate: 25,
    }))
    expect(stripe.createStripeCheckoutSession).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      priceId, mode, trialPeriodDays: Number(days), customerId: 'cus_1', currency: 'SEK',
      metadata: {
        nordklart_company_id: COMPANY_ID, nordklart_checkout_id: expect.any(String),
        nordklart_plan_version_id: VERSION_ID, nordklart_checkout_kind: kind,
        ...(oneTime && { nordklart_fiscal_period_id: PERIOD_ID }),
      },
    }))
  })

describe('POST /api/billing/checkout — base plans', () => {
  const baseVersion = { ...version, billing_interval: 'month', price_excl_vat: 199 }
  const baseProduct = { id: 'prod-2', code: 'bookkeeping', product_type: 'subscription', status: 'active', stripe_tax_code: 'txcd_x' }

  beforeEach(() => {
    vi.clearAllMocks()
    resetService()
    resetUser()
    enqueueUser({data:{entity_type:'enskild_firma'},error:null})
    requireAuthMock.mockResolvedValue({ user: { id: 'user-1', email: 'a@b.se' }, supabase: mockUserSupabase })
    canManageBillingMock.mockResolvedValue(true)
  })

  it.each(['existing', 'unavailable', 'settled-during-checkout', 'second-read-error'])(
    'Å1 checks feature add-on contracts before creating a Stripe link (%s)', async scenario => {
      const delayed = scenario === 'settled-during-checkout' || scenario === 'second-read-error'
      const unavailable = scenario === 'unavailable' || scenario === 'second-read-error'
      if (delayed) enqueueFor('company_subscription_items', { data: null })
      enqueueFor('company_subscription_items', unavailable ? { error: { code: 'timeout' } } : { data: { id: 'existing' } })
      for (const data of [
        baseVersion, { ...plan, code: 'addon_api_webhooks' }, { ...baseProduct, product_type: 'addon' },
        { id: 'base', status: 'active', starts_at: '2021-01-01', current_period_end: null },
        { stripe_customer_id: 'cus_1' }, null, null, null,
      ]) enqueueService({ data })
      const { response, insert, update } = await checkoutWithWrites({ planVersionId: VERSION_ID })
      expect(response.status).toBe(unavailable ? 503 : 409)
      expect((await response.json()).error).toMatch(unavailable ? /kontrolleras/ : /redan ett avtal/)
      expect(insert).toHaveBeenCalledTimes(delayed ? 1 : 0)
      if (delayed) expect(update).toHaveBeenCalledWith({ status: 'failed' })
      else expect(update).not.toHaveBeenCalled()
      expect((await import('@/lib/billing/stripe')).createStripeCheckoutSession).not.toHaveBeenCalled()
    })

  it.each([true, false])('Å1 rechecks bookkeeping before returning a reserved link, access granted=%s', async granted => {
    const stripe = await import('@/lib/billing/stripe')
    featureAccess.mockResolvedValueOnce(granted
      ? { allowed: true, sourceType: 'commercial_grant' }
      : { allowed: false, reason: 'missing_entitlement' })
    const reservation = {
      id: 'reservation', company_id: COMPANY_ID, status: 'open', updated_at: '2026-03-01T10:00:00Z',
      checkout_kind: 'subscription', plan_version_id: VERSION_ID, fiscal_period_id: null, parent_subscription_id: null,
      stripe_customer_id: 'cus_1', stripe_checkout_session_id: 'cs_1', created_by: 'user-1',
      amount_excl_vat: baseVersion.price_excl_vat, currency: baseVersion.currency,
    }
    for (const data of [
      { ...baseVersion, trial_days: 0 }, { ...plan, code: 'company_start', is_public: true, audience_type: 'company' },
      baseProduct, null, null, { stripe_customer_id: 'cus_1' }, reservation, null, { id: reservation.id },
    ]) enqueueService({ data })
    const reconcile = vi.mocked(stripe.reconcileCheckout).mockReset()
    if (!granted) reconcile.mockResolvedValueOnce({ id: 'cs_1', status: 'open', url: 'https://stripe.test/same' })
    const { response, insert, update } = await checkoutWithWrites({ planVersionId: VERSION_ID })
    expect(response.status).toBe(granted ? 409 : 200)
    expect((await response.json()).url).toBe(granted ? undefined : 'https://stripe.test/same')
    expect(reconcile).toHaveBeenCalledTimes(granted ? 0 : 1)
    expect(update).toHaveBeenCalledTimes(granted ? 0 : 1)
    expect(insert).not.toHaveBeenCalled()
    expect(stripe.createStripeCheckoutSession).not.toHaveBeenCalled()
    expect(stripe.expireStripeCheckoutSession).not.toHaveBeenCalled()
  })

  it.each([
    ['first trial', 14, 14, false, 200],
    ['returning with no trial', 0, 14, true, 200],
    ['zero plan', 0, 0, false, 200],
    ['legacy', undefined, 14, true, 200],
    ['history added', 14, 14, true, 409],
    ['history removed', 0, 14, false, 409],
    ['changed duration', 14, 7, false, 409],
    ['trial removed', 1, 0, false, 409],
    ['missing duration', undefined, 0, false, 409],
    ['invalid duration', -1, 0, false, 409],
    ['fractional duration', 1.5, 14, false, 409],
    ['overlong duration', 731, 0, false, 409],
    ['price', 14, 14, false, 409],
    ['amount', 14, 14, false, 409],
    ['tax behavior', 14, 14, false, 409],
    ['inclusive VAT', 14, 14, false, 409],
    ['history unavailable', 14, 14, false, 503],
    ['new subscription', 0, 0, false, 409],
    ['new grant', 0, 0, false, 409],
    ['expired', 7, 14, false, 409],
    ['payment', 7, 14, false, 409],
  ] as const)('Å1 verifies the reserved base offer before reusing a link (%s)', async (mode, quotedDays, planDays, history, status) => {
    const stripe = await import('@/lib/billing/stripe')
    const quote = {
      stripe_price_id: mode === 'price' ? 'price_old' : 'price_1',
      price_excl_vat: mode === 'amount' ? '200.00' : '199.00',
      tax_behavior: mode === 'tax behavior' ? 'exclusive' : 'inclusive',
      vat_rate: mode === 'inclusive VAT' ? 12 : 25,
      ...(quotedDays !== undefined && { trial_days: quotedDays }),
    }
    const reservation = {
      id: 'existing', company_id: COMPANY_ID, status: 'open', updated_at: '2026-03-01T10:00:00Z',
      checkout_kind: 'subscription', plan_version_id: VERSION_ID, fiscal_period_id: null, parent_subscription_id: null,
      stripe_customer_id: 'cus_1', stripe_checkout_session_id: 'cs_1', created_by: 'user-1',
      amount_excl_vat: 199, currency: 'SEK', metadata: mode === 'legacy' ? {} : { checkout_quote: quote },
    }
    const original = structuredClone(reservation)
    featureAccess.mockReset().mockResolvedValue({ allowed: false })
    if (mode === 'new grant') featureAccess.mockResolvedValueOnce({ allowed: false }).mockResolvedValueOnce({ allowed: true })
    for (const data of [
      { ...baseVersion, trial_days: planDays, stripe_tax_behavior: 'inclusive', vat_rate: 25 },
      { ...plan, code: 'company_start', is_public: true, audience_type: 'company' },
      baseProduct, null, { stripe_customer_id: 'cus_1' }, reservation,
    ]) enqueueService({ data })
    enqueueFor('company_subscriptions', { data: null })
    if (mode !== 'expired' && mode !== 'payment') {
      enqueueFor('company_subscriptions', { data: mode === 'new subscription' ? { id: 'active' } : null })
      if (mode === 'history unavailable') enqueueFor('company_subscriptions', { error: { code: '57014' } })
      else if (planDays && mode !== 'legacy') enqueueFor('company_subscriptions', { data: history ? { id: 'old' } : null })
    }
    enqueueService({ data: { id: reservation.id } })
    vi.mocked(stripe.reconcileCheckout).mockReset().mockResolvedValueOnce(
      mode === 'payment' ? null : mode === 'expired' ? { id: 'cs_1', status: 'expired' }
        : { id: 'cs_1', status: 'open', url: 'https://stripe.test/same' })
    const { response, insert, update } = await checkoutWithWrites({ planVersionId: VERSION_ID })
    expect(response.status).toBe(status)
    const body = await response.json()
    expect(body.url).toBe(status === 200 ? 'https://stripe.test/same' : undefined)
    if (['history added', 'history removed', 'changed duration', 'trial removed'].includes(mode)) {
      const currentDays = history ? 0 : planDays
      expect(body.error).toContain(quotedDays ? String(quotedDays) : 'ingen provtid')
      expect(body.error).toContain(currentDays ? String(currentDays) : 'ingen provtid')
      expect(body.error).toMatch(/Använd inte den tidigare betalningslänken.*kontakta Nordklart/)
    }
    if (['amount', 'price', 'tax behavior', 'inclusive VAT'].includes(mode)) expect(body.error).toMatch(/prisunderlaget/)
    expect(reservation).toEqual(original)
    if (status === 200 || mode === 'expired') {
      expect(update).toHaveBeenCalledExactlyOnceWith({
        status: mode === 'expired' ? 'expired' : 'open', stripe_checkout_session_id: 'cs_1',
      })
    } else expect(update).not.toHaveBeenCalled()
    expect(insert).not.toHaveBeenCalled()
    expect(stripe.createStripeCustomer).not.toHaveBeenCalled()
    expect(stripe.createStripeCheckoutSession).not.toHaveBeenCalled()
    expect(stripe.expireStripeCheckoutSession).not.toHaveBeenCalled()
  })

  it.each([
    { days: 0, prior: false, expected: 0 },
    { days: 7, prior: false, expected: 7 },
    { days: 7, prior: true, expected: 0 },
    { days: 731, prior: false, expected: null },
  ])('uses the selected version trial of $days days, prior=$prior', async ({ days, prior, expected }) => {
    const { createStripeCheckoutSession } = await import('@/lib/billing/stripe')
    enqueueService({ data: { ...baseVersion, trial_days: days }, error: null })
    enqueueService({ data: { ...plan, code: 'company_start', is_public: true, audience_type: 'company', trial_days: 14 }, error: null })
    enqueueService({ data: baseProduct, error: null })
    enqueueService({ data: null, error: null }) // no agency
    enqueueService({ data: null, error: null }) // no current base
    enqueueService({ data: { stripe_customer_id: 'cus_1' }, error: null })
    enqueueService({ data: null, error: null }) // no open session
    if (days > 0) enqueueService({ data: prior ? { id: 'old' } : null, error: null })
    enqueueService({ data: null, error: null }) // insert
    enqueueService({ data: null, error: null }) // persist

    const { response, insert } = await checkoutWithWrites({ planVersionId: VERSION_ID })
    if (expected === null) {
      expect(response.status).toBe(409)
      expect(createStripeCheckoutSession).not.toHaveBeenCalled()
    } else {
      expect(response.status).toBe(200)
      expect(createStripeCheckoutSession).toHaveBeenCalledWith(expect.objectContaining({ trialPeriodDays: expected }))
      expect(insert.mock.calls[0][0].metadata.checkout_quote.trial_days).toBe(expected)
    }
  })

  it.each([
    { status: 'trialing', trial: 0, period: 1, open: false },
    { status: 'trialing', trial: null, period: 0, open: false },
    { status: 'trialing', trial: -1, period: null, open: false },
    { status: 'trialing', trial: null, period: null, open: true },
    { status: 'trialing', trial: 1800000, period: null, open: true },
    { status: 'active', trial: -1, period: 1801000, open: true },
    { status: 'active', trial: null, period: -1, open: false },
    { status: 'active', trial: null, period: 2, starts: 1, open: false },
  ])('Å1 validates the add-on time window before Stripe or a reservation %#', async ({ status, trial, period, starts, open }) => {
    const stripe = await import('@/lib/billing/stripe')
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const now = Date.parse('2026-06-15T12:00:00Z')
      vi.setSystemTime(now)
      const instant = (ms: number | null) => ms == null ? null : new Date(now + ms).toISOString()
      const parent = {
        id: 'existing', status, starts_at: instant(starts ?? -1000),
        trial_ends_at: instant(trial), current_period_end: instant(period),
      }
      for (const data of [
        baseVersion, { ...plan, code: 'bankgiro' }, { ...baseProduct, product_type: 'addon' },
        parent, { stripe_customer_id: 'cus_1' }, null, null, null,
      ]) enqueueService({ data, error: null })
      if (open) vi.mocked(stripe.createStripeCheckoutSession).mockResolvedValueOnce({
        id: 'cs_1', customer: 'cus_1', subscription: null, status: 'open', url: 'https://stripe.test/session',
        expires_at: (now + (period ?? trial ?? 86400000)) / 1000,
      })
      const { response, insert } = await checkoutWithWrites({ planVersionId: VERSION_ID })
      expect(response.status).toBe(open ? 200 : 409)
      expect(featureAccess).not.toHaveBeenCalled()
      if (open) {
        expect(insert).toHaveBeenCalledWith(expect.objectContaining({ parent_subscription_id: parent.id }))
        expect(stripe.createStripeCheckoutSession).toHaveBeenCalledWith(expect.objectContaining({
          trialPeriodDays: 0, currency: 'SEK',
          addonPeriodEnd: period != null ? now + period : trial != null ? now + trial : undefined,
          metadata: expect.objectContaining({ nordklart_parent_subscription_id: parent.id }),
        }))
      } else {
        expect(insert).not.toHaveBeenCalled()
        expect(stripe.stripePriceMatchesPlan).not.toHaveBeenCalled()
        expect(stripe.createStripeCheckoutSession).not.toHaveBeenCalled()
      }
    } finally {
      vi.useRealTimers()
    }
  })

  it('Å1 rejects expired add-ons if the period ends during the price comparison', async () => {
    const stripe = await import('@/lib/billing/stripe')
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const now = Date.parse('2026-06-15T12:00:00Z')
      vi.setSystemTime(now)
      vi.mocked(stripe.stripePriceMatchesPlan).mockImplementationOnce(async () => {
        vi.setSystemTime(now + 1000)
        return true
      })
      const parent = {
        id: 'existing', status: 'trialing', starts_at: new Date(now).toISOString(),
        trial_ends_at: null, current_period_end: new Date(now + 1000).toISOString(),
      }
      for (const data of [
        baseVersion, { ...plan, code: 'bankgiro' }, { ...baseProduct, product_type: 'addon' },
        parent, { stripe_customer_id: 'cus_1' }, null, null, null,
      ]) enqueueService({ data, error: null })
      const { response, insert } = await checkoutWithWrites({ planVersionId: VERSION_ID })
      expect(stripe.stripePriceMatchesPlan).toHaveBeenCalledOnce()
      expect(response.status).toBe(409)
      expect(insert).not.toHaveBeenCalled()
      expect(stripe.createStripeCheckoutSession).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([
    'open', 'expired', 'ended', 'paid', 'race', 'renewed', 'price', 'price-id', 'owner', 'parent', 'company',
    'customer', 'changed', 'unknown', 'wrong-id', 'wrong-status', 'timeout',
  ])('Å1 rechecks an existing add-on checkout after the base period ends (%s)', async scenario => {
    const stripe = await import('@/lib/billing/stripe')
    const past = '2025-01-01T00:00:00Z'
    const parent = { id: 'existing', company_id: COMPANY_ID, status: 'trialing', starts_at: '2024-01-01',
      current_period_end: null, trial_ends_at: past }
    const pending = {
      id: 'reservation', company_id: scenario === 'company' ? 'other' : COMPANY_ID, status: 'open', updated_at: past,
      checkout_kind: 'addon', plan_version_id: VERSION_ID, fiscal_period_id: null,
      parent_subscription_id: scenario === 'parent' ? 'other' : parent.id,
      stripe_customer_id: 'cus_1', stripe_checkout_session_id: 'cs_1', created_by: scenario === 'owner' ? 'other' : 'user-1',
      amount_excl_vat: scenario === 'price' ? 500 : 199, currency: 'SEK',
      metadata: { checkout_quote: { stripe_price_id: scenario === 'price-id' ? 'price_wrong' : 'price_1' } },
    }
    const ended = scenario === 'ended'
    const verifiedBase = scenario === 'renewed' ? { ...parent, trial_ends_at: null }
      : ended ? { ...parent, status: 'expired' } : parent
    for (const data of [
      baseVersion, { ...plan, code: 'bankgiro' }, { ...baseProduct, product_type: 'addon' }, ended ? null : parent,
      pending, { stripe_customer_id: scenario === 'customer' ? 'cus_other' : 'cus_1' }, verifiedBase,
      scenario === 'changed' ? null : { id: pending.id },
    ]) enqueueService({ data, error: null })
    const reconcile = vi.mocked(stripe.reconcileCheckout)
    reconcile.mockReset()
    reconcile.mockResolvedValueOnce(scenario === 'paid' || scenario === 'unknown' ? null
      : scenario === 'expired' ? { id: 'cs_1', status: 'expired' }
      : { id: 'cs_1', status: 'open', url: 'https://stripe.test/link' })
    const expire = vi.mocked(stripe.expireStripeCheckoutSession)
    const result = {
      id: scenario === 'wrong-id' ? 'other' : 'cs_1', status: 'expired', url: null, customer: 'cus_1',
      subscription: null, payment_status: scenario === 'wrong-status' ? 'paid' : 'unpaid',
    }
    let outcome!: Awaited<ReturnType<typeof checkoutWithWrites>>
    await expire.withImplementation(async () => {
      if (scenario === 'timeout' || scenario === 'race') throw Error('not confirmed')
      return result
    }, async () => { outcome = await checkoutWithWrites({ planVersionId: VERSION_ID }) })
    const { response, insert, update } = outcome
    expect([409, 503]).toContain(response.status)
    expect((await response.json()).url).toBeUndefined()
    expect(stripe.createStripeCheckoutSession).not.toHaveBeenCalled()
    expect(insert).not.toHaveBeenCalled()
    const attempts = ['open', 'ended', 'changed', 'race', 'wrong-id', 'wrong-status', 'timeout']
    if (attempts.includes(scenario)) {
      expect(stripe.stripePriceMatchesPlan).toHaveBeenCalledOnce()
      expect(reconcile).toHaveBeenCalledWith(expect.objectContaining({
        checkoutId: pending.id, sessionId: 'cs_1', companyId: COMPANY_ID, priceId: 'price_1', kind: 'addon',
      }))
      expect(expire).toHaveBeenCalledExactlyOnceWith('cs_1')
    } else {
      expect(expire).not.toHaveBeenCalled()
    }
    if (['open', 'expired', 'ended', 'changed'].includes(scenario)) {
      expect(update).toHaveBeenCalledWith({ status: 'expired', stripe_checkout_session_id: 'cs_1' })
    } else expect(update).not.toHaveBeenCalled()
  })

  it.each(['paused', 'cancelled', 'trial shortened', 'renewed', 'price changed', 'unavailable'])(
    'Å1 checks the current base after reconciling an open add-on (%s)', async mode => {
      const stripe = await import('@/lib/billing/stripe')
      const now = Date.now()
      const parent = { id: 'parent', company_id: COMPANY_ID, status: 'active', starts_at: new Date(now - 1000).toISOString(),
        trial_ends_at: null, current_period_end: new Date(now + 3600000).toISOString() }
      const profile = { stripe_customer_id: 'cus_1' }
      const prior = {
        id: 'existing', company_id: parent.company_id, status: 'open', updated_at: parent.starts_at,
        checkout_kind: 'addon', plan_version_id: VERSION_ID, fiscal_period_id: null, parent_subscription_id: parent.id,
        stripe_customer_id: profile.stripe_customer_id, stripe_checkout_session_id: 'cs_1', created_by: 'user-1',
        amount_excl_vat: 199, currency: 'SEK', metadata: { checkout_quote: {
          stripe_price_id: 'price_1', price_excl_vat: mode === 'price changed' ? 209 : 199,
          tax_behavior: 'exclusive', vat_rate: 25, trial_days: 0,
        } },
      }
      const refreshed = mode === 'trial shortened'
        ? { ...parent, status: 'trialing', trial_ends_at: new Date(now + 300000).toISOString() }
        : mode === 'renewed' ? { ...parent, current_period_end: new Date(now + 7200000).toISOString() }
        : { ...parent, status: mode }
      for (const data of [
        { ...baseVersion, vat_rate: 25 }, { ...plan, code: 'bankgiro' }, { ...baseProduct, product_type: 'addon' },
        parent, profile, prior,
      ]) enqueueService({ data })
      if (mode === 'unavailable') enqueueService({ error: { code: '57014' } })
      else enqueueService({ data: refreshed })
      if (mode === 'renewed') enqueueService({ data: { id: prior.id } })
      else for (const data of [prior, profile, refreshed, { id: prior.id }]) enqueueService({ data })
      const open = { id: 'cs_1', status: 'open' as const, url: 'https://stripe.test/same', expiresAt: now + 1800000 }
      vi.mocked(stripe.reconcileCheckout).mockReset().mockResolvedValueOnce(open).mockResolvedValueOnce(open)
      const expire = vi.mocked(stripe.expireStripeCheckoutSession)
      let outcome!: Awaited<ReturnType<typeof checkoutWithWrites>>
      await expire.withImplementation(async () => ({
        id: 'cs_1', status: 'expired', url: null, payment_status: 'unpaid', customer: 'cus_1', subscription: null,
      }), async () => { outcome = await checkoutWithWrites({ planVersionId: VERSION_ID }) })
      expect(outcome.response.status).toBe(mode === 'renewed' ? 200 : mode === 'unavailable' ? 503 : 409)
      expect((await outcome.response.json()).url).toBe(mode === 'renewed' ? open.url : undefined)
      if (mode === 'cancelled' || mode === 'trial shortened') {
        expect(expire).toHaveBeenCalledExactlyOnceWith(open.id)
        expect(outcome.update).toHaveBeenCalledExactlyOnceWith({ status: 'expired', stripe_checkout_session_id: open.id })
      } else {
        expect(expire).not.toHaveBeenCalled()
        if (mode !== 'renewed') expect(outcome.update).not.toHaveBeenCalled()
      }
      expect(outcome.insert).not.toHaveBeenCalled()
      expect(stripe.createStripeCheckoutSession).not.toHaveBeenCalled()
    })

  it.each(['created', 'open'])('Å1 resumes a %s add-on without recreating the session or recalculating the expiry', async status => {
    const stripe = await import('@/lib/billing/stripe')
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const now = Date.parse('2026-06-15T12:00:00Z')
      vi.setSystemTime(now)
      const parent = {
        id: 'existing', status: 'active', starts_at: new Date(now - 1000).toISOString(),
        trial_ends_at: null, current_period_end: new Date(now + 35 * 60 * 1000).toISOString(),
      }
      const enqueue = () => {
        enqueueFor('company_subscription_items', { data: null })
        featureAccess.mockResolvedValueOnce({ allowed: false, reason: status === 'created' ? 'expired' : 'missing_entitlement' })
        for (const data of [
          baseVersion, { ...plan, code: 'addon_bankgiro_operations' }, { ...baseProduct, product_type: 'addon' },
          parent, { stripe_customer_id: 'cus_1' },
        ]) enqueueService({ data })
      }
      enqueue()
      for (let i = 0; i < 3; i++) enqueueService({ data: null })
      if (status === 'created') vi.mocked(stripe.createStripeCheckoutSession).mockRejectedValueOnce(Error('lost response'))
      else vi.mocked(stripe.createStripeCheckoutSession).mockResolvedValueOnce({
        id: 'cs_1', customer: 'cus_1', subscription: null, status: 'open', url: 'https://stripe.test/session',
        expires_at: now / 1000 + 35 * 60,
      })
      const first = await checkoutWithWrites({ planVersionId: VERSION_ID })
      expect(first.response.status).toBe(status === 'created' ? 502 : 200)
      const reservation = first.insert.mock.calls[0][0]
      expect(stripe.createStripeCheckoutSession).toHaveBeenCalledWith(expect.objectContaining({
        idempotencyKey: `nordklart-checkout-${reservation.id}`, addonPeriodEnd: now + 35 * 60 * 1000,
      }))
      vi.setSystemTime(now + 34 * 60 * 1000)
      resetService()
      enqueue()
      enqueueService({ data: { ...reservation, status, updated_at: new Date(now).toISOString(),
        stripe_checkout_session_id: status === 'created' ? null : 'cs_1' } })
      enqueueService({ data: { ...parent, company_id: COMPANY_ID } })
      enqueueService({ data: { id: reservation.id } })
      vi.mocked(stripe.reconcileCheckout).mockReset().mockResolvedValueOnce({
        id: 'cs_1', status: 'open', url: 'https://stripe.test/session', expiresAt: now + 35 * 60 * 1000,
      })
      const retry = await checkoutWithWrites({ planVersionId: VERSION_ID })
      expect(retry.response.status).toBe(200)
      expect(await retry.response.json()).toEqual({ url: 'https://stripe.test/session' })
      expect(retry.insert).not.toHaveBeenCalled()
      expect(stripe.reconcileCheckout).toHaveBeenCalledWith(expect.objectContaining({
        checkoutId: reservation.id, parentSubscriptionId: parent.id, kind: 'addon',
      }))
      expect(stripe.createStripeCheckoutSession).toHaveBeenCalledTimes(1)
      expect(stripe.expireStripeCheckoutSession).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([
    { trial: null, period: 1 }, { trial: 1, period: null }, { trial: 15 * 60_000, period: 3600_000 },
    { trial: 3600_000, period: 1799_999 }, { trial: null, period: 1799_000, noCustomer: true },
  ])('Å1 stops only a new link that cannot expire before the end %#', async ({ trial, period, noCustomer }) => {
    const stripe = await import('@/lib/billing/stripe')
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const now = Date.parse('2026-06-15T12:00:00Z')
      vi.setSystemTime(now)
      const parent = {
        id: 'base', status: trial ? 'trialing' : 'active', starts_at: new Date(now - 1000).toISOString(),
        current_period_end: period && new Date(now + period).toISOString(),
        trial_ends_at: trial && new Date(now + trial).toISOString(),
      }
      for (const data of [
        baseVersion, { ...plan, code: 'bankgiro' }, { ...baseProduct, product_type: 'addon' },
        parent, noCustomer ? null : { stripe_customer_id: 'cus_1' }, null, null, null,
      ]) enqueueService({ data })
      const { response, insert } = await checkoutWithWrites({ planVersionId: VERSION_ID })
      expect(response.status).toBe(409)
      expect((await response.json()).error).toMatch(/30 minuter.*nästa.*period/i)
      expect(insert).not.toHaveBeenCalled()
      expect(stripe.createStripeCheckoutSession).not.toHaveBeenCalled()
      expect(stripe.createStripeCustomer).not.toHaveBeenCalled()
    } finally { vi.useRealTimers() }
  })

  it.each(['overlong', 'unknown', 'renewed', 'expired', 'payment-race', 'ended'])(
    'KÖP-6 handles a previous link with one minute remaining (%s)', async scenario => {
      const stripe = await import('@/lib/billing/stripe')
      vi.useFakeTimers({ toFake: ['Date'] })
      try {
        const now = Date.parse('2026-06-15T12:00:00Z')
        vi.setSystemTime(now)
        const parent = { id: 'base', company_id: COMPANY_ID, status: 'active', starts_at: new Date(now - 1000).toISOString(),
          current_period_end: new Date(now + 60000).toISOString(), trial_ends_at: null }
        const profile = { stripe_customer_id: 'cus_1' }
        const pending = {
          id: 'reservation', company_id: parent.company_id, status: 'open', updated_at: parent.starts_at,
          checkout_kind: 'addon', plan_version_id: VERSION_ID, fiscal_period_id: null, parent_subscription_id: parent.id,
          stripe_customer_id: profile.stripe_customer_id, stripe_checkout_session_id: 'cs_1', created_by: 'user-1',
          amount_excl_vat: 199, currency: 'SEK',
        }
        const refreshed = scenario === 'renewed' ? { ...parent, current_period_end: new Date(now + 86400000).toISOString() } : parent
        for (const data of [
          baseVersion, { ...plan, code: 'bankgiro' }, { ...baseProduct, product_type: 'addon' },
          parent, profile, pending, pending, profile, refreshed, { id: pending.id },
        ]) enqueueService({ data })
        const prior = {
          id: 'cs_1', status: 'open' as const, url: 'https://stripe.test/session',
          expiresAt: scenario === 'unknown' ? undefined : scenario === 'ended' ? now : now + 61000,
        }
        const reconcile = vi.mocked(stripe.reconcileCheckout).mockReset()
        reconcile.mockResolvedValueOnce(scenario === 'expired' ? { id: 'cs_1', status: 'expired' } : prior)
        reconcile.mockResolvedValueOnce(scenario === 'payment-race' ? null : prior)
        const expire = vi.mocked(stripe.expireStripeCheckoutSession)
        let outcome!: Awaited<ReturnType<typeof checkoutWithWrites>>
        await expire.withImplementation(async () => ({
          id: 'cs_1', status: 'expired', url: null, payment_status: 'unpaid', customer: 'cus_1', subscription: null,
        }), async () => { outcome = await checkoutWithWrites({ planVersionId: VERSION_ID }) })
        const body = await outcome.response.json()
        expect(outcome.response.status).toBe(409)
        expect(body.url).toBeUndefined()
        expect(outcome.insert).not.toHaveBeenCalled()
        expect(stripe.createStripeCheckoutSession).not.toHaveBeenCalled()
        if (scenario === 'overlong') {
          expect(expire).toHaveBeenCalledExactlyOnceWith('cs_1')
          expect(outcome.update).toHaveBeenCalledWith({ status: 'expired', stripe_checkout_session_id: 'cs_1' })
          expect(body.error).toMatch(/nästa.*period/i)
        } else expect(expire).not.toHaveBeenCalled()
        if (scenario === 'expired') expect(body.error).toMatch(/nästa.*period/i)
        if (!['expired', 'overlong'].includes(scenario)) expect(outcome.update).not.toHaveBeenCalled()
      } finally { vi.useRealTimers() }
    })

  it.each(['missing', 'past', 'overlong', 'valid'])('Å1 checks the returned expiry after a delayed response near 24 hours (%s)', async mode => {
    const stripe = await import('@/lib/billing/stripe')
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const now = 1800000000
      vi.setSystemTime(now * 1000)
      const parent = { id: 'existing', status: 'active', starts_at: new Date((now - 1) * 1000).toISOString(),
        current_period_end: new Date((now + 86401) * 1000).toISOString(), trial_ends_at: null }
      for (const data of [
        baseVersion, { ...plan, code: 'bankgiro' }, { ...baseProduct, product_type: 'addon' },
        parent, { stripe_customer_id: 'cus_1' }, null, null, null,
      ]) enqueueService({ data })
      vi.mocked(stripe.createStripeCheckoutSession).mockImplementationOnce(async () => {
        vi.setSystemTime((now + 2) * 1000)
        return {
          id: 'cs_1', customer: 'cus_1', subscription: null, status: 'open', url: 'https://stripe.test/session',
          expires_at: mode === 'missing' ? undefined : mode === 'past' ? now + 1 : mode === 'overlong' ? now + 86402 : now + 86400,
        }
      })
      const { response } = await checkoutWithWrites({ planVersionId: VERSION_ID })
      expect(response.status).toBe(mode === 'valid' ? 200 : 409)
      expect((await response.json()).url).toBe(mode === 'valid' ? 'https://stripe.test/session' : undefined)
      expect(stripe.createStripeCheckoutSession).toHaveBeenCalledTimes(1)
      expect(stripe.expireStripeCheckoutSession).not.toHaveBeenCalled()
    } finally { vi.useRealTimers() }
  })

  it('Å1 rejects a subscription whose Stripe price no longer matches', async () => {
    const stripe = await import('@/lib/billing/stripe')
    vi.mocked(stripe.stripePriceMatchesPlan).mockResolvedValueOnce(false)
    for (const data of [
      { ...baseVersion, trial_days: 0 }, { ...plan, is_public: true, audience_type: 'company' },
      baseProduct, null, null, { stripe_customer_id: 'cus_1' }, null, null, null,
    ]) enqueueService({ data, error: null })
    const response = await POST(checkoutRequest({ planVersionId: VERSION_ID }))
    expect(response.status).toBe(409)
    expect(stripe.stripePriceMatchesPlan).toHaveBeenCalledWith(expect.objectContaining({ interval: 'month', amount: 199 }))
    expect(stripe.createStripeCheckoutSession).not.toHaveBeenCalled()
  })

  it.each(['price', 'tax'])('stops before checkout with a blank %s setting', async field => {
    const { createStripeCheckoutSession } = await import('@/lib/billing/stripe')
    enqueueService({ data: { ...baseVersion, trial_days: 0, stripe_price_id: field === 'price' ? ' ' : 'price_1' }, error: null })
    enqueueService({ data: { ...plan, is_public: true, audience_type: 'company' }, error: null })
    enqueueService({ data: { ...baseProduct, stripe_tax_code: field === 'tax' ? ' ' : 'txcd_x' }, error: null })
    const response = await POST(checkoutRequest({ planVersionId: VERSION_ID }))
    expect(response.status).toBe(409)
    expect((await response.text())).toContain(field === 'price' ? 'Stripe-pris' : 'momsinställning')
    expect(createStripeCheckoutSession).not.toHaveBeenCalled()
  })

  it('refuses a plan that is not public', async () => {
    enqueueService({ data: baseVersion, error: null })
    enqueueService({ data: { ...plan, code: 'company_secret', is_public: false, audience_type: 'company', trial_days: 0 }, error: null })
    enqueueService({ data: baseProduct, error: null })
    enqueueService({ data: null, error: null }) // agencies lookup: not an agency

    const response = await POST(checkoutRequest({ planVersionId: VERSION_ID }))
    expect(response.status).toBe(409)
  })

  it('refuses an agency plan for an ordinary company', async () => {
    enqueueService({ data: baseVersion, error: null })
    enqueueService({ data: { ...plan, code: 'agency_start', is_public: true, audience_type: 'agency', trial_days: 0 }, error: null })
    enqueueService({ data: baseProduct, error: null })
    enqueueService({ data: null, error: null })

    const response = await POST(checkoutRequest({ planVersionId: VERSION_ID }))
    expect(response.status).toBe(409)
  })

  it('refuses internal plans outright', async () => {
    enqueueService({ data: baseVersion, error: null })
    enqueueService({ data: { ...plan, is_public: true, audience_type: 'internal', trial_days: 0 }, error: null })

    const response = await POST(checkoutRequest({ planVersionId: VERSION_ID }))
    expect(response.status).toBe(409)
  })

  for (const kind of ['subscription', 'one_time']) {
    it.each(['confirmed', 'wrong session', 'wrong customer', 'paid', 'unknown payment', 'open'])(
      'Å1 keeps the ' + kind + ' reservation after a failed save unless Stripe confirms expiry (%s)', async scenario => {
        const stripe = await import('@/lib/billing/stripe')
        const subscription = kind === 'subscription'
        const offer = subscription
          ? [{ ...baseVersion, trial_days: 0 }, { ...plan, code: 'company_start', is_public: true, audience_type: 'company' },
              baseProduct, null, null]
          : [version, plan, product, { id: PERIOD_ID, period_end: '2024-12-31' }, null]
        for (const data of [...offer, { stripe_customer_id: 'cus_1' }, null, null]) enqueueService({ data })
        enqueueService({ data: null, error: { message: 'save failed' } })
        enqueueService({ data: { status: 'created', stripe_checkout_session_id: null } })
        enqueueService({ data: null })
        vi.mocked(stripe.expireStripeCheckoutSession).mockResolvedValueOnce({
          id: scenario === 'wrong session' ? 'cs_other' : 'cs_1',
          customer: scenario === 'wrong customer' ? 'cus_other' : 'cus_1',
          status: scenario === 'open' ? 'open' : 'expired',
          payment_status: scenario === 'paid' ? 'paid' : scenario === 'unknown payment' ? undefined : 'unpaid',
          url: null, subscription: null,
        })
        const { response, update } = await checkoutWithWrites({
          planVersionId: VERSION_ID, ...(!subscription && { fiscalPeriodId: PERIOD_ID }),
        })
        expect(response.status).toBe(500)
        expect((await response.json()).url).toBeUndefined()
        expect(stripe.expireStripeCheckoutSession).toHaveBeenCalledExactlyOnceWith('cs_1')
        expect(update).toHaveBeenCalledTimes(scenario === 'confirmed' ? 2 : 1)
        if (scenario === 'confirmed') expect(update).toHaveBeenLastCalledWith({ status: 'expired', stripe_checkout_session_id: 'cs_1' })
      })
  }

  it.each(['included', 'lookup', 'persist'] as const)('handles %s without leaving a second payable link', async scenario => {
    const stripe = await import('@/lib/billing/stripe')
    for (const data of [version, plan, product, { id: PERIOD_ID, period_end: '2024-12-31' }]) enqueueService({ data, error: null })
    if (scenario === 'included') featureAccess.mockResolvedValueOnce({allowed:true})
    if (scenario === 'lookup') enqueueService({ data:null,error:{message:'unavailable'} })
    if (scenario === 'persist') {
      enqueueService({data:{status:'paid', permanent_access:false, access_expires_at:'2025-01-01'},error:null})
      enqueueService({data:{stripe_customer_id:'cus_1'},error:null})
      enqueueService({data:null,error:null})
      enqueueService({data:null,error:null})
      enqueueService({data:null,error:{message:'unavailable'}})
      enqueueService({data:null,error:null})
    }
    const response = await POST(checkoutRequest({planVersionId:VERSION_ID,fiscalPeriodId:PERIOD_ID}))
    expect(response.status).toBe({included:409,lookup:503,persist:500}[scenario])
    if (scenario === 'persist') expect(stripe.expireStripeCheckoutSession).toHaveBeenCalledWith('cs_1')
    else expect(stripe.createStripeCheckoutSession).not.toHaveBeenCalled()
  })
})
