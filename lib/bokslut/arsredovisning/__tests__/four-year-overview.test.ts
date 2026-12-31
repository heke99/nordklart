import { validData } from './annual-fixture'
import { annualIntegrityProblems } from '../k2-integrity'
import { expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { applyVerifiedComparativeSnapshot, buildK2FormalReportModel, formalBalanceSheetLines, formalIncomeStatementLines } from '../../formal-report/k2-model'
import { buildFlerarsoversikt } from '../build-data'
import { k2EquityRatio } from '../k2-equity-ratio'
import type { VerifiedComparativeSnapshot } from '../comparatives'

const row = (account_number: string, closing_debit: number, closing_credit: number) => ({
  account_number, account_name: account_number, closing_debit, closing_credit,
})

// 100 000 assets each year. Equity excluding reserves is 20, 30, 40 and
// 50 thousand respectively. With 10 000 reserves the adjustment is 7 940.
function model(i: number) {
  const net = 10000 + i * 1000
  const result = net - 8000
  const equity = 20000 + i * 10000
  return buildK2FormalReportModel({
    full: [row('1930',100000,0),row('2081',0,equity-result),row('2099',0,result),
      row('2122',0,10000),row('2440',0,90000-equity)],
    preClosing:[row('3001',0,net),row('5010',8000,0)],
  },null)
}

const years = [2021,2025,2023,2026,2022,2024].map(y => ({
  id:String(y),name:String(y),period_start:y+'-01-01',period_end:y+'-12-31',
}))
const expected = [27.9,37.9,47.9,57.9].map((soliditet_pct,i) => ({
  year:String(2022+i),net_revenue:10000+i*1000,result_after_financial:2000+i*1000,soliditet_pct,
}))

function source(index: number, overrides: Record<string,unknown> = {}): VerifiedComparativeSnapshot {
  return {
    id:'s'+index,source_type:'manually_verified',source_fiscal_period_id:expected[index].year,
    source_label:'Fastställd handling',verified_at:'2026-01-01',verified_by:'u',
    formal_report_snapshot:model(index),overview_snapshot:[{...expected[index],...overrides}],
  }
}
function overview(overrides: Record<string,unknown> = {}, offline=false, periods = years) {
  const db = {
    from(table:string) {
      expect(table).toBe('annual_report_comparative_snapshots')
      let year = ''
      return {
        select(){return this}, is(){return this},
        eq(key:string,value:string){
          if(key==='company_id') expect(value).toBe('company')
          if(key==='source_fiscal_period_id') year=value
          return this
        },
        async maybeSingle(){
          expect(['2022','2023']).toContain(year)
          return offline ? {error:{message:'offline'}} : {data:year==='2022'?source(0,overrides):source(1)}
        },
      }
    },
  } as unknown as SupabaseClient
  return buildFlerarsoversikt(db,'company','2025',periods,'k2',source(2),model(3))
}

it('Å4 uses four chronological years, excluding future periods and reusing the classified current report', async () => {
  expect(await overview()).toEqual([...expected.slice(0,3),{...expected[3],data_missing:false}])
})

it.each([
  ['2022', '2022-12-30'], ['2023', '2023-12-30'], ['2023', '2024-01-01'],
] as const)('Å4 blocks a gap or overlap in a verified older period ending %s / %s', async (year, end) => {
  const periods = years.map(period => period.id === year ? { ...period, period_end: end } : period)
  const rows = await overview({}, false, periods)
  expect(rows.filter(row => row.data_missing).map(row => row.year)).toEqual([year])
  expect(rows.at(-2)).toEqual(expected[2])
  const data = validData()
  data.forvaltningsberattelse.flerarsoversikt = rows
  expect(annualIntegrityProblems(data).map(issue => issue.code)).toContain('MULTI_YEAR_DATA_MISSING')
})

it('Å4 accepts adjacent shortened and extended years meeting on leap day', async () => {
  const periods = years.map(period => {
    if (period.id === '2023') return { ...period, period_end: '2024-02-29' }
    if (period.id === '2024') return { ...period, period_start: '2024-03-01' }
    return period
  })
  expect(await overview({}, false, periods)).toEqual([...expected.slice(0, 3), { ...expected[3], data_missing: false }])
})

it('Å4 preserves the sign of a half-tenth equity ratio after reserve adjustment in both years', async () => {
  const ledger = (loss: number, reserves: number, debts: number) => buildK2FormalReportModel({
    full: [row('1930', 200200, 0), row('2081', 0, 25000), row('2091', loss, 0),
      row('2122', 0, reserves), row('2440', 0, debts)],
    preClosing: [],
  }, null)
  // 25 000 - 65 078 + 50 350 × 0.794 = -100.10. On 200 200 assets this is -0.05%.
  const previous = ledger(65078, 50350, 189928)
  // 25 000 - 64 719 + 50 150 × 0.794 = +100.10, or +0.05%.
  const current = ledger(64719, 50150, 189769)
  const snapshot = {
    ...source(2), formal_report_snapshot: previous,
    overview_snapshot: [{ year: '2024', net_revenue: 0, result_after_financial: 0, soliditet_pct: -0.1 }],
  }
  const withPrior = applyVerifiedComparativeSnapshot(current, previous)
  const rows = await buildFlerarsoversikt({} as SupabaseClient, 'company', '2025',
    years.filter(year => year.id === '2024' || year.id === '2025'), 'k2', snapshot, withPrior)
  expect(rows.map(row => row.soliditet_pct)).toEqual([-0.1, 0.1])
})

it.each([
  [-40040, 50050, -0.2],
  [-40039.99, 50050, -0.1],
  [-40040.01, 50050, -0.2],
  [-39719, 50150, 0.1],
  [-39719.01, 50150, 0],
  [-39718.99, 50150, 0.1],
  [-40078, 50350, -0.1],
  [-40077.99, 50350, 0],
  [-40078.01, 50350, -0.1],
] as const)('Å4 checks one öre either side of reserve-adjusted equity ties (%s, %s)', (equity, reserves, expected) => {
  expect(k2EquityRatio(200200, equity, reserves)).toBe(expected)
})
it.each([{soliditet_pct:20},{soliditet_pct:'27.9'},{data_missing:true},{net_revenue:10001},{result_after_financial:1999}])(
  'Å4 refuses inconsistent values in the oldest year %j', async invalid => {
    const rows = await overview(invalid)
    expect(rows[0]).toMatchObject({year:'2022',data_missing:true})
    expect(rows[1]).toEqual(expected[1])
  },
)
it('Å4 distinguishes unavailable history from missing data',async()=>{
  await expect(overview({},true)).rejects.toThrow('offline')
})

it.each([
  [100, 130, false], [100, 130.01, true], [100, 70, false], [100, 69.99, true],
  [100.40, 130.52, false], [100.40, 130.53, true], [100.40, 70.28, false], [100.40, 70.27, true],
  [0, 0, false], [0, 0.01, true],
] as const)('Å4 checks turnover %s → %s before rounding the two displayed years', async (before, after, required) => {
  const balance = (revenue: number) => buildK2FormalReportModel({
    preClosing: [row('3001', 0, revenue)],
    full: [row('1930', 25000 + revenue, 0), row('2081', 0, 25000), row('2099', 0, revenue)],
  }, null)
  const prior = balance(before)
  const current = balance(after)
  const snapshot = {
    ...source(2), formal_report_snapshot: prior,
    overview_snapshot: [{ year: '2024', net_revenue: prior.rr.Nettoomsattning.current,
      result_after_financial: prior.totals.resultatEfterFinansiellaPoster.current, soliditet_pct: 100 }],
  }
  const both = applyVerifiedComparativeSnapshot(current, prior)
  const data = validData()
  data.formal_report = both
  data.resultatrakning = formalIncomeStatementLines(both)
  data.balansrakning = formalBalanceSheetLines(both)
  data.prior_period = { id: '2024', name: '2024', source_type: 'manually_verified' }
  data.framework_assessment!.history = 'second'
  data.framework_assessment!.priorK2 = true
  const fb = data.forvaltningsberattelse
  fb.flerarsoversikt = await buildFlerarsoversikt({} as SupabaseClient, 'company', '2025',
    years.filter(year => ['2024', '2025'].includes(year.id)), 'k2', snapshot, both)
  expect(fb.flerarsoversikt.map(row => row.net_revenue)).toEqual([Math.round(before), Math.round(after)])
  expect(annualIntegrityProblems(data).map(issue => issue.code)).toEqual(required ? ['TURNOVER_COMMENT_REQUIRED'] : [])
  fb.turnover_comment = 'En ny kund började beställa den 3 mars.'
  expect(annualIntegrityProblems(data)).toEqual([])
})

it.each([
  ['resultat', { result_after_financial: 2_001 }],
  ['soliditet', { soliditet_pct: 79.9 }],
  ['saknad rapport', {}],
] as const)('Å4 stämmer även K3-utkastets äldre nyckeltal mot källrapporten – %s', async (problem, overrides) => {
  const prior = source(2, overrides)
  if (problem === 'saknad rapport') prior.formal_report_snapshot = null
  const periods = years.filter(period => ['2024', '2025'].includes(period.id))
  const rows = await buildFlerarsoversikt({} as SupabaseClient, 'company', '2025', periods, 'k3', prior, undefined, expected[3])
  expect(rows[0]).toMatchObject({ year: '2024', data_missing: true })
  expect(rows[1]).toEqual(expected[3])
})

it('Å4 bevarar avstämda nyckeltal vid byte av regelverk och brutet år', async () => {
  const prev = '2023/24'
  const next = '2024/25'
  const periods = [
    { id: '2024', name: prev, period_start: '2023-07-01', period_end: '2024-06-30' },
    { id: '2025', name: next, period_start: '2024-07-01', period_end: '2025-06-30' },
  ]
  const current = { ...expected[3], year: next }
  const rows = await buildFlerarsoversikt({} as SupabaseClient, 'company', '2025', periods, 'k3',
    source(2, { year: prev }), undefined, current)
  expect(rows).toEqual([{ ...expected[2], year: prev }, current])
})

it.each(['column', 'overview'] as const)('Å4 detects older overview history in a verified %s despite a third-year answer', async evidence => {
  const oldest = source(1)
  const prior = source(2)
  if (evidence === 'column') {
    oldest.formal_report_snapshot = applyVerifiedComparativeSnapshot(model(1), buildK2FormalReportModel({ full: [], preClosing: [] }, null))
  } else {
    prior.overview_snapshot = expected.slice(0, 3)
  }
  const db = { from() {
    const q = { select: () => q, eq: () => q, is: () => q, maybeSingle: () => ({ data: oldest }) }
    return q
  } }
  const data = validData()
  Object.assign(data.framework_assessment!, { history: 'established', overviewHistory: 'third' })
  const rows = await buildFlerarsoversikt(db as never, 'company', '2025',
    years.filter(p => p.id >= '2023'), 'k2', prior, model(3))
  data.forvaltningsberattelse.flerarsoversikt = rows
  expect(rows.map(r => r.net_revenue)).toEqual([11000, 12000, 13000])
  expect(annualIntegrityProblems(data).map(p => p.code)).toContain('MULTI_YEAR_DATA_MISSING')
})
