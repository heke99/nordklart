import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { roundOre } from '@/lib/money'
import { readEmployeeIdentity } from '../employee-identity'
import { loadPayrollConfig, type PayrollConfig } from '../payroll-config'
import { agiPayment, feeCategory, paymentRuns } from './payment'

const roster = z.array(z.object({
  salary_run_id: z.string(), employee_id: z.string(),
  employee: z.object({ personnummer: z.string() }),
  gross_salary: z.number(), net_salary: z.number(),
  tax_withheld: z.number(), tax_withheld_override: z.number().nullish(),
  avgifter_basis: z.number(), avgifter_basis_override: z.number().nullish(),
  avgifter_amount: z.number(), avgifter_amount_override: z.number().nullish(),
  avgifter_category: z.string().nullish(), avgifter_rate: z.number(),
  removed_from_agi: z.boolean().nullish(),
}))

type Rates = Pick<PayrollConfig, 'avgifterYouthRate' | 'avgifterYouthSalaryCap' | 'avgifterTotal'>

// Review only. Do not construct IU, allocate specification numbers, include
// absences or infer that a previous submission can be replaced from these totals.
export function reviewTotals(rows: z.infer<typeof roster>, rates: Rates | null) {
  let gross = 0, net = 0, excluded = 0, differences = 0
  const people = new Map<string, { id: string; category: string; basis: number; amount: number }>()
  for (const row of rows) {
    if (row.removed_from_agi) {
      excluded++
      continue
    }
    const identity = readEmployeeIdentity(row.employee.personnummer)
    const category = feeCategory(row)
    const person = people.get(identity) ?? { id: row.employee_id, category, basis: 0, amount: 0 }
    if (person.id !== row.employee_id || person.category !== category) return { state: 'identity' as const }
    person.basis = roundOre(person.basis + (row.avgifter_basis_override ?? row.avgifter_basis))
    person.amount = roundOre(person.amount + (row.avgifter_amount_override ?? row.avgifter_amount))
    people.set(identity, person)
    gross = roundOre(gross + row.gross_salary)
    net = roundOre(net + row.net_salary + row.tax_withheld - (row.tax_withheld_override ?? row.tax_withheld))
  }
  for (const { category, basis, amount } of people.values()) {
    if (category !== 'youth') continue
    if (!rates?.avgifterYouthRate || !rates.avgifterYouthSalaryCap || !rates.avgifterTotal || basis < 0) {
      return { state: 'incomplete' as const }
    }
    const reduced = Math.min(basis, rates.avgifterYouthSalaryCap)
    const expected = roundOre(roundOre(reduced * rates.avgifterYouthRate) +
      roundOre(roundOre(basis - reduced) * rates.avgifterTotal))
    if (amount !== expected) differences++
  }
  return { state: 'multiple' as const, people: people.size, gross, net, excluded, differences, ...agiPayment(rows) }
}

export async function reviewMonth(db: SupabaseClient, companyId: string, period: string, id: string) {
  const incomplete = { state: 'incomplete' as const }
  try {
    const runs = await paymentRuns(db, companyId, period)
    if (runs.error || !runs.data || runs.count !== runs.data.length) return incomplete
    const ids = runs.data.map(run => run.id)
    if (!ids.includes(id)) return incomplete
    if (ids.length === 1) return null
    const result = await db.from('salary_run_employees')
      .select('salary_run_id, employee_id, employee:employees(personnummer), gross_salary, net_salary, tax_withheld, tax_withheld_override, avgifter_basis, avgifter_basis_override, avgifter_amount, avgifter_amount_override, avgifter_category, avgifter_rate, removed_from_agi', { count: 'exact' })
      .eq('company_id', companyId).in('salary_run_id', ids)
    const rows = roster.parse(result.data)
    if (result.error || result.count !== rows.length || ids.some(run => !rows.some(row => row.salary_run_id === run))) return incomplete
    const rates = rows.some(row => !row.removed_from_agi && feeCategory(row) === 'youth')
      ? await loadPayrollConfig(db, Number(period.slice(0, 4))) : null
    return { runs: ids.length, ...reviewTotals(rows, rates) }
  } catch {
    return incomplete
  }
}

export type MonthReview = Awaited<ReturnType<typeof reviewMonth>>
