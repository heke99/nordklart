import type { SupabaseClient } from '@supabase/supabase-js'
import { fetchAllRows } from '@/lib/supabase/fetch-all'
import { effectivePay, type StoredPay } from './effective-pay'
import { roundOre } from '@/lib/money'

export async function payHistory(db: SupabaseClient, companyId: string, paymentDate: string) {
  const rows = await fetchAllRows<StoredPay & { employee_id: string; vacation_earned?: unknown }>(async ({from, to}) => {
    const { data, error } = await db.from('salary_run_employees')
      .select('employee_id, gross_salary, tax_withheld, tax_withheld_override, net_salary, vacation_earned:calculation_breakdown->vacationEarned, salary_run:salary_runs!inner(payment_date, status)')
      .eq('company_id', companyId)
      .eq('salary_run.status', 'booked')
      .gte('salary_run.payment_date', paymentDate.slice(0, 4) + '-01-01')
      .lte('salary_run.payment_date', paymentDate)
      .order('id')
      .range(from, to)
    if (error || !data) throw new Error('Lönehistorik kunde inte läsas')
    return { data, error: null }
  })
  const totals = new Map<string, {gross: number; tax: number; net: number; vacationEarned?: number}>()
  for (const row of rows) {
    const { tax, net } = effectivePay(row)
    if (![row.gross_salary, row.tax_withheld, row.net_salary, tax, net].every(Number.isFinite)) {
      throw new Error('Lönehistorik är ofullständig')
    }
    const current = totals.get(row.employee_id) ?? {gross: 0, tax: 0, net: 0, vacationEarned: 0}
    totals.set(row.employee_id, {
      // Historical runs lack the before-withdrawal amount. Never use a partial year.
      vacationEarned: current.vacationEarned !== undefined && typeof row.vacation_earned === 'number'
        ? roundOre(current.vacationEarned + row.vacation_earned) : undefined,
      gross: roundOre(current.gross + row.gross_salary),
      tax: roundOre(current.tax + tax),
      net: roundOre(current.net + net),
    })
  }
  return totals
}

type ContributionRow = {
  employee_id: string
  employee?: unknown
  removed_from_agi?: boolean
  avgifter_basis: number
  avgifter_basis_override?: number | null
}

export type MonthBases = {
  byEmployee: Map<string, number>
  // Null indicates multiple contracts for the same recipient.
  employeeByIdentity: Map<string, string | null>
}

/** Already booked contributions consume the cap even if the draft's
 * payment date is earlier. Keep this window separate from payslip YTD. */
export async function bookedMonthBases(db: SupabaseClient, companyId: string, paymentDate: string) {
  const [year, month] = paymentDate.split('-').map(Number)
  const nextMonth = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10)
  const rows = await fetchAllRows<ContributionRow>(async ({from, to}) => {
    const { data, error } = await db.from('salary_run_employees')
      .select('employee_id, removed_from_agi, avgifter_basis, avgifter_basis_override, employee:employees(identity_reference), salary_run:salary_runs!inner(payment_date, status)')
      .eq('company_id', companyId)
      .eq('salary_run.status', 'booked')
      .gte('salary_run.payment_date', paymentDate.slice(0, 7) + '-01')
      .lt('salary_run.payment_date', nextMonth)
      .order('id')
      .range(from, to)
    if (error || !data) throw new Error('Månadens avgiftsunderlag kunde inte läsas')
    return { data, error: null }
  })
  const byEmployee = new Map<string, number>()
  const employeeByIdentity = new Map<string, string | null>()
  for (const row of rows) {
    if (row.removed_from_agi) continue
    const basis = row.avgifter_basis_override ?? row.avgifter_basis
    if (!Number.isFinite(basis) || basis < 0) throw new Error('Månadens avgiftsunderlag är ofullständigt')
    const id = row.employee_id
    byEmployee.set(id, roundOre((byEmployee.get(id) ?? 0) + basis))
    const identity = row.employee && typeof row.employee === 'object' && 'identity_reference' in row.employee
      ? row.employee.identity_reference : null
    if (typeof identity === 'string' && identity) {
      const existing = employeeByIdentity.get(identity)
      employeeByIdentity.set(identity, existing === undefined || existing === id ? id : null)
    }
  }
  return { byEmployee, employeeByIdentity }
}
