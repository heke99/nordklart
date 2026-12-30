/**
 * Representation meals. The 300 SEK base applies per person and occasion.
 * Income-tax treatment is assessed independently of input VAT (IL 16 kap. 2 §).
 */

import { roundOre } from '@/lib/money'

/** Max deduction base per person, SEK excl VAT (ML 13 kap 27 §). */
export const REPRESENTATION_VAT_BASE_CAP_SEK = 300

/** BAS accounts that carry representation costs. */
export const REPRESENTATION_ACCOUNT_PATTERN = /^607\d$/

export function isRepresentationAccount(accountNumber: string): boolean {
  return REPRESENTATION_ACCOUNT_PATTERN.test(accountNumber)
}

/**
 * Maximum deductible input VAT for a representation meal.
 * `vatRate` is a fraction (0.12, 0.25).
 */
export function maxDeductibleRepresentationVat(
  participantCount: number,
  vatRate: number,
): number {
  if (!Number.isFinite(participantCount) || participantCount <= 0) return 0
  if (!Number.isFinite(vatRate) || vatRate <= 0) return 0
  return roundOre(participantCount * REPRESENTATION_VAT_BASE_CAP_SEK * vatRate)
}

/**
 * Cap a representation line's input VAT at the statutory maximum.
 * Returns the deductible VAT and the excess (which is a cost, not
 * deductible input VAT).
 */
export function capRepresentationVat(args: {
  vatAmount: number
  participantCount: number
  vatRate: number
}): { deductible: number; excess: number } {
  const total = roundOre(args.vatAmount)
  const max = maxDeductibleRepresentationVat(args.participantCount, args.vatRate)
  if (total <= max) return { deductible: total, excess: 0 }
  return {
    deductible: max,
    excess: roundOre(total - max),
  }
}

interface MealRow {
  account_number: string
  line_total: number
  vat_rate: number
  vat_amount: number
}

/**
 * One receipt = one occasion. Share one SEK base across all representation
 * rows, proportional to their net prices. Allocate the rounded VAT by rate
 * first, then by row, so splitting an item cannot grant another allowance.
 * A manual override can only reduce the amount actually deducted.
 */
export function allocateRepresentationVat<T extends MealRow>(
  items: T[],
  persons: number,
  sekPerUnit = 1,
) {
  const result = items.map(item => ({ ...item }))
  const rows = result.filter(row => isRepresentationAccount(row.account_number))
  const net = roundOre(rows.reduce((sum, row) => sum + row.line_total, 0))
  const cap = persons * REPRESENTATION_VAT_BASE_CAP_SEK
  if (net === 0 || net * sekPerUnit <= cap) return { items: result, movedToCost: 0 }

  let movedToCost = 0
  for (const rate of new Set(rows.map(row => row.vat_rate))) {
    const group = rows.filter(row => row.vat_rate === rate)
    const basis = roundOre(group.reduce((sum, row) => sum + row.line_total, 0))
    const charged = roundOre(group.reduce((sum, row) => sum + row.vat_amount, 0))
    const allowed = roundOre(cap * (basis / net) * rate / sekPerUnit)
    if (charged <= allowed) continue

    // Largest remainders preserve the total down to the last öre.
    const shares = group.map(row => {
      const exact = allowed * row.vat_amount / charged
      const amount = Math.floor(exact * 100) / 100
      return { row, amount, fraction: exact - amount }
    })
    shares.sort((a,b) => b.fraction - a.fraction ||
      a.row.account_number.localeCompare(b.row.account_number) || a.row.line_total - b.row.line_total)
    let remainder = roundOre(allowed - shares.reduce((sum, share) => sum + share.amount, 0))
    for (const share of shares) {
      const { row } = share
      const extra = remainder > 0 && share.amount < row.vat_amount ? 0.01 : 0
      remainder = roundOre(remainder - extra)
      const deductible = roundOre(share.amount + extra)
      const excess = roundOre(row.vat_amount - deductible)
      row.vat_amount = deductible
      row.line_total = roundOre(row.line_total + excess)
      movedToCost = roundOre(movedToCost + excess)
    }
  }
  return { items: result, movedToCost }
}

export function representationWarnings(movedToCost: number, currency = 'SEK') {
  if (movedToCost <= 0) return []
  return [{
    code: 'REPRESENTATION_VAT_CAPPED',
    message: `Momsunderlaget har begränsats till 300 kr per person för hela tillfället. ${movedToCost.toLocaleString('sv-SE', { minimumFractionDigits: 2 })} ${currency} har flyttats från moms till kostnad.`,
  }]
}
