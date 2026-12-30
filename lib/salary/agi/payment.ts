import { roundOre } from '@/lib/money'
import { completeRoster } from '../roster'
import type { SupabaseClient } from '@supabase/supabase-js'

export const INVALID_AGI_AMOUNTS = 'Kontrollera lön, skatteavdrag och avgifter. Negativa löne- eller förmånsbelopp per AGI-ruta behöver utredas före redovisning.'

export const FUEL_NOT_SUPPORTED = 'Drivmedelsförmån vid bilförmån stöds inte i lönekörningen. Stäm av ruta 018 eller 134 och eventuell egen betalning i ruta 098 separat före bokföring och AGI.'

type TaxRow = {
  gross_salary?: number
  calculation_breakdown?: Record<string, unknown> | null
  avgifter_basis?: number
  avgifter_basis_override?: number | null
  line_items?: Array<{ item_type: string; amount?: number | null }> | null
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

// Signed adjustments within a box must offset each other before dropping
// öre. Never offset a negative car benefit against a different IU box.
export function agiBenefitOre(row: Pick<TaxRow, 'line_items'>) {
  function sum(...types: string[]) {
    return (row.line_items ?? []).reduce((total, item) => {
      if (!types.includes(item.item_type)) return total
      if (item.amount == null || !Number.isFinite(item.amount)) return NaN
      return total + Math.round(roundOre(item.amount) * 100)
    }, 0)
  }
  return {
    car: sum('benefit_car'),
    other: sum('benefit_meals', 'benefit_housing', 'benefit_bike', 'benefit_wellness', 'benefit_other'),
    fuel: sum('benefit_fuel'),
    housing: sum('benefit_housing'),
  }
}

// Negative totals cannot be represented in these AGI fields. Check before
// truncation so that even a small repayment cannot silently become zero.
export function validAgiAmounts(row: TaxRow) {
  if (row.removed_from_agi) return true
  const tax = row.tax_withheld_override ?? row.tax_withheld
  const { car, other, fuel } = agiBenefitOre(row)
  return [car, other, fuel, tax, row.gross_salary ?? 0, row.avgifter_basis_override ?? row.avgifter_basis ?? 0,
    row.avgifter_amount_override ?? row.avgifter_amount, row.avgifter_rate]
    .every(value => Number.isFinite(value) && value >= 0)
    && (row.gross_salary == null || tax <= row.gross_salary)
}

// Skatteverket, Lämna arbetsgivardeklaration, “Avrunda”. Each IU box
// drops öre separately. Fuel (FK018) includes a 20% uplift for tax only.
export function agiFeeBasis(row: TaxRow) {
  if (row.avgifter_basis_override != null) return Math.trunc(row.avgifter_basis_override)
  if (row.avgifter_basis == null || row.avgifter_basis === 0 || row.gross_salary == null) {
    return Math.trunc(row.avgifter_basis ?? 0)
  }
  const { car, other, fuel } = agiBenefitOre(row)
  return Math.trunc(row.gross_salary) + Math.trunc(car / 100)
    + Math.trunc(other / 100) + Math.trunc(Math.trunc(fuel / 100) * 5 / 6)
}

// Use integer ten-thousandths of SEK until each rate group is complete.
// A fee rounded to öre per employee can already have crossed a krona.
export function agiPayment(rows: TaxRow[], config?: Record<string, unknown> | null) {
  let totalTax = 0
  const fees = new Map<number, number>()
  const add = (rate: number, basis: number, fixed?: number) => {
    const bp = Math.round(rate * 10000)
    const amount = fixed == null ? basis * bp : Math.round(roundOre(fixed) * 100) * 100
    const sum = (fees.get(bp) ?? 0) + amount
    if (!Number.isSafeInteger(sum) || amount < 0) throw new Error('Ogiltigt avgiftsunderlag i AGI.')
    fees.set(bp, sum)
  }
  for (const row of rows) {
    if (row.removed_from_agi) continue
    totalTax += Math.trunc(row.tax_withheld_override ?? row.tax_withheld)
    const rate = row.avgifter_rate
    if (row.avgifter_amount_override != null || row.avgifter_basis == null) {
      // Preserve approved manual relief and pre-basis historical records.
      add(rate, 0, row.avgifter_amount_override ?? row.avgifter_amount)
      continue
    }
    const basis = agiFeeBasis(row)
    const category = feeCategory(row)
    const cap = category === 'youth' ? config?.avgifterYouthSalaryCap
      : row.avgifter_category === 'vaxa_stod' ? config?.avgifterVaxaStodCap : null
    const previous = category === 'youth' ? row.calculation_breakdown?.bookedMonthAvgifterBasis : 0
    const available = typeof cap === 'number' && cap > 0
      ? Math.max(0, cap - (typeof previous === 'number' ? Math.trunc(previous) : 0)) : null
    if (available != null && basis > available && typeof config?.avgifterTotal === 'number') {
      add(rate, available)
      add(config.avgifterTotal, basis - available)
    } else {
      add(rate, basis)
    }
  }
  const totalAvgifterAmount = [...fees.values()].reduce((sum, units) => sum + Math.trunc(units / 10000), 0)
  return { totalTax, totalAvgifterAmount }
}

type IdentifiedRow = TaxRow & { employee?: { specification_number: number; f_skatt_status?: string | null } | null }

export function paymentMatches(
  period: string,
  declaration: { total_tax: number; total_avgifter: number; xml_content: string },
  rows: IdentifiedRow[],
  config?: Record<string, unknown> | null,
) {
  if (!rows.every(validAgiAmounts)) return false
  if (rows.some(row => !row.removed_from_agi && (row.line_items?.some(item => item.item_type === 'benefit_fuel')
      || (period >= '2026-01' && row.avgifter_category === 'vaxa_stod')))) return false
  const { totalTax, totalAvgifterAmount } = agiPayment(rows, config)
  if (totalTax !== declaration.total_tax || totalAvgifterAmount !== declaration.total_avgifter) return false
  // Check the format produced by xml-generator. A matching sum cannot
  // detect one missing IU, an extra zero-tax IU or two exchanged deductions.
  const xml = declaration.xml_content
  if (!xml || !/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) return false
  if (/faltkod="(?:015|139|018|134|098)"/.test(xml)
      || (period >= '2026-01' && /faltkod="(?:062|063)"/.test(xml))) return false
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

  const expected = new Map<number, IdentifiedRow>()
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
    // A prior XML file may have rounded FK011 up even when this did not
    // change the tax or contribution total. Check the recipient, too.
    const excluded = row.employee?.f_skatt_status === 'f_skatt'
    const benefits = agiBenefitOre(row)
    const car = row.removed_from_agi ? 0 : Math.trunc(benefits.car / 100)
    const other = row.removed_from_agi ? 0 : Math.trunc(benefits.other / 100)
    if (!matchesField(block, 'SkatteplOvrigaFormanerUlagAG', '012', excluded ? 0 : other)
        || !matchesField(block, 'SkatteplOvrigaFormanerEjUlagSA', '132', excluded ? other : 0)
        || !matchesField(block, 'SkatteplBilformanUlagAG', '013', excluded ? 0 : car)
        || !matchesField(block, 'SkatteplBilformanEjUlagSA', '133', excluded ? car : 0)) return false
    if (row.gross_salary != null) {
      const cash = row.removed_from_agi ? 0 : Math.max(0, Math.trunc(row.gross_salary))
      if (!matchesField(block, 'KontantErsattningUlagAG', '011', excluded ? 0 : cash)
          || !matchesField(block, 'KontantErsattningEjUlagSA', '131', excluded ? cash : 0)) return false
    }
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
  return db.from('salary_runs').select('id, calculation_params', { count: 'exact' })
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
    .select('employee:employees(specification_number,f_skatt_status), calculation_breakdown, gross_salary, avgifter_basis, avgifter_basis_override, line_items:salary_line_items(item_type,amount), line_count:salary_line_items(count), tax_withheld, tax_withheld_override, avgifter_amount, avgifter_amount_override, avgifter_category, avgifter_rate, removed_from_agi', { count: 'exact' })
    .eq('company_id', companyId)
    .eq('salary_run_id', declaration.salary_run_id)
  if (error || !roster?.length || !completeRoster(roster, count) || count !== declaration.employee_count) return false
  const runs = await paymentRuns(db, companyId, period).limit(2)
  if (runs.error || runs.count !== 1 || runs.data?.length !== 1 || runs.data[0].id !== declaration.salary_run_id) return false
  return paymentMatches(period, declaration, roster.map(row => {
    const employee = row.employee
    return { ...row, employee: !Array.isArray(employee) ? employee : employee.length === 1 ? employee[0] : null }
  }), runs.data[0].calculation_params)
}
