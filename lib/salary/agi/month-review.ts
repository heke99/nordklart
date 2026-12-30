import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { savedDeclaration } from './specifications'
import { roundOre } from '@/lib/money'
import { readEmployeeIdentity } from '../employee-identity'
import { effectivePay } from '../effective-pay'
import { completeRoster } from '../roster'
import { loadPayrollConfig, type PayrollConfig } from '../payroll-config'
import { agiPayment, feeCategory, paymentRuns, validAgiAmounts } from './payment'

const roster = z.array(z.object({
  salary_run_id: z.string().min(1), employee_id: z.string().min(1),
  employee: z.object({ personnummer: z.string(), specification_number: z.number().nullish() }),
  gross_salary: z.number(), net_salary: z.number(),
  tax_withheld: z.number(), tax_withheld_override: z.number().nullish(),
  avgifter_basis: z.number(), avgifter_basis_override: z.number().nullish(),
  avgifter_amount: z.number(), avgifter_amount_override: z.number().nullish(),
  avgifter_category: z.string().nullish(), avgifter_rate: z.number(),
  removed_from_agi: z.boolean().nullish(),
  line_items: z.array(z.object({ item_type: z.string(), amount: z.number() })),
  line_count: z.array(z.object({ count: z.number().int().nonnegative() })).length(1),
}))

const incomplete = { state: 'incomplete' as const }
const specificationConflict = { state: 'specification' as const }
const identityConflict = { state: 'identity' as const }

type Rates = Pick<PayrollConfig, 'avgifterYouthRate' | 'avgifterYouthSalaryCap' | 'avgifterTotal'>

type Recipient = {
  category: string
  rate: number
  gross: number
  net: number
  tax: number
  basis: number
  amount: number
  adjusted: boolean
  basisAdjusted: boolean
  items: Array<{ item_type: string; amount: number }>
}

// Preview one IU per recipient for this payment month. Never manufacture a
// number from list order, reuse a number, or silently merge legacy contracts.
// Only aggregates leave the server. No absence or submission is inferred.
export function reviewTotals(
  rows: z.infer<typeof roster>,
  rates: Rates | null,
  previous: z.infer<typeof savedDeclaration>['individuppgifter'] = [],
) {
  const identities = new Map<string, string>()
  function identityOf(stored: string) {
    // Decrypt the same employee join at most once per request.
    const known = identities.get(stored)
    if (known) return known
    try {
      const identity = readEmployeeIdentity(stored)
      identities.set(stored, identity)
      return identity
    } catch {
      return null
    }
  }

  const numberByIdentity = new Map<string, number>()
  const identityByNumber = new Map<number, string>()
  const previouslyActive = new Set<number>()
  function bind(identity: string, number: number | null | undefined): number | null {
    if (number == null || !Number.isInteger(number) || number < 1 || number > 999_999_999) return null
    if (numberByIdentity.has(identity) && numberByIdentity.get(identity) !== number) return null
    if (identityByNumber.has(number) && identityByNumber.get(number) !== identity) return null
    numberByIdentity.set(identity, number)
    identityByNumber.set(number, identity)
    return number
  }
  for (const saved of previous) {
    const identity = identityOf(saved.personnummer)
    if (!identity || numberByIdentity.has(identity) || !bind(identity, saved.specificationNumber)) {
      return specificationConflict
    }
    if (!saved.removed) previouslyActive.add(saved.specificationNumber)
  }

  const identityByEmployee = new Map<string, string>()
  const employeeByIdentity = new Map<string, string>()
  const runRows = new Set<string>()
  const recipients = new Map<number, Recipient>()
  let excluded = 0
  for (const row of rows) {
    const key = row.salary_run_id + ':' + row.employee_id
    if (runRows.has(key)) return incomplete
    runRows.add(key)
    const identity = identityOf(row.employee.personnummer)
    if (!identity) return identityConflict
    if (identityByEmployee.has(row.employee_id) && identityByEmployee.get(row.employee_id) !== identity) return identityConflict
    if (employeeByIdentity.has(identity) && employeeByIdentity.get(identity) !== row.employee_id) return identityConflict
    identityByEmployee.set(row.employee_id, identity)
    employeeByIdentity.set(identity, row.employee_id)
    const number = bind(identity, row.employee.specification_number)
    if (!number) return specificationConflict

    // An explicit removal still refers to the original FK570, but its
    // salary, tax and fees must never contribute to the active totals.
    previouslyActive.delete(number)
    if (row.removed_from_agi) {
      excluded++
      continue
    }

    const category = feeCategory(row)
    const person: Recipient = recipients.get(number) ?? {
      category, rate: row.avgifter_rate, gross: 0, net: 0, tax: 0, basis: 0, amount: 0, adjusted: false,
      basisAdjusted: false, items: [],
    }
    if (person.category !== category || person.rate !== row.avgifter_rate) return identityConflict
    const { tax, net, valid } = effectivePay(row)
    const basis = row.avgifter_basis_override ?? row.avgifter_basis
    const amount = row.avgifter_amount_override ?? row.avgifter_amount
    if (!valid || !validAgiAmounts(row) || row.line_items.some(item => item.item_type === 'benefit_fuel')) return incomplete
    person.gross = roundOre(person.gross + row.gross_salary)
    person.net = roundOre(person.net + net)
    person.tax = roundOre(person.tax + tax)
    person.basis = roundOre(person.basis + basis)
    person.amount = roundOre(person.amount + amount)
    person.adjusted ||= row.avgifter_amount_override != null
    person.basisAdjusted ||= row.avgifter_basis_override != null
    for (const item of row.line_items) {
      if (item.item_type.startsWith('benefit_')) person.items.push(item)
    }
    recipients.set(number, person)
  }
  // An earlier IU may not vanish silently. Require an explicit removal.
  if (previouslyActive.size) return specificationConflict

  let gross = 0, net = 0, differences = 0
  const paymentRows = []
  for (const person of recipients.values()) {
    const { category, basis, amount } = person
    gross = roundOre(gross + person.gross)
    net = roundOre(net + person.net)
    // Combine all payments for this IU before truncating each distinct
    // box. Fractional cash and benefits cannot jointly make a krona.
    paymentRows.push({
      gross_salary: person.gross, line_items: person.items,
      avgifter_basis_override: person.basisAdjusted ? basis : null,
      tax_withheld: person.tax, avgifter_amount: amount, avgifter_category: category, avgifter_rate: person.rate,
      avgifter_basis: basis, avgifter_amount_override: person.adjusted ? amount : null,
    })
    if (category !== 'youth') continue
    if (!rates?.avgifterYouthRate || !rates.avgifterYouthSalaryCap || !rates.avgifterTotal) return incomplete
    const reduced = Math.min(basis, rates.avgifterYouthSalaryCap)
    const expected = roundOre(roundOre(reduced * rates.avgifterYouthRate) +
      roundOre(roundOre(basis - reduced) * rates.avgifterTotal))
    if (amount !== expected) differences++
  }
  return { state: 'multiple' as const, people: recipients.size, gross, net, excluded, differences, ...agiPayment(paymentRows, rates) }
}

export async function reviewMonth(db: SupabaseClient, companyId: string, period: string, id: string) {
  try {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) return incomplete
    const runs = await paymentRuns(db, companyId, period)
    if (runs.error || !runs.data || runs.count !== runs.data.length) return incomplete
    const ids = new Set(runs.data.map(run => run.id))
    if (!ids.has(id) || ids.size !== runs.count) return incomplete
    if (ids.size === 1) return null
    const [year, month] = period.split('-').map(Number)
    const [result, prior] = await Promise.all([
      db.from('salary_run_employees')
        .select('salary_run_id, employee_id, employee:employees(personnummer, specification_number), gross_salary, net_salary, tax_withheld, tax_withheld_override, avgifter_basis, avgifter_basis_override, avgifter_amount, avgifter_amount_override, avgifter_category, avgifter_rate, removed_from_agi, line_items:salary_line_items(item_type,amount), line_count:salary_line_items(count)', { count: 'exact' })
        .eq('company_id', companyId).in('salary_run_id', [...ids]),
      db.from('agi_declarations')
        .select('employee_count, individuppgifter')
        .eq('company_id', companyId).eq('period_year', year).eq('period_month', month)
        .maybeSingle(),
    ])
    if (result.error || prior.error) return incomplete
    const rows = roster.parse(result.data)
    if (!completeRoster(rows, result.count)) return incomplete
    const seen = new Set(rows.map(row => row.salary_run_id))
    if (seen.size !== ids.size || [...seen].some(run => !ids.has(run))) return incomplete
    const previous = prior.data === null ? [] : savedDeclaration.parse(prior.data).individuppgifter
    const rates = rows.some(row => !row.removed_from_agi && feeCategory(row) === 'youth')
      ? await loadPayrollConfig(db, year) : null
    const totals = reviewTotals(rows, rates, previous)
    if (totals.state !== 'multiple') return totals
    return { runs: ids.size, ...totals }
  } catch {
    return incomplete
  }
}

export type MonthReview = Awaited<ReturnType<typeof reviewMonth>>
