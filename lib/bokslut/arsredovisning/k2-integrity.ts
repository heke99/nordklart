import { k2EquityRatio } from './k2-equity-ratio'
import { assessFramework } from './framework-assessment'
import { formalIncomeStatementLines, formalBalanceSheetLines } from '../formal-report/k2-model'
import { roundOre, sumOre } from '@/lib/money'
import { computeK2Totals, K2_BR_MAPPINGS, K2_RR_MAPPINGS, type K2MappingResult } from '../ixbrl/k2-mapper'
import type { IxbrlArsredovisningInput } from '../ixbrl/types'
import { assetRollforwardBody } from './anlaggningstillgangar-note'
import type { ArsredovisningData, FlerarsoversiktRow, NoteEntry } from './types'

type Model = Pick<K2MappingResult, 'rr' | 'br' | 'totals'>
type Column = 'current' | 'previous'
type Problem = { code: string; message: string }
const kr = (n: number) => n.toLocaleString('sv-SE').replace(/\s/g, ' ') + ' kr'

/** Independently sum concepts. A total copied twice (node + totals) is not evidence of balance. */
export function columnProblems(model: Model, column: Column, year: string, overview?: FlerarsoversiktRow): Problem[] {
  const { rr, br, totals } = model
  const problems: Problem[] = []
  const assets = totals.tillgangar?.[column]
  const debts = totals.egetKapitalSkulder?.[column]
  if (assets != null && debts != null && assets !== debts) {
    problems.push({ code: 'K2_BALANCE_DIFFERENCE', message:
      `${year}: tillgångar ${kr(assets)} mot eget kapital och skulder ${kr(debts)}. Differens ${kr(assets - debts)}.` })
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
  }
  if (!overview || overview.data_missing || overview.year !== year ||
      !Number.isFinite(overview.net_revenue) || !Number.isFinite(overview.result_after_financial) ||
      Math.round(overview.net_revenue) !== rr.Nettoomsattning[column] ||
      Math.round(overview.result_after_financial) !== totals.resultatEfterFinansiellaPoster?.[column]) {
    problems.push({ code: 'K2_OVERVIEW_MISMATCH', message:
      `${year}: kontrollera flerårsöversikten. Nettoomsättning ska vara ${kr(rr.Nettoomsattning[column] ?? 0)} och resultat efter finansiella poster ${kr(recomputed.resultatEfterFinansiellaPoster[column] ?? 0)}.` })
  }
  const ratio = k2EquityRatio(
    recomputed.tillgangar[column] ?? 0,
    recomputed.egetKapital[column] ?? 0,
    recomputed.obeskattadeReserver[column] ?? 0,
  )
  if (overview && !overview.data_missing && overview.soliditet_pct !== ratio) {
    const expected = ratio === null ? 'sakna värde vid noll balansomslutning' : 'vara ' + ratio.toLocaleString('sv-SE') + ' %'
    problems.push({ code: 'K2_EQUITY_RATIO_MISMATCH', message:
      `${year}: soliditeten i flerårsöversikten ska ${expected}. Kontrollera eget kapital, obeskattade reserver och tillgångar.` })
  }
  return problems
}

// Older registers lack an explicit BAS account. Use the same defaults as
// the register, while respecting company-specific accounts when supplied.
const defaultAccounts: Record<string, string> = {
  immaterial: '1010', building: '1110', land_improvement: '1150', machinery: '1210',
  equipment: '1220', vehicle: '1240', computer: '1250', other_tangible: '1280',
}
const assetPosts = K2_BR_MAPPINGS.filter(m => m.ranges.some(r => r.start >= '1000' && r.start < '1300'))

export function assetProblems(model: Model, notes: NoteEntry[]): Problem[] {
  const problems: Problem[] = []
  const matching = notes.filter(note => note.asset_rollforward || note.title === 'Anläggningstillgångar')
  const rows = matching[0]?.asset_rollforward ?? []
  if (matching.length && (matching.length !== 1 || !rows.length || matching[0].body !== assetRollforwardBody(rows))) {
    problems.push({ code: 'K2_ASSET_SOURCE', message: 'Anläggningsnoten saknar ett entydigt underlag för avstämning.' })
  }
  const postFor = (row: typeof rows[number]) => {
    const account = row.account || defaultAccounts[row.category]
    return assetPosts.find(post => post.ranges.some(range => account >= range.start && account <= range.end))
  }
  for (const row of rows) {
    if (!postFor(row)
        || roundOre(row.ibAnskaffning + row.tillkommande - row.avgaende) !== row.ubAnskaffning
        || roundOre(row.ibAck + row.aretsAvskrivning - row.avgaendeAck) !== row.ubAck
        || roundOre(row.ubAnskaffning - row.ubAck) !== row.ubRedovisat) {
      problems.push({ code: 'K2_ASSET_MOVEMENT', message: `Anläggningsnoten för ${row.category} går inte att stämma av. Kontrollera anskaffningar, avyttringar och avskrivningar.` })
    }
  }
  for (const post of assetPosts) {
    const matchingRows = rows.filter(row => postFor(row) === post)
    const accounts = post.ranges.map(r => `${r.start}–${r.end}`).join(', ')
    const ib = Math.round(sumOre(matchingRows.map(row => row.ibAnskaffning - row.ibAck)))
    const ub = Math.round(sumOre(matchingRows.map(row => row.ubRedovisat)))
    for (const column of ['current', 'previous'] as const) {
      if (column === 'previous' && model.totals.tillgangar.previous == null) continue
      const balance = model.br[post.concept]?.[column] ?? 0
      const value = column === 'current' ? ub : ib
      if (balance !== value) {
        problems.push({ code: 'K2_ASSET_BALANCE_MISMATCH', message:
          `Anläggningsnot ${accounts}, ${column === 'current' ? 'utgående' : 'ingående'} värde ${kr(value)} mot balansräkningens ${kr(balance)}. Differens ${kr(value - balance)}.` })
      }
    }
  }
  return problems
}

export function annualIntegrityProblems(data: ArsredovisningData): Problem[] {
  const model = data.formal_report
  if (data.accounting_framework !== 'k2' || !model) return []
  const rows = data.forvaltningsberattelse.flerarsoversikt
  const problems = [
    ...columnProblems(model, 'current', data.fiscal_period.name, rows.at(-1)),
    ...assetProblems(model, data.noter),
  ]
  // This template always presents net sales (full income statement).
  // BFNAR 2016:10 p. 5.5. Compare adjacent verified years in öre.
  const overview = data.forvaltningsberattelse.flerarsoversikt.slice(-4)
  const varies = overview.some((row, i) => {
    const prior = overview[i - 1]
    if (!prior || row.data_missing || prior.data_missing) return false
    const base = roundOre(prior.net_revenue)
    const current = roundOre(row.net_revenue)
    return roundOre(Math.abs(current - base) * 10) > roundOre(Math.abs(base) * 3)
  })
  if (data.accounting_framework === 'k2' && varies && !data.forvaltningsberattelse.turnover_comment?.trim()) {
    problems.push({ code: 'TURNOVER_COMMENT_REQUIRED', message:
      'Kommentera varför nettoomsättningen varierar med mer än 30 procent mellan åren i flerårsöversikten.',
    })
  }

  // Legacy snapshots can omit the entire assessment. Require a fresh decision.
  const answers = data.framework_assessment
  const decision = answers && assessFramework(answers)
  if (!answers || answers.entity !== 'private_ab' || decision?.status !== 'eligible'
      || decision.auditRequired === null || decision.version !== data.framework_version
      || answers.periodStart !== data.fiscal_period.period_start || answers.periodEnd !== data.fiscal_period.period_end) {
    problems.push({ code:'FRAMEWORK_ASSESSMENT_REQUIRED',
      message:'Slutför kontrollen av K2, regelversion och revisionskrav för räkenskapsåret innan handlingen färdigställs.' })
  }
  if (new Set(rows.map(row => row.year)).size !== rows.length) {
    problems.push({ code: 'K2_OVERVIEW_PERIOD', message: 'Flera rader i flerårsöversikten avser samma år.' })
  }
  if (data.prior_period || model.totals.tillgangar.previous != null) {
    problems.push(...columnProblems(model, 'previous', data.prior_period?.name ?? 'Jämförelseår', rows.at(-2)))
    // The PDF renders projected rows. Check them too, so a dropped figure
    // cannot pass merely because its source model is complete.
    const balance = formalBalanceSheetLines(model)
    const actual = data.balansrakning
    const differs = (expected: ArsredovisningData['resultatrakning'], displayed: ArsredovisningData['resultatrakning']) =>
      expected.length !== displayed.length || expected.some((line, index) =>
        line.label !== displayed[index].label || line.prior_amount !== displayed[index].prior_amount)
    if (actual.total_assets_prior !== balance.total_assets_prior ||
        actual.total_equity_liabilities_prior !== balance.total_equity_liabilities_prior ||
        differs(balance.assets, actual.assets) || differs(balance.equity_liabilities, actual.equity_liabilities) ||
        differs(formalIncomeStatementLines(model), data.resultatrakning)) {
      problems.push({ code: 'K2_COMPARATIVE_ROWS', message: 'Jämförelsekolumnen i PDF avviker från det verifierade underlaget.' })
    }
  }
  return problems
}

export function digitalIntegrityProblems(input: IxbrlArsredovisningInput): Problem[] {
  const rows = input.forvaltningsberattelse.flerarsoversikt
  const problems: Problem[] = [...(input.sourceProblems ?? [])]
  for (const column of ['current', 'previous'] as const) {
    if (column === 'previous' && input.isFirstFiscalYear && !input.previousPeriod) continue
    const row = rows[column === 'current' ? 0 : 1]
    problems.push(...columnProblems(input, column, row?.year ?? (column === 'current' ? 'Räkenskapsår' : 'Jämförelseår'),
      row && { year: row.year, net_revenue: row.nettoomsattning, result_after_financial: row.resultatEfterFinansiellaPoster, soliditet_pct: row.soliditetPct }))
  }
  problems.push(...assetProblems(input, input.noter))
  return problems.filter((item, index) => problems.findIndex(other => item.message === other.message) === index)
}
