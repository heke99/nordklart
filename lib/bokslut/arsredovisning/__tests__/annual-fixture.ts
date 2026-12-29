import { buildK2FormalReportModel } from '../../formal-report/k2-model'
import type { ArsredovisningData } from '../types'

export function validData(): ArsredovisningData {
  return {
    company: { name: 'Trafexa Nordic AB', org_number: '556855-4884', city: 'Linköping' },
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
      registeredAuditorAtYearEnd:false,articlesRequireAudit:false,
    },
    formal_report: buildK2FormalReportModel({
      preClosing: [
        { account_number: '3001', account_name: 'Försäljning', closing_credit: 21300, closing_debit: 0 },
        { account_number: '6110', account_name: 'Material', closing_credit: 0, closing_debit: 1456 },
      ],
      full: [
        { account_number: '1930', account_name: 'Bank', closing_credit: 0, closing_debit: 25150 },
        { account_number: '2099', account_name: 'Resultat', closing_credit: 19844, closing_debit: 0 },
        { account_number: '2091', account_name: 'Balanserad vinst', closing_credit: 9450, closing_debit: 0 },
        { account_number: '2611', account_name: 'Moms', closing_credit: 0, closing_debit: 4144 },
      ],
    }, null),
    forvaltningsberattelse: {
      description: 'Bolaget utvecklar och säljer energitjänster.',
      important_events: 'Inga väsentliga händelser.',
      events_after_balance_sheet: 'Bolaget ändrade företagsnamn under 2026.',
      kontrollbalans_required: false,
      flerarsoversikt: [
        { year: '2025', net_revenue: 21300, result_after_financial: 19844, soliditet_pct: 116.5 },
      ],
      egen_kapital_changes: [
        { label: 'Ingående balans', amount: 11604.69, row_kind: 'opening' },
        { label: 'Utgående balans', amount: 29294.19, row_kind: 'closing' },
      ],
      resultatdisposition: '4 094,19 kr balanseras i ny räkning.',
      report_date: '2026-04-29',
      agm_date: '2026-05-20',
      agm_accounts_adopted: true,
      agm_result_disposition_decision: 'Resultatet disponeras enligt styrelsens förslag.',
      certificate_signer_name: 'Anna Andersson',
      certificate_signer_role: 'Styrelseledamot',
      certificate_signed_at: '2026-05-20',
    },
    resultatrakning: [],
    balansrakning: {
      assets: [],
      total_assets: 25149.5,
      equity_liabilities: [],
      total_equity_liabilities: 25149.5,
    },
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
