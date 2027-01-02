import { ledgerReviewProblems } from './ledger-review'
import { dispositionProblem, formatProfitDispositionText } from './disposition'
import { k2TransitionProblem, transitionNoteProblem } from './k2-transition'
import { parentDisclosureProblem, parentNoteProblem } from './parent-disclosure'
import { disclosureText } from './disclosure-checks'
import { fiscalPeriodProblem } from '@/lib/bookkeeping/validate-period-duration'
import { missingOverviewRow, hasDigitalOverviewValues } from './overview'
import { annualPeriodLabel, roundAnnualReportAmount } from './format'
import { annotationProblems, assetPostFor, assetPosts } from './note-references'
import { k2EquityRatio } from './k2-equity-ratio'
import { assessFramework } from './framework-assessment'
import { expectedK2PdfStatements } from '../formal-report/k2-model'
import { roundOre, sumOre } from '@/lib/money'
import { computeK2Totals, K2_BR_MAPPINGS, K2_RR_MAPPINGS, type K2MappingResult } from '../ixbrl/k2-mapper'
import type { IxbrlArsredovisningInput } from '../ixbrl/types'
import { assetRollforwardBody } from './anlaggningstillgangar-note'
import type { ArsredovisningData, FlerarsoversiktRow, NoteEntry } from './types'

type Model = Pick<K2MappingResult, 'rr' | 'br' | 'totals' | 'sourceDifferences' | 'assetBasis'>
type Column = 'current' | 'previous'
type Problem = { code: string; message: string }
const kr = (n: number) => annualPeriodLabel(n.toLocaleString('sv-SE')) + ' kr'

// An incomplete comparison can have empty totals but populated detail lines.
// Even an explicit zero requires a prior period in the final report.
export function hasPriorAmounts(model: Model): boolean {
  return [model.rr, model.br, model.totals].some(rows =>
    Object.values(rows).some(amount => amount?.previous != null))
}

/** Independently sum concepts. A total copied twice (node + totals) is not evidence of balance. */
export function columnProblems(model: Model, column: Column, year: string, overview?: FlerarsoversiktRow): Problem[] {
  const { rr, br, totals } = model
  const problems: Problem[] = []
  const exact = model.sourceDifferences?.[column]
  const assets = totals.tillgangar?.[column]
  const debts = totals.egetKapitalSkulder?.[column]
  if (assets != null && debts != null && assets !== debts) {
    problems.push({ code: 'K2_BALANCE_DIFFERENCE', message:
      `${year}: tillgångar ${kr(assets)} mot eget kapital och skulder ${kr(debts)}. Differens ${kr(assets - debts)}.` })
  }

  if (exact?.balance && assets === debts) {
    problems.push({ code: 'K2_BALANCE_DIFFERENCE', message:
      `${year}: balansräkningen skiljer med ${kr(exact.balance)} före avrundning till hela kronor.` })
  }

  const missing = [
    ...K2_RR_MAPPINGS.filter(m => !Number.isFinite(rr[m.concept]?.[column])),
    ...K2_BR_MAPPINGS.filter(m => !Number.isFinite(br[m.concept]?.[column])),
  ]
  if (missing.length) {
    problems.push({ code: 'K2_MISSING_AMOUNTS', message:
      `${year}: belopp saknas för ${missing.length} poster, bland annat ${missing[0].concept}.` })
    return problems
  }
  const recomputed = computeK2Totals(rr, br)
  for (const key of Object.keys(recomputed) as (keyof typeof recomputed)[]) {
    const expected = recomputed[key][column]
    if (expected !== totals[key]?.[column]) {
      problems.push({ code: 'K2_SUM_MISMATCH', message:
        `${year}: ${key} stämmer inte med raderna. Beräknad summa ${kr(expected ?? 0)}.` })
    }
  }
  if (totals.aretsResultat?.[column] !== br.AretsResultatEgetKapital[column]) {
    problems.push({ code: 'K2_YEAR_RESULT_MISMATCH', message: `${year}: årets resultat stämmer inte mellan resultat- och balansräkningen (2099).` })
  } else if (exact?.result) {
    problems.push({ code: 'K2_YEAR_RESULT_MISMATCH', message:
      `${year}: årets resultat avviker från konto 2099 med ${kr(exact.result)} före avrundning till hela kronor.` })
  }
  if (!overview || overview.data_missing || overview.year !== year ||
      !Number.isFinite(overview.net_revenue) || !Number.isFinite(overview.result_after_financial) ||
      roundAnnualReportAmount(overview.net_revenue) !== rr.Nettoomsattning[column] ||
      roundAnnualReportAmount(overview.result_after_financial) !== totals.resultatEfterFinansiellaPoster?.[column]) {
    problems.push({ code: 'K2_OVERVIEW_MISMATCH', message:
      `${year}: kontrollera flerårsöversikten. Nettoomsättning ska vara ${kr(rr.Nettoomsattning[column] ?? 0)} och resultat efter finansiella poster ${kr(recomputed.resultatEfterFinansiellaPoster[column] ?? 0)}.` })
  }
  const ratio = k2EquityRatio(
    recomputed.tillgangar[column] ?? 0,
    recomputed.egetKapital[column] ?? 0,
    recomputed.obeskattadeReserver[column] ?? 0,
  )
  if (overview && !overview.data_missing && overview.soliditet_pct !== ratio) {
    const expected = ratio === null ? 'sakna värde vid noll balansomslutning' : 'vara ' + annualPeriodLabel(ratio.toLocaleString('sv-SE')) + ' %'
    problems.push({ code: 'K2_EQUITY_RATIO_MISMATCH', message:
      `${year}: soliditeten i flerårsöversikten ska ${expected}. Kontrollera eget kapital, obeskattade reserver och tillgångar.` })
  }
  return problems
}

export function assetProblems(model: Model, notes: NoteEntry[]): Problem[] {
  const problems: Problem[] = []
  const matching = notes.filter(note => note.asset_rollforward || (!note.annotation && note.title === 'Anläggningstillgångar'))
  const rows = matching[0]?.asset_rollforward ?? []
  if (matching.length && (matching.length !== 1 || !rows.length || matching[0].body !== assetRollforwardBody(rows))) {
    problems.push({ code: 'K2_ASSET_SOURCE', message: 'Anläggningsnoten saknar ett entydigt underlag för avstämning.' })
  }
  for (const row of rows) {
    if (!assetPostFor(row)
        || roundOre(row.ibAnskaffning + row.tillkommande - row.avgaende) !== row.ubAnskaffning
        || roundOre(row.ibAck + row.aretsAvskrivning - row.avgaendeAck) !== row.ubAck
        || (row.impairment && roundOre(row.impairment.opening + row.impairment.change) !== row.impairment.closing)
        || roundOre(row.ubAnskaffning - row.ubAck - (row.impairment?.closing ?? 0)) !== row.ubRedovisat) {
      problems.push({ code: 'K2_ASSET_MOVEMENT', message: `Anläggningsnoten för ${row.category} går inte att stämma av. Kontrollera anskaffningar, avyttringar och avskrivningar.` })
    }
  }
  for (const post of assetPosts) {
    const matchingRows = rows.filter(row => assetPostFor(row) === post)
    const accounts = post.ranges.map(r => `${r.start}–${r.end}`).join(', ')
    const ib = sumOre(matchingRows.map(row => row.ibAnskaffning - row.ibAck - (row.impairment?.opening ?? 0)))
    const ub = sumOre(matchingRows.map(row => row.ubRedovisat))
    for (const column of ['current', 'previous'] as const) {
      if (column === 'previous' && model.totals.tillgangar.previous == null) continue
      const balance = model.br[post.concept]?.[column] ?? 0
      const source = model.assetBasis?.[post.concept]?.[column]
      const exact = column === 'current' ? ub : ib
      const value = roundAnnualReportAmount(exact)
      const label = column === 'current' ? 'utgående' : 'ingående'
      if (source != null && source !== exact) {
        problems.push({ code: 'K2_ASSET_BALANCE_MISMATCH', message:
          `Anläggningsnot ${accounts}, ${label} värde ${kr(exact)} mot balansräkningens ${kr(source)} före avrundning. Differens ${kr(roundOre(exact - source))}.` })
      } else if (balance !== value) {
        problems.push({ code: 'K2_ASSET_BALANCE_MISMATCH', message:
          `Anläggningsnot ${accounts}, ${label} värde ${kr(value)} mot balansräkningens ${kr(balance)}. Differens ${kr(value - balance)}.` })
      }
    }
  }
  return problems
}

function periodLabelProblems(rows: { year: string }[]): Problem[] {
  const labels = rows.map(row => annualPeriodLabel(row.year))
  if (labels.includes('') || new Set(labels).size !== labels.length) {
    return [{ code: 'K2_OVERVIEW_PERIOD', message: 'Varje år i flerårsöversikten behöver ett eget, tydligt periodnamn.' }]
  }
  return []
}

// ÅRL 2 kap. 5 §. The ordinary board/CEO signing workflow does not
// cover a liquidator. Do not silently treat an old snapshot as a "no".
export function liquidationProblem(data: ArsredovisningData): Problem | null {
  if (data.company.in_liquidation === false) return null
  if (data.company.in_liquidation === true) return {
    code: 'LIQUIDATION_MANUAL_REVIEW',
    message: 'Vid likvidation kan endast utkast skapas. Låt likvidatorn granska redovisningen och underskrifterna.',
  }
  return {
    code: 'LIQUIDATION_STATUS_REQUIRED',
    message: 'Ange om bolaget är i likvidation och spara svaret innan årsredovisningen färdigställs.',
  }
}

// A saved narrative takes precedence over the live proposal. Compare the
// generated monetary sentences, without parsing arbitrary Swedish prose or
// confusing the board's statement with the separate AGM decision.
function staleGeneratedProposal(data: ArsredovisningData) {
  const proposal = data.approved_disposition
  const model = data.formal_report
  if (data.accounting_framework !== 'k2') return false
  const monetaryText = (text: string) => annualPeriodLabel(text).split(' Styrelsens yttrande över den föreslagna vinstutdelningen:')[0]
  const saved = monetaryText(data.forvaltningsberattelse.resultatdisposition ?? '')
  if (!saved.startsWith('Till årsstämmans förfogande står följande medel (kr):')) return false
  if (!proposal || !model) return true
  if (data.generated_disposition_text && saved !== monetaryText(data.generated_disposition_text)) return true
  const expected = formatProfitDispositionText({
    currentYearResult: proposal.current_year_result,
    availableFunds: proposal.free_equity,
    dividend: proposal.proposed_dividend,
    carriedForward: proposal.carried_forward,
    overkursfond: model.br.Overkursfond?.current ?? 0,
    amountPerShare: null,
    boardStatement: null,
  }, model)
  // Older snapshots only contain the approved totals, not a per-share rate.
  const comparable = saved.replace(/ \([0-9 ]+ kr per aktie\) delas ut/, ' delas ut')
  return comparable !== monetaryText(expected)
}

// ÅRL 3:5 and K2 3.10 concern the immediately preceding fiscal year.
// K2 5.5 requires the three preceding years in the multi-year overview.
// ISO calendar dates use UTC so leap days and DST do not change adjacency.
export function directlyPrecedes(start: string | undefined, end: string | undefined, currentStart: string): boolean {
  return !!start && !!end && !fiscalPeriodProblem(start, end)
    && Date.parse(currentStart) - Date.parse(end) === 86_400_000
}

export function annualIntegrityProblems(data: ArsredovisningData): Problem[] {
  const model = data.formal_report
  const rows = data.forvaltningsberattelse.flerarsoversikt
  const problems: Problem[] = [...annotationProblems(data.noter), ...ledgerReviewProblems(data)]
  if (data.forvaltningsberattelse.egen_kapital_changes?.some(row => /manuell granskning|ej klassificerad/i.test(row.label))) {
    problems.push({ code: 'EQUITY_ROLLFORWARD_UNEXPLAINED',
      message: 'Förändringen av eget kapital innehåller en ej klassificerad rörelse.' })
  }
  const liquidation = liquidationProblem(data)
  if (liquidation) problems.push(liquidation)
  if (!disclosureText(data.forvaltningsberattelse.resultatdisposition)) {
    problems.push({ code: 'ACC-DISP', message: 'Styrelsens förslag till resultatdisposition saknas.' })
  }
  if (data.approved_disposition && model) {
    const message = dispositionProblem(data.approved_disposition, model)
    if (message) problems.push({ code: 'ACC-DISP', message })
  }
  if (staleGeneratedProposal(data)) {
    problems.push({
      code: 'ACC-DISP',
      message: 'Den sparade resultatdispositionen kan inte stämmas av mot ett godkänt förslag i hela kronor. Kontrollera förslaget och spara rätt text.',
    })
  }
  // K2 5.5 requires up to three prior years. The two-year eligibility
  // review alone cannot distinguish a third year from an incomplete import.
  const answers = data.framework_assessment
  const established = data.accounting_framework === 'k2' && answers?.history === 'established'
  const needsFourth = established && (answers.overviewHistory === 'fourth_or_later' || rows.some(row => row.earlier_year_missing))
  if (rows.some(missingOverviewRow) || (established && rows.length < (needsFourth ? 4 : 3))) {
    problems.push({ code: 'MULTI_YEAR_DATA_MISSING', message:
      needsFourth && rows.length < 4
        ? 'Flerårsöversikten ska innehålla årets och de tre föregående årens nyckeltal. Komplettera de tidigare räkenskapsåren och verifiera jämförelsetalen.'
        : 'Flerårsöversikten saknar verifierat underlag för ett eller flera räkenskapsår. Kontrollera jämförelsetalen och att åren följer på varandra utan glapp eller överlapp.' })
  } else if (established && rows.length === 3 && answers.overviewHistory !== 'third') {
    problems.push({ code: 'K2_OVERVIEW_HISTORY', message:
      'Flerårsöversikten innehåller tre år. Ange om detta är bolagets tredje räkenskapsår eller ett senare år.' })
  } else if (established && rows.length >= 4 && answers.overviewHistory === 'third') {
    problems.push({ code: 'K2_OVERVIEW_HISTORY', message:
      'Flerårsöversikten innehåller fyra år. Kontrollera uppgiften om tredje räkenskapsåret.' })
  }
  if (data.accounting_framework !== 'k2') return problems
  const parent = parentDisclosureProblem(data)
  if (parent) problems.push(parent)
  const transition = k2TransitionProblem(data)
  if (transition) problems.push(transition)
  if (!model) return [...problems, {
    code: 'K2_PDF_ROWS', message: 'Rapportmodellen för K2 saknas. PDF-beloppen kan inte verifieras.',
  }]
  problems.push(
    ...columnProblems(model, 'current', data.fiscal_period.name, rows.at(-1)),
    ...assetProblems(model, data.noter),
  )
  // This template always presents net sales (full income statement).
  // BFNAR 2016:10 p. 5.5. Compare adjacent verified years in öre.
  const overview = data.forvaltningsberattelse.flerarsoversikt.slice(-4)
  const varies = overview.some((row, i) => {
    const prior = overview[i - 1]
    if (!prior || missingOverviewRow(row) || missingOverviewRow(prior)) return false
    const base = roundOre(prior.net_revenue_before_rounding ?? prior.net_revenue)
    // A saved overview may only contain whole kronor. The model's source
    // amount belongs to the current year only, never a historical comparison.
    const source = i === overview.length - 1 ? model.sourceNetRevenue : undefined
    const current = roundOre(source ?? row.net_revenue_before_rounding ?? row.net_revenue)
    return roundOre(Math.abs(current - base) * 10) > roundOre(Math.abs(base) * 3)
  })
  // Formatting characters alone can pass trim() but print an empty paragraph.
  const comment = data.forvaltningsberattelse.turnover_comment?.replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, '')
  if (varies && !disclosureText(comment)) {
    problems.push({ code: 'TURNOVER_COMMENT_REQUIRED', message:
      'Kommentera varför nettoomsättningen varierar med mer än 30 procent mellan åren i flerårsöversikten.',
    })
  }

  // Legacy snapshots can omit the entire assessment. Require a fresh decision.
  const decision = answers && assessFramework(answers)
  if (!answers?.history || answers.entity !== 'private_ab' || decision?.status !== 'eligible'
      || decision.auditRequired === null || decision.version !== data.framework_version
      || answers.periodStart !== data.fiscal_period.period_start || answers.periodEnd !== data.fiscal_period.period_end) {
    problems.push({ code:'FRAMEWORK_ASSESSMENT_REQUIRED',
      message:'Slutför kontrollen av K2, regelversion och revisionskrav för räkenskapsåret innan handlingen färdigställs.' })
  }
  problems.push(...periodLabelProblems(rows))
  const hasComparison = model.totals.tillgangar.previous != null
  // A company's first year in Nordklart may be years after incorporation.
  // Never infer an exemption from the absence of an imported period.
  if (answers?.history === 'first' && (data.prior_period || hasPriorAmounts(model) || rows.length > 1)) {
    problems.push({ code: 'K2_COMPARATIVE_HISTORY', message:
      'Uppgiften om första räkenskapsår motsägs av tidigare år i rapporten. Kontrollera företagets historik.' })
  } else if (answers?.history === 'second' && rows.length > 2) {
    problems.push({ code: 'K2_COMPARATIVE_HISTORY', message:
      'Uppgiften om andra räkenskapsår motsägs av minst två tidigare år i flerårsöversikten.' })
  } else if ((answers?.history === 'second' || answers?.history === 'established') && !data.prior_period) {
    problems.push({ code: 'K2_COMPARATIVE_HISTORY', message:
      'Koppla föregående räkenskapsår och verifiera jämförelsetalen innan årsredovisningen färdigställs.' })
  }
  const prior = data.prior_period
  if (prior && (prior.period_start !== undefined || prior.period_end !== undefined)
      && !directlyPrecedes(prior.period_start, prior.period_end, data.fiscal_period.period_start)) {
    problems.push({ code: 'K2_COMPARATIVE_PERIOD', message:
      'Kontrollera jämförelseperiodens datum. Den ska sluta dagen före det aktuella räkenskapsåret.' })
  }
  if (data.prior_period || hasComparison) {
    problems.push(...columnProblems(model, 'previous', data.prior_period?.name ?? 'Jämförelseår', rows.at(-2)))
  }
  // Missing source amounts are already blocking and cannot be projected.
  if (!problems.some(p => p.code === 'K2_MISSING_AMOUNTS' || p.code === 'K2_SUM_MISMATCH')) {
    const expected = expectedK2PdfStatements(model)
    const balance = expected.balansrakning
    const actual = data.balansrakning
    const pairs = [
      [expected.resultatrakning, data.resultatrakning],
      [balance.assets, actual.assets],
      [balance.equity_liabilities, actual.equity_liabilities],
    ] as const
    for (const [source, pdf] of pairs) {
      const wrong = source.find((line, index) => {
        const row = pdf[index]
        return !row || row.label !== line.label || row.amount !== line.amount
          || row.taxonomyConcept !== line.taxonomyConcept || row.is_total !== line.is_total
      })
      if (wrong || source.length !== pdf.length) {
        problems.push({ code: 'K2_PDF_ROWS', message:
          `PDF-raden för ${wrong?.label ?? pdf[source.length]?.label} avviker från rapportmodellen.` })
      }
    }
    if (actual.total_assets !== balance.total_assets || actual.total_equity_liabilities !== balance.total_equity_liabilities) {
      problems.push({ code: 'K2_PDF_ROWS', message: 'Balansräkningens slutsummor i PDF avviker från rapportmodellen.' })
    }
    if (Boolean(data.prior_period) !== hasComparison ||
        (actual.total_assets_prior ?? null) !== balance.total_assets_prior ||
        (actual.total_equity_liabilities_prior ?? null) !== balance.total_equity_liabilities_prior ||
        pairs.some(([source, pdf]) => source.some((line, index) =>
          (pdf[index]?.prior_amount ?? null) !== line.prior_amount))) {
      problems.push({ code: 'K2_COMPARATIVE_ROWS', message: 'Jämförelsekolumnen i PDF avviker från det verifierade underlaget.' })
    }
  }
  return problems
}

export function digitalIntegrityProblems(input: IxbrlArsredovisningInput): Problem[] {
  const rows = input.forvaltningsberattelse.flerarsoversikt
  const problems: Problem[] = [...(input.sourceProblems ?? []), ...periodLabelProblems(rows)]
  if (input.parentDisclosure !== undefined && !problems.some(p => p.code === 'PARENT_DISCLOSURE')) {
    const parent = parentNoteProblem(input.noter, input.parentDisclosure)
    if (parent) problems.push(parent)
  }
  if (input.k2Transition && !problems.some(p => p.code === 'K2_TRANSITION')) {
    const transition = transitionNoteProblem(input.noter, input.k2Transition)
    if (transition) problems.push(transition)
  }
  // A zero total still represents a comparison year. Without period1 and
  // balans1 the writer would omit even nonzero items that cancel each other.
  const prior = input.previousPeriod
  const periods = input.forvaltningsberattelse.flerarsPerioder
  const range = periods[1]
  if (rows.some(row => !hasDigitalOverviewValues(row))) {
    problems.push({ code: 'MULTI_YEAR_DATA_MISSING', message: 'Flerårsöversikten saknar verifierat underlag för ett eller flera räkenskapsår.' })
  }
  if (periods.length !== rows.length || rows.some((_, index) => {
    const year = periods[index]
    if (!year || fiscalPeriodProblem(year.start, year.end)) return true
    if (index === 0) return year.start !== input.period.start || year.end !== input.period.end
    // The comparison year has its own date check and specific error below.
    return index > 1 && !directlyPrecedes(year.start, year.end, periods[index - 1].start)
  })) {
    problems.push({ code: 'K2_OVERVIEW_PERIOD', message: 'Kontrollera datumen i flerårsöversikten. Räkenskapsåren ska följa på varandra utan glapp eller överlapp.' })
  }
  const validComparison = input.isFirstFiscalYear
    ? !prior && !range && rows.length <= 1 && !hasPriorAmounts(input) && input.medelantalAnstallda.previous == null
    : prior && range && prior.start === range.start && prior.end === range.end &&
      directlyPrecedes(prior.start, prior.end, input.period.start)
  if (!validComparison && !problems.some(problem => problem.code === 'K2_COMPARATIVE_PERIOD')) {
    problems.push({ code: 'K2_COMPARATIVE_PERIOD', message: 'Kontrollera jämförelseperioden och dess datum i flerårsöversikten före inlämning.' })
  }
  for (const column of ['current', 'previous'] as const) {
    if (column === 'previous' && input.isFirstFiscalYear && !input.previousPeriod) continue
    const row = rows[column === 'current' ? 0 : 1]
    problems.push(...columnProblems(input, column, row?.year ?? (column === 'current' ? 'Räkenskapsår' : 'Jämförelseår'),
      row && hasDigitalOverviewValues(row) ? { year: row.year, net_revenue: row.nettoomsattning, result_after_financial: row.resultatEfterFinansiellaPoster, soliditet_pct: row.soliditetPct } : undefined))
  }
  if (input.noter.some(note => note.staff_average !== undefined && note.staff_average !== input.medelantalAnstallda.current)) {
    problems.push({ code: 'K2_STAFF_MISMATCH', message: 'Medelantalet anställda avviker från personalnoten.' })
  }
  problems.push(...assetProblems(input, input.noter), ...annotationProblems(input.noter))
  return problems.filter((item, index) => problems.findIndex(other => item.message === other.message) === index)
}
