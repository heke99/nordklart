import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMockRequest, createMockRouteParams, createQueuedMockSupabase } from '@/tests/helpers'
import { requireAuth } from '@/lib/auth/require-auth'
import { GET } from '../route'
import { GET as pain001 } from '../../pain001/route'

vi.mock('@/lib/init', () => ({ ensureInitialized: vi.fn() }))
vi.mock('@/lib/auth/require-auth', () => ({ requireAuth: vi.fn() }))
vi.mock('@/lib/auth/require-write', () => ({ requireWritePermission: async () => ({ ok: true }) }))
vi.mock('@/lib/company/context', () => ({ getActiveCompanyId: async () => 'company-1' }))
vi.mock('@/lib/branding/service', () => ({ getBranding: () => ({ appName: 'Prov' }) }))

async function download(now: string, paymentDate: string, format: 'bg-lb' | 'pain001' = 'bg-lb') {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(now))
  const { supabase, enqueueMany } = createQueuedMockSupabase()
  vi.mocked(requireAuth).mockResolvedValue({
    user: { id: 'user-1' } as never,
    supabase: supabase as never,
    error: null,
  })
  enqueueMany([
    { data: { status: 'approved', period_year: 2026, period_month: 12, payment_date: paymentDate } },
    { data: { name: 'Prov AB', org_number: '556000-0001' } },
    { data: { bankgiro: '123-4566', iban: 'SE4550000000058398257466', bic: 'ESSESESS' } },
    { count: 1, data: [{
      employee: { first_name: 'Anna', last_name: 'Prov', clearing_number: '6000', bank_account_number: '1234567' },
      gross_salary: 30000, net_salary: 21000, tax_withheld: 9000,
    }] },
    { data: null },
  ])
  const handler = format === 'bg-lb' ? GET : pain001
  const response = await handler(
    createMockRequest('/api/salary/runs/run-1/payment/' + format),
    createMockRouteParams({ id: 'run-1' }),
  )
  return { response, tables: supabase.from.mock.calls.map(([table]) => table) }
}

describe('salary payment file cutover', () => {
  afterEach(() => vi.useRealTimers())

  it('still generates LB on 3 December in Stockholm for payment on 4 December', async () => {
    const { response } = await download('2026-12-03T22:59:59Z', '2026-12-04')
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toContain('no-store')
    expect(await response.text()).toMatch(/^11.*261204/)
  })

  it.each([
    ['2026-12-03T23:00:00Z', '2026-12-04'],
    ['2026-12-02T10:00:00Z', '2026-12-05'],
    ['2027-01-01T10:00:00Z', '2026-11-25'],
    ['2026-01-01T10:00:00Z', '2026-02-31'],
  ])('stops LB before reading recipients or writing metadata at %s for %s', async (now, paymentDate) => {
    const { response, tables } = await download(now, paymentDate)
    expect(response.status).toBe(409)
    expect(response.headers.has('content-disposition')).toBe(false)
    expect((await response.json()).error.message).toMatch(/3 december 2026.*4 december 2026.*pain\.001/)
    expect(tables).toEqual(['salary_runs'])
  })

  it.each(['bg-lb', 'pain001'] as const)('rejects passed dates and non-banking days before reading recipients for %s', async format => {
    for (const [instant, date] of [
      ['2026-04-01T10:00:00Z', '2026-04-03'], // Good Friday
      ['2026-04-01T10:00:00Z', '2026-04-25'], // Saturday
      ['2026-06-01T10:00:00Z', '2026-06-19'], // Midsummer Eve
      ['2026-06-24T22:00:00Z', '2026-06-24'], // Stockholm midnight
      ['2025-12-01T10:00:00Z', '2025-12-24'],
      ['2025-12-01T10:00:00Z', '2025-12-31'],
    ]) {
      const { response, tables } = await download(instant, date, format)
      expect(response.status, date).toBe(409)
      expect(response.headers.has('content-disposition')).toBe(false)
      expect((await response.json()).error.message).toMatch(/bankdag|passerat/)
      expect(tables).toEqual(['salary_runs'])
    }
  })

  it('keeps the separate pain.001 export available after LB has closed', async () => {
    const { response } = await download('2026-12-10T09:00:00Z', '2026-12-23', 'pain001')
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('application/xml')
    expect(await response.text()).toContain('<ReqdExctnDt>2026-12-23</ReqdExctnDt>')
  })
})
