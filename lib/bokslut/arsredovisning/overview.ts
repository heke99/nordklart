import { formatAnnualReportAmount } from './format'
import type { FlerarsoversiktRow } from './types'
import type { FlerarsRow } from '../ixbrl/types'

// A missing source year stays in place. Null equity ratio is meaningful
// for zero assets, but a missing amount must never be rounded to zero.
function hasValues(revenue: number, result: number, ratio: number | null) {
  return Number.isFinite(revenue) && Number.isFinite(result) && (ratio === null || Number.isFinite(ratio))
}

export function missingOverviewRow(row: FlerarsoversiktRow) {
  return row.data_missing || !hasValues(row.net_revenue, row.result_after_financial, row.soliditet_pct)
}

export function hasDigitalOverviewValues(row: FlerarsRow): row is Exclude<FlerarsRow, { data_missing: true }> {
  return !row.data_missing && hasValues(row.nettoomsattning, row.resultatEfterFinansiellaPoster, row.soliditetPct)
}

export function overviewCells(row: FlerarsoversiktRow) {
  if (missingOverviewRow(row)) return ['Saknas', 'Saknas', 'Saknas']
  return [
    formatAnnualReportAmount(row.net_revenue),
    formatAnnualReportAmount(row.result_after_financial),
    row.soliditet_pct === null ? '—' : formatAnnualReportAmount(row.soliditet_pct, { decimals: 1 }),
  ]
}
