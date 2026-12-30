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
  { firstYear = false }: { firstYear?: boolean } = {},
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

  const { data, error } = await supabase
    .from('year_end_equity_events')
    .select('event_type, amount, metadata')
    .eq('company_id', companyId)
    .eq('fiscal_period_id', fiscalPeriodId)
    .order('created_at', { ascending: true })
  if (error) throw new Error(`Failed to load equity events: ${error.message}`)

  const rows: EgenKapitalRow[] = opening ? [row('Ingående balans', opening, 'opening')] : []
  // In the first year only reconcile retained earnings. No comparative
  // opening row exists and closing share capital is not evidence of an issue.
  let running = { ...(opening ?? ZERO) }
  let hasPriorTransfer = false

  for (const event of data ?? []) {
    const eventType = String(event.event_type)
    const amount = roundOre(Number(event.amount) || 0)
    if (amount === 0 || eventType === 'dividend_proposal') continue

    let movement: EquityComponents = { ...ZERO }
    let label: string
    if (eventType === 'prior_year_result_transfer') {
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

  if (opening && opening.aretsResultat !== 0 && !hasPriorTransfer) {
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
  if (hasResidual) {
    rows.push(row('Ej klassificerad förändring – manuell granskning krävs', residual, 'movement'))
    warnings.push(
      `Förändringen av eget kapital innehåller en oförklarad restpost på ${residualTotal.toFixed(2)} kr. Den har inte antagits vara utdelning.`,
    )
  }

  rows.push(row('Utgående balans', closing, 'closing'))
  return { rows, warnings, reconciled: !hasResidual && warnings.length === 0 }
}
