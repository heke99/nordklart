import { describe, expect, it } from 'vitest'
import type { TrialBalanceRow } from '@/types'
import { buildK2FormalReportModel, formalBalanceSheetLines, formalIncomeStatementLines } from '../../formal-report/k2-model'
import { mapTrialBalancesToK2 } from '../../ixbrl/k2-mapper'
import { k3FormalReport } from '../k3-report'
import { assetProblems } from '../k2-integrity'
import { AnnualReviewSchema, annualReviewBasis, ledgerReviewProblems } from '../ledger-review'
import { assetImpairments, includeAssetImpairments } from '../asset-impairments'
import { buildAnlaggningstillgangarNote } from '../anlaggningstillgangar-note'
import { staffingNote } from '../disclosure-checks'
import { managementEvents } from '../management-events'
import { k2TransitionProblem, k2TransitionText } from '../k2-transition'
import { runAnnualReportPreflight } from '../preflight'
import type { NoteEntry } from '../types'
import { validK3Data } from './k3-fixture'
import { validData } from './annual-fixture'

function row(account_number: string, closing: number, opening = 0, name = account_number): TrialBalanceRow {
  const change = closing - opening
  return {
    account_number, account_name: name, account_class: Number(account_number[0]),
    opening_debit: Math.max(0, opening), opening_credit: Math.max(0, -opening),
    closing_debit: Math.max(0, closing), closing_credit: Math.max(0, -closing),
    period_debit: Math.max(0, change), period_credit: Math.max(0, -change),
  }
}

const capital = row('2081', -25000)
const state = { period_closed: true, ledger_locked: true, closing_entry_id: 'closed' }

describe.each(['k2', 'k3'] as const)('Annual report reconciliations, %s', framework => {
  function report(full: TrialBalanceRow[], preClosing: TrialBalanceRow[] = []) {
    const data = framework === 'k2' ? validData() : validK3Data()
    const model = buildK2FormalReportModel({ full, preClosing }, null)
    data.formal_report = framework === 'k3' ? k3FormalReport(model) : model
    data.resultatrakning = formalIncomeStatementLines(data.formal_report)
    data.balansrakning = formalBalanceSheetLines(data.formal_report)
    data.review_basis = annualReviewBasis(full, preClosing, false)
    data.annual_review = { registered_capital_sek: 25000 }
    data.disclosures.long_term_debt_over_five_years = 0
    return data
  }

  it('Å1 checks the exact debt, the maturity schedule and the printed balance', () => {
    const data = report([capital, row('2399', -10000), row('2410', -500000), row('2220', -500000)])
    const codes = () => ledgerReviewProblems(data).map(issue => issue.code)
    for (const after of [0, 0.01, 7500, 10000]) {
      data.disclosures.long_term_debt_over_five_years = after
      data.annual_review!.debt_due_within_five_years = 10000 - after
      expect(codes()).toEqual([])
    }
    data.annual_review!.debt_due_within_five_years = 1
    expect(codes()).toEqual(['ANNUAL_DEBT_SCHEDULE'])
    for (const after of [-1, 10000.01, 10001, 500000]) {
      data.disclosures.long_term_debt_over_five_years = after
      expect(codes()).toContain('ANNUAL_DEBT_LIMIT')
    }
    const empty = report([capital])
    empty.disclosures.long_term_debt_over_five_years = 500000
    expect(runAnnualReportPreflight(empty, state).issues).toContainEqual(
      expect.objectContaining({ code: 'ANNUAL_DEBT_LIMIT', severity: 'blocking' }))
  })

  it('F6 checks the registration and SEK minimum independently of unregistered capital and total equity', () => {
    for (const booked of [0, 10000, 24999, 24999.99, 25000, 50000]) {
      const data = report([row('2081', -booked), row('2082', -25000), row('2091', -40000)])
      expect(ledgerReviewProblems(data).length === 0).toBe(booked === 25000)
      data.annual_review!.registered_capital_sek = booked
      expect(ledgerReviewProblems(data).length === 0).toBe(booked >= 25000)
      delete data.annual_review
      expect(ledgerReviewProblems(data).map(i => i.code)).toContain('ANNUAL_REGISTERED_CAPITAL')
    }
  })

  it('Å10 asks for evidence below half without concluding that a statement has already been prepared', () => {
    const data = report([capital, row('2099', 12500)])
    expect(ledgerReviewProblems(data)).toEqual([])
    data.review_basis = annualReviewBasis([capital, row('2099', 12500.01)], [], false)
    const blocked = () => ledgerReviewProblems(data).some(p => p.code === 'ANNUAL_CAPITAL_REVIEW')
    expect(blocked()).toBe(true)
    const fb = data.forvaltningsberattelse
    expect(managementEvents(fb).capital).toBe('')
    data.annual_review!.capital_assessment = 'Övervärde styrkt av extern värdering.'
    data.annual_review!.k2_control_balance = 'not_required'
    expect(blocked()).toBe(true)
    data.annual_review!.capital_adjustment = 0.01
    expect(blocked()).toBe(false)
    data.review_basis = annualReviewBasis([capital, row('2099', 20000)], [], false)
    expect(blocked()).toBe(true)
    for (const decision of ['required', 'prepared'] as const) {
      if (framework === 'k2') data.annual_review!.k2_control_balance = decision
      else data.k3_review!.control_balance = decision
      expect(blocked()).toBe(false)
      expect(managementEvents({ ...fb, control_balance: decision }).capital)
        .toMatch(decision === 'required' ? /skyldigt att upprätta/ : /har upprättats/)
    }
  })

  it('Å2/Å12 does not infer a headcount from salary or from board fees', () => {
    const salary = report([capital], [row('7210', 300000), row('7510', 94260)])
    const issues = () => ledgerReviewProblems(salary).map(p => p.code)
    expect(issues()).toEqual(['ANNUAL_STAFF_REVIEW'])
    salary.annual_review!.staff_zero_basis = ' \u200b '
    expect(issues()).toEqual(['ANNUAL_STAFF_REVIEW'])
    salary.annual_review!.staff_zero_basis = 'Slutlön för tidigare anställd enligt lönespecifikation.'
    expect(issues()).toEqual([])
    expect(ledgerReviewProblems(report([capital], [row('7240', 300000), row('7510', 94260)]))).toEqual([])
  })

  it('Å11 checks booked deferred tax even at öre precision and with offsetting accounts', () => {
    for (const [full, rr] of [
      [[row('2240', -2060)], [row('8940', 2060)]],
      [[row('1370', 2060)], [row('8940', -2060)]],
      [[row('1370', 0.01), row('1371', -0.01)], []],
      [[], [row('8940', 1)]],
    ]) {
      const data = report([capital, ...full], rr)
      expect(ledgerReviewProblems(data).map(p => p.code)).toEqual(framework === 'k2' ? ['K2_DEFERRED_TAX'] : [])
    }
    for (const [income, tax, result] of [[20000, 2060, 17940], [10000, 4120, 5880]]) {
      const corrected = report([capital], [row('3001', -income), row('8910', tax)])
      expect(ledgerReviewProblems(corrected)).toEqual([])
      expect(corrected.formal_report!.totals.aretsResultat.current).toBe(result)
    }
  })

  it('Å4/Å5/Å9 separates provisions, deposits, investments and reserves without changing totals', () => {
    const data = report([capital, row('2210', -1000), row('2220', -16000), row('2230', -12000),
      row('1383', 17000), row('1380', 1200), row('1351', 26000), row('1389', -9000),
      row('2126', -2500), row('2136', -2500), row('2160', -3000)], [row('8811', 5000)])
    data.fiscal_period.period_end = '2026-12-31'
    const { br, totals } = data.formal_report!
    expect(br.AvsattningarPensionerLiknandeForpliktelserEnligtLag.current).toBe(1000)
    expect(br.OvrigaAvsattningar.current).toBe(16000)
    expect(br.OvrigaAvsattningarPensionerLiknandeForpliktelser.current).toBe(12000)
    expect(br.AndraLangfristigaFordringar.current).toBe(9200)
    expect(br.AndraLangfristigaVardepappersinnehav.current).toBe(26000)
    expect(totals.tillgangar.current).toBe(35200)
    expect(br.Periodiseringsfonder.current).toBe(5000)
    expect(br.OvrigaObeskattadeReserver.current).toBe(3000)
    expect(ledgerReviewProblems(data)).toEqual([])
    data.review_basis = annualReviewBasis([capital, row('2136', -2500)], [], false)
    expect(ledgerReviewProblems(data).map(p => p.code)).toEqual(['ANNUAL_FUND_CHANGE'])
    for (const account of ['2110', '2125', '2135']) {
      data.review_basis = annualReviewBasis([capital, row(account, -2500)], [row('8811', 2500)], false)
      expect(ledgerReviewProblems(data).map(p => p.code)).toEqual(['ANNUAL_FUND_CHANGE'])
    }
    data.review_basis = annualReviewBasis([capital, row('2130', 0, -2500)], [row('8819', -2500)], false)
    expect(ledgerReviewProblems(data)).toEqual([])
  })

  it('Å6 uses account purpose and keeps current and prior choices independent', () => {
    const preClosing = [row('4010', 82000, 0, 'Inköp'), row('4610', 19000, 0, 'Underentreprenad')]
    const data = report([capital], preClosing)
    expect(ledgerReviewProblems(data).map(i => i.code)).toEqual(['ANNUAL_PURCHASE_USE'])
    data.annual_review!.purchase_use = { '4010': 'resale' }
    expect(ledgerReviewProblems(data)).toEqual([])
    const { rr, totals } = mapTrialBalancesToK2({ full: [], preClosing }, {
      full: [], preClosing, purchaseUse: { '4010': 'production', '4610': 'external' },
    })
    expect(rr.HandelsvarorKostnader).toEqual({ current: 82000, previous: 0 })
    expect(rr.RavarorFornodenheterKostnader).toEqual({ current: 19000, previous: 82000 })
    expect(rr.OvrigaExternaKostnader).toEqual({ current: 0, previous: 19000 })
    expect(totals.rorelsekostnader).toEqual({ current: 101000, previous: 101000 })
  })

  it('Å8 separates long-term interest, share income and write-downs including reversals', () => {
    const { rr, totals } = report([capital], [row('8251', -2000), row('8261', -200), row('8311', -100),
      row('8272', 9000), row('8370', 15000), row('8282', -300), row('8380', -500),
      row('8113', -5000), row('8111', -3000), row('8012', -2000), row('8072', 100), row('8171', 200)]).formal_report!
    expect(rr.ResultatOvrigaFinansiellaAnlaggningstillgangar.current).toBe(2200)
    expect(rr.OvrigaRanteintakterLiknandeResultatposter.current).toBe(100)
    expect(rr.ResultatOvrigaforetagAgarintresse.current).toBe(5000)
    expect(rr.ResultatAndelarIntresseforetagGemensamtStyrda.current).toBe(3000)
    expect(rr.ResultatAndelarKoncernforetag.current).toBe(2000)
    expect(rr.NedskrivningarFinansiellaAnlaggningstillgangarKortfristigaPlaceringar.current).toBe(23500)
    expect(totals.finansiellaPoster.current).toBe(-11200)
  })
})

it('Å3 uses a saved final framework only for a final snapshot', () => {
  const data = validData()
  data.prior_period = { id: 'previous', name: '2024', source_type: 'final_report_snapshot', source_framework: 'k3' }
  const answers = data.framework_assessment!
  answers.history = 'second'
  answers.priorK2 = false
  data.noter = [{ number: 1, title: 'Redovisningsprinciper', body: k2TransitionText(answers, data.framework_version)! }]
  expect(k2TransitionProblem(data)).toBeUndefined()
  answers.priorK2 = true
  expect(k2TransitionProblem(data)?.code).toBe('K2_TRANSITION')
  data.prior_period.source_framework = 'k2'
  data.noter[0].body = 'K2'
  expect(k2TransitionProblem(data)).toBeUndefined()
  data.prior_period.source_framework = null
  expect(k2TransitionProblem(data)?.code).toBe('K2_TRANSITION')
  data.prior_period.source_type = 'manually_verified'
  expect(k2TransitionProblem(data)).toBeUndefined()
})

it('Å7 reconciles a completely impaired asset even at zero and requires the register for a remaining value', () => {
  const costs = [row('7732', 22000), row('7740', 14000), row('7790', -1000)]
  const run = (cost: number, notes: NoteEntry[]) => {
    const full = [row('1220', cost), row('1228', -22000)]
    const model = buildK2FormalReportModel({ full, preClosing: costs }, null)
    const movements = assetImpairments(full, costs)
    includeAssetImpairments(notes, movements)
    return { movements, model, issues: assetProblems(model, notes) }
  }
  const notes: NoteEntry[] = []
  const { model, issues, movements } = run(22000, notes)
  expect(issues).toEqual([])
  expect(movements.mismatch).toBe(false)
  expect(model.rr.AvskrivningarNedskrivningarMateriellaImmateriellaAnlaggningstillgangar.current).toBe(22000)
  expect(model.rr.NedskrivningarOmsattningstillgangarUtoverNormalaNedskrivningar.current).toBe(13000)
  expect(notes[0].body.replace(/\s+/gu, ' ')).toMatch(/Inventarier.*Årets nedskrivningar: -22 000 kr.*Utgående redovisat värde: 0 kr/)
  const residual = run(30000, [])
  expect(residual.movements.mismatch).toBe(true)
  expect(residual.issues.map(i => i.message).join(' ')).toContain('Differens -8 000 kr')
  const draft = validK3Data()
  draft.warnings = residual.issues.map(i => i.message)
  expect(runAnnualReportPreflight(draft, state).issues.map(i => i.code)).not.toContain('FORBIDDEN_CONTROL_CHARACTER')
  expect(assetImpairments([row('1218', -22000)], costs).mismatch).toBe(true)
  const registered = buildAnlaggningstillgangarNote({
    noteNumber: 1, periodStart: '2026-01-01', periodEnd: '2026-12-31',
    assets: [{ category: 'equipment', acquisition_date: '2026-12-01', acquisition_cost: 30000,
      bas_asset_account: '1220', salvage_value: 0, useful_life_months: 60, disposed_at: null,
      postedDepreciation: { opening: 0, current: 0 } }],
  })!
  expect(run(30000, [registered]).issues).toEqual([])
  expect(registered.asset_rollforward![0].ubRedovisat).toBe(8000)
})

it.each([10, 100])('Å12 excludes appointments at %i%% in both years but counts separate employment', degree => {
  const board = { employment_type: 'board_member', employment_start: '2025-01-01', employment_end: null, employment_degree: degree }
  const employee = { ...board, employment_type: 'employee', employment_start: '2026-01-01', employment_degree: 100 }
  for (const year of [2025, 2026]) {
    const staff = staffingNote([board], year + '-01-01', year + '-12-31')
    expect(staff).toMatchObject({ average: 0, employed: false })
    expect(staff.body).toContain('inte haft några anställda')
    expect(staffingNote([employee, board], year + '-01-01', year + '-12-31').average).toBe(year === 2025 ? 0 : 1)
  }
})

it('rejects invalid review amounts and account overrides outside purchase costs', () => {
  for (const input of [{ registered_capital_sek: -1 }, { registered_capital_sek: 25000.001 },
    { purchase_use: { '8940': 'production' } }, { k2_control_balance: true }, { arbitrary: 'text' }]) {
    expect(AnnualReviewSchema.safeParse(input).success).toBe(false)
  }
})
