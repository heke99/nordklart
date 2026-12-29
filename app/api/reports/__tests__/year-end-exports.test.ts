import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockRequest, createMockRouteParams, createQueuedMockSupabase } from '@/tests/helpers'
import { GET as incomePDF } from '../income-statement/pdf/route'
import { GET as incomeXLSX } from '../income-statement/xlsx/route'
import { GET as balancePDF } from '../balance-sheet/pdf/route'
import { GET as balanceXLSX } from '../balance-sheet/xlsx/route'
import { GET as ledgerXLSX } from '../general-ledger/xlsx/route'

const { supabase, enqueue, reset } = createQueuedMockSupabase()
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
