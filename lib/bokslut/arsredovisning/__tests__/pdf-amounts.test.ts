import { execFileSync } from 'node:child_process'
import { renderToBuffer } from '@react-pdf/renderer'
import { expect, it } from 'vitest'
import { validData } from './annual-fixture'
import { runAnnualReportPreflight } from '../preflight'
import { ArsredovisningPDF } from '../arsredovisning-pdf'
import { applyVerifiedComparativeSnapshot, buildK2FormalReportModel, formalBalanceSheetLines, formalIncomeStatementLines } from '../../formal-report/k2-model'

const state = {
  ledger_locked: true, period_closed: true, closing_entry_id: 'entry',
  pdf_ixbrl_match: true, final_pdf_requested: true, pdf_text_contains_draft: false,
}

function comparative() {
  const data = validData()
  const prior = buildK2FormalReportModel({
    preClosing: [
      { account_number: '3001', account_name: 'Varor', closing_credit: 20000, closing_debit: 0 },
      { account_number: '6110', account_name: 'Material', closing_credit: 0, closing_debit: 3000 },
    ],
    full: [
      { account_number: '1930', account_name: 'Bank', closing_credit: 0, closing_debit: 17000 },
      { account_number: '2099', account_name: 'Resultat', closing_credit: 17000, closing_debit: 0 },
    ],
  }, null)
  const model = applyVerifiedComparativeSnapshot(data.formal_report!, prior)
  data.formal_report = model
  data.resultatrakning = formalIncomeStatementLines(model)
  data.balansrakning = formalBalanceSheetLines(model)
  data.prior_period = { id: 'prev', name: '2024', source_type: 'manually_verified' }
  data.framework_assessment!.history = 'second'
  data.framework_assessment!.priorK2 = true
  data.forvaltningsberattelse.flerarsoversikt.unshift({
    year: '2024', net_revenue: 20000, result_after_financial: 17000, soliditet_pct: 100,
  })
  return data
}

it('Å4 reads costs, profits and both balance totals back from the two-column PDF', async () => {
  const data = comparative()
  expect(runAnnualReportPreflight(data, state).blocking_issue_count).toBe(0)
  const pdf = await renderToBuffer(ArsredovisningPDF({ data, isDraft: false, draftBlockers: [] }))
  const text = execFileSync('/usr/bin/pdftotext', ['-layout', '-', '-'], { input: pdf, encoding: 'utf8' }).replace(/\s+/g, ' ')
  expect(text).toContain('Nettoomsättning 21 300 20 000')
  expect(text).toContain('Övriga externa kostnader -1 456 -3 000')
  expect(text).toContain('Årets resultat 19 844 17 000')
  expect(text).toContain('Summa tillgångar 25 150 17 000')
  expect(text).toContain('Summa eget kapital och skulder 25 150 17 000')
})

it.each([false, true])('Å4 checks every PDF row and both totals with a prior period = %s', withPrior => {
  const baseline = withPrior ? comparative : () => validData()
  for (const section of ['income', 'assets', 'equity_liabilities'] as const) {
    const data = baseline()
    const lines = section === 'income' ? data.resultatrakning : data.balansrakning[section]
    for (const line of lines) {
      const current = line.amount
      line.amount += 1
      const currentIssues = runAnnualReportPreflight(data, state).issues
      expect(currentIssues, line.label).toContainEqual(expect.objectContaining({
        code: 'K2_PDF_ROWS', severity: 'blocking', requires_reopen: false,
      }))
      line.amount = current
      if (withPrior) {
        const previous = line.prior_amount
        line.prior_amount = null
        expect(runAnnualReportPreflight(data, state).issues.map(i => i.code), line.label).toContain('K2_COMPARATIVE_ROWS')
        line.prior_amount = previous
      }
    }
  }
  const changed = baseline()
  changed.balansrakning.total_assets += 9900
  changed.balansrakning.total_equity_liabilities += 9900
  expect(runAnnualReportPreflight(changed, state).issues.map(i => i.code)).toContain('K2_PDF_ROWS')
})

it('Å4 rejects a matching sign error in the cached display node and PDF projection', () => {
  const data = validData()
  const node = data.formal_report!.nodes.find(n => n.taxonomyConcept === 'OvrigaExternaKostnader')!
  node.displayCurrent = 1456
  data.resultatrakning = formalIncomeStatementLines(data.formal_report!)
  expect(runAnnualReportPreflight(data, state).issues.map(i => i.code)).toContain('K2_PDF_ROWS')
})

it('Å4 detects hidden comparison columns even when both sets of amounts are still present', () => {
  const data = comparative()
  data.prior_period = null
  data.forvaltningsberattelse.flerarsoversikt[0].year = 'Jämförelseår'
  expect(runAnnualReportPreflight(data, state).issues.map(i => i.code)).toContain('K2_COMPARATIVE_ROWS')
})

it('Å4 rejects missing K2 source, deleted and extra rows while keeping the draft available', () => {
  for (const change of ['missing', 'deleted', 'extra'] as const) {
    const data = validData()
    if (change === 'missing') delete data.formal_report
    if (change === 'deleted') data.resultatrakning.pop()
    if (change === 'extra') data.balansrakning.assets.push({ label: 'Extra', amount: 0 })
    expect(() => ArsredovisningPDF({ data, isDraft: false })).toThrow(/PDF/)
    expect(() => ArsredovisningPDF({ data, isDraft: true })).not.toThrow()
  }
})

it('Å3/Å4 rejects a first-year claim despite a linked, verified comparative', () => {
  const data = comparative()
  data.framework_assessment!.history = 'first'
  expect(runAnnualReportPreflight(data, state).issues.map(i => i.code)).toContain('K2_COMPARATIVE_HISTORY')
  expect(() => ArsredovisningPDF({ data, isDraft: false })).toThrow(/första räkenskapsår/)
})

it('Å4 rejects a two-row overview for a company with two known prior years', () => {
  const data = comparative()
  const prior = { employees: 1, balance: 17000, turnover: 20000 }
  Object.assign(data.framework_assessment!, { history: 'established', previous: prior, penultimate: prior })
  const report = () => runAnnualReportPreflight(data, state)
  expect(report().issues).toContainEqual(expect.objectContaining({ code: 'MULTI_YEAR_DATA_MISSING', severity: 'blocking' }))
  expect(() => ArsredovisningPDF({ data, isDraft: false })).toThrow(/flerårsöversikten/i)
  const older = { ...data.forvaltningsberattelse.flerarsoversikt[0], year: '2023', data_missing: true }
  data.forvaltningsberattelse.flerarsoversikt.unshift(older)
  expect(report().issues.filter(issue => issue.code === 'MULTI_YEAR_DATA_MISSING')).toHaveLength(1)
  expect(() => ArsredovisningPDF({ data, isDraft: false })).toThrow(/flerårsöversikten/i)
  older.data_missing = false
  expect(report().issues).toContainEqual(expect.objectContaining({
    code: 'K2_OVERVIEW_HISTORY', severity: 'blocking', requires_reopen: false,
  }))
  data.framework_assessment!.overviewHistory = 'third'
  expect(report().blocking_issue_count).toBe(0)
})

it.each([1, -1, 0.01, -0.01])('Å4 leaves a genuine %s kr discrepancy visible to the closing checks', difference => {
  const data = validData()
  const model = buildK2FormalReportModel({
    preClosing: [{account_number:'3001', account_name:'Försäljning', closing_credit:100, closing_debit:0}],
    full: [
      {account_number:'1930', account_name:'Bank', closing_credit:0, closing_debit:25100},
      {account_number:'2081', account_name:'Kapital', closing_credit:25000, closing_debit:0},
      {account_number:'2099', account_name:'Resultat', closing_credit:100 + difference, closing_debit:0},
    ],
  }, null)
  data.formal_report = model
  data.resultatrakning = formalIncomeStatementLines(model)
  data.balansrakning = formalBalanceSheetLines(model)
  expect.soft(model.rr.Nettoomsattning.current).toBe(100)
  expect.soft(model.br.Aktiekapital.current).toBe(25000)
  expect(runAnnualReportPreflight(data, state).issues.map(i => i.code))
    .toEqual(expect.arrayContaining(['K2_YEAR_RESULT_MISMATCH', 'K2_BALANCE_DIFFERENCE']))
})

it('Å4 blocks an unresolved K2 transition and a missing disclosure, preserving drafts', () => {
  const data = comparative()
  const check = () => runAnnualReportPreflight(data, state).issues.map(i => i.code)
  delete data.framework_assessment!.priorK2
  expect.soft(check()).toContain('K2_TRANSITION')
  data.framework_assessment!.priorK2 = false
  expect.soft(check()).toContain('K2_TRANSITION')
  expect.soft(() => ArsredovisningPDF({ data, isDraft: false })).toThrow(/jämförbarhet/)
  expect(() => ArsredovisningPDF({ data, isDraft: true })).not.toThrow()
  data.framework_assessment!.priorK2 = true
  expect(check()).not.toContain('K2_TRANSITION')
})

it.each(['previous', 'new'] as const)('Å4 checks a denied prior K2 application against the prior final report (%s)', async version => {
  const { k2TransitionText } = await import('../k2-transition')
  const data = comparative()
  if (version === 'new') {
    Object.assign(data.fiscal_period, { name: '2026', period_start: '2026-01-01', period_end: '2026-12-31' })
    Object.assign(data.framework_assessment!, {
      periodStart: '2026-01-01', periodEnd: '2026-12-31', foreignBranch: false,
      shareBasedPurchases: false, compoundInstruments: false, crypto: 'none',
    })
    data.prior_period!.name = '2025'
    data.forvaltningsberattelse.flerarsoversikt.forEach((row, i) => { row.year = String(2025 + i) })
  }
  data.framework_version = version
  data.framework_assessment!.priorK2 = false
  data.noter.unshift({
    number: 1, title: 'Redovisnings- och värderingsprinciper',
    body: k2TransitionText(data.framework_assessment, version)!,
  })
  const problem = () => runAnnualReportPreflight(data, state).issues.find(i => i.code === 'K2_TRANSITION')
  expect(runAnnualReportPreflight(data, state).issues.map(i => i.code)).not.toContain('FRAMEWORK_ASSESSMENT_REQUIRED')
  expect(problem()).toBeUndefined()
  data.prior_period!.source_type = 'final_report_snapshot'
  data.prior_period!.source_framework = 'k2'
  expect(problem()?.message).toMatch(/föregående.*slutversion/i)
  expect(() => ArsredovisningPDF({ data, isDraft: false })).toThrow(/föregående.*slutversion/i)
  expect(() => ArsredovisningPDF({ data, isDraft: true })).not.toThrow()
  data.framework_assessment!.priorK2 = true
  data.noter[0].body = 'K2'
  expect(problem()).toBeUndefined()
})
