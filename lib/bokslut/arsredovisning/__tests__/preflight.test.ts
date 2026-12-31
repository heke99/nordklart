import { applyVerifiedComparativeSnapshot, formalIncomeStatementLines, formalBalanceSheetLines } from '../../formal-report/k2-model'
import { validData } from './annual-fixture'
import { describe, expect, it } from 'vitest'
import { runAnnualReportPreflight } from '../preflight'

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
    const data = validData()
    const prior = validData({ unreclassifiedVat: true })
    const model = applyVerifiedComparativeSnapshot(data.formal_report!, prior.formal_report!)
    data.framework_assessment!.history = 'second'
    data.framework_assessment!.priorK2 = true
    data.prior_period = { id: 'previous', name: '2024', source_type: 'manually_verified' }
    data.formal_report = model
    data.resultatrakning = formalIncomeStatementLines(model)
    data.balansrakning = formalBalanceSheetLines(model)
    data.forvaltningsberattelse.flerarsoversikt.unshift({
      ...prior.forvaltningsberattelse.flerarsoversikt[0], year: '2024',
    })
    const report = runAnnualReportPreflight(data, {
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
    registeredAuditorAtYearEnd:false,voluntaryAuditorForYear:false,articlesRequireAudit:false,
  }
  data.framework_version = 'previous'
  expect(check()).not.toContain('FRAMEWORK_ASSESSMENT_REQUIRED')
  data.framework_version = 'new'
  expect(check()).toContain('FRAMEWORK_ASSESSMENT_REQUIRED')
  data.framework_version = 'previous'
  data.framework_assessment.periodStart = '2025-02-01'
  expect(check()).toContain('FRAMEWORK_ASSESSMENT_REQUIRED')
})

it('Å3/Å4 blocks a first year with an earlier year in the overview even without a linked period', () => {
  const data = validData()
  data.forvaltningsberattelse.flerarsoversikt.unshift({
    ...data.forvaltningsberattelse.flerarsoversikt[0], year: '2024',
  })
  expect(runAnnualReportPreflight(data, lockedState).issues.map(i => i.code)).toContain('K2_COMPARATIVE_HISTORY')
})

describe('Å4 liquidation disclosure before finalization', () => {
  it.each([
    [undefined, 'LIQUIDATION_STATUS_REQUIRED'],
    [null, 'LIQUIDATION_STATUS_REQUIRED'],
    [true, 'LIQUIDATION_MANUAL_REVIEW'],
  ] as const)('blocks status %s without guessing from the company name', (status, code) => {
    const data = validData()
    if (status === undefined) delete data.company.in_liquidation
    else data.company.in_liquidation = status
    const report = runAnnualReportPreflight(data, lockedState)
    expect(report.preflight_status).toBe('failed')
    expect(report.issues).toContainEqual(expect.objectContaining({
      code, severity: 'blocking', scope: 'annual_report',
      actions: [expect.objectContaining({ id: 'edit_narrative' })],
    }))
  })

  it('accepts a confirmed negative response', () => {
    const data = validData()
    data.company.in_liquidation = false
    expect(runAnnualReportPreflight(data, lockedState).preflight_status).toBe('passed')
  })
})
