import { describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { reviewMonth, reviewTotals } from '../agi/month-review'

const rates = { avgifterYouthSalaryCap: 25000, avgifterYouthRate: 0.2081, avgifterTotal: 0.3142 }
const row = {
  employee: { personnummer: '199001019802' }, employee_id: 'p', salary_run_id: 'a',
  gross_salary: 20000, net_salary: 16000, tax_withheld: 4000,
  avgifter_basis: 20000, avgifter_amount: 4162, avgifter_category: 'youth', avgifter_rate: 0.2081,
}
const second = { ...row, salary_run_id: 'b', avgifter_amount_override: 5753.5, tax_withheld_override: 3500 }

function source(rows: unknown[], count: number, ids = ['a', 'b']) {
  const from = vi.fn((name: string) => {
    const chain = name === 'salary_runs' ? { data: ids.map(id => ({ id })), count: ids.length } :
      name === 'salary_payroll_config' ? { data: { avgifter_youth_salary_cap: 25000, avgifter_youth_rate: .2081, avgifter_total: .3142 } } :
        { data: rows, count }
    return Object.assign(chain, Object.fromEntries(['select','eq','in','gte','lte','single'].map(key => [key, vi.fn().mockReturnThis()])))
  })
  return { from } as unknown as SupabaseClient
}

describe('monthly salary review', () => {
  it('uses the payment month, effective tax and one monthly cap without exposing identity', async () => {
    const db = source([row, second], 2)
    const result = await reviewMonth(db, 'co', '2026-04', 'b')
    expect(result).toEqual({ state: 'multiple', runs: 2, people: 1, excluded: 0, differences: 0,
      gross: 40000, net: 32500, totalTax: 7500, totalAvgifterAmount: 9915 })
    const runs = vi.mocked(db.from).mock.results[0].value
    expect(runs.eq).toHaveBeenCalledWith('company_id', 'co')
    expect(runs.gte).toHaveBeenCalledWith('payment_date', '2026-04-01')
    expect(runs.lte).toHaveBeenCalledWith('payment_date', '2026-04-30')
  })
  it('flags a second rebate and respects removed rows and basis overrides', () => {
    expect(reviewTotals([row, row], rates)).toMatchObject({ differences: 1 })
    expect(reviewTotals([row, { ...second, removed_from_agi: true }], rates))
      .toMatchObject({ excluded: 1, gross: 20000, totalTax: 4000, differences: 0 })
    expect(reviewTotals([{ ...row, avgifter_basis_override: 10000, avgifter_amount_override: 2081 }], rates))
      .toMatchObject({ differences: 0 })
  })
  it('withholds ambiguous and incomplete totals', async () => {
    expect(reviewTotals([row, { ...second, employee_id: 'q' }], rates)).toEqual({ state: 'identity' })
    expect(reviewTotals([row], null)).toEqual({ state: 'incomplete' })
    for (const db of [source([row], 1), source([row, second], 3), source([row, {}], 2), source([], 0, ['b'])]) {
      expect(await reviewMonth(db, 'co', '2026-04', 'a')).toEqual({ state: 'incomplete' })
    }
    expect(await reviewMonth(source([], 0, ['a']), 'co', '2026-04', 'a')).toBeNull()
  })
})
