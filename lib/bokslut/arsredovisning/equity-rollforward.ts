import type { SupabaseClient } from '@supabase/supabase-js'
import { roundOre } from '@/lib/money'
import type { K2FormalReportModel } from '@/lib/bokslut/formal-report/k2-model'
import type { EgenKapitalRow } from './types'
import { roundAnnualReportAmount } from './format'

export interface EquityRollforwardResult {
  rows: EgenKapitalRow[]
  warnings: string[]
  reconciled: boolean
}

/**
 * One column per equity post in the balance sheet (ÅRL 5 kap. 14 §: the
 * förvaltningsberättelse shows the change in each eget-kapital post), so
 * bundna fonder and överkursfond are no longer folded into "balanserat".
 */
interface EquityComponents {
  aktiekapital: number
  bundnaFonder: number
  overkursfond: number
  balanserat: number
  aretsResultat: number
}

const ZERO: EquityComponents = { aktiekapital: 0, bundnaFonder: 0, overkursfond: 0, balanserat: 0, aretsResultat: 0 }

function sum(values: EquityComponents): number {
  return roundOre(values.aktiekapital + values.bundnaFonder + values.overkursfond + values.balanserat + values.aretsResultat)
}

function components(
  model: K2FormalReportModel,
  side: 'current' | 'previous',
): EquityComponents | null {
  const amount = (concept: string): number | null => {
    const value = model.br[concept]?.[side]
    return value == null ? null : Number(value)
  }
  const total = model.totals.egetKapital[side]
  const aktiekapitalRaw = amount('Aktiekapital')
  const aretsResultat = amount('AretsResultatEgetKapital')
  if (total == null || aktiekapitalRaw == null || aretsResultat == null) return null
  const aktiekapital = aktiekapitalRaw + (amount('EjRegistreratAktiekapital') ?? 0)
  const bundnaFonder =
    (amount('OverkursfondBunden') ?? 0) + (amount('Uppskrivningsfond') ?? 0) + (amount('Reservfond') ?? 0)
  const overkursfond = amount('Overkursfond') ?? 0
  return {
    aktiekapital: roundOre(aktiekapital),
    bundnaFonder: roundOre(bundnaFonder),
    overkursfond: roundOre(overkursfond),
    balanserat: roundOre(total - aktiekapital - bundnaFonder - overkursfond - aretsResultat),
    aretsResultat: roundOre(aretsResultat),
  }
}

function row(
  label: string,
  values: EquityComponents,
  rowKind: EgenKapitalRow['row_kind'],
): EgenKapitalRow {
  return {
    label,
    amount: sum(values),
    aktiekapital: values.aktiekapital,
    bundna_fonder: values.bundnaFonder,
    overkursfond: values.overkursfond,
    balanserat_resultat: values.balanserat,
    arets_resultat: values.aretsResultat,
    row_kind: rowKind,
  }
}

// Some posting paths create the voucher without a year_end_equity_events
// link. Only a complete, unambiguous pair can supply the missing evidence.
// Compare in öre against the trial balance, before presentation rounding.
async function hasPostedTransfer(
  supabase: SupabaseClient,
  companyId: string,
  fiscalPeriodId: string,
  opening2099: number,
  linkedIds: Set<string>,
): Promise<boolean> {
  const { data, count, error } = await supabase
    .from('journal_entries')
    .select('id, status, reversed_by_id, reverses_id, correction_of_id, lines:journal_entry_lines(account_number, debit_amount, credit_amount), line_count:journal_entry_lines(count)', { count: 'exact' })
    .eq('company_id', companyId)
    .eq('fiscal_period_id', fiscalPeriodId)
    .eq('source_type', 'result_appropriation')
    .in('status', ['posted', 'reversed'])
    .limit(2)
  if (error || count !== 1 || data?.length !== 1) return false
  const entry = data[0]
  if (!entry.id || linkedIds.has(entry.id) || entry.status !== 'posted' ||
      entry.reversed_by_id !== null || entry.reverses_id !== null || entry.correction_of_id !== null ||
      entry.line_count?.[0]?.count !== 2 || entry.lines?.length !== 2) return false

  const matches = (account: string, netDebit: number) => entry.lines.some(line =>
    line.account_number === account && line.debit_amount != null && line.credit_amount != null &&
    Number(line.debit_amount) === Math.max(netDebit, 0) &&
    Number(line.credit_amount) === Math.max(-netDebit, 0))
  return matches('2099', opening2099) && matches('2098', -opening2099)
}

/**
 * Builds the K2 equity table from verified opening comparatives and explicit
 * equity events. A residual is never called a dividend: it becomes a review
 * row and blocks finalization through the returned warning.
 */
export async function buildK2EquityRollforward(
  supabase: SupabaseClient,
  companyId: string,
  fiscalPeriodId: string,
  model: K2FormalReportModel,
  { firstYear = false, opening2099 }: { firstYear?: boolean; opening2099?: number } = {},
): Promise<EquityRollforwardResult> {
  const warnings: string[] = []
  const opening = components(model, 'previous')
  const closing = components(model, 'current')
  if (!closing) {
    return {
      rows: [],
      warnings: ['Eget kapital kunde inte läsas från den kanoniska balansräkningen.'],
      reconciled: false,
    }
  }
  const currentResultMovement: EquityComponents = { ...ZERO, aretsResultat: closing.aretsResultat }
  if (!opening && !firstYear) {
    return {
      rows: [row('Utgående balans', closing, 'closing')],
      warnings: [
        'Verifierad ingående balans för eget kapital saknas. Importera föregående fastställda årsredovisning eller bekräfta historisk eget-kapitalavstämning.',
      ],
      reconciled: false,
    }
  }

  const { data, error, count } = await supabase
    .from('year_end_equity_events')
    .select('event_type, amount, journal_entry_id', { count: 'exact' })
    .eq('company_id', companyId)
    .eq('fiscal_period_id', fiscalPeriodId)
    .order('created_at', { ascending: true })
  if (error) throw new Error(`Failed to load equity events: ${error.message}`)
  // Missing events may offset each other and leave a plausible closing total.
  if (!Array.isArray(data) || count !== data.length) {
    throw new Error('Ofullständigt underlag för förändringar i eget kapital.')
  }
  const events = data.map(event => ({ event_type: event.event_type, amount: event.amount }))
  // The published column is in whole SEK. When we also have the original
  // signed 2099, a one-öre discrepancy must not disappear in that column.
  const priorResult = model.previousResultBeforeRounding
  const openingMismatch = opening && opening2099 != null &&
    (!Number.isFinite(opening2099) || roundAnnualReportAmount(opening2099) !== opening.aretsResultat ||
      (priorResult != null && priorResult !== opening2099))
  if (openingMismatch) {
    warnings.push('Ingående balans på konto 2099 avviker från föregående års resultat. Kontrollera beloppen före avrundning.')
  }
  if (opening && opening.aretsResultat !== 0 && opening2099 != null && !openingMismatch &&
      !events.some(event => event.event_type === 'prior_year_result_transfer') &&
      await hasPostedTransfer(supabase, companyId, fiscalPeriodId, opening2099,
        new Set(data.map(event => event.journal_entry_id)))) {
    // Presentation only. Reuse the normal signed transfer row for PDF and iXBRL.
    events.unshift({ event_type: 'prior_year_result_transfer', amount: Math.abs(opening2099) })
  }

  const rows: EgenKapitalRow[] = opening ? [row('Ingående balans', opening, 'opening')] : []
  // In the first year only reconcile retained earnings. No comparative
  // opening row exists and closing share capital is not evidence of an issue.
  let running = { ...(opening ?? ZERO) }
  let hasPriorTransfer = false

  for (const event of events) {
    const eventType = String(event.event_type)
    const amount = roundOre(Number(event.amount) || 0)
    if (amount === 0 || eventType === 'dividend_proposal') continue

    let movement: EquityComponents = { ...ZERO }
    let label: string
    if (eventType === 'prior_year_result_transfer') {
      if (openingMismatch) continue
      if (!opening) {
        warnings.push('En omföring av föregående års resultat har registrerats trots att året angetts som första räkenskapsår. Kontrollera historiken.')
        continue
      }
      hasPriorTransfer = true
      movement = {
        ...ZERO,
        balanserat: opening.aretsResultat,
        aretsResultat: -opening.aretsResultat,
      }
      label = 'Omföring av föregående års resultat'
    } else if (eventType === 'dividend_decision') {
      movement.balanserat = -Math.abs(amount)
      label = 'Beslutad utdelning'
    } else if (eventType === 'shareholder_contribution') {
      movement.balanserat = Math.abs(amount)
      label = 'Aktieägartillskott'
    } else if (eventType === 'shareholder_contribution_repayment') {
      movement.balanserat = -Math.abs(amount)
      label = 'Återbetalning av aktieägartillskott'
    } else {
      // `equity_other_change` must carry an explicitly signed amount. It is
      // still described as an other movement, never re-labelled as dividend.
      movement.balanserat = amount
      label = 'Övrig dokumenterad förändring'
    }
    running = {
      aktiekapital: roundOre(running.aktiekapital + movement.aktiekapital),
      bundnaFonder: roundOre(running.bundnaFonder + movement.bundnaFonder),
      overkursfond: roundOre(running.overkursfond + movement.overkursfond),
      balanserat: roundOre(running.balanserat + movement.balanserat),
      aretsResultat: roundOre(running.aretsResultat + movement.aretsResultat),
    }
    rows.push(row(label, movement, 'movement'))
  }

  if (opening && opening.aretsResultat !== 0 && !hasPriorTransfer && !openingMismatch) {
    warnings.push(
      'Föregående års resultat finns i ingående eget kapital men ingen verifierad omföringshändelse är registrerad.',
    )
  }

  running.aretsResultat = roundOre(running.aretsResultat + closing.aretsResultat)
  rows.push(row('Årets resultat', currentResultMovement, 'result'))

  if (!opening) {
    warnings.push('Första räkenskapsåret visas dokumenterade rörelser i balanserat resultat, årets resultat och utgående eget kapital. Kontrollera övriga kapitalförändringar mot bokföringen.')
  }
  const residual: EquityComponents = opening ? {
    aktiekapital: roundOre(closing.aktiekapital - running.aktiekapital),
    bundnaFonder: roundOre(closing.bundnaFonder - running.bundnaFonder),
    overkursfond: roundOre(closing.overkursfond - running.overkursfond),
    balanserat: roundOre(closing.balanserat - running.balanserat),
    aretsResultat: roundOre(closing.aretsResultat - running.aretsResultat),
  } : {
    ...ZERO,
    // The K2 balance sheet is stated in whole kronor. Sum the signed
    // events in öre before comparing them to the reported amount.
    balanserat: closing.balanserat - roundAnnualReportAmount(running.balanserat),
  }
  const residualTotal = sum(residual)
  const hasResidual = Object.values(residual).some((value) => Math.abs(value) >= 0.01)
  if (hasResidual || openingMismatch) {
    // Keep an explicit review row even if both exact amounts round to zero.
    const reason = openingMismatch ? 'Avvikande ingående balans på 2099' : 'Ej klassificerad förändring'
    rows.push(row(`${reason} – manuell granskning krävs`, residual, 'movement'))
    if (hasResidual) {
      warnings.push(residualTotal === 0
        ? 'Granska omfördelningen mellan kolumnerna för eget kapital. Förändringarna tar ut varandra i summan.'
        : `Förändringen av eget kapital innehåller en oförklarad restpost på ${residualTotal.toFixed(2)} kr. Den har inte antagits vara utdelning.`)
    }
  }

  rows.push(row('Utgående balans', closing, 'closing'))
  return { rows, warnings, reconciled: !hasResidual && warnings.length === 0 }
}
