/**
 * Anläggningstillgångar roll-forward note (ÅRL 5:8 §).
 *
 * Required disclosure per category:
 *   - Ingående anskaffningsvärde
 *   + Årets inköp (tillkommande tillgångar)
 *   − Årets försäljningar/utrangeringar (avgående)
 *   = Utgående anskaffningsvärde
 *
 *   - Ingående ackumulerade avskrivningar
 *   + Årets avskrivningar
 *   − Avskrivningar på avgående tillgångar
 *   = Utgående ackumulerade avskrivningar
 *
 *   Utgående redovisat värde = utgående anskaffningsvärde − utgående ack. avskrivningar
 *
 * Both K2 and K3 use booked depreciation linked to each asset. Only
 * standalone projections use a linear estimate without a posted source.
 */

import { roundOre } from '@/lib/money'
import { formatAnnualReportAmount, roundAnnualReportAmount } from './format'
import type { NoteEntry } from './types'

export interface AnlaggningAsset {
  /** Supplied by the annual-report builder, including explicit zero when unposted. */
  postedDepreciation?: { opening: number; current: number }
  bas_asset_account?: string
  category: string
  acquisition_date: string
  acquisition_cost: number
  salvage_value: number
  useful_life_months: number
  disposed_at: string | null
}

export interface CategoryRollforward {
  account?: string
  category: string
  ibAnskaffning: number
  tillkommande: number
  avgaende: number
  ubAnskaffning: number
  ibAck: number
  aretsAvskrivning: number
  avgaendeAck: number
  ubAck: number
  ubRedovisat: number
  impairment?: { opening: number; change: number; closing: number }
}

const CATEGORY_LABELS: Record<string, string> = {
  immaterial: 'Immateriella anläggningstillgångar',
  building: 'Byggnader',
  land_improvement: 'Markanläggningar',
  machinery: 'Maskiner',
  equipment: 'Inventarier',
  vehicle: 'Fordon',
  computer: 'Datorer',
  other_tangible: 'Övriga materiella anläggningstillgångar',
}

function daysBetween(startIso: string, endIso: string): number {
  const start = new Date(`${startIso}T00:00:00Z`)
  const end = new Date(`${endIso}T00:00:00Z`)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 0
  if (end < start) return 0
  return Math.floor((end.getTime() - start.getTime()) / 86400000)
}

/**
 * Linear depreciation accumulated between acquisition_date and asOfIso.
 * Caps at (cost − salvage) once useful life elapses. Day-based pro-rata
 * matching how computeLinearDepreciation pro-rates the first/last year.
 */
function accumulatedDepreciation(
  asset: AnlaggningAsset,
  asOfIso: string,
): number {
  if (asOfIso < asset.acquisition_date) return 0
  const lifeDays = asset.useful_life_months * (365.25 / 12)
  const elapsedDays = Math.min(lifeDays, daysBetween(asset.acquisition_date, asOfIso))
  if (lifeDays === 0) return 0
  const depreciable = asset.acquisition_cost - asset.salvage_value
  return roundOre((depreciable * elapsedDays) / lifeDays)
}

/** ISO date one day before a given ISO date. Used for "day before period start". */
function isoMinusOneDay(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

export function overlapsPeriod(asset: AnlaggningAsset, start: string, end: string): boolean {
  return asset.acquisition_date <= end && (!asset.disposed_at || asset.disposed_at >= start)
}

function buildRollforward(
  assets: AnlaggningAsset[],
  periodStart: string,
  periodEnd: string,
): CategoryRollforward[] {
  const dayBeforeStart = isoMinusOneDay(periodStart)
  const byCategory = new Map<string, CategoryRollforward>()

  const getRow = (category: string, account?: string): CategoryRollforward => {
    const key = category + (account ?? '')
    let row = byCategory.get(key)
    if (!row) {
      row = {
        category,
        account,
        ibAnskaffning: 0,
        tillkommande: 0,
        avgaende: 0,
        ubAnskaffning: 0,
        ibAck: 0,
        aretsAvskrivning: 0,
        avgaendeAck: 0,
        ubAck: 0,
        ubRedovisat: 0,
      }
      byCategory.set(key, row)
    }
    return row
  }

  for (const asset of assets) {
    const acquiredBeforePeriod = asset.acquisition_date < periodStart
    const acquiredDuringPeriod =
      asset.acquisition_date >= periodStart && asset.acquisition_date <= periodEnd
    const disposedDuringPeriod =
      asset.disposed_at != null &&
      asset.disposed_at >= periodStart &&
      asset.disposed_at <= periodEnd

    // Skip assets entirely outside the period (acquired or disposed before)
    if (!overlapsPeriod(asset, periodStart, periodEnd)) continue

    const row = getRow(asset.category, asset.bas_asset_account)

    if (asset.postedDepreciation) {
      const { opening, current } = asset.postedDepreciation
      if (acquiredBeforePeriod) {
        row.ibAnskaffning += asset.acquisition_cost
        row.ibAck += opening
      }
      if (acquiredDuringPeriod) row.tillkommande += asset.acquisition_cost
      row.aretsAvskrivning += current
      if (disposedDuringPeriod) {
        row.avgaende += asset.acquisition_cost
        row.avgaendeAck += opening + current
      }
      continue
    }

    if (acquiredBeforePeriod) {
      // Was on the books at the start of the period
      row.ibAnskaffning += asset.acquisition_cost
      row.ibAck += accumulatedDepreciation(asset, dayBeforeStart)
    }
    if (acquiredDuringPeriod) {
      row.tillkommande += asset.acquisition_cost
    }
    if (disposedDuringPeriod) {
      row.avgaende += asset.acquisition_cost
      row.avgaendeAck += accumulatedDepreciation(asset, asset.disposed_at!)
    }

    // Year's depreciation: from max(acquisition_date, period_start)
    // to min(disposed_at ?? period_end, period_end). Computed as the
    // delta in accumulated depreciation between those two dates.
    const yearStart =
      asset.acquisition_date > periodStart ? asset.acquisition_date : periodStart
    const yearEnd =
      asset.disposed_at != null && asset.disposed_at < periodEnd
        ? asset.disposed_at
        : periodEnd
    if (yearStart <= yearEnd) {
      const startAck = accumulatedDepreciation(asset, isoMinusOneDay(yearStart))
      const endAck = accumulatedDepreciation(asset, yearEnd)
      row.aretsAvskrivning += Math.max(0, endAck - startAck)
    }
  }

  // Close out totals + ordering
  const rows = Array.from(byCategory.values()).map((r) => {
    const ub = roundOre(r.ibAnskaffning + r.tillkommande - r.avgaende)
    const ubAck =
      roundOre(r.ibAck + r.aretsAvskrivning - r.avgaendeAck)
    return {
      ...r,
      ibAnskaffning: roundOre(r.ibAnskaffning),
      tillkommande: roundOre(r.tillkommande),
      avgaende: roundOre(r.avgaende),
      ubAnskaffning: ub,
      ibAck: roundOre(r.ibAck),
      aretsAvskrivning: roundOre(r.aretsAvskrivning),
      avgaendeAck: roundOre(r.avgaendeAck),
      ubAck,
      ubRedovisat: roundOre(ub - ubAck),
    }
  })

  // Sort by BAS category order (same as CATEGORY_LABELS key order)
  const order = Object.keys(CATEGORY_LABELS)
  rows.sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category))
  return rows
}

/**
 * Build the anläggningstillgångar roll-forward note. Returns null when no
 * assets fall within the period — the caller should skip the note.
 */
export function buildAnlaggningstillgangarNote(params: {
  noteNumber: number
  assets: AnlaggningAsset[]
  periodStart: string
  periodEnd: string
}): NoteEntry | null {
  const { noteNumber, assets, periodStart, periodEnd } = params
  const rows = buildRollforward(assets, periodStart, periodEnd)
  if (rows.length === 0) return null

  return {
    number: noteNumber,
    title: 'Anläggningstillgångar',
    body: assetRollforwardBody(rows),
    asset_rollforward: rows,
  }
}

export function assetRollforwardBody(rows: CategoryRollforward[]): string {
  // BFNAR 2016:10 3.9. Show whole SEK even when the underlying note
  // has öre. Never explain a real source mismatch as presentation rounding.
  const fmt = (n: number) => formatAnnualReportAmount(n)
  const lines: string[] = []
  function showRounding(total: number, ...parts: number[]) {
    if (roundOre(parts.reduce((sum, n) => sum + n, 0)) !== roundOre(total)) return
    const difference = roundAnnualReportAmount(total)
      - parts.reduce((sum, n) => sum + roundAnnualReportAmount(n), 0)
    if (difference) lines.push(`  Avrundningsdifferens: ${fmt(difference)} kr`)
  }
  for (const row of rows) {
    const label = CATEGORY_LABELS[row.category] ?? row.category
    lines.push(rows.some(other => other !== row && other.category === row.category) && row.account
      ? `${label} (${row.account})` : label)
    lines.push(`  Ingående anskaffningsvärde: ${fmt(row.ibAnskaffning)} kr`)
    if (row.tillkommande !== 0)
      lines.push(`  Årets inköp: ${fmt(row.tillkommande)} kr`)
    if (row.avgaende !== 0)
      lines.push(`  Årets försäljningar/utrangeringar: ${fmt(-row.avgaende)} kr`)
    showRounding(row.ubAnskaffning, row.ibAnskaffning, row.tillkommande, -row.avgaende)
    lines.push(`  Utgående anskaffningsvärde: ${fmt(row.ubAnskaffning)} kr`)
    lines.push(`  Ingående ackumulerade avskrivningar: ${fmt(-row.ibAck)} kr`)
    if (row.aretsAvskrivning !== 0)
      lines.push(`  Årets avskrivningar: ${fmt(-row.aretsAvskrivning)} kr`)
    if (row.avgaendeAck !== 0)
      lines.push(`  Återförda avskrivningar på avgående: ${fmt(row.avgaendeAck)} kr`)
    showRounding(-row.ubAck, -row.ibAck, -row.aretsAvskrivning, row.avgaendeAck)
    lines.push(`  Utgående ackumulerade avskrivningar: ${fmt(-row.ubAck)} kr`)
    if (row.impairment) {
      const { opening, change, closing } = row.impairment
      lines.push(`  Ingående ackumulerade nedskrivningar: ${fmt(-opening)} kr`)
      if (change) lines.push(`  ${change > 0 ? 'Årets nedskrivningar' : 'Återförda nedskrivningar'}: ${fmt(-change)} kr`)
      showRounding(-closing, -opening, -change)
      lines.push(`  Utgående ackumulerade nedskrivningar: ${fmt(-closing)} kr`)
    }
    showRounding(row.ubRedovisat, row.ubAnskaffning, -row.ubAck, -(row.impairment?.closing ?? 0))
    lines.push(`  Utgående redovisat värde: ${fmt(row.ubRedovisat)} kr`)
    lines.push('')
  }

  return lines.join('\n').trimEnd()
}

export { buildRollforward as _buildRollforwardForTests }
