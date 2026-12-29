import type { Currency } from '@/types'
import { fetchExchangeRate } from './riksbanken'

interface SupplierRateInput {
  currency?: Currency
  invoice_date: string
  exchange_rate?: number
  exchange_rate_date?: string
  exchange_rate_source?: 'manual' | 'riksbanken'
}

/** A client-provided rate is manual unless both the rate and observation date
 * match the server lookup. Never substitute another amount after review. */
export async function supplierRate(input: SupplierRateInput, lookupIfMissing = false) {
  const { currency, exchange_rate: rate, invoice_date: date } = input
  if (!currency || currency === 'SEK') {
    return { exchange_rate: null, exchange_rate_date: null, exchange_rate_source: null }
  }
  if (input.exchange_rate_source !== 'riksbanken' && rate && rate > 0 && Number.isFinite(rate)) {
    return { exchange_rate: rate, exchange_rate_date: date, exchange_rate_source: 'manual' as const }
  }
  if (!rate && !lookupIfMissing) return null
  const observation = await fetchExchangeRate(currency, new Date(date))
  if (!observation || (rate != null && (observation.rate !== rate || observation.date !== input.exchange_rate_date))) return null
  return {
    exchange_rate: observation.rate,
    exchange_rate_date: observation.date,
    exchange_rate_source: 'riksbanken' as const,
  }
}

export const missingSupplierRate = 'Kursen saknas eller kan inte bekräftas. Kontrollera fakturadatum och ange kursen manuellt.'
