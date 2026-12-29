import { roundOre } from '@/lib/money'

export interface StoredPay {
  gross_salary: number
  net_salary: number
  tax_withheld: number
  tax_withheld_override?: number | null
}

// The stored calculation is unadjusted. A tax correction transfers the
// difference between the bank payment and withheld tax exactly once.
export function effectivePay(row: StoredPay) {
  const tax = row.tax_withheld_override ?? row.tax_withheld
  const adjustment = roundOre(tax - row.tax_withheld)
  const net = roundOre(row.net_salary - adjustment)
  const valid = [row.gross_salary, row.net_salary, row.tax_withheld, tax, net].every(Number.isFinite)
    && tax >= 0 && tax <= row.gross_salary && net >= 0
  return { tax, net, adjustment, valid }
}

export function effectiveYearTotals(row: StoredPay & {ytd_tax: number; ytd_net: number}) {
  const { adjustment } = effectivePay(row)
  return { ytdTax: roundOre(row.ytd_tax + adjustment), ytdNet: roundOre(row.ytd_net - adjustment) }
}

// Old rows may carry the default flags even when the item type is explicit.
// Both historical signs mean a deduction. A refund needs a separate type.
export function isNetDeduction(row: { item_type?: unknown; is_net_deduction?: unknown }) {
  return row.is_net_deduction === true ||
    (typeof row.item_type === 'string' && row.item_type.startsWith('net_deduction_'))
}

export function isTaxFreeAllowance(itemType: unknown) {
  return itemType === 'traktamente_taxfree' || itemType === 'mileage_taxfree'
}
