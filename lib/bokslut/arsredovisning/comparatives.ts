import { annualPeriodLabel, roundAnnualReportAmount } from './format'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { K2FormalReportModel } from '@/lib/bokslut/formal-report/k2-model'
import { roundOre, sumOre } from '@/lib/money'
import type { ArsredovisningData, FlerarsoversiktRow } from './types'

export type ComparativeSourceType =
  | 'established_annual_report'
  | 'final_report_snapshot'
  | 'manually_verified'

export interface VerifiedComparativeSnapshot {
  id: string
  source_fiscal_period_id: string
  source_type: ComparativeSourceType
  source_label: string
  formal_report_snapshot: K2FormalReportModel | null
  overview_snapshot: unknown
  verified_by: string | null
  verified_at: string
}

export async function loadVerifiedComparativeSnapshot(
  supabase: SupabaseClient,
  companyId: string,
  sourceFiscalPeriodId: string,
): Promise<VerifiedComparativeSnapshot | null> {
  const { data, error } = await supabase
    .from('annual_report_comparative_snapshots')
    .select(
      'id, source_fiscal_period_id, source_type, source_label, formal_report_snapshot, overview_snapshot, verified_by, verified_at',
    )
    .eq('company_id', companyId)
    .eq('source_fiscal_period_id', sourceFiscalPeriodId)
    .eq('is_current', true)
    .is('superseded_at', null)
    .maybeSingle()
  if (error) throw new Error(`Failed to load verified comparatives: ${error.message}`)
  return (data as VerifiedComparativeSnapshot | null) ?? null
}

export function overviewRowFromSnapshot(
  snapshot: VerifiedComparativeSnapshot,
  fallbackYear: string,
): FlerarsoversiktRow | null {
  const raw = snapshot.overview_snapshot
  const rows = Array.isArray(raw) ? raw : []
  const label = annualPeriodLabel(fallbackYear)
  if (!label) return null
  const matches = rows.filter((candidate) => {
    if (!candidate || typeof candidate !== 'object') return false
    const year = (candidate as { year?: unknown }).year
    return typeof year === 'string' && annualPeriodLabel(year) === label
  })
  if (matches.length !== 1 || matches[0].year !== fallbackYear) return null
  const row = matches[0] as Partial<FlerarsoversiktRow>
  if (row.data_missing || (row.soliditet_pct != null && !Number.isFinite(row.soliditet_pct))) return null
  if (typeof row.net_revenue !== 'number' || typeof row.result_after_financial !== 'number') return null
  const netRevenue = Number(row.net_revenue)
  // Printed snapshots may only contain whole SEK. Prefer the verified
  // report model's source, then any precision retained in the overview.
  const sourceRevenue = snapshot.formal_report_snapshot?.sourceNetRevenue ??
    row.net_revenue_before_rounding ?? netRevenue
  const printedRevenue = roundAnnualReportAmount(netRevenue)
  if (!Number.isFinite(sourceRevenue) || Math.abs(sourceRevenue - printedRevenue) >= 1) return null
  const resultAfterFinancial = Number(row.result_after_financial)
  const soliditet = row.soliditet_pct == null ? null : Number(row.soliditet_pct)
  if (!Number.isFinite(netRevenue) || !Number.isFinite(resultAfterFinancial)) return null
  return {
    year: fallbackYear,
    net_revenue: printedRevenue,
    ...(sourceRevenue !== printedRevenue && { net_revenue_before_rounding: sourceRevenue }),
    result_after_financial: roundAnnualReportAmount(resultAfterFinancial),
    soliditet_pct: soliditet !== null && Number.isFinite(soliditet) ? soliditet : null,
  }
}

/** Historical overview figures can be checked against a K2 model. They
 * cannot verify the prior account balances in a K3 statement. */
export function k3ComparativeProblem(data: ArsredovisningData) {
  if (data.accounting_framework !== 'k3') return null
  const prior = data.prior_period
  const overview = data.forvaltningsberattelse.flerarsoversikt
  const history = data.framework_assessment?.history
  if (!prior && overview.length < 2 && history !== 'second' && history !== 'established') return null

  const bs = data.balansrakning
  const lines = [...data.resultatrakning, ...bs.assets, ...bs.equity_liabilities]
  const year = prior?.name ?? 'föregående räkenskapsår'
  const assets = bs.total_assets_prior
  const liabilities = bs.total_equity_liabilities_prior
  if (!prior?.source_type || assets == null || liabilities == null ||
      !Number.isFinite(assets) || !Number.isFinite(liabilities) ||
      lines.some(line => !Number.isFinite(line.prior_amount))) {
    return {
      code: 'K3_COMPARATIVES_MISSING',
      message: `K3-utkastet saknar fullständiga jämförelsetal för ${year}. Kontrollera uppgifterna mot föregående årsredovisning och komplettera dem vid extern färdigställning.`,
    }
  }

  const details = (rows: typeof bs.assets) => sumOre(rows.filter(row => !row.is_total).map(row => row.prior_amount!))
  if (roundOre(assets) !== roundOre(liabilities) || details(bs.assets) !== roundOre(assets) ||
      details(bs.equity_liabilities) !== roundOre(liabilities) ||
      (overview.length > 1 && overview.at(-2)?.year !== year)) {
    return {
      code: 'K3_COMPARATIVES_MISMATCH',
      message: `Jämförelsetalen för ${year} går inte att stämma av. Kontrollera jämförelseår, balansposter och slutsummor.`,
    }
  }
  return null
}
