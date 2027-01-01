import { luhnValidate } from '@/lib/bankgiro/luhn'
import { fiscalPeriodProblem, validPeriodDate } from '@/lib/bookkeeping/validate-period-duration'
import { INK2S_ADDITION_CODES, INK2S_DEDUCTION_CODES } from '../ink2/types'
import { sruCompanyId } from '../ink2/identity'
import { SKV_INK2_FIELDS, SKV_INK2R_FIELDS, SKV_INK2S_FIELDS, SKV_NE_FIELDS } from './skv-field-codes'

const forms = { INK2: SKV_INK2_FIELDS, INK2R: SKV_INK2R_FIELDS, INK2S: SKV_INK2S_FIELDS, NE: SKV_NE_FIELDS }
type Form = keyof typeof forms
const crlf = '\r\n'
const materialDate = (s: string) => /^\d{8}$/.test(s) ? s.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3') : ''

export function computePeriodSuffix(end: string): 'P1' | 'P2' | 'P3' | 'P4' {
  const month = end.slice(5, 7)
  return month <= '04' ? 'P1' : month <= '06' ? 'P2' : month <= '08' ? 'P3' : 'P4'
}

// SKV 269, DatFramst and TidFramst. Take the date and time from the
// same instant, also when the server clock is UTC or a block crosses midnight.
export function sruStamp(now: Date) {
  const stamp = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Stockholm', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).format(now)
  return stamp.replace(/[-:]/g, '')
}

export function personalIdentityValid(identity: string, today: string): boolean {
  if (!/^(19|20)\d{10}$/.test(identity) || !luhnValidate(identity.slice(2))) return false
  const day = Number(identity.slice(6, 8))
  const birth = materialDate(identity.slice(0, 6) + String(day > 60 ? day - 60 : day).padStart(2, '0'))
  return validPeriodDate(birth) && birth <= today
}

export function senderProblem(name?: string | null, postalCode?: string | null, city?: string | null) {
  if (!name?.trim() || name.trim() === 'Okänt företag') return 'Ange uppgiftslämnarens namn i företagsinställningarna.'
  if (!/^\d{3} ?\d{2}$/.test(postalCode?.trim() ?? '') || postalCode?.trim().replace(/ /g, '') === '00000')
    return 'Ange ett giltigt femsiffrigt postnummer i företagsinställningarna.'
  if (!city?.trim() || city.trim() === 'Okänd') return 'Ange postort i företagsinställningarna.'
  return null
}

function lineErrors(text: string): string[] {
  const errors: string[] = []
  if (!text.endsWith(crlf) || /[\r\n]/.test(text.replaceAll(crlf, ''))) errors.push('SRU kräver CRLF efter varje rad.')
  if (/[^\x20-\x7e\xa0-\xff]/.test(text.replaceAll(crlf, '')))
    errors.push('SRU innehåller styrtecken eller tecken som inte kan lagras i ISO 8859-1.')
  return errors
}

export function validateInfo(content: string, blanketter: string): string[] {
  const errors = lineErrors(content)
  // Nordklart exports one company at a time with the company as sender.
  const layout = /^#DATABESKRIVNING_START\r\n#PRODUKT SRU\r\n#SKAPAD \d{8} \d{6}\r\n#PROGRAM [^#\r\n]{1,250}\r\n#FILNAMN BLANKETTER\.SRU\r\n#DATABESKRIVNING_SLUT\r\n#MEDIELEV_START\r\n#ORGNR (\d{12})\r\n#NAMN ([^#\r\n]{1,250})\r\n(?:#ADRESS [^#\r\n]{1,250}\r\n)?#POSTNR (\d{5})\r\n#POSTORT ([^#\r\n]{1,250})\r\n(?:#EMAIL [^#\r\n]{1,250}\r\n)?#MEDIELEV_SLUT\r\n$/
  const match = layout.exec(content)
  if (!match) return [...errors, 'Kontrollera namn, postnummer, postort och formatet i INFO.SRU.']
  const created = /^#SKAPAD (\d{8}) ((?:[01]\d|2[0-3])[0-5]\d[0-5]\d)$/m.exec(content)
  if (!created || !validPeriodDate(materialDate(created[1]))) errors.push('Kontrollera datum och tid i INFO.SRU.')
  const problem = senderProblem(match[2], match[3], match[4])
  if (problem) errors.push(problem)
  if (!blanketter.includes('#IDENTITET ' + match[1] + ' ')) errors.push('Identiteten i INFO.SRU avviker från deklarationen.')
  return errors
}

// Validate the subset produced by Nordklart, not arbitrary third-party returns.
export function validateForms(content: string, kind: 'INK2' | 'NE') {
  const errors = lineErrors(content)
  const expected: Form[] = kind === 'NE' ? ['NE'] : ['INK2', 'INK2R', 'INK2S']
  if (content.length > 5 * 1024 * 1024) return ['BLANKETTER.SRU överstiger 5 MB.']
  const lines = content.split(crlf)
  lines.pop()
  if (lines.pop() !== '#FIL_SLUT') errors.push('Missing #FIL_SLUT terminator')
  let index = 0
  let owner = '', interval = ''
  const values = new Map<string, number>()
  for (const form of expected) {
    if (!lines.some(line => line.startsWith('#BLANKETT ' + form + '-'))) errors.push('Missing ' + form + ' blankett block')
    const header = lines[index++]
    const id = /^#IDENTITET (\d{12}) (\d{8}) ((?:[01]\d|2[0-3])[0-5]\d[0-5]\d)$/.exec(lines[index++] ?? '')
    if (!id || !validPeriodDate(materialDate(id[2])) || (owner && owner !== id[1]) ||
        (kind === 'INK2' ? !sruCompanyId(id[1]) : !personalIdentityValid(id[1], materialDate(id[2]))))
      errors.push('Kontrollera identitet, datum och tid i ' + form + '.')
    owner = id?.[1] ?? ''
    if (!/^#NAMN [^#]{1,250}$/.test(lines[index++] ?? '')) errors.push('Namn saknas i ' + form + '.')
    const data = new Map<string, string>()
    while (lines[index]?.startsWith('#UPPGIFT ')) {
      const match = /^#UPPGIFT (\d{2,4}) (\S+)$/.exec(lines[index++])
      if (!match) { errors.push('Felaktig uppgift i ' + form + '.'); continue }
      const [, code, value] = match
      if (data.has(code)) errors.push('Dubblerad fältkod ' + code + ' i ' + form + '.')
      data.set(code, value)
    }
    if (lines[index++] !== '#BLANKETTSLUT') errors.push('Felaktigt avslut på ' + form + '.')
    const start = materialDate(data.get('7011') ?? '')
    const end = materialDate(data.get('7012') ?? '')
    const period = end.slice(0, 4) + computePeriodSuffix(end)
    if (fiscalPeriodProblem(start, end) || header !== '#BLANKETT ' + form + '-' + period ||
        (interval && interval !== start + end)) errors.push('Kontrollera räkenskapsår och period i ' + form + '.')
    interval = start + end
    for (const [code, value] of data) {
      if (code === '7011' || code === '7012') continue
      // SKV 269 edition 2026P4 replaces INK2 1582 and drops NE 8008.
      let type = forms[form].find(f => f.code === code)?.datatype
      if (period >= '2026P4') {
        if (form === 'INK2' && code === '1581') type = 'Numeriskt_10'
        if ((form === 'INK2' && code === '1582') || (form === 'NE' && code === '8008')) type = undefined
      }
      const valid = type === 'Numeriskt_A' ? /^-?\d{1,12}$/.test(value)
        : type === 'Numeriskt_B' ? /^\d{1,12}$/.test(value)
        : type === 'Numeriskt_10' ? /^\d{1,10}$/.test(value)
        : type === 'Numeriskt_13' ? /^\d{1,13}$/.test(value)
        : type === 'Str_X' && value === 'X'
      if (!valid) errors.push('Kontrollera fältkod och värde för ' + code + ' i ' + form + '.')
      values.set(code, Number(value))
    }
  }
  if (index !== lines.length) errors.push('Oväntade rader eller blanketter i BLANKETTER.SRU.')
  const amount = (code: string) => values.get(code) ?? 0
  const pairs = kind === 'INK2'
    ? [['7132','7133'], ['7450','7550'], ['7650','7750'], ['7670','7770'], ['8040','8041'], ['8044','8045']]
    : [['8046','8047'], ['7630','7730']]
  for (const [a,b] of pairs) {
    if (values.has(a) && values.has(b) && (amount(a) !== 0 || amount(b) !== 0))
      errors.push('Motstridiga uppgifter i ' + a + ' och ' + b + '.')
  }
  if (kind === 'INK2') {
    const sum = (codes: readonly string[]) => codes.reduce((total, code) => total + amount(code), 0)
    const result = amount('7650') - amount('7750') + sum(INK2S_ADDITION_CODES) - sum(INK2S_DEDUCTION_CODES)
    if (result !== amount('7670') - amount('7770')) errors.push('Kontrollera summan av justeringarna i INK2S.')
    // 4.14c can legitimately put a loss beside a surplus on the front page.
    if (amount('7114') !== amount('7770') + amount('7672')) errors.push('Underskottet i 1.2 avviker från 4.16 och 4.14c.')
    for (const [a,b] of [['7104','7670'], ['7450','7650'], ['7550','7750']]) {
      if (amount(a) !== amount(b)) errors.push('Beloppen i ' + a + ' och ' + b + ' stämmer inte överens.')
    }
  }
  return errors
}
