import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { generateAvgifterBasis } from '../avgifter-basis'
import { generateVacationLiability } from '../vacation-liability'
import { generateSalaryJournal } from '../salary-journal'

const april = { period_year: 2025, period_month: 4, status: 'booked' }
const person = {
  employee_id: 'p', salary_run: april, vacation_accrual: 120, vacation_accrual_avgifter: 12.25,
  vacation_days_taken: 1, avgifter_rate: 0.1021, avgifter_category: 'reduced_65plus',
  avgifter_basis: 1000, avgifter_amount: 102.1, gross_salary: 1000, net_salary: 800, tax_withheld: 200,
}

function database(rows: object[]) {
  return {
    from(table: string) {
      const records = table === 'employees' ? [{ id: 'p', vacation_days_per_year: 25 }] : rows
      return {
        select() { return this },
        eq() { return this },
        not() { return this },
        order() { return this },
        async range(start: number, end: number) {
          return { data: records.slice(start, end + 1), error: null }
        },
      }
    },
  } as unknown as SupabaseClient
}

describe('F45 payroll reports', () => {
  it('distinguishes historical relief at the same rate on the next page', async () => {
    const db = database([...Array(1000).fill(person), {
      ...person, avgifter_category: 'vaxa_stod', avgifter_amount_override: 0, avgifter_basis_override: 0,
    }])
    const result = await generateAvgifterBasis(db, 'company', 2025)
    expect(result.rows).toMatchObject([
      { employeeCount: 1000, category: 'reduced_65plus', amount: 102100 },
      { employeeCount: 1, category: 'vaxa_stod', amount: 0, basis: 0 },
    ])
  })

  it('keeps the most recent booked rate even if zero and returned first', async () => {
    const db = database([{
      ...person, salary_run: { ...april, period_month: 5 }, avgifter_rate: 0, vacation_accrual_avgifter: 0,
    }, person])
    const result = await generateVacationLiability(db, 'company', 2025)
    expect(result.rows).toMatchObject([{ avgifterRate: 0, totalLiability: 252.25, vacationDaysTaken: 2 }])
  })

  it('applies tax and fee changes once to payroll and employer cost', async () => {
    const db = database([{ ...person, tax_withheld_override: 215, avgifter_amount_override: 95 }])
    const result = await generateSalaryJournal(db, 'company', 2025)
    expect(result.totals).toMatchObject({ taxWithheld: 215, netSalary: 785, avgifterAmount: 95, totalEmployerCost: 1227.25 })
    expect((await generateAvgifterBasis(db, 'company', 2025)).totals.totalAmount).toBe(95)
  })
})
