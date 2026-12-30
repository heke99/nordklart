import { beforeEach, describe, expect, it, vi } from 'vitest'
import { calculateRcGaps, findRcBasisGaps } from '../rc-basis-gaps'
import { calculateVatDeclaration } from '../vat-declaration'
import { reportErrorText } from '../report-error'
import { POST } from '@/app/api/reports/vat-declaration/rc-basis-gaps/fix/route'
import { GET } from '@/app/api/reports/vat-declaration/ruta/[ruta]/sources/route'
import type { SupabaseClient } from '@supabase/supabase-js'

const correctEntry = vi.hoisted(() => vi.fn())
vi.mock('@/lib/core/bookkeeping/storno-service', () => ({ correctEntry }))
vi.mock('@/lib/api/with-route-context', () => ({ withRouteContext: (_key: string, handler: unknown) => handler }))
const entryId = 'c0aa8f78-dbf2-4eb6-863f-4d3e986e2082'
const line = (account_number: string, amount: number) => ({
  journal_entry_id: entryId, account_number, debit_amount: Math.max(amount, 0), credit_amount: Math.max(-amount, 0),
})
type Line = ReturnType<typeof line>
const partial = [line('2614', -250), line('2645', 250), line('4535', 400), line('4598', -400)]
const mixed = [line('2614', -250), line('2624', -60), line('2645', 310)]
const ctx = { log: { error: vi.fn() }, user: { id: 'user' }, companyId: 'company', requestId: 'test' }

function fix(lines: Line[], body: Record<string, unknown> = {}, overrides = {}) {
  const request = new Request('http://localhost/fix', {
    method: 'POST',
    body: JSON.stringify({ entryId, supplierType: 'eu_business', supplyType: 'service', ...body }),
  })
  const supabase = { from() { return this }, select() { return this }, eq() { return this },
    async single() {
      return { data: { id: entryId, status: 'posted', lines, line_count: [{ count: lines.length }], ...overrides } }
    },
  }
  return (POST as unknown as (r: Request, context: unknown) => Promise<Response>)(request, { ...ctx, supabase })
}

beforeEach(() => {
  correctEntry.mockReset().mockResolvedValue({ reversal: { id: 'reversal' }, corrected: { id: 'corrected' } })
})

describe('F127', () => {
  it.each([
    [partial, 600, '4535', 'eu_business', 'service'],
    [[line('2614', -250), line('2614', 50), line('2645', 200)], 800, '4535', 'eu_business', 'service'],
    [[line('2624', -120.03), line('2645', 120.03)], 1000.25, '4516', 'eu_business', 'goods'],
    [[line('2634', -60.01), line('2645', 60.01)], 1000.17, '4427', 'swedish_business', 'service'],
  ] as const)('uses the exact missing basis in both journal lines and the declaration %s', async (lines, amount, account, supplierType, supplyType) => {
    const [gap] = calculateRcGaps([...lines])
    expect(gap.missingBasisAmount).toBe(amount)
    const response = await fix([...lines], { supplierType, supplyType, missingBasisAmount: amount })
    expect(response.status).toBe(200)
    expect((await response.json()).data).toMatchObject({ basisAmount: amount, basisAccount: account })
    const corrected = correctEntry.mock.calls[0][4] as Line[]
    expect(corrected.slice(-2)).toMatchObject([
      { account_number: account, debit_amount: amount, credit_amount: 0 },
      { account_number: '4598', debit_amount: 0, credit_amount: amount },
    ])
    expect(calculateRcGaps(corrected)).toEqual([])
    expect((await fix(corrected)).status).toBe(409)
    expect(correctEntry).toHaveBeenCalledTimes(1)
    if (account === '4535') {
      const report = await calculateVatDeclaration(ledger(corrected), 'company', 'monthly', 2026, 1)
      expect(report.rutor.ruta21).toBe(gap.expectedBasisAmount)
    }
  })

  it('refuses stale previews, changed account, incomplete entry, already reversed voucher or opening balance', async () => {
    expect((await fix(partial, { missingBasisAmount: 1000 })).status).toBe(409)
    expect((await fix(partial, { supplyType: 'goods' })).status).toBe(422)
    expect((await fix(partial, {}, { line_count: [{ count: 1001 }] })).status).toBe(422)
    expect((await fix(partial, {}, { status: 'reversed' })).status).toBe(409)
    expect((await fix(partial, {}, { source_type: 'opening_balance' })).status).toBe(422)
    expect(correctEntry).not.toHaveBeenCalled()
  })

  it('does not correct a rounding difference when the posted basis produces the VAT to the öre', () => {
    expect(calculateRcGaps([line('2634', -60.01), line('4537', 1000.16)])).toEqual([])
  })
})

it('F142 shows text for mixed rates and import, with no automatic journal correction', async () => {
  expect(calculateRcGaps(mixed).map(g => g.manualReason)).toEqual([
    expect.stringContaining('manuellt'), expect.stringContaining('manuellt'),
  ])
  for (const response of [await fix(mixed), await fix(partial, { supplierType: 'non_eu_business', supplyType: 'goods' })]) {
    expect(response.status).toBe(422)
    expect(reportErrorText((await response.json()).error, 'fallback')).toContain('manuellt')
  }
  expect(reportErrorText({ message: {} }, 'fallback')).toBe('fallback')
  expect(correctEntry).not.toHaveBeenCalled()
})

function ledger(lines: Line[]): SupabaseClient {
  return {
    from(table: string) {
      let selected = lines.map(l => ({ ...l, journal_entries: { id: entryId, voucher_number: 1, entry_date: '2026-07-01' } }))
      let scoped = false
      return {
        select() { return this }, order() { return this }, range() { return this }, limit() { return this },
        eq(key: string, value: string) {
          if (key.endsWith('company_id') && value === 'company') scoped = true
          return this
        },
        is() { return this },
        gte() { return this }, lte() { return this },
        in(key: string, values: string[]) {
          if (key === 'account_number') selected = selected.filter(l => values.includes(l.account_number))
          return this
        },
        or(filter: string, options?: { referencedTable: string }) {
          if (options?.referencedTable === 'journal_entries' && filter === 'source_type.neq.opening_balance,status.eq.reversed') {
            selected = selected.filter(l => l.journal_entry_id !== 'opening')
          }
          return this
        },
        async maybeSingle() { return { data: { period_start: '2026-07-01', period_end: '2027-06-30' } } },
        then(done: (result: unknown) => void) {
          expect(scoped).toBe(true)
          done({ data: table === 'journal_entry_lines' ? selected : [], count: selected.length })
        },
      }
    },
  } as unknown as SupabaseClient
}

it.each([true, false])('F126 filters IB from VAT boxes, source lines and proposed corrections (IB alone %s)', async alone => {
  const opening = [line('2611', -2500), line('2614', -250)].map(l => ({ ...l, journal_entry_id: 'opening' }))
  const supabase = ledger(alone ? opening : [...opening, line('2611', -100), line('3001', -400), line('2641', 10), ...partial])
  const report = await calculateVatDeclaration(supabase, 'company', 'yearly', 2027, 1, 'accrual', { fiscalPeriodId: 'period' })
  expect(report.period.start).toBe('2026-07-01')
  expect(report.rutor).toMatchObject({ ruta10: alone ? 0 : 100, ruta49: alone ? 0 : 90, ruta05: alone ? 0 : 400 })
  const request = new Request('http://localhost/sources?fiscal_period_id=period')
  const response = await (GET as unknown as (...args: unknown[]) => Promise<Response>)(
    request, { ...ctx, supabase }, { params: Promise.resolve({ ruta: '10' }) })
  expect((await response.json()).data.lines.map((l: { credit: number }) => l.credit)).toEqual(alone ? [] : [100])
  const gaps = await findRcBasisGaps(supabase, 'company', 'yearly', 2027, 1, 'period')
  expect(gaps.map(g => g.missingBasisAmount)).toEqual(alone ? [] : [600])
})
