import { describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { specificationsMatch } from '../agi/specifications'
import { encryptPersonnummer } from '../personnummer'
import { buildIndividuppgifterSnapshot } from '../agi/xml-generator'
import { reviewMonth, reviewTotals } from '../agi/month-review'

const rates = { avgifterYouthSalaryCap: 25000, avgifterYouthRate: 0.2081, avgifterTotal: 0.3142 }
const row = {
  employee: { personnummer: '199001019802', specification_number: 41 }, employee_id: 'p', salary_run_id: 'a',
  gross_salary: 20000, net_salary: 16000, tax_withheld: 4000,
  line_items: [], line_count: [{ count: 0 }],
  avgifter_basis: 20000, avgifter_amount: 4162, avgifter_category: 'youth', avgifter_rate: 0.2081,
}
const second = { ...row, salary_run_id: 'b', avgifter_amount_override: 5753.5, tax_withheld_override: 3500 }

const other = { ...row, employee_id: 'q', employee: { personnummer: '199001019810', specification_number: 87 } }
const saved = { personnummer: row.employee.personnummer, specificationNumber: 41 }
const savedOther = { personnummer: other.employee.personnummer, specificationNumber: 87 }

function source(rows: unknown[], count: number, ids = ['a', 'b'], previous: { data: unknown, error?: unknown } = { data: null }) {
  const from = vi.fn((name: string) => {
    const chain = name === 'salary_runs' ? { data: ids.map(id => ({ id })), count: ids.length } :
      name === 'agi_declarations' ? { ...previous } :
      name === 'salary_payroll_config' ? { data: { avgifter_youth_salary_cap: 25000, avgifter_youth_rate: .2081, avgifter_total: .3142 } } :
        { data: rows, count }
    return Object.assign(chain, Object.fromEntries(['select','eq','in','gte','lte','single','maybeSingle'].map(key => [key, vi.fn().mockReturnThis()])))
  })
  return { from } as unknown as SupabaseClient
}

describe('monthly salary review', () => {
  it('uses the payment month, effective tax and one monthly cap without exposing identity', async () => {
    const db = source([row, second], 2, ['a', 'b'], { data: { employee_count: 1, individuppgifter: [saved] } })
    const result = await reviewMonth(db, 'co', '2026-04', 'b')
    expect(result).toEqual({ state: 'multiple', runs: 2, people: 1, excluded: 0, differences: 0,
      gross: 40000, net: 32500, totalTax: 7500, totalAvgifterAmount: 9915 })
    const runs = vi.mocked(db.from).mock.results[0].value
    expect(runs.eq).toHaveBeenCalledWith('company_id', 'co')
    expect(runs.gte).toHaveBeenCalledWith('payment_date', '2026-04-01')
    expect(runs.lte).toHaveBeenCalledWith('payment_date', '2026-04-30')
    const declarations = vi.mocked(db.from).mock.results[2].value
    expect(declarations.eq).toHaveBeenCalledWith('company_id', 'co')
    expect(declarations.eq).toHaveBeenCalledWith('period_year', 2026)
    expect(declarations.eq).toHaveBeenCalledWith('period_month', 4)
  })

  it('matches an encrypted employee and a legacy row against a generated snapshot without disclosing identity', async () => {
    const personnummer = encryptPersonnummer(saved.personnummer)
    const snapshot = buildIndividuppgifterSnapshot([{
      personnummer, specificationNumber: 41, grossSalary: 20000, taxWithheld: 4000, avgifterBasis: 20000,
    }])
    const encrypted = { ...row, employee: { ...row.employee, personnummer } }
    const db = source([encrypted, second], 2, ['a', 'b'], {
      data: { employee_count: 1, individuppgifter: snapshot },
    })
    expect(await reviewMonth(db, 'co', '2026-04', 'a')).toEqual({
      state: 'multiple', runs: 2, people: 1, excluded: 0, differences: 0,
      gross: 40000, net: 32500, totalTax: 7500, totalAvgifterAmount: 9915,
    })
  })

  it('drops fractional tax once per recipient, retaining öre for net pay and fee groups regardless of order', () => {
    const rows = [
      { ...row, tax_withheld_override: 4000.75 },
      { ...second, tax_withheld_override: 3500.75 },
      { ...other, tax_withheld_override: 4000.75 },
    ]
    const expected = { state: 'multiple', people: 2, excluded: 0, differences: 0,
      gross: 60000, net: 48497.75, totalTax: 11501, totalAvgifterAmount: 14077 }
    expect(reviewTotals(rows, rates, [savedOther, saved])).toEqual(expected)
    expect(reviewTotals(rows.reverse(), rates, [saved, savedOther])).toEqual(expected)
  })

  it.each([
    [10514.49, .01, 'benefit_other', 6606],  // FK011 21028.98 and FK012 .02
    [10514, .50, 'benefit_car', 6606],       // FK012 .50 and FK013 .50
    [10514, .50, 'benefit_other', 6607],     // two lines in FK012 add to one krona
  ] as const)('truncates the monthly IU by box for %s plus %s and %s', async (gross, benefit, kind, expected) => {
    const payment = (id: string, type: string) => ({
      ...row, salary_run_id: id, avgifter_category: 'standard', avgifter_rate: .3142,
      gross_salary: gross, net_salary: gross - 3000, tax_withheld: 3000,
      avgifter_basis: gross + benefit, avgifter_amount: 3303.50,
      line_items: [{ item_type: type, amount: benefit }], line_count: [{ count: 1 }],
    })
    const payments = [payment('a', 'benefit_meals'), payment('b', kind)]
    const result = { state: 'multiple', people: 1, totalTax: 6000, totalAvgifterAmount: expected }
    expect(await reviewMonth(source(payments, 2), 'co', '2026-04', 'b')).toMatchObject(result)
    expect(reviewTotals(payments.reverse(), null)).toMatchObject(result)
  })

  it('withholds the monthly preview when an embedded item is missing', async () => {
    const short = { ...row, line_count: [{ count: 1 }] }
    expect(await reviewMonth(source([short, second], 2), 'co', '2026-04', 'b')).toEqual({ state: 'incomplete' })
  })

  it('requires a valid and stable recipient number and rejects reused identifiers', () => {
    for (const specification_number of [null, 0, -1, 1.5, 1_000_000_000, 42]) {
      const current = { ...second, employee: { ...second.employee, specification_number } }
      expect(reviewTotals([row, current], rates)).toEqual({ state: 'specification' })
    }
    const reuse = { ...other, employee: { ...other.employee, specification_number: 41 } }
    expect(reviewTotals([row, reuse], rates)).toEqual({ state: 'specification' })
    expect(reviewTotals([reuse], rates, [{ ...saved, removed: true }])).toEqual({ state: 'specification' })
    expect(reviewTotals([row], rates, [saved, saved])).toEqual({ state: 'specification' })
    expect(reviewTotals([row, { ...second, employee: other.employee }], rates)).toEqual({ state: 'identity' })
  })

  it('requires explicit removal of prior recipients and retains their numbers', () => {
    const removed = { ...other, removed_from_agi: true }
    expect(reviewTotals([row], rates, [saved, savedOther])).toEqual({ state: 'specification' })
    expect(reviewTotals([row, removed], rates, [saved, savedOther]))
      .toMatchObject({ state: 'multiple', people: 1, gross: 20000, excluded: 1, totalTax: 4000 })
    expect(reviewTotals([row], rates, [saved, { ...savedOther, removed: true }]))
      .toMatchObject({ state: 'multiple', people: 1, gross: 20000, excluded: 0 })
  })

  it('rejects changed numbers and incomplete or inaccessible earlier declarations', async () => {
    const changed = { employee_count: 1, individuppgifter: [{ ...saved, specificationNumber: 43 }] }
    const review = (previous: { data: unknown, error?: unknown }) =>
      reviewMonth(source([row, second], 2, ['a', 'b'], previous), 'co', '2026-04', 'a')
    expect(await review({ data: changed })).toEqual({ state: 'specification' })
    expect(await review({ data: { ...changed, employee_count: 2 } })).toEqual({ state: 'incomplete' })
    expect(await review({ data: null, error: {} })).toEqual({ state: 'incomplete' })
  })

  it('flags a second rebate and respects removed rows and basis overrides', () => {
    expect(reviewTotals([row, { ...row, salary_run_id: 'b' }], rates)).toMatchObject({ differences: 1 })
    expect(reviewTotals([row, { ...second, removed_from_agi: true }], rates))
      .toMatchObject({ excluded: 1, gross: 20000, totalTax: 4000, differences: 0 })
    expect(reviewTotals([{ ...row, avgifter_basis_override: 10000, avgifter_amount_override: 2081 }], rates))
      .toMatchObject({ differences: 0 })
  })
  it('withholds ambiguous and incomplete totals', async () => {
    expect(reviewTotals([row, { ...second, employee_id: 'q' }], rates)).toEqual({ state: 'identity' })
    expect(reviewTotals([row, row], rates)).toEqual({ state: 'incomplete' })
    expect(reviewTotals([{ ...row, tax_withheld_override: 20001 }], rates)).toEqual({ state: 'incomplete' })
    expect(reviewTotals([{ ...row, avgifter_amount_override: -1 }], rates)).toEqual({ state: 'incomplete' })
    expect(reviewTotals([row], null)).toEqual({ state: 'incomplete' })
    for (const db of [
      source([row, second], 2, ['a', 'c']), source([row, second], 2, ['a', 'a']),
      source([row], 1), source([row, second], 3), source([row, {}], 2), source([], 0, ['b'])]) {
      expect(await reviewMonth(db, 'co', '2026-04', 'a')).toEqual({ state: 'incomplete' })
    }
    expect(await reviewMonth(source([], 0, ['a']), 'co', '2026-04', 'a')).toBeNull()
  })
})

it('retains the original FK570 across edits, including prior removals and changed row order', () => {
  const prior = { employee_count: 2, individuppgifter: [saved, { ...savedOther, removed: true }] }
  expect(specificationsMatch(prior, [savedOther, saved], true)).toBe(true)
  expect(specificationsMatch(prior, [saved, { ...saved, specificationNumber: 87 }], true)).toBe(false)
  expect(specificationsMatch(prior, [saved, { ...savedOther, specificationNumber: 88 }], true)).toBe(false)
  expect(specificationsMatch({ ...prior, employee_count: 3 }, [saved], true)).toBe(false)
  expect(specificationsMatch(null, [{ ...saved, removed: true }], false)).toBe(false)
  expect(specificationsMatch(null, [{ ...saved, specificationNumber: 1_000_000_000 }], false)).toBe(false)
  expect(specificationsMatch(null, [saved, { ...savedOther, specificationNumber: 41 }], false)).toBe(false)
})

it('counts two payment dates in one month and excludes surrounding dates and a corrected run', async () => {
  const db = source([row, second], 2)
  const runs = [
    { id: 'later', payment_date: '2026-05-01', status: 'paid' },
    { id: 'b', payment_date: '2026-04-30', status: 'booked' },
    { id: 'old', payment_date: '2026-04-25', status: 'corrected' },
    { id: 'a', payment_date: '2026-04-01', status: 'paid' },
    { id: 'earlier', payment_date: '2026-03-31', status: 'paid' },
  ]
  let selected = runs
  vi.mocked(db.from).mockImplementationOnce(() => ({
    select(){ return this }, eq(){ return this },
    in(field: 'status', allowed: string[]){ selected = selected.filter(row => allowed.includes(row[field])); return this },
    gte(field: 'payment_date', from: string){ selected = selected.filter(row => row[field] >= from); return this },
    lte(field: 'payment_date', to: string){
      selected = selected.filter(row => row[field] <= to)
      return { data: selected, count: selected.length }
    },
  }) as never)
  expect(await reviewMonth(db, 'co', '2026-04', 'a')).toMatchObject({
    state: 'multiple', runs: 2, people: 1, totalTax: 7500, totalAvgifterAmount: 9915,
  })
  expect(selected.map(run => run.id)).toEqual(['b', 'a'])
})
