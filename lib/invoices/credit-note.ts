import { invoiceLineVat } from '@/lib/invoices/line-amounts'
import type { Invoice, InvoiceItem } from '@/types'

/** Negate the stored sale, including discounts, rather than forcing each row negative. */
export function creditAmounts(original: Invoice) {
  return {
    subtotal: -original.subtotal,
    subtotal_sek: original.subtotal_sek == null ? null : -original.subtotal_sek,
    vat_amount: -original.vat_amount,
    vat_amount_sek: original.vat_amount_sek == null ? null : -original.vat_amount_sek,
    total: -original.total,
    total_sek: original.total_sek == null ? null : -original.total_sek,
    sale_type: original.sale_type ?? 'services',
    ore_rounding: original.ore_rounding ?? null,
  }
}

export function creditItemsFor(original: Invoice) {
  return (original.items ?? []).map((item: InvoiceItem) => {
    const rate = item.vat_rate ?? original.vat_rate ?? 0
    return {
      sort_order: item.sort_order,
      line_type: item.line_type ?? 'product',
      description: item.description,
      quantity: -item.quantity,
      unit: item.unit,
      unit_price: item.unit_price,
      line_total: -item.line_total,
      vat_rate: rate,
      vat_amount: -(item.vat_amount ?? invoiceLineVat(item.line_total, rate)),
      revenue_account: item.revenue_account ?? null,
      article_id: item.article_id ?? null,
      accrual_period_start: item.accrual_period_start ?? null,
      accrual_period_end: item.accrual_period_end ?? null,
      accrual_balance_account: item.accrual_balance_account ?? null,
    }
  })
}
