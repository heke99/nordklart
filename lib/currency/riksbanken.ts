import { isSaneDateString } from '@/lib/utils'
import { createLogger } from '@/lib/logger'
import type { Currency, ExchangeRate } from '@/types'

const log = createLogger('riksbanken')

export interface ExchangeRateFetchOptions {
  /** Deprecated. Rates are never estimated, even if set to true. */
  allowFallback?: boolean
  /** Distinguish upstream outages from a successful empty search. */
  throwOnFailure?: boolean
}

/** Riksbanken series IDs for each currency */
const SERIES_IDS: Record<Currency, string> = {
  SEK: '',
  EUR: 'SEKEURPMI',
  USD: 'SEKUSDPMI',
  GBP: 'SEKGBPPMI',
  NOK: 'SEKNOKPMI',
  DKK: 'SEKDKKPMI',
}

/**
 * Fetch exchange rates from Riksbanken API
 * Uses their public API for daily exchange rates
 */
export async function fetchExchangeRate(
  currency: Currency,
  date?: Date,
  options: ExchangeRateFetchOptions = {},
): Promise<ExchangeRate | null> {
  const targetDate = date ?? new Date()
  if (!Number.isFinite(targetDate.getTime())) return null
  const to = targetDate.toISOString().slice(0, 10)
  if (currency === 'SEK') return { currency, rate: 1, date: to }
  const seriesId = SERIES_IDS[currency]
  if (!seriesId) return null

  // Only extend the search backwards when an observation is missing (e.g.
  // Saturday). A provider outage must never synthesize an exchange rate.
  const earliest = new Date(targetDate)
  earliest.setUTCDate(earliest.getUTCDate() - 7)
  const signal = AbortSignal.timeout(10000)
  try {
    for (const from of [to, earliest.toISOString().slice(0, 10)]) {
      const response = await fetch(
        `https://api.riksbank.se/swea/v1/Observations/${seriesId}/${from}/${to}`,
        { headers: { Accept: 'application/json' }, next: { revalidate: 3600 }, signal },
      )
      if (response.status === 204 || response.status === 404) continue
      if (!response.ok) throw new Error(`Riksbanken HTTP ${response.status}`)
      const data: unknown = await response.json()
      if (!Array.isArray(data)) throw new Error('Invalid Riksbanken response')
      let latest: ExchangeRate | null = null
      for (const item of data) {
        const rate = typeof item?.value === 'string' || typeof item?.value === 'number' ? Number(item.value) : NaN
        if (!Number.isFinite(rate) || rate <= 0 || typeof item.date !== 'string'
          || !isSaneDateString(item.date) || item.date < from || item.date > to) {
          throw new Error('Invalid Riksbanken observation')
        }
        if (!latest || item.date > latest.date) latest = { currency, rate, date: item.date }
      }
      if (latest) return latest
    }
    return null
  } catch (error) {
    log.error('Error fetching exchange rate:', error)
    if (options.throwOnFailure) throw error
    return null
  }
}

/**
 * Convert amount from one currency to SEK
 */
export function convertToSEK(
  amount: number,
  exchangeRate: number
): number {
  return amount * exchangeRate
}

/**
 * Format currency amount with proper symbol
 */
export function formatCurrencyAmount(
  amount: number,
  currency: Currency
): string {
  const symbols: Record<Currency, string> = {
    SEK: 'kr',
    EUR: '€',
    USD: '$',
    GBP: '£',
    NOK: 'kr',
    DKK: 'kr',
  }

  const formatted = new Intl.NumberFormat('sv-SE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount)

  if (currency === 'EUR' || currency === 'USD' || currency === 'GBP') {
    return `${symbols[currency]}${formatted}`
  }

  return `${formatted} ${currency}`
}

/**
 * Fetch exchange rates for multiple currencies in parallel.
 * Returns a Map with all requested currencies. Fails if any requested rate is unavailable.
 * SEK is always included with rate 1.
 */
export async function fetchMultipleRates(
  currencies: Currency[],
  date?: Date,
  options: ExchangeRateFetchOptions = {},
): Promise<Map<Currency, ExchangeRate>> {
  const results = new Map<Currency, ExchangeRate>()

  // Always include SEK
  results.set('SEK', {
    currency: 'SEK',
    rate: 1,
    date: (date || new Date()).toISOString().split('T')[0],
  })

  const nonSek = currencies.filter(c => c !== 'SEK')
  if (nonSek.length === 0) return results

  const settled = await Promise.allSettled(
    nonSek.map(currency => fetchExchangeRate(currency, date, options))
  )

  for (let i = 0; i < nonSek.length; i++) {
    const currency = nonSek[i]
    const outcome = settled[i]

    if (outcome.status === 'fulfilled' && outcome.value) {
      results.set(currency, outcome.value)
    } else {
      throw new Error(`Ingen verifierad Riksbankskurs kunde hämtas för ${currency} på eller före balansdagen.`)

    }
  }

  return results
}

/**
 * Fetch exchange rates for a currency over a date range.
 * Uses the Riksbanken date-range endpoint. Returns a sorted array.
 */
export async function fetchRateRange(
  currency: Currency,
  fromDate: Date,
  toDate: Date
): Promise<ExchangeRate[]> {
  if (currency === 'SEK') {
    return [{
      currency: 'SEK',
      rate: 1,
      date: fromDate.toISOString().split('T')[0],
    }]
  }

  const seriesId = SERIES_IDS[currency]
  if (!seriesId) {
    log.error(`Unknown currency: ${currency}`)
    return []
  }

  const from = fromDate.toISOString().split('T')[0]
  const to = toDate.toISOString().split('T')[0]

  try {
    const url = `https://api.riksbank.se/swea/v1/Observations/${seriesId}/${from}/${to}`
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
    })

    if (!response.ok) {
      log.error(`Failed to fetch rate range: ${response.status}`)
      return []
    }

    const data = await response.json()
    if (!Array.isArray(data)) return []

    return data
      .map((item: { date: string; value: string }) => ({
        currency,
        rate: parseFloat(item.value),
        date: item.date,
      }))
      .sort((a: ExchangeRate, b: ExchangeRate) => a.date.localeCompare(b.date))
  } catch (error) {
    log.error('Error fetching rate range:', error)
    return []
  }
}

/**
 * Fetch the latest available exchange rate for a currency.
 * Useful when today's rate hasn't been published yet.
 */
export async function fetchLatestRate(
  currency: Currency
): Promise<ExchangeRate | null> {
  if (currency === 'SEK') {
    return {
      currency: 'SEK',
      rate: 1,
      date: new Date().toISOString().split('T')[0],
    }
  }

  const seriesId = SERIES_IDS[currency]
  if (!seriesId) {
    log.error(`Unknown currency: ${currency}`)
    return null
  }

  try {
    const url = `https://api.riksbank.se/swea/v1/Observations/${seriesId}`
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
    })

    if (!response.ok) {
      log.error(`Failed to fetch latest rate: ${response.status}`)
      return null
    }

    const data = await response.json()
    if (!Array.isArray(data) || data.length === 0) return null

    const latest = data[data.length - 1]
    return {
      currency,
      rate: parseFloat(latest.value),
      date: latest.date,
    }
  } catch (error) {
    log.error('Error fetching latest rate:', error)
    return null
  }
}
