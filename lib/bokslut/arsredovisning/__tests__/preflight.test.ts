import { buildK2FormalReportModel } from '../../formal-report/k2-model'
import { describe, expect, it } from 'vitest'
import { runAnnualReportPreflight } from '../preflight'
import type { ArsredovisningData } from '../types'

function validData(): ArsredovisningData {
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

const lockedState = {
  ledger_locked: true,
  period_closed: true,
  closing_entry_id: 'entry',
  pdf_ixbrl_match: true,
  final_pdf_requested: true,
  pdf_text_contains_draft: false,
}

describe('annual-report preflight', () => {
  it('warns when a BankID signer is not a registered board member or VD', () => {
    const data = validData()
    data.signatures[0] = { ...data.signatures[0], evidence: 'bankid', registry_verified: false }
    const report = runAnnualReportPreflight(data, lockedState)
    const issue = report.issues.find((i) => i.code === 'SIGNER_NOT_IN_REGISTRY')
    expect(issue?.severity).toBe('warning')
    expect(report.preflight_status).toBe('passed')
  })

  it('does not warn for a registry-verified BankID signer', () => {
    const data = validData()
    data.signatures[0] = { ...data.signatures[0], evidence: 'bankid', registry_verified: true }
    const report = runAnnualReportPreflight(data, lockedState)
    expect(report.issues.map((i) => i.code)).not.toContain('SIGNER_NOT_IN_REGISTRY')
  })

  it('allows document data on a locked ledger and reports only the >100% solidity warning', () => {
    const report = runAnnualReportPreflight(validData(), {
      ledger_locked: true,
      period_closed: true,
      closing_entry_id: 'entry',
      pdf_ixbrl_match: true,
      final_pdf_requested: true,
      pdf_text_contains_draft: false,
    })
    expect(report.preflight_status).toBe('passed')
    expect(report.issues.map((entry) => entry.code)).toContain('SOLIDITY_OVER_100')
  })


  it('blocks missing document-only legal identity fields without requiring a ledger reopen', () => {
    const data = validData()
    data.company.name = 'Bolaget'
    data.company.city = null
    const report = runAnnualReportPreflight(data, {
      ledger_locked: true,
      period_closed: true,
      closing_entry_id: 'entry',
    })
    expect(report.issues.map((entry) => entry.code)).toEqual(
      expect.arrayContaining(['LEGAL_NAME_MISSING', 'REGISTERED_OFFICE_MISSING']),
    )
    expect(
      report.issues
        .filter((entry) => ['LEGAL_NAME_MISSING', 'REGISTERED_OFFICE_MISSING'].includes(entry.code))
        .every((entry) => entry.requires_reopen === false),
    ).toBe(true)
  })

  it('blocks finalization when AGM decision and signatures are missing', () => {
    const data = validData()
    data.forvaltningsberattelse.agm_result_disposition_decision = null
    data.signatures = []
    const report = runAnnualReportPreflight(data, {
      ledger_locked: true,
      period_closed: true,
      closing_entry_id: 'entry',
    })
    expect(report.preflight_status).toBe('failed')
    expect(report.issues.map((entry) => entry.code)).toEqual(
      expect.arrayContaining(['AGM_RESULT_DECISION_MISSING', 'SIGNATURES_INCOMPLETE']),
    )
  })
})

it.each([[130, false], [70, false], [130.01, true], [69.99, true], [150, true]] as const)(
  'checks the K2 turnover comment for an earlier year at %s',
  (amount, required) => {
    const data = validData()
    const fb = data.forvaltningsberattelse
    fb.flerarsoversikt = [100, amount, amount, amount].map((net_revenue, i) => ({
      year: String(2022 + i), net_revenue, result_after_financial: 10, soliditet_pct: 50,
    }))
    const missing = () => runAnnualReportPreflight(data, {
      ledger_locked: true, period_closed: true, closing_entry_id: 'entry',
    }).issues.some(issue => issue.code === 'TURNOVER_COMMENT_REQUIRED')
    expect(missing()).toBe(required)
    fb.turnover_comment = 'Den största kunden bytte leverantör under 2023.'
    expect(missing()).toBe(false)
  },
)

it('requires the private AB assessment to cover the same fiscal period and rule edition', () => {
  const data = validData()
  const check = () => runAnnualReportPreflight(data, {
    ledger_locked: true, period_closed: true, closing_entry_id: 'entry',
  }).issues.map(issue=>issue.code)
  delete data.framework_assessment
  expect(check()).toContain('FRAMEWORK_ASSESSMENT_REQUIRED')
  data.framework_assessment = null
  expect(check()).toContain('FRAMEWORK_ASSESSMENT_REQUIRED')
  data.framework_assessment = {
    periodStart:'2025-01-01',periodEnd:'2025-12-31',entity:'private_ab',history:'first',
    regulatedMarket:false,specialRegulated:false,groupRole:'standalone',
    registeredAuditorAtYearEnd:false,articlesRequireAudit:false,
  }
  data.framework_version = 'previous'
  expect(check()).not.toContain('FRAMEWORK_ASSESSMENT_REQUIRED')
  data.framework_version = 'new'
  expect(check()).toContain('FRAMEWORK_ASSESSMENT_REQUIRED')
  data.framework_version = 'previous'
  data.framework_assessment.periodStart = '2025-02-01'
  expect(check()).toContain('FRAMEWORK_ASSESSMENT_REQUIRED')
})
