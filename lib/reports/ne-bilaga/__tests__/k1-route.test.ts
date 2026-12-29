import { beforeEach, expect, it, vi } from 'vitest'
import { GET } from '@/app/api/reports/ne-bilaga/route'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/api/with-route-context', () => ({
  withRouteContext: (_key: string, handler: (...args: unknown[]) => unknown) =>
    (req: Request) => handler(req, {
      supabase: db, companyId: 'company', user: { id: 'user' }, log: { child: () => ({ error: vi.fn() }) },
    }),
}))
vi.mock('@/lib/year-end/access', () => ({ requireYearEndAccess: () => ({ allowed: true }) }))
vi.mock('@/lib/errors/get-structured-error', () => ({ errorResponseFromCode: () => Response.json({}, { status: 500 }) }))
vi.mock('@/lib/tax-declaration/adjustments', () => ({}))
vi.mock('@/lib/supabase/fetch-all', () => ({ fetchAllRows: async () => [] }))
vi.mock('@/lib/reports/period-account-nets', () => ({ fetchPeriodAccountNets: () => nets }))

const db = {
  from: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
  single: vi.fn(), maybeSingle: vi.fn(),
}
const period = {
  id: 'p', period_start: '2026-01-01', period_end: '2026-11-30',
  is_closed: true, ledger_locked: true, closing_entry_id: 'entry',
}
const settings = { company_name: 'Firma', org_number: '19800101-1231', entity_type: 'enskild_firma', vat_registered: true }
const read = () => GET(new Request('http://localhost/api/reports/ne-bilaga?period_id=p&format=k1'), { params: Promise.resolve({}) })
const nets = new Map<string, number>()

beforeEach(() => {
  vi.clearAllMocks()
  db.single.mockReset().mockResolvedValueOnce({ data: settings }).mockResolvedValueOnce({ data: period })
  db.maybeSingle.mockReset().mockResolvedValue({ data: { journal_entry_lines: [
    { account_number: '2010', debit_amount: 0, credit_amount: 80.25 },
    { account_number: '3001', debit_amount: 80.25, credit_amount: 0 },
  ] } })
  nets.set('1930', 80.25).set('3001', -80.25)
})

it('matches a posted EF closing entry on the last day and preserves öre', async () => {
  db.single.mockResolvedValueOnce({ data: period }).mockResolvedValueOnce({ data: settings })
  const response = await read()
  expect(response.status).toBe(200)
  expect((await response.json()).data).toMatchObject({ assets: 80.25, funds: 80.25, income: { R11: 80.25 } })
  for (const [field, value] of Object.entries({
    company_id: 'company', fiscal_period_id: 'p', id: 'entry', status: 'posted', source_type: 'year_end_closing', entry_date: '2026-11-30',
  })) expect(db.eq).toHaveBeenCalledWith(field, value)
})

it('blocks an AB result account even if its credit matches the result', async () => {
  db.maybeSingle.mockResolvedValueOnce({ data: { journal_entry_lines: [{ account_number: '2099', debit_amount: 0, credit_amount: 80.25 }] } })
  expect((await read()).status).toBe(422)
})

it('does not silently mix two period snapshots', async () => {
  db.single.mockResolvedValueOnce({ data: { ...period, period_end: '2026-12-31' } }).mockResolvedValueOnce({ data: settings })
  expect((await read()).status).toBe(409)
})

it('reports an actual equity imbalance as a correction, not a read error', async () => {
  nets.set('1930', 80.24)
  db.single.mockResolvedValueOnce({ data: period }).mockResolvedValueOnce({ data: settings })
  const response = await read()
  expect(response.status).toBe(422)
  expect((await response.json()).error).toContain('eget kapital')
})

it('keeps settings read errors separate from unbalanced statements', async () => {
  db.single.mockResolvedValueOnce({ data: period }).mockResolvedValueOnce({ error: new Error('offline') })
  expect((await read()).status).toBe(500)
})
