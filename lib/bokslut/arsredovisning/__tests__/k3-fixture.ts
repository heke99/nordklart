import { buildK2FormalReportModel, formalBalanceSheetLines, formalIncomeStatementLines } from '../../formal-report/k2-model'
import { formatProfitDispositionText } from '../disposition'
import { k3EquityRows, k3FormalReport, k3ReviewedNotes, k3TaxFromLedger } from '../k3-report'
import { eventNote } from '../disclosure-checks'
import { prepareGeneratedNotes } from '../note-references'
import { validData } from './annual-fixture'
import type { ArsredovisningData } from '../types'

export function validK3Data(): ArsredovisningData {
  const data = validData()
  data.accounting_framework = 'k3'
  const review = data.k3_review = {
    first_application: true, opening_balance_reviewed: true, components_reviewed: true, deferred_tax_reviewed: true,
    adjustments_booked: true, disclosures_reviewed: true, supported_scope_confirmed: true, control_balance: 'not_required' as const,
    accounting_policies: 'Intäkter från tjänster redovisas i takt med utfört arbete.',
    transition_reliefs: 'Inga lättnadsregler har tillämpats.', transition_changes: 'Nystartat bolag utan tidigare principer.',
    ownership_and_changes: 'Anna Andersson äger samtliga aktier. Ägarförhållandena är oförändrade.',
  }
  data.k3_issues = []
  const tax = data.k3_tax = k3TaxFromLedger([], [])
  const row = (account_number: string, balance: number) => ({
    account_number, account_name: account_number, closing_debit: Math.max(0, balance), closing_credit: Math.max(0, -balance),
  })
  const model = data.formal_report = k3FormalReport(buildK2FormalReportModel({
    full: [row('1930', 32940), row('2081', -25000), row('2099', -7940)],
    preClosing: [row('3041', -10000), row('8910', 2060)],
  }, null))
  data.resultatrakning = formalIncomeStatementLines(model)
  data.balansrakning = formalBalanceSheetLines(model)
  const fb = data.forvaltningsberattelse
  fb.flerarsoversikt = [{ year: '2025', net_revenue: 10000, result_after_financial: 10000, soliditet_pct: 100 }]
  fb.egen_kapital_changes = k3EquityRows([
    { row_kind: 'result', label: 'Årets resultat', aktiekapital: 0, bundna_fonder: 0, overkursfond: 0,
      balanserat_resultat: 0, arets_resultat: 7940, amount: 7940 },
    { row_kind: 'closing', label: 'Utgående balans', aktiekapital: 25000, bundna_fonder: 0, overkursfond: 0,
      balanserat_resultat: 0, arets_resultat: 7940, amount: 32940 },
  ], true)
  data.equity_changes_statement = { rows: fb.egen_kapital_changes, closing_total: 32940 }
  data.approved_disposition = { current_year_result: 7940, free_equity: 7940, proposed_dividend: 0, carried_forward: 7940 }
  fb.resultatdisposition = data.generated_disposition_text = formatProfitDispositionText({
    currentYearResult: 7940, availableFunds: 7940, dividend: 0, carriedForward: 7940,
    amountPerShare: null, boardStatement: null,
  }, model)
  Object.assign(data.disclosures, { contingent_liabilities: 'Inga.', securities_pledged: 'Inga.', long_term_debt_over_five_years: 0 })
  data.noter = prepareGeneratedNotes([
    ...k3ReviewedNotes(review, tax, data.fiscal_period.period_start, false, false),
    { number: 2, title: 'Medelantal anställda', staff_average: 0, body: 'Medelantalet anställda är 0.' },
    { number: 3, title: 'Aktiekapital', body: 'Bokfört aktiekapital på balansdagen uppgår till 25 000 kr.' },
    { number: 4, title: 'Långfristiga skulder', body: 'Inga.' },
    { number: 5, title: 'Ställda säkerheter', body: 'Inga.' },
    { number: 6, title: 'Eventualförpliktelser', body: 'Inga.' },
    { number: 7, ...eventNote(fb.events_after_balance_sheet) },
  ])
  return data
}
