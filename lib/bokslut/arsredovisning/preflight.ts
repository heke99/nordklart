import { roundOre } from '@/lib/money'
import { k3ReviewIssues } from './k3-review'
import { k3ReportIssues } from './k3-report'
import { certificateRole, invalidCertificateRole, invalidSignerRoles, signerRoles } from './signing-roles'
import { isCalendarDate, signatureDay } from './annual-deadlines'
import { stockholmToday } from '@/lib/dates/stockholm'
import { assessFramework } from './framework-assessment'
import { k3ComparativeProblem } from './comparatives'
import { annualIntegrityProblems } from './k2-integrity'
import type { ArsredovisningData } from './types'
import { containsForbiddenAnnualReportCharacters, roundAnnualReportAmount } from './format'

export type AnnualReportIssueScope = 'ledger' | 'annual_report' | 'presentation' | 'archive'
export type AnnualReportIssueSeverity = 'blocking' | 'warning'

export interface AnnualReportIssueAction {
  id: string
  label: string
}

export interface AnnualReportPreflightIssue {
  code: string
  severity: AnnualReportIssueSeverity
  scope: AnnualReportIssueScope
  message: string
  compared_values?: Record<string, string | number | boolean | null>
  requires_reopen: boolean
  actions: AnnualReportIssueAction[]
}

export interface AnnualReportPreflightReport {
  preflight_status: 'passed' | 'failed'
  blocking_issue_count: number
  warning_count: number
  issues: AnnualReportPreflightIssue[]
}

export interface AnnualReportPreflightState {
  ledger_locked: boolean
  period_closed: boolean
  closing_entry_id: string | null
  annual_report_locked?: boolean
  pdf_ixbrl_match?: boolean | null
  pdf_text_contains_draft?: boolean | null
  final_pdf_requested?: boolean
}

function issue(
  code: string,
  severity: AnnualReportIssueSeverity,
  scope: AnnualReportIssueScope,
  message: string,
  actions: AnnualReportIssueAction[],
  options: {
    requiresReopen?: boolean
    comparedValues?: AnnualReportPreflightIssue['compared_values']
  } = {},
): AnnualReportPreflightIssue {
  return {
    code,
    severity,
    scope,
    message,
    compared_values: options.comparedValues,
    requires_reopen: options.requiresReopen ?? false,
    actions,
  }
}

export function runAnnualReportPreflight(
  data: ArsredovisningData,
  state: AnnualReportPreflightState,
): AnnualReportPreflightReport {
  const issues: AnnualReportPreflightIssue[] = []
  const add = (value: AnnualReportPreflightIssue) => issues.push(value)

  for (const problem of annualIntegrityProblems(data)) {
    if (problem.code === 'EQUITY_ROLLFORWARD_UNEXPLAINED') {
      add(issue(problem.code, 'blocking', 'annual_report', problem.message,
        [{ id: 'review_equity', label: 'Granska eget kapital' }]))
      continue
    }
    if (problem.code === 'K2_PDF_ROWS') {
      add(issue(problem.code, 'blocking', 'presentation', problem.message,
        [{ id: 'regenerate_report', label: 'Generera om rapporten' }]))
      continue
    }
    if (problem.code === 'K2_OVERVIEW_HISTORY') {
      add(issue(problem.code, 'blocking', 'annual_report', problem.message,
        [{ id: 'confirm_overview_history', label: 'Kontrollera antal år' }]))
      continue
    }
    if (problem.code === 'MULTI_YEAR_DATA_MISSING') {
      add(issue(problem.code, 'blocking', 'annual_report', problem.message,
        [{ id: 'complete_multi_year_overview', label: 'Komplettera flerårsöversikten' }]))
      continue
    }
    if (problem.code === 'ANNUAL_NOTE_REFERENCE') {
      add(issue(problem.code, 'blocking', 'annual_report', problem.message, []))
      continue
    }
    if (problem.code === 'K2_DEFERRED_TAX' || problem.code === 'ANNUAL_FUND_CHANGE') {
      add(issue(problem.code, 'blocking', 'ledger', problem.message, [
        { id: 'show_account_analysis', label: 'Visa kontoanalys' },
        { id: 'edit_narrative', label: 'Granska regelverk och underlag' },
      ]))
      continue
    }
    if (problem.code.startsWith('ANNUAL_') || ['FRAMEWORK_ASSESSMENT_REQUIRED','TURNOVER_COMMENT_REQUIRED','K2_TRANSITION',
      'PARENT_DISCLOSURE','LIQUIDATION_STATUS_REQUIRED','LIQUIDATION_MANUAL_REVIEW'].includes(problem.code)) {
      add(issue(problem.code, 'blocking', 'annual_report', problem.message,
        [{ id: 'edit_narrative', label: 'Komplettera årsredovisningen' }]))
      continue
    }
    const asset = problem.code.startsWith('K2_ASSET')
    add(issue(problem.code, 'blocking', asset ? 'ledger' : 'annual_report', problem.message,
      asset ? [{ id: 'show_balance_analysis', label: 'Stäm av anläggningsregistret' }]
        : [{ id: 'enter_verified_comparatives', label: 'Granska jämförelsetal' }]))
  }

  const legalName = data.company.name.trim()
  const registeredOffice = data.company.city?.trim() ?? ''
  if (!legalName || legalName === 'Bolaget') {
    add(
      issue(
        'LEGAL_NAME_MISSING',
        'blocking',
        'annual_report',
        'Juridiskt företagsnamn saknas i årsredovisningen.',
        [{ id: 'edit_narrative', label: 'Ange juridiskt företagsnamn' }],
      ),
    )
  }
  if (!/^\d{6}-\d{4}$/.test(data.company.org_number.trim())) {
    add(
      issue(
        'ORGANISATION_NUMBER_INVALID',
        'blocking',
        'annual_report',
        'Organisationsnumret saknas eller har ogiltigt format.',
        [{ id: 'edit_narrative', label: 'Kontrollera företagsuppgifterna' }],
        { comparedValues: { organisation_number: data.company.org_number } },
      ),
    )
  }
  if (!registeredOffice) {
    add(
      issue(
        'REGISTERED_OFFICE_MISSING',
        'blocking',
        'annual_report',
        'Bolagets säte saknas i årsredovisningen.',
        [{ id: 'edit_narrative', label: 'Ange säte' }],
      ),
    )
  }

  if (!state.period_closed || !state.ledger_locked || !state.closing_entry_id) {
    add(
      issue(
        'LEDGER_NOT_LOCKED',
        'blocking',
        'ledger',
        'Räkenskapsåret är inte fullständigt stängt med en spårbar bokslutsverifikation.',
        [{ id: 'open_year_end', label: 'Öppna bokslutskontrollen' }],
        {
          comparedValues: {
            period_closed: state.period_closed,
            ledger_locked: state.ledger_locked,
            closing_entry_id: state.closing_entry_id,
          },
        },
      ),
    )
  }

  const balanceDifference =
    roundOre(data.balansrakning.total_assets - data.balansrakning.total_equity_liabilities)
  if (balanceDifference !== 0) {
    add(
      issue(
        'BALANCE_SHEET_NOT_BALANCED',
        'blocking',
        'ledger',
        'Balansräkningen balanserar inte i exakta belopp.',
        [
          { id: 'show_balance_analysis', label: 'Visa balansanalys' },
          { id: 'request_reopen', label: 'Återöppna året för rättelse' },
        ],
        {
          requiresReopen: true,
          comparedValues: {
            total_assets: data.balansrakning.total_assets,
            total_equity_liabilities: data.balansrakning.total_equity_liabilities,
            difference: balanceDifference,
          },
        },
      ),
    )
  }

  const roundedAssets = roundAnnualReportAmount(data.balansrakning.total_assets)
  const roundedEquityLiabilities = roundAnnualReportAmount(data.balansrakning.total_equity_liabilities)
  if (roundedAssets !== roundedEquityLiabilities) {
    add(
      issue(
        'PRESENTED_BALANCE_NOT_BALANCED',
        'blocking',
        'presentation',
        'Balansräkningen balanserar inte efter presentation i hela kronor.',
        [{ id: 'show_rounding_analysis', label: 'Visa avrundningsanalys' }],
        {
          comparedValues: {
            rounded_assets: roundedAssets,
            rounded_equity_liabilities: roundedEquityLiabilities,
          },
        },
      ),
    )
  }

  const assetGrandTotals = data.balansrakning.assets.filter(
    (line) => line.label === 'Summa tillgångar',
  ).length
  const eqGrandTotals = data.balansrakning.equity_liabilities.filter(
    (line) => line.label === 'Summa eget kapital och skulder',
  ).length
  if (assetGrandTotals > 0 || eqGrandTotals > 0) {
    add(
      issue(
        'DUPLICATE_BALANCE_TOTAL_ROWS',
        'blocking',
        'presentation',
        'Balansens grand total finns både i radmodellen och i slutsumman.',
        [{ id: 'regenerate_report', label: 'Generera om rapporten' }],
        { comparedValues: { asset_rows: assetGrandTotals, equity_liability_rows: eqGrandTotals } },
      ),
    )
  }

  if (data.accounting_framework === 'k2' && data.prior_period && !data.prior_period.source_type) {
    add(
      issue(
        'COMPARATIVES_NOT_VERIFIED',
        'blocking',
        'annual_report',
        `Jämförelsetal ${data.prior_period.name} saknar verifierad källa.`,
        [
          { id: 'import_prior_annual_report', label: 'Importera fastställd årsredovisning' },
          { id: 'enter_verified_comparatives', label: 'Registrera verifierade jämförelsetal' },
        ],
      ),
    )
  }

  // The annual report may be prepared separately. The auditor supplies
  // both the auditor's reference on the report and the signed audit report.
  if (data.framework_assessment && assessFramework(data.framework_assessment).auditRequired) {
    add(issue('AUDIT_REPORT_EXTERNAL', 'warning', 'annual_report',
      'Revisorns hänvisning och revisionsberättelse ingår inte i Nordklarts handlingar. ' +
      'Samordna färdigställande och inlämning med revisorn utanför Nordklart (ABL 9 kap. 5 och 28 §§).', []))
  }

  if (data.accounting_framework === 'k3') {
    const problems = new Set([
      ...k3ReviewIssues(data),
      ...k3ReportIssues(data),
      ...(data.k3_issues ?? ['Stäm av K3-rapporten mot bokslutet innan du färdigställer.']),
    ])
    for (const message of problems) {
      add(issue('K3_REVIEW_REQUIRED', 'blocking', 'annual_report', message,
        [{ id: 'open_k3_review', label: 'Granska K3' }]))
    }
  }

  const comparisonProblem = k3ComparativeProblem(data)
  if (comparisonProblem) {
    add(issue(comparisonProblem.code, 'blocking', 'annual_report', comparisonProblem.message,
      [{ id: 'download_k3_draft', label: 'Ladda ned K3-utkast' }]))
  }

  if (data.unconfirmed_defaults.length > 0) {
    add(
      issue(
        'NARRATIVE_NOT_CONFIRMED',
        'blocking',
        'annual_report',
        `Dokumenttexter är inte verifierade: ${data.unconfirmed_defaults.join(', ')}.`,
        [{ id: 'edit_narrative', label: 'Granska dokumenttexter' }],
      ),
    )
  }

  const signaturesMissing = data.signatures.filter(
    (signature) => signature.status !== 'signed' || !signature.signed_at,
  )
  if (data.signatures.length === 0 || signaturesMissing.length > 0) {
    add(
      issue(
        'SIGNATURES_INCOMPLETE',
        'blocking',
        'annual_report',
        'Samtliga obligatoriska undertecknare och verkliga underskriftsdatum måste finnas.',
        [{ id: 'manage_signatures', label: 'Hantera undertecknare' }],
        { comparedValues: { total: data.signatures.length, incomplete: signaturesMissing.length } },
      ),
    )
  }
  if (data.signatures.length && !signerRoles(data.signatures).valid) {
    add(issue('SIGNER_ROLES_INVALID', 'blocking', 'annual_report', invalidSignerRoles,
      [{ id: 'manage_signatures', label: 'Kontrollera roller' }]))
  }
  const today = stockholmToday()
  for (const signature of data.signatures) {
    if (signature.status === 'signed' && signature.evidence === 'bankid' && signature.registry_verified === false) {
      add(
        issue(
          'SIGNER_NOT_IN_REGISTRY',
          'warning',
          'annual_report',
          `${signature.name} kunde inte bekräftas som styrelseledamot eller VD i Bolagsverkets register. Årsredovisningen ska skrivas under av samtliga styrelseledamöter och VD (ÅRL 2 kap. 7 §).`,
          [{ id: 'manage_signatures', label: 'Kontrollera undertecknare' }],
          { comparedValues: { signer: signature.name, role: signature.role } },
        ),
      )
    }
    const signedDate = signatureDay(signature.signed_at)
    if (signature.signed_at && (!signedDate || signedDate > today)) {
      add(issue('SIGNATURE_DATE_INVALID', 'blocking', 'annual_report',
        `${signature.name} har ett ogiltigt eller framtida underskriftsdatum.`,
        [{ id: 'manage_signatures', label: 'Kontrollera underskriftsdatum' }]))
    }
    if (signedDate && signedDate <= data.fiscal_period.period_end) {
      add(
        issue(
          'SIGNATURE_DATE_NOT_AFTER_BALANCE_DATE',
          'blocking',
          'annual_report',
          `${signature.name} har ett underskriftsdatum som inte ligger efter balansdagen.`,
          [{ id: 'manage_signatures', label: 'Rätta underskriftsdatum' }],
          {
            comparedValues: {
              signer: signature.name,
              signed_date: signedDate,
              balance_date: data.fiscal_period.period_end,
            },
          },
        ),
      )
    }
  }

  const fb = data.forvaltningsberattelse
  const date = fb.report_date
  const cert = fb.certificate_signed_at
  const signatures = data.signatures.flatMap(s => signatureDay(s.signed_at) ?? [])
  if ((!date && data.fiscal_period.period_start >= '2024-07-01') ||
      (date && (!isCalendarDate(date) || date <= data.fiscal_period.period_end || date > today || signatures.some(d => date > d)))) {
    add(issue('REPORT_DATE_INVALID', 'blocking', 'annual_report',
      'Ange dagen då årsredovisningen bestämdes, efter balansdagen och senast vid första underskrift.',
      [{ id: 'complete_agm', label: 'Kontrollera årsredovisningens datum' }]))
  }
  if (fb.agm_date && (!isCalendarDate(fb.agm_date) || fb.agm_date <= data.fiscal_period.period_end || fb.agm_date > today || (date && date > fb.agm_date) ||
      signatures.some(d => d > fb.agm_date!) || (cert && (!isCalendarDate(cert) || cert < fb.agm_date || cert > today)))) {
    add(issue('AGM_DATE_INVALID', 'blocking', 'annual_report',
      'Kontrollera ordningen mellan underskrifter, årsstämma och fastställelseintyg.',
      [{ id: 'complete_agm', label: 'Kontrollera datum' }]))
  }
  if (!fb.agm_date || fb.agm_accounts_adopted !== true) {
    add(
      issue(
        'AGM_ADOPTION_INCOMPLETE',
        'blocking',
        'annual_report',
        'Årsstämmodatum och bekräftelse att resultat- och balansräkningen fastställts saknas.',
        [{ id: 'complete_agm', label: 'Komplettera årsstämman' }],
      ),
    )
  }
  if (!fb.agm_result_disposition_decision?.trim()) {
    add(
      issue(
        'AGM_RESULT_DECISION_MISSING',
        'blocking',
        'annual_report',
        'Årsstämmans beslut om resultatdisposition saknas och får inte ersättas av styrelsens förslag.',
        [{ id: 'complete_agm', label: 'Ange stämmans beslut' }],
      ),
    )
  }
  if (
    !fb.certificate_signer_name?.trim() ||
    !fb.certificate_signer_role?.trim() ||
    !fb.certificate_signed_at
  ) {
    add(
      issue(
        'CERTIFICATE_SIGNATURE_MISSING',
        'blocking',
        'annual_report',
        'Fastställelseintygets undertecknare, roll eller verkliga signeringsdatum saknas.',
        [{ id: 'complete_certificate', label: 'Komplettera fastställelseintyget' }],
      ),
    )
  }

  if (fb.certificate_signer_role?.trim() && !certificateRole(fb.certificate_signer_role)) {
    add(issue('CERTIFICATE_SIGNER_ROLE_INVALID', 'blocking', 'annual_report', invalidCertificateRole,
      [{ id: 'complete_certificate', label: 'Kontrollera intygets undertecknare' }]))
  }

  const latestOverview = data.forvaltningsberattelse.flerarsoversikt.at(-1)
  const formalResultAfterFinancial = data.formal_report?.totals.resultatEfterFinansiellaPoster.current
  if (
    latestOverview &&
    formalResultAfterFinancial != null &&
    roundAnnualReportAmount(latestOverview.result_after_financial) !== roundAnnualReportAmount(formalResultAfterFinancial)
  ) {
    add(
      issue(
        'MULTI_YEAR_RESULT_METRIC_DRIFT',
        'blocking',
        'presentation',
        'Flerårsöversikten använder inte samma resultat efter finansiella poster som resultaträkningen.',
        [{ id: 'regenerate_report', label: 'Generera om rapporten' }],
        {
          comparedValues: {
            overview: latestOverview.result_after_financial,
            income_statement: formalResultAfterFinancial,
          },
        },
      ),
    )
  }

  for (const overviewRow of fb.flerarsoversikt) {
    if (overviewRow.soliditet_pct !== null && overviewRow.soliditet_pct > 100) {
      add(
        issue(
          'SOLIDITY_OVER_100',
          'warning',
          'presentation',
          `Soliditeten för ${overviewRow.year} överstiger 100 %.`,
          [
            { id: 'show_balance_analysis', label: 'Visa balansanalys' },
            { id: 'review_reclassifications', label: 'Granska omklassificeringar' },
          ],
          { comparedValues: { soliditet_pct: overviewRow.soliditet_pct } },
        ),
      )
    }
  }

  const negativeLiabilities = data.balansrakning.equity_liabilities.filter(
    (line) => /skuld|avsättning/i.test(line.label) && line.amount < 0,
  )
  for (const line of negativeLiabilities) {
    add(
      issue(
        'ABNORMAL_LIABILITY_DIRECTION',
        'blocking',
        'presentation',
        `${line.label} har negativt presenterat skuldsaldo. Välj presentationsomklassificering eller bokföringsrättelse.`,
        [
          { id: 'create_presentation_reclassification', label: 'Omklassificera i årsredovisningen' },
          { id: 'request_reopen', label: 'Återöppna året för rättelse' },
          { id: 'show_account_analysis', label: 'Visa kontoanalys' },
        ],
        { comparedValues: { amount: line.amount } },
      ),
    )
  }

  const serialized = JSON.stringify(data)
  if (containsForbiddenAnnualReportCharacters(serialized)) {
    add(
      issue(
        'FORBIDDEN_CONTROL_CHARACTER',
        'blocking',
        'presentation',
        'Årsredovisningsunderlaget innehåller ett dolt kontrolltecken eller ett icke-kanoniskt minustecken.',
        [{ id: 'normalize_document_text', label: 'Normalisera dokumenttext' }],
      ),
    )
  }

  if (state.pdf_ixbrl_match === false) {
    add(
      issue(
        'PDF_IXBRL_MISMATCH',
        'blocking',
        'archive',
        'PDF och iXBRL har olika kärnbelopp.',
        [{ id: 'show_pdf_ixbrl_comparison', label: 'Visa kontrollrapport' }],
      ),
    )
  }
  if (state.final_pdf_requested && state.pdf_text_contains_draft !== false) {
    add(
      issue(
        'FINAL_PDF_CONTAINS_DRAFT',
        'blocking',
        'archive',
        'Slutlig PDF innehåller eller kan inte bevisas sakna texten UTKAST.',
        [{ id: 'regenerate_final_pdf', label: 'Generera om slutfilen' }],
      ),
    )
  }

  const blockingIssueCount = issues.filter((entry) => entry.severity === 'blocking').length
  return {
    preflight_status: blockingIssueCount === 0 ? 'passed' : 'failed',
    blocking_issue_count: blockingIssueCount,
    warning_count: issues.length - blockingIssueCount,
    issues,
  }
}
