import { expect, it } from 'vitest'
import { applyVerifiedComparativeSnapshot, buildK2FormalReportModel } from '../../formal-report/k2-model'
import { buildAnlaggningstillgangarNote } from '../anlaggningstillgangar-note'
import { assetProblems, columnProblems } from '../k2-integrity'
import { overviewRowFromSnapshot, type VerifiedComparativeSnapshot } from '../comparatives'

const row = (account_number: string, closing_debit: number, closing_credit: number) => ({
  account_number, account_name: account_number, closing_debit, closing_credit,
})

function report(asset = '1930', amount = 25100) {
  return buildK2FormalReportModel({
    full: [row(asset, amount, 0), row('2081', 0, amount - 100), row('2099', 0, 100)],
    preClosing: [row('3001', 0, 100)],
  }, null)
}

const overview = { year: '2023/24', net_revenue: 100, result_after_financial: 100, soliditet_pct: 100 }

it('X1 ties a non-calendar prior overview to the same RR as both export formats', () => {
  const model = applyVerifiedComparativeSnapshot(report(), report())
  expect(columnProblems(model, 'previous', overview.year, overview)).toEqual([])
  for (const invalid of [{ net_revenue: 9876 }, { result_after_financial: 4321 }, { year: '2024' }]) {
    expect(columnProblems(model, 'previous', overview.year, { ...overview, ...invalid }))
      .toContainEqual(expect.objectContaining({ code: 'K2_OVERVIEW_MISMATCH' }))
  }
  const missing = { overview_snapshot: [{ ...overview, net_revenue: null }] } as unknown as VerifiedComparativeSnapshot
  expect(overviewRowFromSnapshot(missing, overview.year)).toBeNull()
})

it('X3 checks the asset group, not only total assets, including a missing register after SIE import', () => {
  const note = buildAnlaggningstillgangarNote({
    noteNumber: 2, periodStart: '2025-01-01', periodEnd: '2025-12-31',
    assets: [{ category: 'computer', acquisition_cost: 60000, acquisition_date: '2025-01-01',
      useful_life_months: 60, salvage_value: 0, disposed_at: null }],
  })!
  expect(assetProblems(report(), [note])[0].message).toContain('48 041 kr')
  expect(assetProblems(report('1210', 48041), [note])).toHaveLength(2)
  const valid = report('1250', 48041)
  expect(assetProblems(valid, [note])).toEqual([])
  expect(assetProblems(valid, [])[0].code).toBe('K2_ASSET_BALANCE_MISMATCH')
  expect(assetProblems(valid, [{ ...note, body: 'Fel belopp' }])[0].code).toBe('K2_ASSET_SOURCE')
  note.asset_rollforward![0].tillkommande++
  expect(assetProblems(valid, [note]).map(problem => problem.code)).toContain('K2_ASSET_MOVEMENT')
})

it('X4 catches a jointly falsified total and row as well as a missing or changed line', () => {
  const historical = report()
  historical.totals.tillgangar.current = 35000
  historical.nodes.find(x => x.key.endsWith(':tillgangar'))!.current = 35000
  const model = applyVerifiedComparativeSnapshot(report(), historical)
  const errors = columnProblems(model, 'previous', overview.year, overview)
  expect(errors[0].message).toContain('9 900 kr')
  expect(errors.map(e => e.code)).toContain('K2_SUM_MISMATCH')
  const correct = applyVerifiedComparativeSnapshot(report(), report())
  correct.rr.Nettoomsattning.previous = 101
  expect(columnProblems(correct, 'previous', overview.year, overview).map(e => e.code)).toContain('K2_SUM_MISMATCH')
  correct.rr.Nettoomsattning.previous = null
  expect(columnProblems(correct, 'previous', overview.year, overview)[0].code).toBe('K2_MISSING_AMOUNTS')
})

it('Å4 validates prior equity ratio including untaxed reserves and a zero denominator', () => {
  const prior = buildK2FormalReportModel({
    full: [row('1930', 100000, 0), row('2081', 0, 50000), row('2125', 0, 50000)],
    preClosing: [],
  }, null)
  const model = applyVerifiedComparativeSnapshot(report(), prior)
  const check = (soliditet_pct: number | null) => columnProblems(model, 'previous', overview.year,
    { ...overview, net_revenue: 0, result_after_financial: 0, soliditet_pct })
  expect(check(89.7)).toEqual([])
  for (const value of [null, 100, 50, 89.8]) {
    expect(check(value)).toContainEqual(expect.objectContaining({ code: 'K2_EQUITY_RATIO_MISMATCH' }))
  }
  const empty = buildK2FormalReportModel({ full: [], preClosing: [] }, null)
  const zero = { ...overview, net_revenue: 0, result_after_financial: 0, soliditet_pct: null }
  expect(columnProblems(empty, 'current', overview.year, zero)).toEqual([])
  expect(columnProblems(empty, 'current', overview.year, { ...zero, soliditet_pct: 0 }))
    .toContainEqual(expect.objectContaining({ code: 'K2_EQUITY_RATIO_MISMATCH' }))
})
