import type { NEBalanceRutor, NEDeclaration, NEDeclarationRutor, SRUFile, SRURecord } from '@/lib/reports/ne-bilaga/types'
import { NE_SRU_FIELD_CODES } from '@/lib/reports/ne-bilaga/types'
import { getBranding } from '@/lib/branding/service'
import { computePeriodSuffix, sruStamp, validateForms, validateInfo } from '../sru/transfer'
import { completeNE, neBalance, type NECompletion, type NECompletionRow } from './completion'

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

// SKV 269 NE_SKV2161-14-02-26-02. R17, R21, R29, R33, R35 and R42
// have no field code. A preprinted minus means transmit a positive amount.
// Only R20 has separate plus and minus codes for the same row.
export const NE_ADJUSTMENT_CODES = {
  R12: '7600', R13: '7601', R14: '7700', R15: '7602', R16: '7701',
  R18: '7702', R19: '7603', R20: '7614', R22: '7704', R23: '7604',
  R24: '7705', R25: '7706', R26: '7605', R27: '7606', R28: '7707',
  R30: '7708', R31: '7607', R32: '7608', R34: '7709', R36: '7710',
  R37: '7609', R38: '7711', R39: '7712', R40: '7610', R41: '7713',
  R43: '7714', R44: '7611', R45: '7612', R46: '7613', R47: '7630', R48: '7730',
} as const satisfies Partial<Record<NECompletionRow, string>>

function addCompletion(lines: string[], completion: NECompletion, incomeYear: string) {
  const { input, rows, savedAllocationClosing, expansionClosing } = completion
  const add = (code: string, value: number | undefined) => {
    if (value) lines.push('#UPPGIFT ' + code + ' ' + value)
  }
  lines.push(input.assisted ? '#UPPGIFT 8046 X' : '#UPPGIFT 8047 X')
  for (const row of Object.keys(NE_ADJUSTMENT_CODES) as (keyof typeof NE_ADJUSTMENT_CODES)[]) {
    if (input.shareSource === 'jointOnly' && row === 'R12') continue
    if (row === 'R20' && rows.R20 < 0) add('7703', -rows.R20)
    else if (row === 'R12' || (row === 'R47' && !rows.R48)) {
      // Include the transferred result and one final result even at zero.
      lines.push('#UPPGIFT ' + NE_ADJUSTMENT_CODES[row] + ' ' + rows[row])
    } else add(NE_ADJUSTMENT_CODES[row], rows[row])
  }
  if (input.leasedCar) lines.push('#UPPGIFT 8000 X')
  add('8002', input.carDeduction)
  add('8003', input.interestDeducted)
  add('8004', input.depreciationReversal)
  add('8006', input.buildingDepreciation)
  add('8007', input.landDepreciation)
  if (incomeYear === '2025') add('8008', input.replacementFunds)
  // SKV 2161 page 2 notes 4 and 5. Both signs of the capital basis
  // have their own unsigned code. Only report the closing savings here.
  if (rows.R30 || rows.R31 || savedAllocationClosing > (input.savedAllocation ?? 0)) {
    const capital = input.allocationCapital ?? 0
    add(capital < 0 ? '8010' : '8009', Math.abs(capital))
  }
  add('8011', savedAllocationClosing)
  if (expansionClosing > 0) add('8012', input.expansionCapital)
}

function generateBlanketterSru(declaration: NEDeclaration, now: Date, completion?: NECompletion): string {
  const identity = neIdentity(declaration.companyInfo.orgNumber, now)
  const incomeYear = declaration.fiscalYear.end.substring(0, 4)
  const lines: string[] = []
  lines.push(`#BLANKETT NE-${incomeYear}${computePeriodSuffix(declaration.fiscalYear.end)}`)
  lines.push(`#IDENTITET ${identity} ${sruStamp(now)}`)
  lines.push(`#NAMN ${sanitizeString(declaration.companyInfo.companyName)}`)
  lines.push(`#UPPGIFT 7011 ${dateStringToSRU(declaration.fiscalYear.start)}`)
  lines.push(`#UPPGIFT 7012 ${dateStringToSRU(declaration.fiscalYear.end)}`)
  if (completion) {
    const { input } = completion
    lines.push('#UPPGIFT 7020 ' + input.businessDescription)
    if (input.category === 'passive') lines.push('#UPPGIFT 7021 X')
    if (input.outsideEEA) lines.push('#UPPGIFT 7024 X')
    if (!input.simplified) lines.push('#UPPGIFT 7023 X')
    if (input.responsiblePerson) lines.push('#UPPGIFT 7025 ' + input.responsiblePerson)
  }

  const balance = completion ? neBalance(declaration, completion.input) : declaration.balance
  for (const row of NE_ROW_ORDER) {
    if (completion?.input.shareSource === 'jointOnly') break
    const value = row.startsWith('B')
      ? balance?.[row as keyof NEBalanceRutor]
      : declaration.rutor[row as keyof NEDeclarationRutor]
    if (typeof value === 'number' && (value !== 0 || (completion && row === 'R11'))) {
      lines.push(`#UPPGIFT ${NE_SRU_FIELD_CODES[row]} ${formatSRUAmount(value)}`)
    }
  }

  if (completion) addCompletion(lines, completion, incomeYear)
  lines.push('#BLANKETTSLUT')
  lines.push('#FIL_SLUT')
  return lines.join(CRLF) + CRLF
}

export function generateNESRUSubmission(declaration: NEDeclaration, options: { requireComplete?: boolean } = {}): NESRUSubmission {
  const now = new Date()
  const completion = declaration.completion && completeNE(declaration, declaration.completion.input)
  if ((options.requireComplete || completion) && (!completion?.ready || !declaration.completion?.ready ||
      (declaration.review && (!declaration.review.approved || declaration.review.stale || declaration.review.blockers.length)))) {
    throw new Error('NE måste vara fullständig och granskad innan en färdig fil kan skapas.')
  }
  return {
    infoSru: generateInfoSru(declaration, now),
    blanketterSru: generateBlanketterSru(declaration, now, completion),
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

export function validateNESRUSubmission(submission: NESRUSubmission, options: { requireComplete?: boolean } = {}): { isValid: boolean; errors: string[]; warnings: string[] } {
  const errors = validateForms(submission.blanketterSru, 'NE', options)
  errors.push(...validateInfo(submission.infoSru, submission.blanketterSru))
  const warnings: string[] = []
  if (!submission.blanketterSru.includes('#UPPGIFT 7440')) warnings.push('NE saknar R11-resultat (7440) i SRU-utkastet.')
  return { isValid: errors.length === 0, errors, warnings }
}

export function validateSRUFile(sruFile: SRUFile): { isValid: boolean; errors: string[] } {
  const errors = validateForms(sruFileToString(sruFile), 'NE')
  return { isValid: errors.length === 0, errors }
}

export function getSRUFilename(declaration: NEDeclaration, draft = true): string {
  return `NE_SRU_${declaration.fiscalYear.end.slice(0, 4)}${draft ? '_UTKAST' : ''}.zip`
}
