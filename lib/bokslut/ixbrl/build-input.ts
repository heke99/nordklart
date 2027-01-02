import { signerRoles } from '../arsredovisning/signing-roles'
import { managementEvents } from '../arsredovisning/management-events'
import { dispositionProblem } from '../arsredovisning/disposition'
import { missingOverviewRow } from '../arsredovisning/overview'
import { noteNumbers } from '../arsredovisning/note-references'
import { annualPeriodLabel, normalizeAnnualReportText, roundAnnualReportAmount } from '../arsredovisning/format'
import { unnotedSubsequentEvent } from '../arsredovisning/disclosure-checks'
import { validSignatureDay } from '../arsredovisning/annual-deadlines'
import { stockholmToday } from '@/lib/dates/stockholm'
import { parentNoteBody } from '../arsredovisning/parent-disclosure'
import { k2TransitionText } from '../arsredovisning/k2-transition'
import { annualIntegrityProblems } from '../arsredovisning/k2-integrity'
/**
 * Assemble IxbrlArsredovisningInput for a fiscal period.
 *
 * Reuses the same sources as the PDF builder (buildArsredovisningData) for
 * narrative texts, noter and flerårsöversikt, and adds what iXBRL needs on
 * top: trial balances for BOTH years mapped to risbs concepts
 * (jämförelsesiffror — kontrollera 3006/3007), per-signer dates from the
 * signature flow, and the fastställelseintyg undertecknare.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import { buildArsredovisningData } from '@/lib/bokslut/arsredovisning/build-data'
import { listSignatureRequests } from '@/lib/bokslut/arsredovisning/signature-service'
import { computeMedelantalAnstallda } from '@/lib/salary/medelantal'
import { assertK2FormalReportModel } from '@/lib/bokslut/formal-report/k2-model'
import { resolveEntryPoint } from './taxonomy/entry-points'
import type {
  EgetKapitalForandring,
  FlerarsRow,
  IxbrlArsredovisningInput,
  IxbrlSigner,
  Resultatdisposition,
} from './types'

/** TA §4.3.4–4.3.5: "<leverantör> - <produkt>", version "<huvud>.<revision>". */
export const PROGRAMVARA_NAMN = 'Nordklart'
export const PROGRAMVARA_VERSION = '2026.1'

export interface BuildIxbrlOptions {
  /** Finalisation uses the same server-built report as the PDF. */
  annualReport?: Awaited<ReturnType<typeof buildArsredovisningData>>
  /** Override "today" for deterministic tests (ISO date). */
  todayIso?: string
}

function splitName(fullName: string): { firstName: string; lastName: string } {
  const parts = normalizeAnnualReportText(fullName).trim().split(/\s+/)
  if (parts.length === 1) return { firstName: parts[0], lastName: '' }
  return { firstName: parts.slice(0, -1).join(' '), lastName: parts[parts.length - 1] }
}

export async function buildIxbrlInput(
  supabase: SupabaseClient,
  companyId: string,
  fiscalPeriodId: string,
  options: BuildIxbrlOptions = {},
): Promise<IxbrlArsredovisningInput> {
  const warnings: string[] = []

  // Two TB variants per year (see TrialBalancePair): the FULL trial balance
  // (year-end closing included → 2099 booked, class 3–8 zeroed) drives the
  // BR; the PRE-CLOSING trial balance (excludeYearEndClosing — the same split
  // lib/reports' generateIncomeStatement uses) drives the RR. A single TB can
  // never serve both: with bokslut booked every RR concept would map to 0,
  // without it the BR would not tie.
  const [pdfData, periodRow, signatureRequests, profitDisposition, committedRun] = await Promise.all([
    options.annualReport ?? buildArsredovisningData(supabase, companyId, fiscalPeriodId),
    supabase
      .from('fiscal_periods')
      .select('id, period_start, period_end, previous_period_id')
      .eq('id', fiscalPeriodId)
      .eq('company_id', companyId)
      .single(),
    listSignatureRequests(supabase, companyId, fiscalPeriodId),
    supabase
      .from('year_end_profit_dispositions')
      .select('id, current_year_result, free_equity, proposed_dividend, carried_forward, status')
      .eq('company_id', companyId)
      .eq('fiscal_period_id', fiscalPeriodId)
      .in('status', ['approved', 'locked'])
      .maybeSingle(),
    supabase
      .from('year_end_runs')
      .select('id, status, preview_id')
      .eq('company_id', companyId)
      .eq('fiscal_period_id', fiscalPeriodId)
      .eq('status', 'closed')
      .maybeSingle(),
  ])

  if (periodRow.error || !periodRow.data) throw new Error('Fiscal period not found')
  const period = periodRow.data
  if (pdfData.fiscal_period.id !== period.id || pdfData.fiscal_period.period_start !== period.period_start ||
      pdfData.fiscal_period.period_end !== period.period_end) {
    throw Object.assign(new Error('Räkenskapsperioden i PDF-underlaget stämmer inte med iXBRL-perioden.'), {
      code: 'ANNUAL_REPORT_PERIOD_MISMATCH',
    })
  }
  if (committedRun.error) throw committedRun.error
  if (!committedRun.data?.preview_id) {
    throw Object.assign(new Error('IXBRL_NOT_READY: canonical year-end run is missing'), { code: 'IXBRL_NOT_READY' })
  }
  if (profitDisposition.error) throw profitDisposition.error
  if (!profitDisposition.data) {
    throw Object.assign(new Error('IXBRL_NOT_READY: approved profit disposition is missing'), { code: 'IXBRL_NOT_READY' })
  }

  if (pdfData.accounting_framework !== 'k2') {
    throw new Error(
      'Digital inlämning stöds ännu inte för K3 — generera PDF eller vänta på K3-stödet.',
    )
  }
  const entryPoint = resolveEntryPoint('k2')

  // Previous-period metadata is only used for contexts. All current and
  // comparison values are already locked into the same canonical formal
  // model that projected the PDF rows.
  let previousPeriod: { start: string; end: string } | null = null
  // The PDF may come from a saved report. Never label its amounts with
  // another period if the live link changed between the two reads.
  const priorId = pdfData.prior_period?.id ?? null
  if (period.previous_period_id && period.previous_period_id === priorId) {
    const { data: prev, error: previousPeriodError } = await supabase
      .from('fiscal_periods')
      .select('id, period_start, period_end')
      .eq('id', period.previous_period_id)
      .eq('company_id', companyId)
      .maybeSingle()
    if (previousPeriodError) {
      throw new Error(`Jämförelseperioden kunde inte hämtas: ${previousPeriodError.message}`)
    }
    if (prev && prev.id === priorId) previousPeriod = { start: prev.period_start, end: prev.period_end }
  }

  const mapping = pdfData.formal_report
  try {
    if (!mapping || !Array.isArray(mapping.warnings)) throw new Error('Missing K2 model')
    assertK2FormalReportModel(mapping)
  } catch (cause) {
    throw Object.assign(new Error('Invalid K2 report model', { cause }), { code: 'ANNUAL_REPORT_MODEL_INVALID' })
  }
  warnings.push(...mapping.warnings)

  // ---- flerårsöversikt (reuse PDF rows; whole SEK) -------------------------
  // PDF rows are oldest-first; iXBRL columns newest-first. Each row needs the
  // matching fiscal-period range so the document can declare period2/3 +
  // balans2/3 contexts explicitly.
  const { data: allPeriods, error: periodsError } = await supabase
    .from('fiscal_periods')
    .select('id, name, period_start, period_end')
    .eq('company_id', companyId)
    .order('period_start', { ascending: false })
  if (periodsError) throw new Error(`Flerårsöversiktens perioder kunde inte hämtas: ${periodsError.message}`)
  type Period = { id: string; name: string; period_start: string; period_end: string }
  const periodByName = new Map<string, Period | null>()
  for (const p of (allPeriods ?? []) as Period[]) {
    const label = annualPeriodLabel(p.name)
    if (label) periodByName.set(label, periodByName.has(label) ? null : p)
  }
  const findPeriod = (name: string) => {
    const match = periodByName.get(annualPeriodLabel(name))
    return match?.name === name ? match : null
  }
  const savedPrior = pdfData.prior_period
  const previous = savedPrior && findPeriod(savedPrior.name)
  // Two live queries can agree with one another even after the linked
  // period was edited. Compare them to the dates retained by the report.
  const datesChanged = savedPrior && (savedPrior.period_start !== undefined || savedPrior.period_end !== undefined) &&
    (savedPrior.period_start !== previousPeriod?.start || savedPrior.period_end !== previousPeriod?.end)
  const priorMismatch = datesChanged || priorId !== (period.previous_period_id ?? null) ||
    (priorId !== null && (!previous || previous.id !== priorId ||
      previous.period_start !== previousPeriod?.start || previous.period_end !== previousPeriod?.end))
  if (priorMismatch) previousPeriod = null
  const flerarsoversikt: FlerarsRow[] = []
  const flerarsPerioder: Array<{ start: string; end: string }> = []
  for (const row of [...pdfData.forvaltningsberattelse.flerarsoversikt].reverse()) {
    const match = findPeriod(row.year)
    if (!match) continue // can't tag a year without a known period range
    flerarsoversikt.push(missingOverviewRow(row) ? { year: row.year, data_missing: true } : {
      year: row.year,
      nettoomsattning: roundAnnualReportAmount(row.net_revenue),
      resultatEfterFinansiellaPoster: roundAnnualReportAmount(row.result_after_financial),
      soliditetPct: row.soliditet_pct,
    })
    flerarsPerioder.push({ start: match.period_start, end: match.period_end })
  }
  // Column 0 must be the current period and column 1 the previous one —
  // the document reuses period0/period1 contexts for them. Anything else
  // (e.g. a missed periodByName lookup shifting the rows) means the period
  // chain is inconsistent; drop the table rather than tag amounts against
  // the wrong period.
  const flerarsMisaligned =
    (flerarsPerioder.length > 0 &&
      (flerarsPerioder[0].start !== period.period_start || flerarsPerioder[0].end !== period.period_end)) ||
    (flerarsPerioder.length > 1 &&
      (!previousPeriod || flerarsPerioder[1].start !== previousPeriod.start || flerarsPerioder[1].end !== previousPeriod.end))
  if (flerarsMisaligned) {
    warnings.push(
      'Flerårsöversikten kunde inte knytas till räkenskapsperioderna — tabellen utelämnas ur iXBRL-dokumentet.',
    )
    flerarsoversikt.length = 0
    flerarsPerioder.length = 0
  }
  // Never rewrite the verified annual overview only in iXBRL. Inconsistent
  // source amounts must remain visible in drafts and block both final files.
  const sourceProblems = annualIntegrityProblems(pdfData)
  // Older history can arrive after the PDF data was built. A saved third-year
  // answer cannot explain an extra fiscal year in the company's current list.
  if (pdfData.framework_assessment?.history === 'established' &&
      pdfData.framework_assessment.overviewHistory === 'third' &&
      pdfData.forvaltningsberattelse.flerarsoversikt.length === 3 &&
      ((allPeriods ?? []) as Period[]).filter(p => p.period_end < period.period_start).length >= 3) {
    sourceProblems.push({ code: 'K2_OVERVIEW_HISTORY', message:
      'Det finns ett tidigare räkenskapsår som saknas i flerårsöversikten. Läs in årsredovisningen igen och kontrollera historiken.' })
  }
  if (priorMismatch) {
    sourceProblems.push({ code: 'K2_COMPARATIVE_PERIOD', message: 'Jämförelseperioden i PDF-underlaget stämmer inte med iXBRL. Kontrollera föregående räkenskapsår och dess datum.' })
  }
  if (flerarsMisaligned || flerarsoversikt.length !== pdfData.forvaltningsberattelse.flerarsoversikt.length) {
    sourceProblems.push({ code: 'K2_OVERVIEW_PERIOD', message: 'Flerårsöversikten saknar ett entydigt räkenskapsår i iXBRL.' })
  }

  // ---- eget kapital-förändring ---------------------------------------------
  const br = mapping.br
  const at = (concept: string): { ib: number; ub: number } => ({
    ib: br[concept]?.previous ?? 0,
    ub: br[concept]?.current ?? 0,
  })
  const aktiekapital = at('Aktiekapital')
  const balanserat = at('BalanseratResultat')
  const aretsRes = at('AretsResultatEgetKapital')
  const totalt = {
    ib: mapping.totals.egetKapital.previous ?? 0,
    ub: mapping.totals.egetKapital.current,
  }
  const ovrigaPoster = {
    ib:
      totalt.ib - aktiekapital.ib - balanserat.ib - aretsRes.ib,
    ub:
      totalt.ub - aktiekapital.ub - balanserat.ub - aretsRes.ub,
  }
  // Movement rows are projected from the same verified equity roll-forward
  // that the PDF uses. A residual is never guessed to be a dividend.
  const equityMovements = pdfData.forvaltningsberattelse.egen_kapital_changes.filter(
    (row) => row.row_kind === 'movement' || row.row_kind === 'result',
  )
  const transferRow = equityMovements.find((row) =>
    /omföring av föregående års resultat/i.test(row.label),
  )
  const resultRow = equityMovements.find((row) => row.row_kind === 'result')
  const balanserasINyRakning = transferRow?.balanserat_resultat ?? 0
  // Each concept occurs once per period. Aggregate repeated decisions by
  // type, but do not net contributions against repayments.
  let utdelning = 0
  let erhallnaAktieagartillskott = 0
  let aterbetalningAktieagartillskott = 0
  let ovrigForandringBalanserat = 0
  for (const row of equityMovements) {
    if (row === transferRow || row === resultRow) continue
    const amount = row.balanserat_resultat ?? 0
    if (/^beslutad utdelning$/i.test(row.label) && amount < 0) utdelning -= amount
    else if (/^aktieägartillskott$/i.test(row.label) && amount > 0) erhallnaAktieagartillskott += amount
    else if (/^återbetalning av aktieägartillskott$/i.test(row.label) && amount < 0) aterbetalningAktieagartillskott -= amount
    else ovrigForandringBalanserat += amount
  }
  // The roll-forward also contains unexplained residuals. A change in share
  // capital alone does not establish a new issue, even for an increase.
  let forandringAktiekapital = 0
  const ejKlassificeradeKapitalandringar: number[] = []
  for (const row of equityMovements) {
    const amount = row.aktiekapital ?? 0
    if (amount === 0) continue
    if (amount > 0 && /^nyemission$/i.test(row.label.trim())) forandringAktiekapital += amount
    else ejKlassificeradeKapitalandringar.push(amount)
  }
  if (ejKlassificeradeKapitalandringar.length) {
    sourceProblems.push({
      code: 'K2_SHARE_CAPITAL_MOVEMENT',
      message: 'Aktiekapitalet innehåller en förändring som behöver klassificeras före digital inlämning.',
    })
  }
  const egetKapital: EgetKapitalForandring = {
    aktiekapital,
    balanseratResultat: balanserat,
    aretsResultat: aretsRes,
    totalt,
    ovrigaPoster,
    balanserasINyRakning,
    utdelning,
    erhallnaAktieagartillskott,
    aterbetalningAktieagartillskott,
    forandringAktiekapital,
    ejKlassificeradeKapitalandringar,
    ovrigForandringBalanserat,
    aretsResultatRorelse: resultRow?.arets_resultat ?? aretsRes.ub,
  }

  // ---- resultatdisposition --------------------------------------------------
  // BalanseratResultat is tagged in BR and the eget kapital-table for the
  // same context — the disposition row must carry the identical value
  // (TA §2.7.3), so fri överkursfond (2097) is its own row tagged with the
  // separate Overkursfond concept instead of being folded into balanserat.
  const proposedDividend = Math.max(
    0,
    roundAnnualReportAmount(Number(profitDisposition.data.proposed_dividend) || 0),
  )
  const dispBalanserat = br['BalanseratResultat']?.current ?? 0
  const dispOverkursfond = br['Overkursfond']?.current ?? 0
  const dispArets = br['AretsResultatEgetKapital']?.current ?? 0
  const dispSumma = mapping.totals.frittEgetKapital.current
  const problem = dispositionProblem(profitDisposition.data, mapping)
  if (problem && !sourceProblems.some(item => item.message === problem)) {
    sourceProblems.push({ code: 'ACC-DISP', message: problem })
  }
  if (pdfData.approved_disposition && pdfData.approved_disposition.proposed_dividend !== profitDisposition.data.proposed_dividend) {
    sourceProblems.push({ code: 'ACC-DISP', message: 'Utdelningsförslaget har ändrats sedan PDF-underlaget skapades.' })
  }
  if (proposedDividend > 0 && proposedDividend > dispSumma) {
    warnings.push(
      `Föreslagen utdelning (${proposedDividend} kr) överstiger fritt eget kapital (${dispSumma} kr).`,
    )
  }
  const resultatdisposition: Resultatdisposition = {
    balanseratResultat: dispBalanserat,
    overkursfond: dispOverkursfond,
    aretsResultat: dispArets,
    summa: dispSumma,
    utdelning: proposedDividend,
    balanserasINyRakning: dispSumma - proposedDividend,
    kommentar: pdfData.forvaltningsberattelse.resultatdisposition || null,
  }

  // ---- underskrifter ---------------------------------------------------------
  // Every signature request becomes a signer row (the board must appear in
  // the document), but ONLY actually-signed requests get a date — an unsigned
  // request keeps signedDate null. Legal dates are never fabricated: the
  // missing date renders as an omitted fact in the preview and preflight 1214
  // blocks the submission path until everyone has signed.
  const signedRequests = signatureRequests.filter((request) => request.status === 'signed')
  const today = options.todayIso ?? stockholmToday()
  const signers: IxbrlSigner[] = signatureRequests.map((request) => {
    const { firstName, lastName } = splitName(request.signer_name)
    return {
      firstName,
      lastName,
      role: request.role || null,
      signedDate: request.status === 'signed'
        ? validSignatureDay(request.signed_at, pdfData.fiscal_period.period_end, today) : null,
    }
  })
  if (signers.length === 0) {
    warnings.push(
      'Inga underskrifter är registrerade — årsredovisningen måste skrivas under av styrelsen (och ev. VD) innan inlämning (kontrollera-kod 1107/1201).',
    )
  }
  if (signedRequests.length !== signatureRequests.length) {
    warnings.push('Alla underskriftsförfrågningar är inte signerade ännu.')
  }
  const harVd = signerRoles(signers).hasCEO
  // ---- fastställelseintyg ----------------------------------------------------
  // A missing AGM date is NEVER replaced with today's date — it stays null,
  // the document renders a placeholder and preflight 1103 blocks filing
  // (mirrors Bolagsverket kontrollera 1103).
  const agmDate = pdfData.forvaltningsberattelse.agm_date
  if (!agmDate) {
    warnings.push(
      'Datum för årsstämma saknas — fastställelseintyget kan inte fyllas i (kontrollera-kod 1103).',
    )
  }
  // The certificate belongs to the report. Never substitute a board
  // member or an identity entered only in the transport form.
  const certificateName = pdfData.forvaltningsberattelse.certificate_signer_name?.trim() ?? ''
  const undertecknare = {
    ...splitName(certificateName),
    role: pdfData.forvaltningsberattelse.certificate_signer_role?.trim() ?? '',
  }
  if (!undertecknare.firstName) {
    warnings.push('Undertecknare av fastställelseintyget saknas (kontrollera-kod 1169).')
  }

  // The registered office has its own fact. It must not turn a missing
  // business description into a nonempty one and bypass preflight 1051.
  const city = normalizeAnnualReportText(pdfData.company.city).trim() || null
  let allmant = normalizeAnnualReportText(pdfData.forvaltningsberattelse.description)
  if (city && allmant.trim() && !/säte/i.test(allmant)) {
    allmant = `${allmant}\n\nBolaget har sitt säte i ${city}.`
  }

  // ---- medelantal anställda ---------------------------------------------------
  // The formal report captures both years in one staff-register read.
  // Older drafts may lack one or both values.
  const currentStaff = pdfData.noter.find(note => note.staff_average !== undefined)?.staff_average
  let medelantalAnstallda: { current: number; previous: number | null }
  if (currentStaff != null && (!previousPeriod || pdfData.prior_staff_average != null)) {
    medelantalAnstallda = {
      current: currentStaff,
      previous: previousPeriod ? pdfData.prior_staff_average! : null,
    }
  } else {
    const { data: employees, error } = await supabase.from('employees')
      .select('employment_type, employment_start, employment_end, employment_degree')
      .eq('company_id', companyId)
    if (error) throw error
    medelantalAnstallda = {
      current: currentStaff ?? computeMedelantalAnstallda(employees ?? [], period.period_start, period.period_end),
      previous: previousPeriod
        ? computeMedelantalAnstallda(employees ?? [], previousPeriod.start, previousPeriod.end)
        : null,
    }
  }

  const events = managementEvents(pdfData.forvaltningsberattelse)
  return {
    company: {
      name: normalizeAnnualReportText(pdfData.company.name),
      priorLegalName: normalizeAnnualReportText(pdfData.company.prior_legal_name).trim() || null,
      inLiquidation: pdfData.company.in_liquidation ?? null,
      orgNumber: pdfData.company.org_number,
      city,
    },
    period: { start: period.period_start, end: period.period_end },
    previousPeriod,
    isFirstFiscalYear: pdfData.framework_assessment?.history === 'first' && previousPeriod === null,
    sourceProblems,
    parentDisclosure: parentNoteBody(pdfData.disclosures, pdfData.framework_assessment?.hasConsolidatingParent),
    k2Transition: k2TransitionText(pdfData.framework_assessment, pdfData.framework_version),
    formalReportModelVersion: mapping.modelVersion,
    formalReportMappingVersion: mapping.mappingVersion,
    rr: mapping.rr,
    br: mapping.br,
    assetBasis: mapping.assetBasis,
    totals: mapping.totals,
    forvaltningsberattelse: {
      allmantOmVerksamheten: allmant,
      vasentligaHandelser: [events.events, events.turnover, events.capital].filter(Boolean).join('\n\n'),
      handelserEfterBalansdagen: unnotedSubsequentEvent(pdfData),
      flerarsoversikt,
      flerarsPerioder,
      egetKapital,
      resultatdisposition,
    },
    referencedSubtotals: [
      ...pdfData.resultatrakning, ...pdfData.balansrakning.assets, ...pdfData.balansrakning.equity_liabilities,
    ].flatMap(line => line.is_total && line.taxonomyConcept && noteNumbers(pdfData.noter, line.taxonomyConcept).length
      ? [line.taxonomyConcept] : []),
    noter: pdfData.noter.map(note => ({ ...note })),
    medelantalAnstallda,
    underskrifter: {
      ort: city ?? '',
      dateringsdatum: pdfData.forvaltningsberattelse.report_date ?? null,
      signers,
      harVd,
    },
    faststallelseintyg: {
      arsstammaDatum: agmDate ?? null,
      accountsAdopted: pdfData.forvaltningsberattelse.agm_accounts_adopted === true,
      dispositionDecision: pdfData.forvaltningsberattelse.agm_result_disposition_decision?.trim() || null,
      certificateDate: pdfData.forvaltningsberattelse.certificate_signed_at ?? null,
      signerFirstName: undertecknare.firstName,
      signerLastName: undertecknare.lastName,
      signerRole: undertecknare.role,
      genereratDatum: today,
    },
    programvara: { namn: PROGRAMVARA_NAMN, version: PROGRAMVARA_VERSION },
    entryPointId: entryPoint.id,
    warnings: [...pdfData.warnings, ...warnings],
  }
}
