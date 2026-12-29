import { fetchAllRows } from '@/lib/supabase/fetch-all'
import { roundOre as r } from '@/lib/money'
import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Arbetsgivaravgiftsunderlag — Employer contribution basis report.
 *
 * Monthly breakdown by avgifter rate category:
 * - Standard (31.42%)
 * - Reduced 65+ (10.21%)
 * - Youth (20.81%, Apr 2026–Sep 2027)
 * - Växa-stöd (10.21%)
 *
 * Payroll amounts by work period, before AGI rounding per rate.
 * For payment by disbursement month use the AGI payment calculation.
 *
 * Per BFL: Part of räkenskapsinformation, 7-year retention.
 */

export interface AvgifterBasisRow {
  periodYear: number
  periodMonth: number
  category: string
  categoryLabel: string
  rate: number
  basis: number        // Underlag (sum of avgifter_basis for employees in this category)
  amount: number       // Sum of individual amounts before AGI rounding
  employeeCount: number
}

export interface AvgifterBasisReport {
  rows: AvgifterBasisRow[]
  totals: {
    totalBasis: number
    totalAmount: number
  }
  year: number
}

const CATEGORY_LABELS: Record<string, string> = {
  standard: 'Standard (31,42%)',
  reduced_65plus: 'Reducerad 67+ (10,21%)',
  youth: 'Ungdomsrabatt (20,81%)',
  vaxa_stod: 'Växa-stöd (10,21%)',
  exempt: 'Undantagen (0%)',
}

/**
 * Generate avgifter basis report for a year.
 */
export async function generateAvgifterBasis(
  supabase: SupabaseClient,
  companyId: string,
  year: number
): Promise<AvgifterBasisReport> {

  // Load all salary run employees for booked runs this year
  const runEmployees = await fetchAllRows(({ from, to }) =>
    supabase
      .from('salary_run_employees')
      .select(`
        avgifter_basis, avgifter_basis_override, avgifter_category,
        avgifter_amount, avgifter_amount_override,
        avgifter_rate,
        salary_run:salary_runs!inner(period_year, period_month, status)
      `)
      .eq('company_id', companyId)
      .eq('salary_run.period_year', year)
      .eq('salary_run.status', 'booked')
      .order('id')
      .range(from, to)
  )

  // Filter to booked runs for the year
  const bookedForYear = (runEmployees || []).filter(sre => {
    const run = sre.salary_run as unknown as { period_year: number; period_month: number; status: string } | null
    return run && run.period_year === year && run.status === 'booked'
  })

  // Group by month + rate category
  const grouped = new Map<string, {
    periodYear: number
    periodMonth: number
    category: string
    rate: number
    basis: number
    amount: number
    count: number
  }>()

  for (const sre of bookedForYear) {
    const run = sre.salary_run as unknown as { period_year: number; period_month: number }
    const category = sre.avgifter_category ?? rateToCategory(sre.avgifter_rate)
    const key = `${run.period_month}-${category}-${sre.avgifter_rate}`

    const current = grouped.get(key) || {
      periodYear: year,
      periodMonth: run.period_month,
      category,
      rate: sre.avgifter_rate,
      basis: 0,
      amount: 0,
      count: 0,
    }
    current.basis += sre.avgifter_basis_override ?? sre.avgifter_basis
    current.amount += sre.avgifter_amount_override ?? sre.avgifter_amount
    current.count++
    grouped.set(key, current)
  }

  const rows: AvgifterBasisRow[] = Array.from(grouped.values())
    .map(g => ({
      periodYear: g.periodYear,
      periodMonth: g.periodMonth,
      category: g.category,
      categoryLabel: CATEGORY_LABELS[g.category] || g.category,
      rate: g.rate,
      basis: r(g.basis),
      amount: r(g.amount),
      employeeCount: g.count,
    }))
    .sort((a, b) => a.periodMonth - b.periodMonth || a.category.localeCompare(b.category))

  const totals = {
    totalBasis: r(rows.reduce((s, row) => s + row.basis, 0)),
    totalAmount: r(rows.reduce((s, row) => s + row.amount, 0)),
  }

  return { rows, totals, year }
}

function rateToCategory(rate: number): string {
  if (rate === 0) return 'exempt'
  if (rate <= 0.1022) return 'reduced_65plus' // 10.21% ± rounding
  if (rate <= 0.2082) return 'youth'           // 20.81%
  return 'standard'                            // 31.42%
}
