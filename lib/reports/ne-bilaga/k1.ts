import { luhnValidate } from '@/lib/bankgiro/luhn'
import { roundOre } from '@/lib/money'
import type { NEDeclaration } from './types'

export function k1Allowed(turnover: string, noAnnualReport: boolean) {
  const value = turnover.trim().replace(',', '.')
  return noAnnualReport && /^\d+(?:\.\d{1,2})?$/.test(value) && Number(value) <= 3_000_000
}

function validDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
}

export function k1PeriodValid(start: string, end: string) {
  if (!validDate(start) || !validDate(end) || start < '2026-01-01' || end < start) return false
  // BFL 3:3. A first, changed or final period may differ from a calendar year.
  const limit = new Date(start)
  limit.setUTCMonth(limit.getUTCMonth() + 18)
  return Date.parse(end) < limit.getTime()
}

export function k1IdentityValid(value: string | null) {
  const clean = value?.trim() ?? ''
  if (!/^(?:\d{2})?\d{6}[-+ ]?\d{4}$/.test(clean)) return false
  const digits = clean.replace(/\D/g, '').slice(-10)
  return !/^0+$/.test(digits) && luhnValidate(digits)
}

export function k1Figures(d: NEDeclaration, bookedResult: number) {
  const b = d.balance
  const r = d.rutor
  const assets = roundOre(b.B1 + b.B2 + b.B3 + b.B4 + b.B5 + b.B6 + b.B7 + b.B8 + b.B9)
  const equity = roundOre(b.B10 + b.B11)
  const funds = roundOre(equity + b.B13 + b.B14 + b.B15 + b.B16)
  const result = roundOre(r.R1 + r.R2 + r.R3 + r.R4 - r.R5 - r.R6 - r.R7 - r.R8 - r.R9 - r.R10)
  if (!d.fiscalYear.isClosed || !k1PeriodValid(d.fiscalYear.start, d.fiscalYear.end))
    throw new Error('Välj ett stängt räkenskapsår med start 2026 eller senare.')
  if (
    !k1IdentityValid(d.companyInfo.orgNumber) ||
    !d.companyInfo.companyName.trim() ||
    d.companyInfo.companyName.trim() === 'Okänt företag'
  )
    throw new Error('Komplettera namn och person- eller organisationsnummer.')
  if (b.B12 !== 0) throw new Error('Avsättningar får inte göras i ett förenklat årsbokslut.')
  if (!Number.isFinite(assets) || assets !== funds) throw new Error('Balansräkningen stämmer inte.')
  if (!Number.isFinite(result) || result !== r.R11 || result !== roundOre(bookedResult))
    throw new Error('Resultatet avviker från bokslutsverifikationen.')
  const issues = d.warnings.filter((w) => !w.startsWith('Inga bokförda intäkter eller kostnader'))
  if (issues.length) throw new Error(issues.join(' '))
  return {
    company: d.companyInfo,
    year: d.fiscalYear,
    balance: { ...b, B10: equity, B11: 0 },
    income: r,
    assets,
    funds,
  }
}
