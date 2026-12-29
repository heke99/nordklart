import type { SupabaseClient } from '@supabase/supabase-js'

type TaxRow = {
  employee?: { specification_number: number } | null
  tax_withheld: number
  tax_withheld_override?: number | null
  avgifter_amount: number
  avgifter_amount_override?: number | null
  avgifter_category?: string | null
  avgifter_rate: number
  removed_from_agi?: boolean | null
}

export function feeCategory(row: Pick<TaxRow, 'avgifter_category' | 'avgifter_rate'>) {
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
  // Check the format produced by xml-generator. A matching sum cannot
  // detect one missing IU, an extra zero-tax IU or two exchanged deductions.
  const xml = declaration.xml_content
  if (!xml || !/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) return false
  const headers = [...xml.matchAll(/<gem:HU>([\s\S]*?)<\/gem:HU>/g)]
  const individuals = [...xml.matchAll(/<gem:IU>([\s\S]*?)<\/gem:IU>/g)]
  if (headers.length !== 1 || individuals.length !== rows.length) return false
  const outside = xml.replace(/<gem:(HU|IU)>[\s\S]*?<\/gem:\1>/g, '')
  if (/<gem:(?:HU|IU|SummaSkatteavdr|SummaArbAvgSlf|AvdrPrelSkatt|Specifikationsnummer|Borttag)\b/.test(outside)) return false
  const month = period.replace('-', '')
  const periods = [...xml.matchAll(/<gem:RedovisningsPeriod faltkod="006">(\d+)<\/gem:RedovisningsPeriod>/g)]
  if (periods.some(m => m[1] !== month) || periods.length < 1 + rows.length) return false
  const hasPeriod = (block: string) => block.split('<gem:RedovisningsPeriod').length === 2
    && block.includes(`<gem:RedovisningsPeriod faltkod="006">${month}</gem:RedovisningsPeriod>`)
  const header = headers[0][1]
  if (/<gem:(?:AvdrPrelSkatt|Specifikationsnummer|Borttag)\b/.test(header)
      || !hasPeriod(header) || !matchesField(header, 'SummaSkatteavdr', '497', totalTax)
      || !matchesField(header, 'SummaArbAvgSlf', '487', totalAvgifterAmount)) return false

  const expected = new Map<number, TaxRow>()
  for (const row of rows) {
    const number = row.employee?.specification_number
    if (!number || !Number.isSafeInteger(number) || number < 1 || expected.has(number)) return false
    expected.set(number, row)
  }
  for (const [, block] of individuals) {
    if (/<gem:(?:SummaSkatteavdr|SummaArbAvgSlf)\b/.test(block)) return false
    const specs = [...block.matchAll(/<gem:Specifikationsnummer faltkod="570">(\d+)<\/gem:Specifikationsnummer>/g)]
    if (specs.length !== 1 || block.split('<gem:Specifikationsnummer').length !== 2 || !hasPeriod(block)) return false
    const number = Number(specs[0][1])
    const row = expected.get(number)
    if (!row) return false
    expected.delete(number)
    const tax = row.removed_from_agi ? 0 : Math.trunc(row.tax_withheld_override ?? row.tax_withheld)
    if (!matchesField(block, 'Borttag', '205', row.removed_from_agi ? 1 : 0)
        || !matchesField(block, 'AvdrPrelSkatt', '001', tax)) return false
  }
  return expected.size === 0
}

// The serializer omits zero amounts. Reject duplicate or malformed values
// instead of treating a failed numeric match as a missing zero field.
function matchesField(block: string, name: string, code: string, value: number) {
  const count = block.split('<gem:' + name).length - 1
  if (count === 0) return value === 0
  return count === 1 && value >= 0 && block.includes(`<gem:${name} faltkod="${code}">${value}</gem:${name}>`)
}

// This serializer supports one current payroll per payment month. Block
// partial declarations even before a competing payroll has generated XML.
export async function singlePaymentRun(db: SupabaseClient, companyId: string, period: string, runId: string) {
  const { data, count, error } = await paymentRuns(db, companyId, period).limit(2)
  return !error && count === 1 && data?.length === 1 && data[0].id === runId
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
    .select('employee:employees(specification_number), tax_withheld, tax_withheld_override, avgifter_amount, avgifter_amount_override, avgifter_category, avgifter_rate, removed_from_agi', { count: 'exact' })
    .eq('salary_run_id', declaration.salary_run_id)
  return !error && !!roster?.length && roster.length === count && count === declaration.employee_count
    && paymentMatches(period, declaration, roster.map(row => {
      const employee = row.employee
      return { ...row, employee: !Array.isArray(employee) ? employee : employee.length === 1 ? employee[0] : null }
    }))
    && await singlePaymentRun(db, companyId, period, declaration.salary_run_id)
}
