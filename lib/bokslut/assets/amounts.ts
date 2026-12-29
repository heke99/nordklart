import { roundOre } from '@/lib/money'
import type { VatTreatment } from '@/types'

export class AssetInputError extends Error {
  constructor(message: string, readonly code = 'VALIDATION_ERROR') {
    super(message)
  }
}

// NUMERIC(15,2). Accept spaced thousands and decimal comma or point, never
// guess whether a malformed amount is a sale for zero kronor.
export function parseAssetAmount(value: string): number | null {
  const text = value.trim().replace(/[\u00a0\u202f]/g, ' ')
  if (!/^(?:\d{1,13}|\d{1,3}(?: \d{3}){1,4})(?:[.,]\d{1,2})?$/.test(text)) return null
  const amount = Number(text.replaceAll(' ', '').replace(',', '.'))
  return amount < 1e13 ? amount : null
}

export function disposalVat(gross: number, treatment?: VatTreatment) {
  const rate = treatment === 'standard_25' ? 25 : treatment === 'reduced_12' ? 12 : treatment === 'reduced_6' ? 6 : 0
  return roundOre(gross * rate / (100 + rate))
}

export function disposalVatError(gross: number, vat: number, treatment?: VatTreatment) {
  if (![gross, vat].every(n => Number.isFinite(n) && n >= 0 && n < 1e13) || vat > gross) {
    return 'Kontrollera försäljningspris och moms.'
  }
  if (vat > 0 && !treatment) return 'vat_treatment krävs när proceeds_vat > 0.'
  const expected = disposalVat(gross, treatment)
  if ((expected === 0) !== (vat === 0) || roundOre(Math.abs(expected - vat)) > 0.5) {
    return `Kontrollera utgående moms för ${treatment}. Beräknad moms är ${expected} kr.`
  }
  return null
}
