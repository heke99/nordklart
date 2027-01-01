import type { NEBalanceRutor, NEDeclaration, NEDeclarationRutor, SRUFile, SRURecord } from '@/lib/reports/ne-bilaga/types'
import { NE_SRU_FIELD_CODES } from '@/lib/reports/ne-bilaga/types'
import { getBranding } from '@/lib/branding/service'
import { computePeriodSuffix, sruStamp, validateForms, validateInfo } from '../sru/transfer'

const CRLF = '\r\n'
const PROGRAM_VERSION = '1.0'

function sanitizeString(str: string): string {
  return str.replace(/#/g, '').replace(/[\r\n]/g, ' ').substring(0, 250)
}

/** NE rows in form order: balance sheet B1–B16, then R1–R11. */
const NE_ROW_ORDER: Array<keyof NEBalanceRutor | keyof NEDeclarationRutor> = [
  'B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8', 'B9', 'B10', 'B11', 'B12', 'B13', 'B14', 'B15', 'B16',
  'R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8', 'R9', 'R10', 'R11',
]

export interface NESRUSubmission {
  infoSru: string
  blanketterSru: string
  generatedAt: string
}

/**
 * NE is filed under the sole trader's person-/samordningsnummer, which the
 * SRU format wants as 12 digits. Respect '+' and the whole birth date,
 * including the day offset for a samordningsnummer.
 */
export function neIdentity(value: string | null, today: Date = new Date()): string {
  const match = /^(\d{6}|\d{8})([-+ ]?)(\d{4})$/.exec(value?.trim() ?? '')
  if (!match) return ''
  const [, date, separator, serial] = match
  if (date.length === 8) return date + serial
  const current = sruStamp(today).slice(0, 8)
  const day = Number(date.slice(4))
  const adjusted = date.slice(0, 4) + String(day > 60 ? day - 60 : day).padStart(2, '0')
  let century = Number(current.slice(0, 2))
  // A Swedish '+' is used from 1 January in the year the person turns 100.
  if (separator === '+') {
    century -= date.slice(0, 2) > current.slice(2, 4) ? 2 : 1
  } else if (adjusted > current.slice(2)) century--
  return century + date + serial
}

function dateStringToSRU(dateStr: string): string {
  return dateStr.replace(/-/g, '')
}

function formatSRUAmount(amount: number): string {
  return Math.trunc(amount).toString()
}

function generateInfoSru(declaration: NEDeclaration, now: Date): string {
  const lines: string[] = []
  lines.push('#DATABESKRIVNING_START')
  lines.push('#PRODUKT SRU')
  lines.push(`#SKAPAD ${sruStamp(now)}`)
  lines.push(`#PROGRAM ${sanitizeString(getBranding().appName.toLowerCase())} ${PROGRAM_VERSION}`)
  lines.push('#FILNAMN BLANKETTER.SRU')
  lines.push('#DATABESKRIVNING_SLUT')
  lines.push('#MEDIELEV_START')
  lines.push(`#ORGNR ${neIdentity(declaration.companyInfo.orgNumber, now)}`)
  lines.push(`#NAMN ${sanitizeString(declaration.companyInfo.companyName)}`)
  lines.push(`#POSTNR ${declaration.companyInfo.postalCode?.trim().replace(/ /g, '') ?? ''}`)
  lines.push(`#POSTORT ${sanitizeString(declaration.companyInfo.city?.trim() ?? '')}`)
  lines.push('#MEDIELEV_SLUT')
  return lines.join(CRLF) + CRLF
}

function generateBlanketterSru(declaration: NEDeclaration, now: Date): string {
  const identity = neIdentity(declaration.companyInfo.orgNumber, now)
  const incomeYear = declaration.fiscalYear.end.substring(0, 4)
  const lines: string[] = []
  lines.push(`#BLANKETT NE-${incomeYear}${computePeriodSuffix(declaration.fiscalYear.end)}`)
  lines.push(`#IDENTITET ${identity} ${sruStamp(now)}`)
  lines.push(`#NAMN ${sanitizeString(declaration.companyInfo.companyName)}`)
  lines.push(`#UPPGIFT 7011 ${dateStringToSRU(declaration.fiscalYear.start)}`)
  lines.push(`#UPPGIFT 7012 ${dateStringToSRU(declaration.fiscalYear.end)}`)

  for (const row of NE_ROW_ORDER) {
    const value = row.startsWith('B')
      ? declaration.balance?.[row as keyof NEBalanceRutor]
      : declaration.rutor[row as keyof NEDeclarationRutor]
    if (typeof value === 'number' && value !== 0) {
      lines.push(`#UPPGIFT ${NE_SRU_FIELD_CODES[row]} ${formatSRUAmount(value)}`)
    }
  }

  lines.push('#BLANKETTSLUT')
  lines.push('#FIL_SLUT')
  return lines.join(CRLF) + CRLF
}

export function generateNESRUSubmission(declaration: NEDeclaration): NESRUSubmission {
  const now = new Date()
  return {
    infoSru: generateInfoSru(declaration, now),
    blanketterSru: generateBlanketterSru(declaration, now),
    generatedAt: now.toISOString(),
  }
}

/** Legacy single-file object kept for existing tests/callers. */
export function generateSRUFile(declaration: NEDeclaration): SRUFile {
  const records: SRURecord[] = []
  const submission = generateNESRUSubmission(declaration)
  for (const line of submission.blanketterSru.trim().split(/\r?\n/)) {
    const [fieldCode, ...rest] = line.replace(/^#/, '').split(' ')
    records.push({ fieldCode, value: rest.join(' ') })
  }
  return { records, generatedAt: submission.generatedAt }
}

export function sruFileToString(sruFile: SRUFile): string {
  return sruFile.records
    .map((record) => record.value === '' ? `#${record.fieldCode}` : `#${record.fieldCode} ${record.value}`)
    .join(CRLF) + CRLF
}

export function validateNESRUSubmission(submission: NESRUSubmission): { isValid: boolean; errors: string[]; warnings: string[] } {
  const errors = validateForms(submission.blanketterSru, 'NE')
  errors.push(...validateInfo(submission.infoSru, submission.blanketterSru))
  const warnings: string[] = []
  if (!submission.blanketterSru.includes('#UPPGIFT 7440')) warnings.push('NE saknar R11-resultat (7440) i SRU-utkastet.')
  return { isValid: errors.length === 0, errors, warnings }
}

export function validateSRUFile(sruFile: SRUFile): { isValid: boolean; errors: string[] } {
  const errors = validateForms(sruFileToString(sruFile), 'NE')
  return { isValid: errors.length === 0, errors }
}

export function getSRUFilename(declaration: NEDeclaration): string {
  return `NE_SRU_${declaration.fiscalYear.end.slice(0, 4)}_UTKAST.zip`
}
