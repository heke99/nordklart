import { luhnCheckDigit, luhnValidate } from '@/lib/bankgiro/luhn'

export const SKATTEKONTO_BANKGIRO = '5050-1055'

/**
 * Compared with Skatteverket's OCR-beräkning (https://www.skatteverket.se/ocr).
 * Use the 12-digit identity, including 16 for an organisation, then append
 * the OCR check digit. Never guess a person's century for a payment.
 */
export function generateSkattekontoOcr(raw: string): string {
  const digits = raw.replace(/[-\s]/g, '')
  const identity = /^\d{2}[2-9]\d{7}$/.test(digits) ? '16' + digits : digits
  if (!/^(?:16\d{2}[2-9]\d{7}|(?:19|20)\d{2}[01]\d{7})$/.test(identity)
      || !luhnValidate(identity.slice(2))) {
    throw new Error('Ogiltigt organisationsnummer eller personnummer. Ange fullständigt personnummer med sekel.')
  }
  return identity + luhnCheckDigit(identity)
}
