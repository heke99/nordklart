import { roundOre } from '@/lib/money'

/**
 * A discount must cancel the matching sale, including half-öre ties.
 * Round the magnitude and restore the sign. Scale the floating-point
 * tolerance with the product (e.g. 10.075 can land just below the tie).
 */
export function roundInvoiceLine(amount: number): number {
  const magnitude = Math.abs(amount)
  const rounded = roundOre(magnitude + Math.min(magnitude * Number.EPSILON, 0.000001))
  return amount < 0 && rounded !== 0 ? -rounded : rounded
}

/** The VAT base is the line net already rounded to öre. */
export function invoiceLineVat(net: number, rate: number): number {
  return roundInvoiceLine(net * rate / 100)
}
