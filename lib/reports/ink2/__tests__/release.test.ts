import { pensionBasis } from '../pension'
import { beforeEach, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { generateINK2Declaration } from '../ink2-engine'
import { generateSRUSubmission, validateSRUSubmission } from '../sru-generator'

const state = vi.hoisted(() => ({
  accounts: {} as Record<string, number>,
  purchases: {} as Record<string, string>,
  adjustments: [] as Record<string, unknown>[],
  opening: 0,
  previous: 0,
  rate: 0.0196 as number | null,
  error: false,
  org: '556677-8899',
}))
vi.mock('@/lib/reports/period-account-nets', () => ({
  fetchPeriodAccountNets: async () => new Map(Object.entries(state.accounts)),
}))
function report(start = '2026-01-01', end = '2026-12-31') {
  const sources: Record<string, unknown> = {
    arsredovisning_narratives: { purchase_use: state.purchases },
    fiscal_periods: {
      id: 'p',
      period_start: start,
      period_end: end,
      is_closed: true,
    },
    company_settings: {
      entity_type: 'aktiebolag',
      company_name: 'Prov AB',
      org_number: state.org,
      postal_code: '111 22', city: 'Stockholm',
    },
    year_end_rulesets: { corporate_tax_rate: 0.206, periodiseringsfond_rate: 0.25, schablonintakt_rate: state.rate },
  }
  const client = {
    async rpc(name: string) {
      expect(name).toBe('compute_prior_opening_balances_snapshot')
      return { data: [{ account_number: '2125', credit: state.previous, debit: 0 }], error: null }
    },
    from(table: string) {
      let period = ''
      let previous = false
      return {
        data: table === 'tax_declaration_adjustments' ? state.adjustments : [],
        error: table === 'tax_declaration_adjustments' && state.error ? { message: 'timeout' } : null,
        select() {
          return this
        },
        eq(column: string, value: string) {
          if (column === 'journal_entries.fiscal_period_id') period = value
          return this
        },
        is() {
          return this
        },
        in() {
          return this
        },
        gte() {
          return this
        },
        lte() {
          return this
        },
        limit() {
          return this
        },
        lt() {
          previous = true
          return this
        },
        order() {
          return this
        },
        async single() {
          return { data: sources[table] }
        },
        async maybeSingle() {
          if (previous) return { data: state.previous ? { id: 'prev' } : null }
          return { data: sources[table] }
        },
        async range() {
          const amount =
            period === 'prev' ? state.previous : period === 'p' ? state.opening : 2 * state.previous
          return {
            data:
              table === 'journal_entry_lines' && amount
                ? [
                    {
                      account_number: '2125',
                      credit_amount: amount,
                      debit_amount: 0,
                    },
                  ]
                : [],
          }
        },
      }
    },
  }
  return generateINK2Declaration(client as unknown as SupabaseClient, 'c', 'p')
}
beforeEach(() => {
  Object.assign(state, {
    accounts: { 1930: 100000, 3001: -100000 },
    adjustments: [],
    purchases: {},
    opening: 0,
    previous: 0,
    rate: 0.0196,
    error: false,
    org: '556677-8899',
  })
})
it('T1 transfers blocked losses to 1.2 alongside a taxable surplus', async () => {
  state.adjustments = [
    { field_code: '7763', amount: 40000 },
    { field_code: '7672', amount: 20000 },
  ]
  const file = generateSRUSubmission(await report()).blanketterSru
  expect(file).toContain('#UPPGIFT 7104 80000')
  expect(file).toContain('#UPPGIFT 7114 20000')
})
it('T2 pending values leave automatic adjustments intact and block final export', async () => {
  state.accounts = { 1930: 90000, 3001: -100000, 6072: 10000 }
  state.adjustments = [{ field_code: '7653', amount: 2000, requires_review: true }]
  const r = await report()
  expect(r.ink2s['7653']).toBe(10000)
  expect(r.taxAnalysis?.blockerCount).toBeGreaterThan(0)
})
it('T3 fails closed when adjustments cannot be loaded', async () => {
  state.error = true
  await expect(report()).rejects.toThrow()
})
it('T5 does not demand interest for a first allocation', async () => {
  state.accounts = { 1930: 100000, 3001: -100000, 8811: 25000, 2125: -25000, 8910: 15450, 2512: -15450 }
  expect((await report()).taxAnalysis?.blockerCount).toBe(0)
})
it('T6 checks opening funds even after full reversal', async () => {
  state.accounts = { 1930: 100000, 8819: -100000 }
  state.opening = 100000
  expect((await report()).ink2s['7654']).toBe(1960)
  state.rate = null
  expect((await report()).taxAnalysis?.blockerCount).toBeGreaterThan(0)
})
it('T7 never exports a dummy identity', async () => {
  state.org = ''
  const r = await report()
  expect(r.taxAnalysis?.blockerCount).toBeGreaterThan(0)
  expect(() => generateSRUSubmission(r)).toThrow()
})
it('T9 never treats negative carryforward as taxable income', async () => {
  state.adjustments = [{ field_code: '7763', amount: -10000 }]
  const r = await report()
  expect(r.ink2['7104']).toBe(100000)
  expect(r.taxAnalysis?.blockerCount).toBeGreaterThan(0)
})

it('T4 uses the preceding closing balance once across two carry-forwards', async () => {
  state.previous = 100000
  expect((await report()).ink2s['7654']).toBe(1960)
})

it('T8 reports premium separately from tax and only in the correct SRU blocks', async () => {
  state.accounts = { 1930: 75740, 3001: -200000, 7410: 100000, 7533: 24260 }
  const draft = await report()
  expect(draft.pension).toMatchObject({ difference: 0, needsReview: true })
  state.adjustments = [
    { field_code: '7132', amount: 100000 },
    { field_code: '8022', amount: 100000 },
  ]
  const reviewed = await report()
  expect(reviewed.pension?.needsReview).toBe(false)
  const [front, , tax] = generateSRUSubmission(reviewed).blanketterSru.split('#BLANKETTSLUT')
  expect(front).toContain('#UPPGIFT 7132 100000')
  expect(front).not.toContain('#UPPGIFT 7133')
  expect(tax).toContain('#UPPGIFT 8022 100000')
  expect(reviewed.ink2['7104']).toBe(75740)
})
it('T8 uses positive magnitude for a negative basis and rejects a conflicting pair', async () => {
  state.adjustments = [
    { field_code: '7133', amount: 3000 },
    { field_code: '8022', amount: 0 },
  ]
  expect(generateSRUSubmission(await report()).blanketterSru).toContain('#UPPGIFT 7133 3000')
  state.adjustments.push({ field_code: '7132', amount: 100 })
  expect((await report()).pension?.conflict).toBe(true)
})

it('T8 subtracts the negative carryforward once before truncating to SEK', () => {
  expect(pensionBasis(100.1, 70.4, 35.2)).toEqual({ '7132': 0, '7133': 5 })
  expect(pensionBasis(100, 70, 30)).toEqual({ '7132': 0, '7133': 0 })
  expect(() => pensionBasis(100, 0, -30)).toThrow()
})


it.each([
  ['2026-07-01', '2026-12-31', 0.0255, 1275],
  ['2025-07-01', '2026-06-30', 0.0255, 2550],
  ['2025-07-01', '2026-12-31', 0.0255, 3825],
  ['2026-07-01', '2026-12-31', 0.001, 250],
] as const)('B5 carries income from %s to %s at %f into INK2S and SRU', async (start,end,rate,expected) => {
  state.previous = 100000
  state.rate = rate
  const declaration = await report(start,end)
  expect(declaration.ink2s['7654']).toBe(expected)
  expect(generateSRUSubmission(declaration).blanketterSru).toContain(`#UPPGIFT 7654 ${expected}`)
})

it('reconciles all three blocks against calculations from the ledger for 2026P4', async () => {
  const declaration = await report()
  const files = generateSRUSubmission(declaration)
  expect(files.blanketterSru).toContain('#BLANKETT INK2-2026P4')
  expect(files.blanketterSru).toContain('#UPPGIFT 7104 100000')
  expect(validateSRUSubmission(files).errors).toEqual([])
})

it('requires a new SKV 269 review for periods after 2027P3', async () => {
  const declaration = await report('2027-01-01', '2027-12-31')
  expect(declaration.taxAnalysis?.issues).toContainEqual(expect.objectContaining({
    code: 'sru_period_unverified', severity: 'blocker',
  }))
})

it('includes the last öre on revenue accounts before dropping öre from the combined INK2R field', async () => {
  state.accounts = { 1930: 100000, 3001: -99999.98, 3002: -0.01, 3003: -(1.01 - 1) }
  const declaration = await report()
  expect(declaration.ink2r['7410']).toBe(100000)
  expect(declaration.ink2['7104']).toBe(100000)
  expect(declaration.breakdown['7410'].accounts.map(row => row.amount)).toEqual([99999.98, 0.01, 0.01])
  expect(generateSRUSubmission(declaration).blanketterSru).toContain('#UPPGIFT 7410 100000\r\n')
})

it.each(['2860','2861','2871','2872','2460','2873'])('reports short-term related debt %s in the right field', async account => {
  state.accounts = {1930:30000,[account]:-30000}
  const r = await report()
  expect(r.ink2r['7367']).toBe(account === '2873' ? 0 : 30000)
  expect(r.ink2r['7369']).toBe(account === '2873' ? 30000 : 0)
  expect(r.totals.totalEquityLiabilities).toBe(30000)
})

it('counts transferred profit once and still blocks a real imbalance', async () => {
  state.accounts = {1930:100000,3001:-100000,8910:20600,2512:-20600,8999:79400,2099:-79400}
  const r = await report()
  expect(r.ink2r['7302']).toBe(79400)
  expect(r.taxAnalysis?.blockerCount).toBe(0)
  state.accounts['1930'] = 99990
  expect((await report()).taxAnalysis?.issues.some(i=>i.code === 'balance_sheet_unbalanced')).toBe(true)
})

it('rejects a serialized loss even if the manipulated arithmetic balances', async () => {
  state.adjustments = [{field_code:'7763',amount:10000},{field_code:'7671',amount:8000},{field_code:'7672',amount:2000}]
  const files = generateSRUSubmission(await report())
  expect(validateSRUSubmission(files).errors).toEqual([])
  files.blanketterSru = files.blanketterSru.replace('7672 2000','7672 2001').replace('7114 2000','7114 2001')
    .replace('7104 100000','7104 100001').replace('7670 100000','7670 100001')
  expect(validateSRUSubmission(files).errors.join()).toContain('4.14')
})

it('shares reviewed purchase uses with annual reports and the provision basis', async () => {
  state.accounts = {1930:65000,3001:-100000,4010:10000,4200:20000,4610:5000,8910:13390,2512:-13390}
  expect((await report()).ink2r).toMatchObject({7511:5000,7512:30000,7513:0})
  state.purchases = {'4010':'production','4200':'external','4610':'resale'}
  const r = await report()
  expect(r.ink2r).toMatchObject({7511:10000,7512:5000,7513:20000})
  expect(r.taxAnalysis?.blockerCount).toBe(0)
  expect(r.warnings.some(w => w.includes('4010'))).toBe(false)
})

it('blocks unsupported prior losses and preserves the values for correction', async () => {
  state.adjustments = [{field_code:'7763',amount:10000},{field_code:'7671',amount:8000},{field_code:'7672',amount:2001}]
  const r = await report()
  expect(r.taxAnalysis?.issues.some(i=>i.code === 'invalid_loss_amount')).toBe(true)
  expect(r.taxReview?.enteredLoss).toEqual({7763:10000,7671:8000,7672:2001})
})
