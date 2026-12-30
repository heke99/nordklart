import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockRequest, createMockRouteParams, createQueuedMockSupabase } from '@/tests/helpers'
import JSZip from 'jszip'
import { GET as incomeJSON } from '../income-statement/route'
import { FinancialStatementPDF } from '@/lib/reports/financial-statement-pdf-template'
import { GET as incomePDF } from '../income-statement/pdf/route'
import { GET as incomeXLSX } from '../income-statement/xlsx/route'
import { GET as balancePDF } from '../balance-sheet/pdf/route'
import { GET as balanceXLSX } from '../balance-sheet/xlsx/route'
import { GET as ledgerXLSX } from '../general-ledger/xlsx/route'

const { supabase, enqueue, reset } = createQueuedMockSupabase()
const trial = vi.fn()
vi.mock('@/lib/reports/trial-balance', () => ({ generateTrialBalance: (...args: unknown[]) => trial(...args) }))
vi.mock('@/lib/reports/financial-statement-pdf-template', { spy: true })
const access = vi.fn()
const ledger = vi.fn()
vi.mock('@/lib/supabase/server', () => ({ createClient: () => Promise.resolve(supabase) }))
vi.mock('@/lib/company/context', () => ({
  requireCompanyId: vi.fn().mockResolvedValue('company-1'),
  getActiveCompanyId: vi.fn().mockResolvedValue('company-1'),
}))
vi.mock('@/lib/year-end/access', () => ({
  requireYearEndReportAccess: (...args: unknown[]) => access(...args),
  yearEndAccessDeniedResponse: () => new Response(null, { status: 403 }),
}))
vi.mock('@/lib/reports/general-ledger', () => ({
  generateGeneralLedger: (...args: unknown[]) => ledger(...args),
}))

describe('year-end report exports', () => {
  beforeEach(() => {
    reset()
    vi.clearAllMocks()
    supabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'user-1', email: 'test@test.se' } } })
  })

  it.each([
    ['income-statement/pdf', incomePDF], ['income-statement/xlsx', incomeXLSX],
    ['balance-sheet/pdf', balancePDF], ['balance-sheet/xlsx', balanceXLSX],
    ['general-ledger/xlsx', ledgerXLSX],
  ] as const)('checks the requested period before generating %s', async (path, handler) => {
    access.mockResolvedValue({ allowed: false, reason: 'missing_entitlement' })
    const response = await handler(createMockRequest('/api/reports/' + path + '?period_id=other'), createMockRouteParams({}))
    expect(response.status).toBe(403)
    expect(access).toHaveBeenCalledWith(supabase, 'company-1', 'user-1', 'other', expect.any(Object))
    expect(ledger).not.toHaveBeenCalled()
  })

  it('uses the same 300 kr April movement for screen, PDF and Excel, despite 9400 kr brought forward', async () => {
    access.mockResolvedValue({ allowed: true, source: 'one_time_purchase' })
    trial.mockResolvedValue({ rows: [{
      account_number: '3001', account_name: 'Försäljning', account_class: 3,
      opening_credit: 9400, opening_debit: 0, period_credit: 300, period_debit: 0, closing_credit: 9700, closing_debit: 0,
    }] })
    const period = { period_start: '2026-01-01', period_end: '2026-12-31' }
    const request = () => createMockRequest('/api/reports/income-statement?period_id=paid&from_date=2026-04-04&to_date=2026-04-06')
    enqueue({ data: period })
    const screen = await incomeJSON(request(), createMockRouteParams({}))
    expect(await screen.json()).toMatchObject({ data: { net_result: 300, period: { start: '2026-04-04', end: '2026-04-06' } } })
    for (const handler of [incomePDF, incomeXLSX]) {
      enqueue({ data: period })
      enqueue({ data: { company_name: 'Test AB', org_number: '5566778899', entity_type: 'aktiebolag' } })
      const response = await handler(request(), createMockRouteParams({}))
      expect(response.status).toBe(200)
      const bytes = await response.arrayBuffer()
      if (handler === incomePDF) {
        expect(Buffer.from(bytes).subarray(0, 4).toString()).toBe('%PDF')
        expect(FinancialStatementPDF).toHaveBeenCalledWith(expect.objectContaining({
          period: { start: '2026-04-04', end: '2026-04-06' },
          summary: expect.arrayContaining([expect.objectContaining({ label: 'Årets resultat', amount: 300 })]),
        }))
      } else {
        const archive = await JSZip.loadAsync(bytes)
        const summary = await archive.file('xl/worksheets/sheet4.xml')!.async('string')
        expect(summary).toContain('<v>300</v>')
        expect(summary).not.toContain('9700')
      }
    }
    expect(trial).toHaveBeenCalledTimes(3)
    for (const call of trial.mock.calls) {
      expect(call[3]).toMatchObject({ fromDate: '2026-04-04', toDate: '2026-04-06' })
    }
  }, 30000)

  it.each([0.01, 0.49, 0.50, 10000000])('blocks both balance exports on a %s SEK discrepancy', async (difference) => {
    access.mockResolvedValue({ allowed: true, source: 'one_time_purchase' })
    trial.mockResolvedValue({ rows: [{
      account_number: '1930', account_name: 'Bank', account_class: 1, closing_debit: difference, closing_credit: 0,
    }] })
    for (const handler of [balancePDF, balanceXLSX]) {
      enqueue({ data: { period_start: '2026-01-01', period_end: '2026-12-31' } })
      enqueue({ data: { company_name: 'Test AB' } })
      const response = await handler(createMockRequest('/api/reports/balance-sheet?period_id=paid'), createMockRouteParams({}))
      expect(response.status).toBe(400)
      expect(await response.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } })
    }
  })

  it('does not silently fall back to a full year on lookup failure', async () => {
    access.mockResolvedValue({ allowed: true, source: 'one_time_purchase' })
    enqueue({ data: null, error: { message: 'period unavailable' } })
    const response = await incomeJSON(createMockRequest('/api/reports/income-statement?period_id=paid&from_date=2026-04-04'), createMockRouteParams({}))
    expect(response.ok).toBe(false)
    expect(trial).not.toHaveBeenCalled()
  })

  it('exports only the requested ledger account', async () => {
    access.mockResolvedValue({ allowed: true, source: 'one_time_purchase' })
    enqueue({ data: { company_name: 'Test AB' } })
    ledger.mockResolvedValue({
      accounts: [{ account_number: '3001', account_name: 'Försäljning', lines: [], opening_balance: 0, closing_balance: 300, total_debit: 0, total_credit: 300 }],
      period: { start: '2026-01-01', end: '2026-12-31' },
    })
    const response = await ledgerXLSX(createMockRequest('/api/reports/general-ledger/xlsx?period_id=paid&account_from=3001&account_to=3001'), createMockRouteParams({}))
    expect(ledger).toHaveBeenCalledWith(supabase, 'company-1', 'paid', '3001', '3001')
    const archive = await JSZip.loadAsync(await response.arrayBuffer())
    const sheet = await archive.file('xl/worksheets/sheet1.xml')!.async('string')
    expect(sheet).toContain('3001')
    expect(sheet).not.toContain('1930')
  })

  it('creates a workbook for a purchased period without a reports subscription', async () => {
    access.mockResolvedValue({ allowed: true, source: 'one_time_purchase' })
    enqueue({ data: { company_name: 'Test' } })
    ledger.mockResolvedValue({ accounts: [], period: { start: '2024-01-01', end: '2024-12-31' } })
    const response = await ledgerXLSX(createMockRequest('/api/reports/general-ledger/xlsx?period_id=paid'), createMockRouteParams({}))
    expect(response.status).toBe(200)
    expect(ledger).toHaveBeenCalledWith(supabase, 'company-1', 'paid', undefined, undefined)
    expect(response.headers.get('content-type')).toContain('spreadsheetml')
    expect(new Uint8Array(await response.arrayBuffer()).slice(0, 2)).toEqual(new Uint8Array([80, 75]))
  })
})
