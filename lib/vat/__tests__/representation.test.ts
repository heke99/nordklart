import { describe, it, expect } from 'vitest'
import {
  REPRESENTATION_VAT_BASE_CAP_SEK,
  isRepresentationAccount,
  maxDeductibleRepresentationVat,
  capRepresentationVat,
  allocateRepresentationVat,
} from '../representation'

describe('isRepresentationAccount', () => {
  it('matches the BAS 6070-6079 range', () => {
    expect(isRepresentationAccount('6071')).toBe(true)
    expect(isRepresentationAccount('6072')).toBe(true)
    expect(isRepresentationAccount('6079')).toBe(true)
  })

  it('rejects other accounts', () => {
    expect(isRepresentationAccount('6110')).toBe(false)
    expect(isRepresentationAccount('5410')).toBe(false)
    expect(isRepresentationAccount('60711')).toBe(false)
  })
})

describe('maxDeductibleRepresentationVat', () => {
  it('caps at 300 kr underlag per person (ML 13 kap 27 §)', () => {
    expect(REPRESENTATION_VAT_BASE_CAP_SEK).toBe(300)
    // 4 persons × 300 kr × 25% = 300 kr max deductible VAT
    expect(maxDeductibleRepresentationVat(4, 0.25)).toBe(300)
    // 2 persons × 300 kr × 12% = 72 kr
    expect(maxDeductibleRepresentationVat(2, 0.12)).toBe(72)
  })

  it('returns 0 for invalid inputs', () => {
    expect(maxDeductibleRepresentationVat(0, 0.25)).toBe(0)
    expect(maxDeductibleRepresentationVat(-1, 0.25)).toBe(0)
    expect(maxDeductibleRepresentationVat(4, 0)).toBe(0)
    expect(maxDeductibleRepresentationVat(NaN, 0.25)).toBe(0)
  })
})

describe('capRepresentationVat', () => {
  it('passes through VAT below the cap', () => {
    // Lunch 4 pers, 1000 kr underlag → 250 kr moms ≤ cap 300 kr
    expect(capRepresentationVat({ vatAmount: 250, participantCount: 4, vatRate: 0.25 }))
      .toEqual({ deductible: 250, excess: 0 })
  })

  it('caps VAT above the maximum and returns the excess', () => {
    // Middag 2 pers, 4000 kr underlag → 1000 kr moms; cap = 2×300×0.25 = 150 kr
    expect(capRepresentationVat({ vatAmount: 1000, participantCount: 2, vatRate: 0.25 }))
      .toEqual({ deductible: 150, excess: 850 })
  })

  it('handles reduced 12% rate meals', () => {
    // 3 pers mat 12%: cap = 3×300×0.12 = 108
    expect(capRepresentationVat({ vatAmount: 200, participantCount: 3, vatRate: 0.12 }))
      .toEqual({ deductible: 108, excess: 92 })
  })

  it('deductible + excess always equals the original VAT', () => {
    const { deductible, excess } = capRepresentationVat({ vatAmount: 333.33, participantCount: 1, vatRate: 0.25 })
    expect(Math.round((deductible + excess) * 100) / 100).toBe(333.33)
  })
})

describe('F163 — a single meal allowance across the receipt', () => {
  function row(net: number, rate = 0.12, account = '6071') {
    return { line_total: net, vat_rate: rate, vat_amount: net * rate, account_number: account }
  }
  it.each([
    { amounts: [1000] }, { amounts: [500,500] }, { amounts: [300,300,400] },
    { amounts: [700,300] }, { amounts: [300,700] }, { amounts: [333,333,334] },
  ])('caps the invoice independently of splitting $amounts', ({ amounts }) => {
    const original = amounts.map(amount => row(amount))
    const { items, movedToCost } = allocateRepresentationVat(original, 2)
    expect(movedToCost).toBe(48)
    expect(items.reduce((sum,item) => sum + item.vat_amount, 0)).toBeCloseTo(72)
    expect(items.reduce((sum,item) => sum + item.line_total, 0)).toBeCloseTo(1048)
    items.forEach((item, index) => {
      expect(item.vat_amount + item.line_total).toBeCloseTo(original[index].line_total * 1.12)
    })
  })
  it('uses the net proportions at each rate and preserves unrelated items', () => {
    const rows = [row(400,0.12), row(400,0.06,'6072'), row(200,0.25), row(100,0.25,'6110')]
    const result = allocateRepresentationVat(rows, 2)
    expect(result.items.map(item => item.vat_amount)).toEqual([28.8,14.4,30,25])
    expect(result.items[3]).toEqual(rows[3])
    expect(allocateRepresentationVat([...rows].reverse(), 2).items.reverse()).toEqual(result.items)
  })
  it('applies the SEK cap in foreign currency and preserves manual reductions', () => {
    expect(allocateRepresentationVat([row(100)], 2, 10).items[0].vat_amount).toBe(7.2)
    expect(allocateRepresentationVat([{ ...row(1000), vat_amount: 15 }], 2).movedToCost).toBe(0)
    expect(allocateRepresentationVat([row(450)], 2).movedToCost).toBe(0)
    expect(allocateRepresentationVat([row(300),row(300)], 2).movedToCost).toBe(0)
  })
})
