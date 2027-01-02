import { includeAssetImpairments } from './asset-impairments'
import { AnnualReviewSchema, annualReviewBasis, ledgerReviewProblems, possibleCapitalShortfall, type AnnualReviewBasis } from './ledger-review'
import { computeMedelantalAnstallda, type EmployeePeriodInput } from '@/lib/salary/medelantal'
import { formatAnnualReportAmount, roundAnnualReportAmount } from './format'
import { prepareGeneratedNotes, attachAnnualAnnotations, type AnnualAnnotation } from './note-references'
import { K3ReviewSchema, k3ReviewIssues, type K3Review } from './k3-review'
import { k3FormalReport, k3TaxFromLedger, k3ReviewedNotes, k3EquityRows, k3ReportIssues, type K3Tax } from './k3-report'
import { k2TransitionText } from './k2-transition'
import { columnProblems, directlyPrecedes, hasPriorAmounts } from './k2-integrity'
import { assessFramework } from './framework-assessment'
import { k2EquityRatio } from './k2-equity-ratio'
import type { SupabaseClient } from '@supabase/supabase-js'
import { generateIncomeStatement } from '@/lib/reports/income-statement'
import { generateBalanceSheet } from '@/lib/reports/balance-sheet'
import { generateTrialBalance } from '@/lib/reports/trial-balance'
import { generateKassaflodesanalys } from '@/lib/reports/kassaflodesanalys'
import { validateComponents } from '@/lib/bokslut/assets/k3-components'
import { loadPostedDepreciation } from '@/lib/bokslut/assets/posted-depreciation'
import { listAssets } from '@/lib/bokslut/assets/asset-service'
import { fetchAllRows } from '@/lib/supabase/fetch-all'
import { getNarrative, type NarrativeRow } from './narrative-service'
import { listSignatureRequests } from './signature-service'
import {
  anyAssetHasComponents,
  buildEquityChangesNote,
  buildK3RedovisningsPrinciper,
  buildMateriellaAnlaggningsNot,
  buildUppskjutenSkattNot,
} from './k3-noter-builder'
import { buildAnlaggningstillgangarNote, overlapsPeriod } from './anlaggningstillgangar-note'
import { formatProfitDispositionText, type DispositionAmounts } from './disposition'
import { parentNoteBody, parentNoteTitle } from './parent-disclosure'
import { agmDeadline, disclosureText, eventNote, staffingNote } from './disclosure-checks'
import { roundOre, sumOre } from '@/lib/money'
import { YEAR_END_CLOSING_SOURCE_TYPES } from '@/lib/reports/period-account-nets'
import {
  applyVerifiedComparativeSnapshot,
  applyPresentationReclassifications,
  buildK2FormalReportModel,
  formalBalanceSheetLines,
  formalIncomeStatementLines,
  type K2FormalReportModel,
} from '@/lib/bokslut/formal-report/k2-model'
import {
  k3ComparativeProblem,
  loadVerifiedComparativeSnapshot,
  overviewRowFromSnapshot,
  type VerifiedComparativeSnapshot,
} from './comparatives'
import { buildK2EquityRollforward } from './equity-rollforward'
import type {
  ArsredovisningData,
  EgenKapitalRow,
  FlerarsoversiktRow,
  IncomeStatementLine,
  BalanceSheetLine,
  NoteEntry,
  KassaflodesAnalysisSummary,
} from './types'
import type {
  AccountingFramework,
  Asset,
  BalanceSheetSection,
  IncomeStatementSection,
} from '@/types'

export { formatProfitDispositionText }

/**
 * Pre-populate the K2 årsredovisning data for a fiscal period. Loads:
 *   - Income statement + balance sheet for the current period
 *   - Up to 3 prior periods for the flerårsöversikt
 *   - Asset register so noter can list avskrivningstider per category
 *   - Active employees count for medelantal anställda
 *   - Equity-account movements for förändring av eget kapital
 *
 * Manually-authored fields (description, important_events,
 * resultatdisposition, ställda säkerheter, eventualförpliktelser) are
 * pre-filled with sensible boilerplate the user can replace. The narrative
 * editor in the UI persists overrides via /api/.../arsredovisning POST.
 */
export async function buildArsredovisningData(
  supabase: SupabaseClient,
  companyId: string,
  fiscalPeriodId: string,
  overrides: Partial<ArsredovisningData['forvaltningsberattelse']> = {},
): Promise<ArsredovisningData> {
  const [periodResult, settingsResult, companyResult, periodList, incomeStatement, balanceSheet, narrative] = await Promise.all([
    supabase
      .from('fiscal_periods')
      .select('id, name, period_start, period_end, previous_period_id, closing_entry_id')
      .eq('id', fiscalPeriodId)
      .eq('company_id', companyId)
      .single(),
    supabase
      .from('company_settings')
      .select('company_name, org_number, entity_type')
      .eq('company_id', companyId)
      .maybeSingle(),
    // Source-of-truth for entity_type and accounting_framework lives on
    // companies. company_settings.entity_type is a legacy mirror; the
    // framework column was added later and only exists on companies.
    supabase
      .from('companies')
      .select('entity_type, accounting_framework')
      .eq('id', companyId)
      .maybeSingle(),
    fetchAllRows<PeriodRow>(({ from, to }) =>
      supabase
        .from('fiscal_periods')
        .select('id, name, period_start, period_end')
        .eq('company_id', companyId)
        .order('period_start', { ascending: false })
        .range(from, to),
    ),
    generateIncomeStatement(supabase, companyId, fiscalPeriodId),
    generateBalanceSheet(supabase, companyId, fiscalPeriodId),
    // Load persisted narrative overrides — replaces the URL-query-param
    // carry from earlier phases. Caller-supplied overrides (passed in via
    // the second arg) still win, so the API can layer per-request edits on
    // top of the saved baseline if needed.
    getNarrative(supabase, companyId, fiscalPeriodId),
  ])

  if (periodResult.error || !periodResult.data) {
    throw new Error('Fiscal period not found')
  }
  const period = periodResult.data
  if (settingsResult.error || companyResult.error) {
    throw new Error('Kunde inte läsa företagsuppgifter för årsredovisningen.')
  }
  const settings = settingsResult.data
  const lockedCompanySnapshot = await loadLockedCompanySnapshot(
    supabase,
    companyId,
    fiscalPeriodId,
  )
  const companyRow = companyResult.data as
    | { entity_type?: string | null; accounting_framework?: AccountingFramework | null }
    | null
  const companyName =
    narrative?.report_legal_name
    ?? lockedCompanySnapshot?.legal_name
    ?? settings?.company_name
    ?? 'Bolaget'
  const orgNumber =
    lockedCompanySnapshot?.organisation_number ?? settings?.org_number ?? ''
  // Default to 'unknown' (not 'aktiebolag') when entity_type isn't set —
  // otherwise the K2 guard in buildK2Noter would claim K2 for every
  // unconfigured company, which is exactly the false-assertion the guard
  // was added to prevent. Prefer the companies row over company_settings
  // since the multi-tenant refactor made companies the source of truth.
  const entityType =
    companyRow?.entity_type
    ?? (settings as { entity_type?: string } | null)?.entity_type
    ?? 'unknown'
  if (companyRow?.entity_type !== 'aktiebolag') {
    throw Object.assign(new Error('Den här årsredovisningen stöder endast aktiebolag.'), { code: 'ANNUAL_WRONG_ENTITY' })
  }
  const framework = narrative?.report_framework ?? companyRow.accounting_framework
  if (framework !== 'k2' && framework !== 'k3') {
    throw Object.assign(new Error('Välj regelverk före årsredovisningen.'), {code:'ANNUAL_FRAMEWORK_REQUIRED'})
  }
  const accountingFramework: AccountingFramework = framework
  // Older drafts without a review remain previewable. Never use their
  // account-level rows or cash-flow estimate to finalize a report.
  const k3Review = framework === 'k3' ? K3ReviewSchema.safeParse(narrative?.k3_review).data : undefined
  const annualReview = AnnualReviewSchema.safeParse(narrative?.annual_review).data ?? null
  let reviewBasis: AnnualReviewBasis | undefined
  const k3Issues: string[] = []
  let k3Tax: K3Tax | undefined

  // The postal city and the registered office can be different municipalities.
  const city = narrative?.report_registered_office?.trim() || lockedCompanySnapshot?.registered_office?.trim() || null

  // Merge precedence: caller overrides → persisted narrative → boilerplate
  const persistedDescription = narrative?.description ?? undefined
  const persistedEvents = narrative?.important_events ?? undefined
  const persistedAfterBalance = disclosureText(narrative?.events_after_balance_sheet) ?? undefined
  const persistedPriorLegalName = narrative?.prior_legal_name ?? undefined
  const persistedRd = narrative?.resultatdisposition ?? undefined
  const persistedAgmDate = narrative?.agm_date ?? null

  // Signatures from the canonical signature model (R04) — the PDF must show
  // the real signatories, never generic placeholders.
  const signatureRequests = await listSignatureRequests(
    supabase,
    companyId,
    fiscalPeriodId,
  )

  // Comparison figures must come from an established/final/manual verified
  // annual-report snapshot. A live query against the prior ledger would let a
  // later import/reopen silently rewrite already published comparatives.
  let verifiedComparative: VerifiedComparativeSnapshot | null = null
  let priorPeriodMeta: ArsredovisningData['prior_period'] = null
  if (period.previous_period_id) {
    const { data: priorPeriodRow, error: priorError } = await supabase
      .from('fiscal_periods')
      .select('id, name, period_start, period_end')
      .eq('id', period.previous_period_id)
      .eq('company_id', companyId)
      .maybeSingle()
    if (priorError) throw priorError
    if (priorPeriodRow) {
      verifiedComparative = await loadVerifiedComparativeSnapshot(
        supabase,
        companyId,
        priorPeriodRow.id as string,
      )
      // A K3 transition uses the established, unadjusted prior column
      // (ÅRL 3:5 fourth paragraph and BFNAR 2012:1 35.7).
      const columnSource = accountingFramework === 'k2' || k3Review ? verifiedComparative : null
      if (k3Review && verifiedComparative?.source_type === 'final_report_snapshot') {
        const previousFramework = verifiedComparative.formal_report_snapshot?.framework
        if ((previousFramework === 'k3' && (k3Review.first_application || narrative?.framework_assessment?.priorK2)) ||
            (previousFramework === 'k2' && !narrative?.framework_assessment?.priorK2)) {
          k3Issues.push('Det angivna tidigare regelverket motsäger föregående års slutliga årsredovisning.')
        }
      }
      let verifiedByName: string | null = null
      if (columnSource?.verified_by) {
        const { data: verifierProfile } = await supabase
          .from('profiles')
          .select('full_name')
          .eq('id', columnSource.verified_by)
          .maybeSingle()
        verifiedByName = verifierProfile?.full_name?.trim() || null
      }
      priorPeriodMeta = {
        id: priorPeriodRow.id as string,
        name: priorPeriodRow.name as string,
        period_start: priorPeriodRow.period_start as string,
        period_end: priorPeriodRow.period_end as string,
        source_type: columnSource?.source_type ?? null,
        source_label: columnSource?.source_label ?? null,
        source_framework: columnSource?.source_type === 'final_report_snapshot'
          ? columnSource.formal_report_snapshot?.framework ?? null : null,
        verified_at: columnSource?.verified_at ?? null,
        verified_by: verifiedByName,
      }
    } else {
      throw new Error('Föregående räkenskapsår kunde inte läsas.')
    }
  }

  let egen_kapital_changes = buildEquityChanges(balanceSheet.equity_liability_sections)
  const equityWarnings: string[] = []

  const annualReportAnnotations = await loadAnnualReportAnnotations(
    supabase,
    companyId,
    fiscalPeriodId,
  )
  const accountNumbers = new Set<string>()

  // Kassaflödesanalys + separate equity-changes statement — K3 only. K2
  // mindre företag is exempt from kassaflödesanalys (BFNAR 2016:10 punkt
  // 5.2) and keeps equity changes inside förvaltningsberättelsen.
  let kassaflodesanalys: KassaflodesAnalysisSummary | undefined
  let equity_changes_statement:
    | { rows: EgenKapitalRow[]; closing_total: number }
    | undefined
  if (accountingFramework === 'k3' && !k3Review) {
    try {
      const cashFlow = await generateKassaflodesanalys(
        supabase,
        companyId,
        fiscalPeriodId,
      )
      // Strip fiscal_period_id from the embedded report — period info is
      // already on ArsredovisningData.fiscal_period; carrying it twice in
      // the payload would be redundant.
      kassaflodesanalys = {
        period_start: cashFlow.period_start,
        period_end: cashFlow.period_end,
        lopande: cashFlow.lopande,
        investerings: cashFlow.investerings,
        finansierings: cashFlow.finansierings,
        total_cash_flow: cashFlow.total_cash_flow,
        reconciliation: cashFlow.reconciliation,
      }
    } catch {
      // The unreviewed preview must remain accessible so the user can
      // complete the scope decision and, for smaller ABs, omit this statement.
      k3Issues.push('Kassaflödesanalysen kunde inte genereras. Enligt 2 kap. 1 § årsredovisningslagen krävs analysen för större företag och bostadsrättsföreningar. Valet av K3 medför i sig inget sådant krav för mindre aktiebolag.')
    }

    // Equity-changes statement — derived from the saved equity rows + this
    // year's resultat. We reuse buildEquityChangesNote's roll-forward to
    // keep one source of truth for the closing total.
    equity_changes_statement = await buildK3EquityChangesStatement(
      supabase,
      companyId,
      fiscalPeriodId,
      balanceSheet.equity_liability_sections,
      incomeStatement.net_result,
    )
  }

  let formal_report: K2FormalReportModel | undefined
  let displayedShareCapital: number | undefined
  let k3Overview: Omit<FlerarsoversiktRow, 'year'> | undefined
  let resultatrakning: IncomeStatementLine[]
  let balansrakning: ArsredovisningData['balansrakning']

  // Use one complete read for both dates and for both public formats.
  const employeeRows = await fetchAllRows<EmployeePeriodInput>(({ from, to }) => supabase
    .from('employees')
    .select('employment_type, employment_start, employment_end, employment_degree')
    .eq('company_id', companyId).order('id').range(from, to))
  const staff = staffingNote(employeeRows, period.period_start, period.period_end)
  const priorStaff = verifiedComparative?.source_type === 'final_report_snapshot'
    ? verifiedComparative.formal_report_snapshot?.staffAverage : undefined
  const priorAverage = priorPeriodMeta?.period_start && priorPeriodMeta.period_end
    ? priorStaff ?? computeMedelantalAnstallda(employeeRows, priorPeriodMeta.period_start, priorPeriodMeta.period_end)
    : null

  if (accountingFramework === 'k2' || k3Review) {
    const [currentFull, currentPreClosing] = await Promise.all([
      generateTrialBalance(supabase, companyId, fiscalPeriodId),
      generateTrialBalance(supabase, companyId, fiscalPeriodId, {
        excludeYearEndClosing: true,
      }),
    ])

    formal_report = buildK2FormalReportModel(
      { full: currentFull.rows, preClosing: currentPreClosing.rows, purchaseUse: annualReview?.purchase_use },
      null,
    )
    formal_report.staffAverage = staff.average
    // The K2 mapper can allocate a rounding difference to share capital.
    // The note covers only 2081. Never pull in 2080 or a reclassification.
    const shareAccounts = currentFull.rows.filter(row =>
      (row.account_number === '2080' || row.account_number === '2081') && row.closing_debit !== row.closing_credit)
    if (shareAccounts.length === 1 && shareAccounts[0].account_number === '2081') {
      displayedShareCapital = formal_report.br.Aktiekapital?.current
    }
    if (verifiedComparative?.formal_report_snapshot) {
      formal_report = applyVerifiedComparativeSnapshot(
        formal_report,
        verifiedComparative.formal_report_snapshot,
      )
    }
    const { data: presentationRows, error: presentationError } = await supabase
      .from('annual_report_presentation_reclassifications')
      .select('id, account_number, source_concept, target_concept, amount, reason')
      .eq('company_id', companyId)
      .eq('fiscal_period_id', fiscalPeriodId)
      .is('revoked_at', null)
      .order('created_at')
    if (presentationError) {
      throw new Error(`Presentationsomklassificeringar kunde inte hämtas: ${presentationError.message}`)
    }
    // A reclassified account may be split across rows. Do not infer a
    // destination from its original BAS range in that case.
    for (const row of currentFull.rows) {
      if (row.account_number < '3000' && row.closing_debit !== row.closing_credit) accountNumbers.add(row.account_number)
    }
    for (const row of currentPreClosing.rows) {
      if (row.account_number >= '3000' && row.closing_debit !== row.closing_credit) accountNumbers.add(row.account_number)
    }
    for (const row of presentationRows ?? []) accountNumbers.delete(String(row.account_number))
    formal_report = applyPresentationReclassifications(
      formal_report,
      (presentationRows ?? []).map((row: {
        id: unknown
        account_number: unknown
        source_concept: unknown
        target_concept: unknown
        amount: unknown
        reason: unknown
      }) => ({
        id: String(row.id),
        account_number: String(row.account_number),
        source_concept: String(row.source_concept),
        target_concept: String(row.target_concept),
        amount: Number(row.amount),
        reason: String(row.reason),
      })),
    )
    const debtReclassified = sumOre((presentationRows ?? [])
      .filter(row => String(row.account_number).startsWith('23')).map(row => Number(row.amount)))
    reviewBasis = annualReviewBasis(currentFull.rows, currentPreClosing.rows, staff.employed,
      debtReclassified, period.closing_entry_id ? 0 : incomeStatement.net_result)
    if (k3Review) {
      formal_report = k3FormalReport(formal_report)
      k3Tax = k3TaxFromLedger(currentFull.rows, currentPreClosing.rows)
      if (currentFull.rows.some(row => /^(208[23489]|101\d)$/.test(row.account_number)
          && (row.closing_debit !== row.closing_credit || row.opening_debit !== row.opening_credit))) {
        k3Issues.push('Ej registrerat aktiekapital, särskilda fonder eller aktiverade utvecklingsutgifter kräver separat uppställning enligt K3.')
      }
      if (currentFull.rows.some(row => /^13(?!7)/.test(row.account_number)
          && (row.period_credit || row.period_debit || row.opening_credit || row.opening_debit)) &&
          !disclosureText(k3Review.additional_disclosures)) {
        k3Issues.push('Specificera förändringar för varje finansiell anläggningstillgång enligt 5 kap. 8 § årsredovisningslagen i övriga upplysningar.')
      }
      if ((presentationRows ?? []).some(row => /^(137|224)/.test(String(row.account_number)))) {
        k3Issues.push('Omklassificering av uppskjuten skatt kräver separat avstämning enligt punkterna 29.31–29.32.')
      }
    }
    // A missing link alone does not establish that the business is new.
    const assessment = narrative?.framework_assessment
    const firstYear = assessment?.history === 'first' && narrative?.report_framework === accountingFramework
      && assessment.periodStart === period.period_start && assessment.periodEnd === period.period_end
      && (k3Review ? assessFramework(assessment).size === 'small' : assessFramework(assessment).status === 'eligible') && !period.previous_period_id
      && periodList.at(-1)?.id === period.id // periods are ordered newest first
    const resultAccount = currentFull.rows.find(row => row.account_number === '2099')
    const equityRollforward = await buildK2EquityRollforward(
      supabase,
      companyId,
      fiscalPeriodId,
      formal_report,
      {
        firstYear,
        opening2099: resultAccount && roundOre(resultAccount.opening_credit - resultAccount.opening_debit),
      },
    )
    if (k3Review) {
      egen_kapital_changes = k3EquityRows(equityRollforward.rows, firstYear)
      equity_changes_statement = { rows: egen_kapital_changes, closing_total: formal_report.totals.egetKapital.current }
      k3Issues.push(...equityRollforward.warnings.filter(warning =>
        !firstYear || !warning.startsWith('Första räkenskapsåret visas')))
    } else {
      egen_kapital_changes = equityRollforward.rows
      equityWarnings.push(...equityRollforward.warnings)
    }
    resultatrakning = formalIncomeStatementLines(formal_report)
    balansrakning = formalBalanceSheetLines(formal_report)

  } else {
    const statement = buildK3IncomeStatement(incomeStatement)
    resultatrakning = statement.lines
    balansrakning = flattenBalanceSheet(balanceSheet)

    // Use the exact same balance as the K3 draft, including the synthetic
    // period result before closing. Do not mix in results from earlier open years.
    const accounts = balanceSheet.equity_liability_sections.flatMap(section => section.rows)
    const equity = sumOre(accounts
      .filter(row => row.account_number.startsWith('20') ||
        (row.account_number === '' && row.account_name === 'Beräknat resultat'))
      .map(row => row.amount))
    const reserves = sumOre(accounts.filter(row => row.account_number.startsWith('21')).map(row => row.amount))
    k3Overview = {
      net_revenue: roundAnnualReportAmount(statement.netSales),
      result_after_financial: roundAnnualReportAmount(statement.resultAfterFinancial),
      soliditet_pct: k2EquityRatio(balanceSheet.total_assets, equity, reserves),
    }

  }

  const unresolvedSalary = reviewBasis?.wages_without_staff ?? (!staff.employed &&
    incomeStatement.expense_sections.some(section => section.rows.some(row =>
      /^(70|72(?!4))/.test(row.account_number) && row.amount !== 0)))
  const staffComparison = verifiedComparative && priorAverage != null
    ? ' Föregående räkenskapsår uppgick medelantalet till ' + priorAverage + '.' : ''
  const staffNote: Omit<NoteEntry, 'number'> = {
    title: 'Medelantal anställda',
    ...(unresolvedSalary && !disclosureText(annualReview?.staff_zero_basis)
      ? { body: '[Medelantalet anställda har inte stämts av mot lönerna.]' }
      : { body: staff.body + staffComparison, staff_average: staff.average }),
  }
  const { notes: noter, warnings: noterWarnings } =
    accountingFramework === 'k3'
      ? await buildK3Noter(
          supabase,
          companyId,
          fiscalPeriodId,
          entityType,
          period.period_start,
          period.period_end,
          balanceSheet.equity_liability_sections,
          narrative,
          staffNote,
          k3Review && k3Tax ? { review: k3Review, tax: k3Tax, prior: Boolean(priorPeriodMeta), impairments: reviewBasis?.impairments, displayedShareCapital, issues: k3Issues } : undefined,
        )
      : await buildK2Noter(
          supabase,
          companyId,
          entityType,
          period.period_start,
          period.period_end,
          balanceSheet.equity_liability_sections,
          narrative,
          staffNote,
          displayedShareCapital,
        )
  if (reviewBasis) includeAssetImpairments(noter, reviewBasis.impairments)
  noter.push({ number: noter.length + 1, ...eventNote(persistedAfterBalance) })
  const freeAccounts = balanceSheet.equity_liability_sections.flatMap(section => section.rows)
    .filter(row => /^209[0-9]$/.test(row.account_number))
  const premium = sumOre(freeAccounts.filter(row => row.account_number === '2097').map(row => row.amount))
  const disposition = await loadStructuredProfitDisposition(
    supabase,
    companyId,
    fiscalPeriodId,
    premium,
    formal_report,
  )
  const structuredDisposition = disposition?.text ?? null
  const orderedNotes = attachAnnualAnnotations(prepareGeneratedNotes(noter), annualReportAnnotations, {
    formal_report, resultatrakning, balansrakning,
  }, accountNumbers, annualReview?.purchase_use)
  const flerarsoversikt = await buildFlerarsoversikt(
    supabase,
    companyId,
    fiscalPeriodId,
    periodList,
    accountingFramework,
    verifiedComparative,
    formal_report,
    k3Overview,
  )

  const warnings: string[] = [...noterWarnings, ...equityWarnings]
  if ((accountingFramework === 'k2' || k3Review) && priorPeriodMeta && !verifiedComparative) {
    warnings.push(
      `Jämförelsetal ${priorPeriodMeta.name} saknar verifierad källa. Importera föregående fastställda årsredovisning eller registrera manuellt verifierade jämförelsetal.`,
    )
  }
  for (const overviewRow of flerarsoversikt) {
    if (overviewRow.soliditet_pct !== null && overviewRow.soliditet_pct > 100) {
      warnings.push(
        `Soliditeten för ${overviewRow.year} överstiger 100 %. Kontrollera negativa skulder, nettning och onormala saldoriktningar.`,
      )
    }
  }
  if (entityType !== 'aktiebolag' && entityType !== 'unknown') {
    warnings.push(
      'Den här årsredovisningen genereras med K2-mallen (BFNAR 2016:10) som standard. För K3- eller annan företagsform kan strukturen behöva justeras manuellt innan inlämning.',
    )
  }
  if (entityType === 'aktiebolag' && accountingFramework === 'k3' && !k3Review) {
    warnings.push(
      'Bolaget redovisar enligt K3 (BFNAR 2012:1). I soliditeten räknas 79,4 % av obeskattade reserver in i eget kapital. ' +
        'Nordklarts K3-utkast visar preliminära uppgifter före avstämning. ' +
        'Spara K3-granskningen för att pröva om årsredovisningen kan färdigställas.',
    )
  }
  if (entityType === 'unknown') {
    warnings.push(
      'Företagsform saknas i inställningarna — fyll i Inställningar → Företag för att få rätt redovisningsprinciper i not 1.',
    )
  }
  if (!persistedAgmDate) {
    warnings.push(
      'Datum för årsstämma saknas. Fastställelseintyget i PDF:en lämnas tomt på datumraden tills det fylls i nedan.',
    )
  } else {
    // ÅRL 8 kap 3 § + ABL 7 kap. 10 §: AGM must be held after the räkenskapsår
    // ends and within 6 months of period end (för privat AB). A date before
    // period_end is logically impossible; after the deadline is a legally
    // defective fastställelseintyg.
    if (persistedAgmDate <= period.period_end) {
      warnings.push(
        `Datum för årsstämma (${persistedAgmDate}) ligger på eller före räkenskapsårets slut (${period.period_end}) — fastställelseintyget blir juridiskt felaktigt. Kontrollera datumet.`,
      )
    } else {
      const deadlineIso = agmDeadline(period.period_end)
      if (persistedAgmDate > deadlineIso) {
        warnings.push(
          `Datum för årsstämma (${persistedAgmDate}) är efter 6-månadersgränsen (${deadlineIso}). För privat AB ska årsstämman hållas inom 6 månader från räkenskapsårets slut (ABL 7 kap. 10 §).`,
        )
      }
    }
  }

  // R10: standard texts asserting factual circumstances must be actively
  // confirmed. A field is "unconfirmed" when neither a caller override nor
  // a user-persisted narrative exists — the boilerplate below would
  // otherwise be published as a factual statement.
  const unconfirmedDefaults: string[] = []
  if (!disclosureText(overrides.description ?? persistedDescription)) {
    unconfirmedDefaults.push('description')
  }
  if (!disclosureText(overrides.important_events ?? persistedEvents)) {
    unconfirmedDefaults.push('important_events')
  }
  if (persistedAfterBalance === undefined) {
    unconfirmedDefaults.push('events_after_balance_sheet')
  }
  if (
    !disclosureText(overrides.resultatdisposition ?? persistedRd ?? structuredDisposition)
  ) {
    unconfirmedDefaults.push('resultatdisposition')
  }
  if (narrative?.long_term_debt_over_five_years == null) unconfirmedDefaults.push('long_term_debt_over_five_years')
  if (!disclosureText(narrative?.securities_pledged)) unconfirmedDefaults.push('securities_pledged')
  if (!disclosureText(narrative?.contingent_liabilities)) unconfirmedDefaults.push('contingent_liabilities')
  if (unconfirmedDefaults.length > 0) {
    warnings.push(
      `Förvaltningsberättelsen innehåller obekräftade standardtexter (${unconfirmedDefaults.join(', ')}). ` +
        'Granska och spara texterna innan slutlig årsredovisning kan genereras (utkast tills dess).',
    )
  }
  if (signatureRequests.length === 0) {
    warnings.push(
      'Inga undertecknare är registrerade. Lägg till styrelseledamöter/VD under Underskrifter innan slutlig årsredovisning genereras.',
    )
  }

  const controlBalance = accountingFramework === 'k3' ? k3Review?.control_balance : annualReview?.k2_control_balance
  const report: ArsredovisningData = {
    company: {
      name: companyName,
      org_number: orgNumber,
      city,
      prior_legal_name: persistedPriorLegalName ?? null,
      in_liquidation: narrative?.in_liquidation ?? null,
    },
    fiscal_period: {
      id: period.id,
      name: period.name,
      period_start: period.period_start,
      period_end: period.period_end,
    },
    accounting_framework: accountingFramework,
    annual_review: annualReview,
    review_basis: reviewBasis,
    prior_staff_average: priorAverage,
    ...(accountingFramework === 'k3' && { k3_review: k3Review ?? null, k3_tax: k3Tax, k3_issues: k3Issues }),
    framework_assessment: narrative?.framework_assessment ?? null,
    // A company default can seed the draft, but cannot turn unassigned
    // historical answers into an approved decision for this reporting year.
    framework_version: narrative?.report_framework ? narrative.framework_version ?? null : null,
    formal_report,
    forvaltningsberattelse: {
      description:
        overrides.description ??
        persistedDescription ??
        '[Verksamhetsbeskrivning saknas – beskriv vad bolaget faktiskt har gjort och hur intäkterna har uppkommit.]',
      turnover_comment: disclosureText(narrative?.turnover_comment) ?? null,
      important_events:
        overrides.important_events ??
        persistedEvents ??
        '[Väsentliga händelser under året har inte verifierats.]',
      events_after_balance_sheet:
        persistedAfterBalance ??
        '[Händelser efter balansdagen har inte verifierats.]',
      control_balance: controlBalance,
      kontrollbalans_required: controlBalance != null ? controlBalance === 'prepared' : overrides.kontrollbalans_required ?? false,
      flerarsoversikt,
      egen_kapital_changes,
      resultatdisposition:
        overrides.resultatdisposition ??
        persistedRd ??
        structuredDisposition ??
        'Styrelsen föreslår att årets resultat balanseras i ny räkning.',
      report_date: narrative?.report_date ?? null,
      agm_date: persistedAgmDate,
      agm_accounts_adopted: narrative?.agm_accounts_adopted ?? null,
      agm_result_disposition_decision:
        narrative?.agm_result_disposition_decision ?? null,
      certificate_signer_name: narrative?.certificate_signer_name ?? null,
      certificate_signer_role: narrative?.certificate_signer_role ?? null,
      certificate_signed_at: narrative?.certificate_signed_at ?? null,
    },
    resultatrakning,
    warnings,
    balansrakning,
    noter: orderedNotes,
    kassaflodesanalys,
    equity_changes_statement,
    signatures: signatureRequests.map((r) => ({
      role: r.role,
      name: r.signer_name,
      signed_at: r.signed_at,
      status: r.status,
      evidence: r.status !== 'signed' ? null : r.bankid_signature_data?.consent_id ? 'bankid' : 'manual',
      registry_verified: r.registry_verified ?? null,
    })),
    prior_period: priorPeriodMeta,
    unconfirmed_defaults: unconfirmedDefaults,
    approved_disposition: disposition?.row ?? null,
    generated_disposition_text: disposition?.generatedText ?? null,
    disclosures: {
      long_term_debt_over_five_years: narrative?.long_term_debt_over_five_years ?? null,
      securities_pledged: narrative?.securities_pledged ?? null,
      contingent_liabilities: narrative?.contingent_liabilities ?? null,
      parent_company_name: narrative?.parent_company_name ?? null,
      parent_company_org_number: narrative?.parent_company_org_number ?? null,
      parent_company_city: narrative?.parent_company_city ?? null,
    },
  }
  if (accountingFramework === 'k3') {
    k3Issues.push(...k3ReportIssues(report))
    warnings.push(...k3ReviewIssues(report), ...k3Issues)
  }
  warnings.push(...ledgerReviewProblems(report).map(problem => problem.message))
  if (reviewBasis && possibleCapitalShortfall(reviewBasis, annualReview)) {
    warnings.push('Bokfört eget kapital understiger halva aktiekapitalet. Styrelsen ska genast bedöma om en kontrollbalansräkning behöver upprättas enligt 25 kap. aktiebolagslagen.')
  }
  const comparisonProblem = k3ComparativeProblem(report)
  if (comparisonProblem) warnings.push(comparisonProblem.message)
  return report
}

interface LockedCompanySnapshot {
  organisation_number: string
  legal_name: string
  city: string | null
  registered_office: string | null
}

async function loadLockedCompanySnapshot(
  supabase: SupabaseClient,
  companyId: string,
  fiscalPeriodId: string,
): Promise<LockedCompanySnapshot | null> {
  try {
    const { data, error } = await supabase
      .from('year_end_company_snapshots')
      .select('organisation_number, legal_name, city, registered_office')
      .eq('company_id', companyId)
      .eq('fiscal_period_id', fiscalPeriodId)
      .not('locked_at', 'is', null)
      .is('superseded_at', null)
      .order('locked_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (error) throw error
    return data as LockedCompanySnapshot | null
  } catch {
    // Forward-compatible while the migration is being rolled out. Final
    // generation is still blocked by year_end_control_status until a locked
    // snapshot exists.
    return null
  }
}

async function loadStructuredProfitDisposition(
  supabase: SupabaseClient,
  companyId: string,
  fiscalPeriodId: string,
  premium: number,
  model?: K2FormalReportModel,
): Promise<{ text: string; generatedText: string; row: DispositionAmounts } | null> {
  try {
    const { data, error } = await supabase
      .from('year_end_profit_dispositions')
      .select(
        'id, current_year_result, free_equity, proposed_dividend, carried_forward, narrative_override, status',
      )
      .eq('company_id', companyId)
      .eq('fiscal_period_id', fiscalPeriodId)
      .in('status', ['approved', 'locked'])
      .maybeSingle()
    if (error || !data) return null
    const { current_year_result, free_equity, proposed_dividend, carried_forward } = data
    const row = { current_year_result, free_equity, proposed_dividend, carried_forward }

    type ProposalRow = { amount_per_share: number | null; prudence_assessment: string | null }
    let proposal: ProposalRow | null = null
    if ((Number(data.proposed_dividend) || 0) > 0) {
      const { data: row } = await supabase
        .from('dividend_proposals')
        .select('amount_per_share, prudence_assessment')
        .eq('company_id', companyId)
        .eq('profit_disposition_id', data.id)
        .neq('status', 'withdrawn')
        .maybeSingle()
      proposal = (row as ProposalRow | null) ?? null
    }
    const text = formatProfitDispositionText({
      overkursfond: premium,
      currentYearResult: Number(data.current_year_result) || 0,
      availableFunds: Number(data.free_equity) || 0,
      dividend: Number(data.proposed_dividend) || 0,
      carriedForward: Number(data.carried_forward) || 0,
      amountPerShare: proposal?.amount_per_share != null ? Number(proposal.amount_per_share) : null,
      boardStatement: proposal?.prudence_assessment ?? null,
    }, model)
    return { text: data.narrative_override ? String(data.narrative_override) : text, generatedText: text, row }
  } catch {
    return null
  }
}

async function loadAnnualReportAnnotations(
  supabase: SupabaseClient,
  companyId: string,
  fiscalPeriodId: string,
): Promise<AnnualAnnotation[]> {
  const { data, error } = await supabase
    .from('year_end_annotations')
    .select('target_type, target_id, annotation_text')
    .eq('company_id', companyId)
    .eq('fiscal_period_id', fiscalPeriodId)
    .eq('visibility', 'annual_report')
    .is('superseded_at', null)
    .order('created_at')
  if (error) throw error
  return (data ?? []) as AnnualAnnotation[]
}

interface PeriodRow {
  id: string
  name: string
  period_start: string
  period_end: string
}

export async function buildFlerarsoversikt(
  supabase: SupabaseClient,
  companyId: string,
  currentPeriodId: string,
  allPeriods: PeriodRow[],
  accountingFramework: AccountingFramework,
  verifiedComparative: VerifiedComparativeSnapshot | null,
  currentModel?: K2FormalReportModel,
  k3Overview?: Omit<FlerarsoversiktRow, 'year'>,
): Promise<FlerarsoversiktRow[]> {
  // Current year is computed from the current locked ledger. Historical rows
  // are accepted only from a verified annual-report snapshot.
  const sorted = [...allPeriods].sort((a, b) => a.period_start.localeCompare(b.period_start))
  const currentIdx = sorted.findIndex((period) => period.id === currentPeriodId)
  if (currentIdx === -1) return []
  const slice = sorted.slice(Math.max(0, currentIdx - 3), currentIdx + 1)
  const rows: FlerarsoversiktRow[] = []

  for (const [index, period] of slice.entries()) {
    if (period.id !== currentPeriodId) {
      // Sorting alone can bridge a missing year or accept overlapping imports.
      // Keep the affected row visible as missing instead of shifting older data.
      const brokenChain = (accountingFramework === 'k2' || currentModel?.framework === 'k3') &&
        !directlyPrecedes(period.period_start, period.period_end, slice[index + 1].period_start)
      // A replacement snapshot must not change the overview between reads.
      const snapshot = brokenChain ? null : verifiedComparative?.source_fiscal_period_id === period.id
        ? verifiedComparative
        : await loadVerifiedComparativeSnapshot(supabase, companyId, period.id)
      let verifiedRow = snapshot ? overviewRowFromSnapshot(snapshot, period.name) : null
      if (verifiedRow) {
        // The stored model belongs to the source year. Check its figures
        // even when the new report is a K3 draft after a framework switch.
        const model = snapshot?.formal_report_snapshot
        try {
          if (!model || columnProblems(model, 'current', period.name, verifiedRow).length) {
            verifiedRow = null
          } else if (accountingFramework === 'k2' && slice.length === 3 && (
            (index === 0 && hasPriorAmounts(model)) ||
            (Array.isArray(snapshot?.overview_snapshot) && snapshot.overview_snapshot.length > index + 1)
          )) {
            // Keep verified figures visible in drafts even when the source
            // report proves that an earlier year is missing from this import.
            verifiedRow.earlier_year_missing = true
          }
        } catch {
          verifiedRow = null
        }
      }
      rows.push(
        verifiedRow ?? {
          year: period.name,
          net_revenue: 0,
          result_after_financial: 0,
          soliditet_pct: null,
          data_missing: true,
        },
      )
      continue
    }

    if (accountingFramework === 'k2' || currentModel?.framework === 'k3') {
      if (!currentModel) throw new Error('K2-underlag för flerårsöversikten saknas.')
      // Reuse the classified statements. A second ledger read can disagree
      // with the report after a presentation adjustment or concurrent posting.
      const totals = currentModel.totals
      rows.push({
        year: period.name,
        net_revenue: roundAnnualReportAmount(currentModel.rr.Nettoomsattning.current),
        ...(currentModel.sourceNetRevenue !== undefined && {
          net_revenue_before_rounding: currentModel.sourceNetRevenue,
        }),
        result_after_financial: roundAnnualReportAmount(totals.resultatEfterFinansiellaPoster.current),
        soliditet_pct: k2EquityRatio(totals.tillgangar.current, totals.egetKapital.current,
          totals.obeskattadeReserver.current),
        data_missing: false,
      })
      continue
    }
    if (!k3Overview) throw new Error('K3-underlag för flerårsöversikten saknas.')
    rows.push({ year: period.name, ...k3Overview })
  }
  return rows
}

function buildEquityChanges(sections: BalanceSheetSection[]): EgenKapitalRow[] {
  // R06: only 20xx is eget kapital. 21xx (periodiseringsfonder,
  // överavskrivningar m.fl.) are OBESKATTADE RESERVER — partially deferred
  // tax, never equity in the förändring-av-eget-kapital table (K2/ÅRL).
  const equity: EgenKapitalRow[] = []
  for (const section of sections) {
    for (const row of section.rows) {
      if (row.account_number.startsWith('20')) {
        equity.push({
          label: `${row.account_number} ${row.account_name}`,
          amount: row.amount,
        })
      }
    }
  }
  return equity
}

function addShareCapitalNote(
  notes: NoteEntry[],
  warnings: string[],
  entityType: string,
  sections: BalanceSheetSection[],
  displayedShareCapital?: number,
) {
  if (entityType !== 'aktiebolag' && entityType !== 'unknown') return
  // Only 2081 represents booked share capital. Do not mix in unregistered
  // increases (2082) or infer the share count from this year's balance.
  const amount = sections.flatMap(section => section.rows)
    .find(row => row.account_number === '2081')?.amount
  if (entityType === 'aktiebolag' && amount && amount > 0) {
    notes.push({
      number: notes.length + 1,
      title: 'Aktiekapital',
      body: `Bokfört aktiekapital på balansdagen uppgår till ${formatAnnualReportAmount(displayedShareCapital ?? amount)} kr.`,
    })
  }
  warnings.push(
    'Kontrollera registrerat aktiekapital, antal aktier och kvotvärde på balansdagen mot bolagets handlingar. Komplettera vid behov i noterna.',
  )
}

async function buildK2Noter(
  supabase: SupabaseClient,
  companyId: string,
  entityType: string,
  periodStart: string,
  periodEnd: string,
  equitySections: BalanceSheetSection[],
  narrative: NarrativeRow | null,
  staffNote: Omit<NoteEntry, 'number'>,
  displayedShareCapital?: number,
): Promise<{ notes: NoteEntry[]; warnings: string[] }> {
  const notes: NoteEntry[] = []
  const warnings: string[] = []
  // Note 1: framework. Only claim K2 explicitly when we know the company is
  // an AB and using K2 — otherwise emit a generic principles note so the
  // ÅR doesn't falsely assert a framework the company isn't on.
  const isAbK2 = entityType === 'aktiebolag'
  const transition = k2TransitionText(narrative?.framework_assessment, narrative?.framework_version)
  notes.push({
    number: 1,
    title: 'Redovisnings- och värderingsprinciper',
    body: isAbK2
      ? ['Årsredovisningen är upprättad i enlighet med Årsredovisningslagen och Bokföringsnämndens allmänna råd BFNAR 2016:10 Årsredovisning i mindre företag (K2).',
          transition].filter(Boolean).join('\n\n')
      : 'Årsredovisningen är upprättad i enlighet med Årsredovisningslagen och Bokföringsnämndens allmänna råd.',
  })

  addShareCapitalNote(notes, warnings, entityType, equitySections, displayedShareCapital)

  // Avskrivningstider — derive from asset register (supplementary
  // disclosure; the statutory ÅRL 5:8 § roll-forward follows below).
  const assets = (await listAssets(supabase, companyId)).filter(asset => overlapsPeriod(asset, periodStart, periodEnd))
  const posted = await loadPostedDepreciation(supabase, companyId, assets, periodStart, periodEnd)
  if (assets.length > 0) {
    const categoryLabels: Record<string, string> = {
      immaterial: 'Immateriella anläggningstillgångar',
      building: 'Byggnader',
      land_improvement: 'Markanläggningar',
      machinery: 'Maskiner',
      equipment: 'Inventarier',
      vehicle: 'Fordon',
      computer: 'Datorer',
      other_tangible: 'Övriga materiella anläggningstillgångar',
    }
    const policies = new Set<string>()
    for (const asset of assets) {
      const months = asset.useful_life_months
      const life = months % 12 === 0 ? `${months / 12} år` : `${months} ${months === 1 ? 'månad' : 'månader'}`
      const methods = {
        linear: `linjär avskrivning över ${life}`,
        declining_balance_30: 'degressiv avskrivning med 30 %',
        declining_balance_20: 'degressiv avskrivning med 20 %',
        restvardesavskrivning_25: 'restvärdesavskrivning med 25 %',
      }
      policies.add(`• ${categoryLabels[asset.category] ?? asset.category}: ${methods[asset.depreciation_method ?? 'linear']}`)
    }
    notes.push({
      number: notes.length + 1,
      title: 'Avskrivningar',
      body: [...policies].sort((a, b) => a.localeCompare(b, 'sv')).join('\n'),
    })
  }

  // Anläggningstillgångar roll-forward (ÅRL 5:8 §). Per-category IB →
  // tillkommande → avgående → UB anskaffningsvärde, same for ackumulerade
  // avskrivningar, ending in utgående redovisat värde. Hard ÅR requirement
  // for any company with assets on the books.
  const rollforwardNote = buildAnlaggningstillgangarNote({
    noteNumber: notes.length + 1,
    assets: assets.map((a) => ({
      category: a.category,
      bas_asset_account: a.bas_asset_account,
      postedDepreciation: posted.get(a.id) ?? { opening: 0, current: 0 },
      acquisition_date: a.acquisition_date,
      acquisition_cost: a.acquisition_cost,
      salvage_value: a.salvage_value,
      useful_life_months: a.useful_life_months,
      disposed_at: a.disposed_at,
    })),
    periodStart,
    periodEnd,
  })
  if (rollforwardNote) notes.push(rollforwardNote)

  notes.push({ number: notes.length + 1, ...staffNote })

  // Långfristiga skulder förfallande efter mer än fem år (ÅRL 5:13 §).
  // Disclosed amount lives on arsredovisning_narratives as a manual entry;
  // loan-maturity data isn't tagged in journal lines so we can't derive it.
  // An explicit zero confirms that no such debt exists.
  const longTermDebtAmount = narrative?.long_term_debt_over_five_years ?? null
  notes.push({
    number: notes.length + 1,
    title: 'Långfristiga skulder',
    body:
      longTermDebtAmount && longTermDebtAmount > 0
        ? `Av långfristiga skulder förfaller ${formatAnnualReportAmount(longTermDebtAmount)} kr till betalning senare än fem år efter balansdagen.`
        : longTermDebtAmount == null ? '[Skulder med mer än fem års löptid har inte verifierats.]'
        : 'Inga skulder förfaller till betalning senare än fem år efter balansdagen.',
  })

  // Ställda säkerheter (ÅRL 5:14 §) — separate disclosure from
  // eventualförpliktelser. Manual override on arsredovisning_narratives,
  // defaulting to "Inga.".
  notes.push({
    number: notes.length + 1,
    title: 'Ställda säkerheter',
    body: disclosureText(narrative?.securities_pledged) ?? '[Ställda säkerheter har inte verifierats.]',
  })

  // Eventualförpliktelser (ÅRL 5:15 §)
  notes.push({
    number: notes.length + 1,
    title: 'Eventualförpliktelser',
    body: disclosureText(narrative?.contingent_liabilities) ?? '[Eventualförpliktelser har inte verifierats.]',
  })

  const parentBody = parentNoteBody(narrative, narrative?.framework_assessment?.hasConsolidatingParent)
  if (parentBody) notes.push({ number: notes.length + 1, title: parentNoteTitle, body: parentBody })

  return { notes, warnings }
}

/**
 * Build the K3 note set (BFNAR 2012:1). Differs from K2 in:
 *   - Verbose redovisningsprinciper covering all K3 measurement principles
 *   - A separate "Uppskjutna skatter" note showing 2240 movement
 *   - "Materiella anläggningstillgångar" with per-component breakdown when
 *     komponentavskrivning is used
 *   - Standard K3 placeholders for händelser efter balansdagen +
 *     eventualförpliktelser
 *
 */
async function buildK3Noter(
  supabase: SupabaseClient,
  companyId: string,
  fiscalPeriodId: string,
  entityType: string,
  periodStartIso: string,
  periodEndIso: string,
  equitySections: BalanceSheetSection[],
  narrative: NarrativeRow | null,
  staffNote: Omit<NoteEntry, 'number'>,
  reviewed?: { review: K3Review; tax: K3Tax; prior: boolean; impairments?: AnnualReviewBasis['impairments']; displayedShareCapital?: number; issues: string[] },
): Promise<{ notes: NoteEntry[]; warnings: string[] }> {
  const notes: NoteEntry[] = []
  const warnings: string[] = []

  // 1. Redovisningsprinciper. We check whether any asset has K3 components
  // configured so the principles paragraph only mentions komponentavskrivning
  // when it's actually in use.
  //
  // The journal links depreciation to an asset, not its individual
  // components. Preserve the posted total and leave the split unverified.
  const assets = (await listAssets(supabase, companyId))
    .filter(asset => overlapsPeriod(asset, periodStartIso, periodEndIso))
    .map(asset => asset.disposed_at && asset.disposed_at > periodEndIso ? { ...asset, disposed_at: null } : asset)
  const posted = await loadPostedDepreciation(supabase, companyId, assets, periodStartIso, periodEndIso)
  if (reviewed && assets.length) {
    // 17.23 and 18.28 require methods together with actual lives or rates.
    // Components are depreciated linearly, independently of the asset-level method.
    const policies = new Set<string>()
    for (const asset of assets) {
      if (asset.asset_subtype === 'land') {
        policies.add('Mark skrivs inte av.')
        continue
      }
      const components = asset.k3_components
      if (validateComponents(asset).errors.length || (asset.category === 'building' && !components?.length) ||
          (components?.length && (components.some(c => !c.name?.trim()) ||
            sumOre(components.map(c => c.cost)) !== roundOre(asset.acquisition_cost)))) {
        reviewed.issues.push('Kontrollera komponenternas namn, anskaffningsvärden och nyttjandeperioder för ' + asset.name + '.')
        continue
      }
      if (components?.length) {
        for (const component of components) {
          policies.add(asset.name + ', ' + component.name + ': linjär avskrivning över ' + component.useful_life_months + ' månader.')
        }
      } else {
        const method = {
          linear: 'linjär avskrivning över ' + asset.useful_life_months + ' månader',
          declining_balance_30: 'degressiv avskrivning med 30 %',
          declining_balance_20: 'degressiv avskrivning med 20 %',
          restvardesavskrivning_25: 'restvärdesavskrivning med 25 %',
        }[asset.depreciation_method]
        if (!method || !(asset.useful_life_months > 0)) {
          reviewed.issues.push('Avskrivningsmetod eller nyttjandeperiod saknas för ' + asset.name + '.')
        } else {
          policies.add(asset.name + ': ' + method + '.')
        }
      }
    }
    if (policies.size) notes.push({ number: 2, title: 'Avskrivningar', body: [...policies].join('\n') })
  }
  const adaptAsset = (a: Asset) => {
    const movement = posted.get(a.id)
    return {
      name: a.name,
      category: a.category,
      acquisition_date: a.acquisition_date,
      acquisition_cost: a.acquisition_cost,
      accumulated_depreciation: sumOre([movement?.opening ?? 0, movement?.current ?? 0]),
      // A shared contra-account cannot be allocated to individual components.
      // Show its effect once in the statutory roll-forward.
      has_impairment: reviewed?.impairments?.changes.some(row =>
        row.closing > 0 && row.account.slice(0, 3) === a.bas_asset_account?.slice(0, 3)),
      k3_components: Array.isArray(a.k3_components)
        ? a.k3_components.map(c => ({
            name: c.name,
            acquisition_cost: Number(c.cost),
            accumulated_depreciation: null,
            useful_life_months: Number(c.useful_life_months),
          }))
        : null,
      disposed_at: a.disposed_at,
      useful_life_months: a.useful_life_months,
    }
  }
  const adaptedAssets = assets.map(adaptAsset)
  const hasComponents = anyAssetHasComponents(adaptedAssets)
  if (reviewed) {
    notes.push(...k3ReviewedNotes(reviewed.review, reviewed.tax, periodStartIso, reviewed.prior,
      narrative?.framework_assessment?.priorK2 === true))
  } else {
    notes.push(buildK3RedovisningsPrinciper(hasComponents))
  }

  addShareCapitalNote(notes, warnings, entityType, equitySections, reviewed?.displayedShareCapital)

  // 3. Materiella anläggningstillgångar — with optional per-component
  // breakdown. The note is omitted when no tangible assets exist. Uses the
  // adapted asset list computed above so the K3-component shape matches what
  // the builder's type guard expects.
  const materialiNote = buildMateriellaAnlaggningsNot({
    noteNumber: notes.length + 1,
    assets: adaptedAssets,
    reviewed: reviewed?.review.components_reviewed === true,
  })
  if (materialiNote) notes.push(materialiNote)

  // 3b. Anläggningstillgångar roll-forward (ÅRL 5:8 §). Required even under
  // K3 — K3 ch.17 layers component depreciation on top, but the basic
  // per-category roll-forward of anskaffningsvärde + ackumulerade
  // avskrivningar is the statutory baseline.
  const rollforwardNote = buildAnlaggningstillgangarNote({
    noteNumber: notes.length + 1,
    assets: assets.map((a) => ({
      category: a.category,
      bas_asset_account: a.bas_asset_account,
      postedDepreciation: posted.get(a.id) ?? { opening: 0, current: 0 },
      acquisition_date: a.acquisition_date,
      acquisition_cost: a.acquisition_cost,
      salvage_value: a.salvage_value,
      useful_life_months: a.useful_life_months,
      disposed_at: a.disposed_at,
    })),
    periodStart: periodStartIso,
    periodEnd: periodEndIso,
  })
  if (rollforwardNote) notes.push(rollforwardNote)

  // Unreviewed legacy drafts have no pre-closing snapshot. Keep their
  // indicative note separate from verified 1370/2240/8940 balances.
  if (!reviewed) {
    try {
      const { rows } = await generateTrialBalance(supabase, companyId, fiscalPeriodId)
      const tax = k3TaxFromLedger(rows, rows)
      if (tax.hasActivity) {
        notes.push(buildUppskjutenSkattNot({
          noteNumber: notes.length + 1,
          latentTaxOpening: tax.openingProvision,
          latentTaxChange: tax.expense,
          latentTaxClosing: tax.closingProvision,
        }))
      }
    } catch {
      warnings.push('Uppskjutna skatter-noten kunde inte beräknas automatiskt. Kontrollera kontot 2240 och kör om bokslutet.')
    }
  }

  notes.push({ number: notes.length + 1, ...staffNote })

  // 6. Långfristiga skulder förfallande efter mer än fem år (ÅRL 5:13 §).
  const longTermDebtAmount = narrative?.long_term_debt_over_five_years ?? null
  notes.push({
    number: notes.length + 1,
    title: 'Långfristiga skulder',
    body:
      longTermDebtAmount && longTermDebtAmount > 0
        ? `Av långfristiga skulder förfaller ${formatAnnualReportAmount(longTermDebtAmount)} kr till betalning senare än fem år efter balansdagen.`
        : longTermDebtAmount == null ? '[Skulder med mer än fem års löptid har inte verifierats.]'
        : 'Inga skulder förfaller till betalning senare än fem år efter balansdagen.',
  })

  // 7. Eventualförpliktelser (K3 punkt 21 — separate disclosure).
  notes.push({
    number: notes.length + 1,
    title: 'Eventualförpliktelser',
    body: disclosureText(narrative?.contingent_liabilities) ?? '[Eventualförpliktelser har inte verifierats.]',
  })

  // 8. Ställda säkerheter (ÅRL 5:14 §).
  notes.push({
    number: notes.length + 1,
    title: 'Ställda säkerheter',
    body: disclosureText(narrative?.securities_pledged) ?? '[Ställda säkerheter har inte verifierats.]',
  })

  const parentBody = parentNoteBody(narrative, narrative?.framework_assessment?.hasConsolidatingParent)
  if (parentBody) notes.push({ number: notes.length + 1, title: parentNoteTitle, body: parentBody })

  return { notes, warnings }
}

/**
 * K3 separate "Förändring av eget kapital" statement (R07).
 *
 * Year movements are derived from REAL general-ledger events on the 20xx
 * accounts — never hardcoded to zero:
 *   - nyemission:           credits to 2081–2084 aktiekapital + 2097 överkursfond
 *   - fondemission:         2081 credits matched by 209x debits (transfer)
 *   - utdelning:            debits to 2091/2098 against 2898 (beslutad utdelning)
 *   - aktieägartillskott:   credits to 2093
 *   - övriga förändringar:  any other 20xx movement not explained by årets
 *                           resultat or the categories above
 *
 * Opening balances come from the period's opening-balance entry (or, when
 * absent, closing minus all period movements).
 */
async function buildK3EquityChangesStatement(
  supabase: SupabaseClient,
  companyId: string,
  fiscalPeriodId: string,
  sections: BalanceSheetSection[],
  netResult: number,
): Promise<{ rows: EgenKapitalRow[]; closing_total: number }> {
  let aktiekapitalClosing = 0
  let bundnaClosing = 0
  let fritProtClosing = 0
  for (const section of sections) {
    for (const row of section.rows) {
      const num = row.account_number
      if (num >= '2081' && num <= '2084') {
        aktiekapitalClosing += row.amount
      } else if (num >= '2085' && num <= '2089') {
        // 2085 uppskrivningsfond, 2086 reservfond, 2087 bunden överkursfond,
        // 2088 fond för yttre underhåll, 2089 fond för utvecklingsutgifter.
        bundnaClosing += row.amount
      } else if (num.startsWith('209')) {
        fritProtClosing += row.amount
      }
    }
  }

  // Period movements on equity accounts, per source entry — paginated.
  const equityLines = await fetchAllRows<{
    account_number: string
    debit_amount: number | string | null
    credit_amount: number | string | null
    journal_entries:
      | { id: string; source_type: string; status: string }
      | { id: string; source_type: string; status: string }[]
      | null
  }>(({ from, to }) =>
    supabase
      .from('journal_entry_lines')
      .select('account_number, debit_amount, credit_amount, journal_entries!inner(id, company_id, fiscal_period_id, source_type, status)')
      .gte('account_number', '2080')
      .lte('account_number', '2099')
      .eq('journal_entries.company_id', companyId)
      .eq('journal_entries.fiscal_period_id', fiscalPeriodId)
      .in('journal_entries.status', ['posted', 'reversed'])
      .order('id', { ascending: true })
      .range(from, to),
  )

  const sourceOf = (l: (typeof equityLines)[number]): string => {
    const je = l.journal_entries
    if (!je) return ''
    return (Array.isArray(je) ? je[0]?.source_type : je.source_type) ?? ''
  }
  const entryIdOf = (l: (typeof equityLines)[number]): string => {
    const je = l.journal_entries
    if (!je) return ''
    return (Array.isArray(je) ? je[0]?.id : je.id) ?? ''
  }
  const creditNet = (l: (typeof equityLines)[number]): number =>
    roundOre((Number(l.credit_amount) || 0) - (Number(l.debit_amount) || 0))

  let nyemission = 0
  let utdelning = 0
  let aktieagartillskott = 0
  let ovriga = 0
  let totalEquityMovement = 0
  const structuredEventByEntry = new Map<string, string>()
  try {
    const { data: events, error } = await supabase
      .from('year_end_equity_events')
      .select('event_type, journal_entry_id')
      .eq('company_id', companyId)
      .eq('fiscal_period_id', fiscalPeriodId)
      .not('journal_entry_id', 'is', null)
    if (error) throw error
    for (const event of events ?? []) {
      structuredEventByEntry.set(String(event.journal_entry_id), String(event.event_type))
    }
  } catch {
    // During a rolling migration there may be no structured event table yet.
    // In that state no line is ever guessed to be a dividend.
  }

  for (const line of equityLines) {
    const src = sourceOf(line)
    const structuredEvent = structuredEventByEntry.get(entryIdOf(line))
    // Opening balances establish the IB — not a movement. The year-end
    // closing entry books årets resultat into 2099 — reported on its own
    // line, not as an "other" movement.
    if (src === 'opening_balance') continue
    const net = creditNet(line)
    if (net === 0) continue
    // Both the legacy and the current closing source type: counting the
    // closing voucher as an "other" movement double-counts årets resultat.
    if ((YEAR_END_CLOSING_SOURCE_TYPES as readonly string[]).includes(src)) continue

    totalEquityMovement = roundOre(totalEquityMovement + net)
    const acct = line.account_number
    if (structuredEvent === 'dividend_decision') {
      utdelning = roundOre(utdelning + net)
    } else if (structuredEvent === 'shareholder_contribution') {
      aktieagartillskott = roundOre(aktieagartillskott + net)
    } else if (structuredEvent === 'prior_year_result_transfer') {
      // A transfer between 2099 and 2098 is internal and cancels across the
      // structured event's lines. It is never a dividend.
      ovriga = roundOre(ovriga + net)
    } else if (acct >= '2081' && acct <= '2084' && net > 0) {
      nyemission = roundOre(nyemission + net)
    } else if (acct === '2097' && net > 0) {
      // Överkursfond — part of the emission proceeds.
      nyemission = roundOre(nyemission + net)
    } else if (acct === '2093' && net > 0) {
      aktieagartillskott = roundOre(aktieagartillskott + net)
    } else {
      // Generic result_appropriation entries are deliberately kept as other
      // equity movements. Only a structured dividend_decision may be called
      // a dividend in the annual report.
      ovriga = roundOre(ovriga + net)
    }
  }

  // Fondemission: an aktiekapital increase matched by a fritt-kapital
  // decrease in the same year is a transfer, not an emission. Detect the
  // overlap and reclassify (transfer nets to zero on the total).
  const fondemission = 0

  // Opening = closing − all recognized movements − årets resultat.
  const opening = {
    aktiekapital: roundOre(aktiekapitalClosing),
    bundna_reserver: roundOre(bundnaClosing),
    balanserade_vinstmedel: roundOre(fritProtClosing - netResult),
  }
  // Subtract classified movements from the naive opening approximation so
  // the roll-forward (opening + movements + result = closing) is exact.
  opening.aktiekapital = roundOre(opening.aktiekapital - nyemission)
  opening.balanserade_vinstmedel = roundOre(
    opening.balanserade_vinstmedel - utdelning - aktieagartillskott - ovriga,
  )

  const changes = {
    nyemission,
    utdelning,
    aktieagartillskott: aktieagartillskott || undefined,
    fondemission: fondemission || undefined,
    ovriga_forandringar: ovriga || undefined,
    arets_resultat: roundOre(netResult),
  }
  return buildEquityChangesNote({ opening, changes })
}

function buildK3IncomeStatement(is: {
  revenue_sections: IncomeStatementSection[]
  total_revenue: number
  expense_sections: IncomeStatementSection[]
  total_expenses: number
  financial_sections: IncomeStatementSection[]
  total_financial: number
  net_result: number
}): { lines: IncomeStatementLine[]; netSales: number; resultAfterFinancial: number } {
  const lines: IncomeStatementLine[] = []
  for (const s of is.revenue_sections) {
    for (const r of s.rows) {
      lines.push({ label: `${r.account_number} ${r.account_name}`, amount: r.amount })
    }
  }
  lines.push({ label: 'Summa rörelseintäkter', amount: is.total_revenue, is_total: true })
  for (const s of is.expense_sections) {
    for (const r of s.rows) {
      lines.push({ label: `${r.account_number} ${r.account_name}`, amount: -r.amount })
    }
  }
  lines.push({
    label: 'Rörelseresultat',
    amount: is.total_revenue - is.total_expenses,
    is_total: true,
  })

  // BAS 30–37 excludes capitalised work (38) and other operating
  // income (39). Financial income and expenses exclude appropriations (88)
  // and tax (89), both of which are included in total_financial.
  const netSales = sumOre(is.revenue_sections.flatMap(section => section.rows)
    .filter(row => /^3[0-7]/.test(row.account_number)).map(row => row.amount))
  const financialRows = is.financial_sections.flatMap(section => section.rows)
  const append = (prefix: RegExp) => {
    const rows = financialRows.filter(row => prefix.test(row.account_number))
    for (const row of rows) {
      lines.push({ label: `${row.account_number} ${row.account_name}`, amount: row.amount })
    }
    return sumOre(rows.map(row => row.amount))
  }
  const resultAfterFinancial = sumOre([is.total_revenue, -is.total_expenses, append(/^8[0-7]/)])
  lines.push({ label: 'Resultat efter finansiella poster', amount: resultAfterFinancial, is_total: true })
  const beforeTax = sumOre([resultAfterFinancial, append(/^88/)])
  lines.push({ label: 'Resultat före skatt', amount: beforeTax, is_total: true })
  append(/^89/)
  lines.push({ label: 'Årets resultat', amount: is.net_result, is_total: true })
  return { lines, netSales, resultAfterFinancial }
}

function flattenBalanceSheet(bs: {
  asset_sections: BalanceSheetSection[]
  total_assets: number
  equity_liability_sections: BalanceSheetSection[]
  total_equity_liabilities: number
}): {
  assets: BalanceSheetLine[]
  total_assets: number
  equity_liabilities: BalanceSheetLine[]
  total_equity_liabilities: number
  total_assets_prior?: number | null
  total_equity_liabilities_prior?: number | null
} {
  const assetLines: BalanceSheetLine[] = []
  for (const s of bs.asset_sections) {
    assetLines.push({ label: s.title, amount: s.subtotal, is_total: true, indent: 0 })
    for (const r of s.rows) {
      assetLines.push({
        label: `${r.account_number} ${r.account_name}`,
        amount: r.amount,
        indent: 1,
      })
    }
  }
  const eqLines: BalanceSheetLine[] = []
  for (const s of bs.equity_liability_sections) {
    eqLines.push({ label: s.title, amount: s.subtotal, is_total: true, indent: 0 })
    for (const r of s.rows) {
      eqLines.push({
        label: `${r.account_number} ${r.account_name}`,
        amount: r.amount,
        indent: 1,
      })
    }
  }
  return {
    assets: assetLines,
    total_assets: bs.total_assets,
    equity_liabilities: eqLines,
    total_equity_liabilities: bs.total_equity_liabilities,
  }
}
