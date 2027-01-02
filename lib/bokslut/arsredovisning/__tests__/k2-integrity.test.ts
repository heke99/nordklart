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
  expect(assetProblems(report(), [note])[0].message).toContain('48 041,07 kr')
  expect(assetProblems(report('1210', 48041), [note])).toHaveLength(2)
  expect(assetProblems(report('1250', 48041), [note])[0].message).toContain('Differens 0,07 kr')
  const valid = report('1250', 48041.07)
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

it('Å4 reconciles the opening and closing asset note before rounding, without inventing precision for printed years', () => {
  const year = (cost: number) => ({
    full: [row('1220', cost, 0), row('1930', 25000 - cost, 0), row('2081', 0, 25000)], preClosing: [],
  })
  const note = buildAnlaggningstillgangarNote({
    noteNumber: 2, periodStart: '2024-07-01', periodEnd: '2025-06-30',
    assets: [10000.40, 1000.40].map((cost, index) => ({
      category: 'equipment', acquisition_date: index ? '2024-07-01' : '2024-01-01',
      acquisition_cost: cost, useful_life_months: 60, salvage_value: 0, disposed_at: null,
      postedDepreciation: { opening: 0, current: 0 },
    })),
  })!
  const body = note.body.replace(/\s+/g, ' ')
  expect.soft(body).toContain('Ingående anskaffningsvärde: 10 000 kr')
  expect.soft(body).toContain('Årets inköp: 1 000 kr')
  expect.soft(body).toContain('Avrundningsdifferens: 1 kr')
  expect.soft(body).toContain('Utgående redovisat värde: 11 001 kr')
  const exact = buildK2FormalReportModel(year(11000.80), year(10000.40))
  expect(assetProblems(exact, [note])).toEqual([])
  const wrongYear = buildK2FormalReportModel(year(10000.41), null)
  const both = applyVerifiedComparativeSnapshot(buildK2FormalReportModel(year(11000.81), null), wrongYear)
  const problems = assetProblems(both, [note])
  expect.soft(problems).toHaveLength(2)
  expect.soft(problems.map(p => p.message)).toEqual([
    expect.stringMatching(/utgående.*0,01 kr/), expect.stringMatching(/ingående.*0,01 kr/),
  ])
  expect.soft(assetProblems(applyVerifiedComparativeSnapshot(exact, wrongYear), [note])).toHaveLength(1)
  const printed = { ...wrongYear, assetBasis: undefined }
  const replaced = applyVerifiedComparativeSnapshot(exact, printed)
  expect(assetProblems(replaced, [note])).toEqual([])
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

it('Å4 carries a hidden one-öre discrepancy into the verified comparison column only', () => {
  const prior = buildK2FormalReportModel({
    full: [row('1930', 25100, 0), row('2081', 0, 25000), row('2099', 0, 100.01)],
    preClosing: [row('3001', 0, 100)],
  }, null)
  const model = applyVerifiedComparativeSnapshot(report(), prior)
  expect(columnProblems(model, 'current', overview.year, overview)).toEqual([])
  const issues = columnProblems(model, 'previous', overview.year, overview)
  expect(issues.map(issue => issue.code)).toEqual(['K2_BALANCE_DIFFERENCE', 'K2_YEAR_RESULT_MISMATCH'])
  expect(issues.every(issue => issue.message.includes('0,01 kr'))).toBe(true)
})

it('Å4 still reconciles an actual rounding residual from öre-balanced sources', () => {
  const model = buildK2FormalReportModel({
    full: [row('1930', 100.8, 0), row('2099', 0, 100.8)],
    preClosing: [row('3001', 0, 90.4), row('3990', 0, 10.4)],
  }, null)
  expect(model.totals.aretsResultat.current).toBe(101)
  expect(model.totals.tillgangar.current).toBe(101)
  expect(model.sourceDifferences).toBeUndefined()
  expect(model.warnings).toEqual([])
})

it('Å4 never shifts an öre residual onto whole-krona share capital or sales', () => {
  const model = buildK2FormalReportModel({
    full: [row('1930', 24999.5, 0), row('1510', 0.5, 0), row('2081', 0, 25000)],
    preClosing: [],
  }, {
    full: [row('1930', 47799, 0), row('2099', 0, 47799)],
    preClosing: [row('3001', 0, 50000), row('6110', 1100.5, 0), row('7010', 1100.5, 0)],
  })
  expect.soft(model.br.Aktiekapital.current).toBe(25000)
  expect.soft(model.totals.tillgangar.current).toBe(25000)
  expect.soft(model.br.BalanseratResultat.current).toBe(0)
  expect.soft(model.rr.Nettoomsattning.previous).toBe(50000)
  expect(model.totals.aretsResultat.previous).toBe(47799)
  expect(model.warnings).toEqual([])
})

it('Å4 distinguishes the new mapping and reads historical negative half-kronor without overwriting the source', () => {
  const prior = { ...overview, net_revenue: -99.5, result_after_financial: -120.5 }
  const snapshot = { overview_snapshot: [prior] } as unknown as VerifiedComparativeSnapshot
  expect(overviewRowFromSnapshot(snapshot, overview.year)).toMatchObject({
    net_revenue: -100, result_after_financial: -121,
  })
  expect(prior.result_after_financial).toBe(-120.5)
  const current = report()
  expect(current.mappingVersion).toBe('k2-bas-2026-v4')
  for (const mappingVersion of ['k2-bas-2026-v1', 'k2-bas-2026-v2', 'k2-bas-2026-v3'] as const) {
    const historical = { ...report(), mappingVersion }
    expect(applyVerifiedComparativeSnapshot(current, historical).mappingVersion).toBe(current.mappingVersion)
    expect(historical.mappingVersion).toBe(mappingVersion)
  }
})

it('Å4 rejects blank or visually duplicate period labels in saved comparisons', () => {
  const read = (name: string, names: string[]) => overviewRowFromSnapshot({
    overview_snapshot: names.map(year => ({ ...overview, year })),
  } as unknown as VerifiedComparativeSnapshot, name)
  expect.soft(read(' ', [' '])).toBeNull()
  expect.soft(read('2024-25', ['2024-25', '2024–25'])).toBeNull()
  expect(read('2024-25', ['2024'])).toBeNull()
  expect(read('2024-25', ['2024-25'])).toMatchObject({ year: '2024-25' })
})
