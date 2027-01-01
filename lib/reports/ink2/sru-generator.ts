import { sruCompanyId } from './identity'
import { getBranding } from '@/lib/branding/service'
import type {
  INK2Declaration,
  INK2RSRUCode,
  SRUSubmission,
} from './types'
import {
  INK2R_ASSET_CODES,
  INK2R_EQUITY_LIABILITY_CODES,
  INK2R_INCOME_CODES,
  INK2S_NUMERIC_CODES,
} from './types'
import { computePeriodSuffix, sruStamp, validateForms, validateInfo } from '../sru/transfer'
export { computePeriodSuffix } from '../sru/transfer'

/**
 * SRU File Generator for INK2 (Aktiebolag)
 *
 * Generates a Skatteverket-compliant SRU submission consisting of:
 *   - INFO.SRU: submitter metadata
 *   - BLANKETTER.SRU: three blankett blocks (INK2, INK2R, INK2S)
 *
 * Encoding: ISO 8859-1 (handled by the API route when writing the response)
 * Line endings: CRLF
 * Amounts: integers in hela kronor, no decimals, no thousands separators
 * Org number: 12 digits with century prefix 16 for juridisk person
 */

const CRLF = '\r\n'
const PROGRAM_VERSION = '1.0'

/**
 * Get the income year from the fiscal year end date.
 * The year in the blankett type string is the income year.
 */
function getIncomeYear(fiscalYearEnd: string): string {
  return fiscalYearEnd.substring(0, 4)
}

/**
 * Format org number as 12-digit with century prefix.
 * Swedish juridiska personer use century prefix "16".
 * Input: "556677-8899" or "5566778899"
 * Output: "165566778899"
 */
function formatOrgNumber12(orgNumber: string | null): string {
  const identity = sruCompanyId(orgNumber)
  if (!identity) throw new Error('Ogiltigt eller saknat organisationsnummer för INK2')
  return identity
}

/**
 * Format integer amount for SRU. No decimals, no thousands separator.
 * Truncated to hela kronor by the engine.
 */
function formatAmount(amount: number): string {
  return Math.trunc(amount).toString()
}

/**
 * Generate the INFO.SRU file content
 */
function generateInfoSru(declaration: INK2Declaration, now: Date): string {
  const lines: string[] = []
  const orgNumber12 = formatOrgNumber12(declaration.companyInfo.orgNumber)

  // DATABESKRIVNING block (required order)
  lines.push('#DATABESKRIVNING_START')
  lines.push('#PRODUKT SRU')
  lines.push(`#SKAPAD ${sruStamp(now)}`)
  lines.push(`#PROGRAM ${sanitizeString(getBranding().appName.toLowerCase())} ${PROGRAM_VERSION}`)
  lines.push('#FILNAMN BLANKETTER.SRU')
  lines.push('#DATABESKRIVNING_SLUT')

  // MEDIELEV block
  lines.push('#MEDIELEV_START')
  lines.push(`#ORGNR ${orgNumber12}`)
  lines.push(`#NAMN ${sanitizeString(declaration.companyInfo.companyName)}`)

  if (declaration.companyInfo.addressLine1) {
    lines.push(`#ADRESS ${sanitizeString(declaration.companyInfo.addressLine1)}`)
  }
  lines.push(`#POSTNR ${declaration.companyInfo.postalCode?.trim().replace(/ /g, '') ?? ''}`)
  lines.push(`#POSTORT ${sanitizeString(declaration.companyInfo.city?.trim() ?? '')}`)

  if (declaration.companyInfo.email) {
    lines.push(`#EMAIL ${sanitizeString(declaration.companyInfo.email)}`)
  }

  lines.push('#MEDIELEV_SLUT')

  return lines.join(CRLF) + CRLF
}

/**
 * Generate the BLANKETTER.SRU file content with three blankett blocks
 */
function generateBlanketterSru(declaration: INK2Declaration, now: Date): string {
  const lines: string[] = []
  const orgNumber12 = formatOrgNumber12(declaration.companyInfo.orgNumber)

  const incomeYear = getIncomeYear(declaration.fiscalYear.end)
  const periodSuffix = computePeriodSuffix(declaration.fiscalYear.end)
  const companyName = sanitizeString(declaration.companyInfo.companyName)
  const stamp = sruStamp(now)

  // ---- Block 1: INK2 (huvudblankett) ----
  lines.push(`#BLANKETT INK2-${incomeYear}${periodSuffix}`)
  lines.push(`#IDENTITET ${orgNumber12} ${stamp}`)
  lines.push(`#NAMN ${companyName}`)

  // Fiscal year dates
  lines.push(`#UPPGIFT 7011 ${declaration.ink2['7011']}`)
  lines.push(`#UPPGIFT 7012 ${declaration.ink2['7012']}`)

  // 1.1 Överskott / 1.2 Underskott
  if (declaration.ink2['7104'] > 0) {
    lines.push(`#UPPGIFT 7104 ${formatAmount(declaration.ink2['7104'])}`)
  }
  if (declaration.ink2['7114'] > 0) {
    lines.push(`#UPPGIFT 7114 ${formatAmount(declaration.ink2['7114'])}`)
  }

  for (const code of ['7132','7133'] as const) {
    const amount = declaration.ink2[code] ?? 0
    if (amount > 0) lines.push(`#UPPGIFT ${code} ${formatAmount(amount)}`)
  }
  lines.push('#BLANKETTSLUT')

  // ---- Block 2: INK2R (räkenskapsschema) ----
  lines.push(`#BLANKETT INK2R-${incomeYear}${periodSuffix}`)
  lines.push(`#IDENTITET ${orgNumber12} ${stamp}`)
  lines.push(`#NAMN ${companyName}`)

  // Fiscal year dates
  lines.push(`#UPPGIFT 7011 ${declaration.ink2['7011']}`)
  lines.push(`#UPPGIFT 7012 ${declaration.ink2['7012']}`)

  // All INK2R fields in canonical Skatteverket order — emit non-zero values only
  const ink2rCodes: INK2RSRUCode[] = [
    ...INK2R_ASSET_CODES,
    ...INK2R_EQUITY_LIABILITY_CODES,
    ...INK2R_INCOME_CODES,
  ]
  for (const code of ink2rCodes) {
    const value = declaration.ink2r[code]
    if (value !== 0) {
      lines.push(`#UPPGIFT ${code} ${formatAmount(value)}`)
    }
  }

  lines.push('#BLANKETTSLUT')

  // ---- Block 3: INK2S (skattemässiga justeringar) ----
  lines.push(`#BLANKETT INK2S-${incomeYear}${periodSuffix}`)
  lines.push(`#IDENTITET ${orgNumber12} ${stamp}`)
  lines.push(`#NAMN ${companyName}`)

  // Fiscal year dates
  lines.push(`#UPPGIFT 7011 ${declaration.ink2s['7011']}`)
  lines.push(`#UPPGIFT 7012 ${declaration.ink2s['7012']}`)

  // INK2S numeric fields — emit non-zero values only
  for (const code of INK2S_NUMERIC_CODES) {
    const value = declaration.ink2s[code]
    if (typeof value === 'number' && value !== 0) {
      lines.push(`#UPPGIFT ${code} ${formatAmount(value)}`)
    }
  }

  lines.push('#BLANKETTSLUT')

  // Required terminator
  lines.push('#FIL_SLUT')

  return lines.join(CRLF) + CRLF
}

/**
 * Sanitize string for SRU: remove # characters (reserved), limit to 250 chars
 */
function sanitizeString(str: string): string {
  return str.replace(/#/g, '').replace(/[\r\n]/g, ' ').substring(0, 250)
}

/**
 * Generate complete SRU submission (INFO.SRU + BLANKETTER.SRU)
 */
export function generateSRUSubmission(declaration: INK2Declaration): SRUSubmission {
  const now = new Date()

  return {
    infoSru: generateInfoSru(declaration, now),
    blanketterSru: generateBlanketterSru(declaration, now),
    generatedAt: now.toISOString(),
  }
}

/**
 * Validate the generated BLANKETTER.SRU content
 */
export function validateBlanketterSru(content: string): {
  isValid: boolean
  errors: string[]
  warnings: string[]
} {
  const errors = validateForms(content, 'INK2')
  const warnings: string[] = []

  if (!/#UPPGIFT\s+7104\s+\d+/.test(content) && !/#UPPGIFT\s+7114\s+\d+/.test(content)) {
    warnings.push('INK2 saknar både överskott 7104 och underskott 7114. Kontrollera nollresultat eller ofullständig INK2S.')
  }

  return {
    isValid: errors.length === 0,
    errors,
    warnings,
  }
}

export function validateSRUSubmission(submission: SRUSubmission): {
  isValid: boolean
  errors: string[]
  warnings: string[]
} {
  const { errors, warnings } = validateBlanketterSru(submission.blanketterSru)
  errors.push(...validateInfo(submission.infoSru, submission.blanketterSru))
  return { isValid: errors.length === 0, errors, warnings }
}

/**
 * Get ZIP filename for download
 */
export function getZipFilename(declaration: INK2Declaration, draft = false): string {
  const { start, end } = declaration.fiscalYear
  const orgNumber = declaration.companyInfo.orgNumber?.replace(/-/g, '') || 'unknown'
  return `INK2_SRU_${orgNumber}_${start}_${end}${draft ? '_UTKAST' : ''}.zip`
}
