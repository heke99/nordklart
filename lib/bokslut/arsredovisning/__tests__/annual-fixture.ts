import { buildK2FormalReportModel, formalIncomeStatementLines, formalBalanceSheetLines } from '../../formal-report/k2-model'
import type { ArsredovisningData } from '../types'

export function validData({ unreclassifiedVat = false, tax = 0 } = {}): ArsredovisningData {
  const vat = unreclassifiedVat ? 4144 : 0
  const model = buildK2FormalReportModel({
    preClosing: [
      { account_number: '8910', account_name: 'Årets skatt', closing_credit: 0, closing_debit: tax },
      { account_number: '3001', account_name: 'Försäljning', closing_credit: 21300, closing_debit: 0 },
      { account_number: '6110', account_name: 'Material', closing_credit: 0, closing_debit: 1456 },
    ],
    full: [
      { account_number: '2611', account_name: 'Moms', closing_credit: 0, closing_debit: vat },
      { account_number: '1930', account_name: 'Bank', closing_credit: 0, closing_debit: 25150 },
      { account_number: '2099', account_name: 'Resultat', closing_credit: 19844 - tax, closing_debit: 0 },
      { account_number: '2091', account_name: 'Balanserad vinst', closing_credit: 5306 + tax + vat, closing_debit: 0 },
    ],
  }, null)
  return {
    company: { in_liquidation: false, name: 'Trafexa Nordic AB', org_number: '556855-4884', city: 'Linköping' },
    fiscal_period: {
      id: 'period',
      name: '2025',
      period_start: '2025-01-01',
      period_end: '2025-12-31',
    },
    accounting_framework: 'k2',
    framework_version: 'previous',
    framework_assessment: {
      periodStart:'2025-01-01',periodEnd:'2025-12-31',entity:'private_ab',history:'first',
      regulatedMarket:false,specialRegulated:false,groupRole:'standalone',
      registeredAuditorAtYearEnd:false,voluntaryAuditorForYear:false,articlesRequireAudit:false,
    },
    formal_report: model,
    forvaltningsberattelse: {
      description: 'Bolaget utvecklar och säljer energitjänster.',
      important_events: 'Inga väsentliga händelser.',
      events_after_balance_sheet: 'Bolaget ändrade företagsnamn under 2026.',
      kontrollbalans_required: false,
      flerarsoversikt: [
        { year: '2025', net_revenue: 21300, result_after_financial: 19844, soliditet_pct: unreclassifiedVat ? 116.5 : 100 },
      ],
      egen_kapital_changes: [
        { label: 'Ingående balans', amount: 5306 + tax + vat, row_kind: 'opening' },
        { label: 'Årets resultat', amount: 19844 - tax, row_kind: 'result' },
        { label: 'Utgående balans', amount: 25150 + vat, row_kind: 'closing' },
      ],
      resultatdisposition: 'Hela det fria egna kapitalet balanseras i ny räkning.',
      report_date: '2026-04-29',
      agm_date: '2026-05-20',
      agm_accounts_adopted: true,
      agm_result_disposition_decision: 'Resultatet disponeras enligt styrelsens förslag.',
      certificate_signer_name: 'Anna Andersson',
      certificate_signer_role: 'Styrelseledamot',
      certificate_signed_at: '2026-05-20',
    },
    resultatrakning: formalIncomeStatementLines(model),
    balansrakning: formalBalanceSheetLines(model),
    noter: [],
    signatures: [
      {
        role: 'Styrelseledamot',
        name: 'Anna Andersson',
        signed_at: '2026-04-30T10:00:00Z',
        status: 'signed',
      },
    ],
    prior_period: null,
    unconfirmed_defaults: [],
    warnings: [],
    disclosures: {
      long_term_debt_over_five_years: null,
      securities_pledged: null,
      contingent_liabilities: null,
      parent_company_name: null,
      parent_company_org_number: null,
      parent_company_city: null,
    },
  }
}
