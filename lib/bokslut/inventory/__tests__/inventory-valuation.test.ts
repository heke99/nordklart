import { describe, expect, it } from 'vitest'
import { InventoryValuationError, planInventoryAdjustment, valueInventory, valueInventoryBatch } from '../inventory-valuation'

describe('valueInventory (IL 17 kap. 3–4 §§)', () => {
  it('uses the lower of cost and net realisable value', () => {
    expect(valueInventory({ account: '1460', cost: 100_000, netRealizableValue: 90_000, method: 'lowest_value' }).value).toBe(90_000)
    expect(valueInventory({ account: '1460', cost: 100_000, method: 'lowest_value' }).value).toBe(100_000)
  })

  it('allows 97 % of cost under the alternative rule', () => {
    const v = valueInventory({ account: '1460', cost: 100_000, method: 'alternative_97' })
    expect(v.value).toBe(97_000)
    expect(v.taxFloor).toBe(97_000)
    expect(v.changeAccount).toBe('4960')
  })

  it('rejects non-inventory accounts', () => {
    expect(() => valueInventory({ account: '1930', cost: 1, method: 'lowest_value' })).toThrow(InventoryValuationError)
  })
})

describe('planInventoryAdjustment', () => {
  it('books an increase Dr 1460 / Cr 4960', () => {
    const lines = planInventoryAdjustment(valueInventory({ account: '1460', cost: 120_000, method: 'lowest_value' }), 100_000)
    expect(lines).toMatchObject([
      { account_number: '1460', debit_amount: 20_000, credit_amount: 0 },
      { account_number: '4960', debit_amount: 0, credit_amount: 20_000 },
    ])
  })

  it('books a decrease Dr 4950 / Cr 1450', () => {
    const lines = planInventoryAdjustment(valueInventory({ account: '1450', cost: 30_000, method: 'lowest_value' }), 50_000)
    expect(lines).toMatchObject([
      { account_number: '4950', debit_amount: 20_000 },
      { account_number: '1450', credit_amount: 20_000 },
    ])
  })

  it('is empty when the booked balance already matches', () => {
    expect(planInventoryAdjustment(valueInventory({ account: '1460', cost: 50_000, method: 'lowest_value' }), 50_000)).toEqual([])
  })
})

describe('K2 12.5', () => {
  const count = { account: '1460', cost: 100_000, method: 'alternative_97' as const }
  it('prevents a 37000 SEK overvaluation', () => {
    expect(valueInventory({ ...count, netRealizableValue: 60_000 }).value).toBe(60_000)
  })
  it('compares the aggregate once, with separate group minima', () => {
    const rows = valueInventoryBatch([
      { ...count, netRealizableValue: 60_000, additionalGroups: [{ cost: 10_000, netRealizableValue: 70_000 }] },
      { ...count, account: '1450' },
    ])
    expect(rows.map((row) => row.value)).toEqual([70_000, 100_000])
    expect(valueInventoryBatch([{ ...count, netRealizableValue: 95_000 }, { ...count, account: '1450' }])
      .map((row) => row.value)).toEqual([97_000, 97_000])
  })
  it('rounds only the combined discount', () => {
    expect(valueInventoryBatch([{ ...count, cost: 0.1 }, { ...count, account: '1450', cost: 0.1 }])
      .map((row) => row.value)).toEqual([0.1, 0.09])
  })
  it('refuses mixed methods and work in progress outside the general rule', () => {
    expect(() => valueInventoryBatch([count, { ...count, account: '1450', method: 'lowest_value' }])).toThrow(InventoryValuationError)
    expect(() => valueInventory({ ...count, account: '1470' })).toThrow(InventoryValuationError)
  })
})
