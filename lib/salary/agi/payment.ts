import type { SupabaseClient } from '@supabase/supabase-js'

type TaxRow = {
  tax_withheld: number
  tax_withheld_override?: number | null
  avgifter_amount: number
  avgifter_amount_override?: number | null
  avgifter_category?: string | null
  avgifter_rate: number
  removed_from_agi?: boolean | null
}

export function feeCategory(row: TaxRow) {
  const category = row.avgifter_category
  if (category) return category === 'reduced_65plus' ? 'reduced65plus' : category === 'vaxa_stod' ? 'standard' : category
  return row.avgifter_rate <= 0.1022 ? 'reduced65plus' : row.avgifter_rate <= 0.2082 ? 'youth' : 'standard'
}

// IU tax is reported in whole SEK. Sum fees in öre within each rate
// group before dropping the fractional kronor on the declaration.
export function agiPayment(rows: TaxRow[]) {
  let totalTax = 0
  const fees = new Map<string, number>()
  for (const row of rows) {
    if (row.removed_from_agi) continue
    totalTax += Math.trunc(row.tax_withheld_override ?? row.tax_withheld)
    const category = feeCategory(row)
    fees.set(category, (fees.get(category) ?? 0) + Math.round((row.avgifter_amount_override ?? row.avgifter_amount) * 100))
  }
  const totalAvgifterAmount = [...fees.values()].reduce((sum, ore) => sum + Math.trunc(ore / 100), 0)
  return { totalTax, totalAvgifterAmount }
}

export function paymentMatches(
  period: string,
  declaration: { total_tax: number; total_avgifter: number; xml_content: string },
  rows: TaxRow[],
) {
  const { totalTax, totalAvgifterAmount } = agiPayment(rows)
  if (totalTax !== declaration.total_tax || totalAvgifterAmount !== declaration.total_avgifter) return false
  // Check the precise elements written by our own AGI serializer. Never
  // generate a bank file on a missing or ambiguous declaration.
  const xml = declaration.xml_content
  const periods = [...xml.matchAll(/<gem:RedovisningsPeriod faltkod="006">(\d+)<\/gem:RedovisningsPeriod>/g)]
  const taxes = [...xml.matchAll(/<gem:SummaSkatteavdr faltkod="497">(\d+)<\/gem:SummaSkatteavdr>/g)]
  const contributions = [...xml.matchAll(/<gem:SummaArbAvgSlf faltkod="487">(\d+)<\/gem:SummaArbAvgSlf>/g)]
  const iu = [...xml.matchAll(/<gem:AvdrPrelSkatt faltkod="001">(\d+)<\/gem:AvdrPrelSkatt>/g)]
  return periods.length > 0 && periods.every(m => m[1] === period.replace('-', ''))
    && taxes.length <= 1 && Number(taxes[0]?.[1] ?? 0) === totalTax
    && contributions.length <= 1 && Number(contributions[0]?.[1] ?? 0) === totalAvgifterAmount
    && iu.reduce((sum,m) => sum + Number(m[1]), 0) === totalTax
}

// This serializer supports one current payroll per payment month. Block
// partial declarations even before a competing payroll has generated XML.
export async function singlePaymentRun(db: SupabaseClient, companyId: string, period: string, runId: string) {
  const { data, error } = await paymentRuns(db, companyId, period).limit(2)
  return !error && data?.length === 1 && data[0].id === runId
}

export function paymentRuns(db: SupabaseClient, companyId: string, period: string) {
  const [year, month] = period.split('-').map(Number)
  return db.from('salary_runs').select('id', { count: 'exact' })
    .eq('company_id', companyId).in('status', ['review', 'approved', 'paid', 'booked'])
    .gte('payment_date', period + '-01')
    .lte('payment_date', new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10))
}

type PaymentDeclaration = Parameters<typeof paymentMatches>[1] & {
  salary_run_id: string
  employee_count: number
  is_correction: boolean
}

export async function reconciledAgi(
  db: SupabaseClient, companyId: string, period: string, declaration: PaymentDeclaration,
) {
  const xml = declaration.xml_content
  if (!xml || !declaration.salary_run_id ||
      (period > '2024-06' && xml.includes('<gem:TotalSjuklonekostnad')) ||
      (declaration.is_correction && xml.includes('<gem:Franvarouppgift>'))) return false
  const { data: roster, count, error } = await db.from('salary_run_employees')
    .select('tax_withheld, tax_withheld_override, avgifter_amount, avgifter_amount_override, avgifter_category, avgifter_rate, removed_from_agi', { count: 'exact' })
    .eq('salary_run_id', declaration.salary_run_id)
  return !error && !!roster?.length && roster.length === count && count === declaration.employee_count
    && paymentMatches(period, declaration, roster)
    && await singlePaymentRun(db, companyId, period, declaration.salary_run_id)
}
