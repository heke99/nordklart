import { roundOre } from '@/lib/money'
import { getDisplayTotal } from './rounding'

interface Receivable {
  total: number | null
  total_sek: number | null
  paid_amount: number | null
  remaining_amount: number | null
  currency: string | null
  exchange_rate: number | null
  ore_rounding?: boolean | null
}

export function remainingReceivableSek(row: Receivable, settings?: { ore_rounding: boolean } | null) {
  const remaining = Number(row.remaining_amount ?? Number(row.total) - Number(row.paid_amount ?? 0))
  if (!Number.isFinite(remaining)) return null
  if (remaining === 0) return 0
  if (!row.currency || row.currency === 'SEK') {
    return getDisplayTotal({ total: remaining, currency: 'SEK', ore_rounding: row.ore_rounding }, settings).displayed
  }
  // Foreign currency balances keep öre and the original booked valuation.
  const rate = row.total && row.total_sek ? Number(row.total_sek) / Number(row.total) : Number(row.exchange_rate)
  return rate > 0 && Number.isFinite(rate) ? roundOre(remaining * rate) : null
}

export function sumReceivablesSek(rows: Receivable[], settings?: { ore_rounding: boolean } | null) {
  let total = 0
  for (const row of rows) {
    const value = remainingReceivableSek(row, settings)
    if (value === null) return null
    total += value
  }
  return roundOre(total)
}

export function invoiceTab(status: string | null) {
  return status && ['unpaid', 'paid', 'draft', 'proforma', 'delivery_note', 'credit', 'cancelled'].includes(status) ? status : 'all'
}
