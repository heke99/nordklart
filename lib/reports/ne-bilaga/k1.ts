import type { SupabaseClient } from '@supabase/supabase-js'
import { countedRows } from '@/lib/supabase/counted-rows'
import { fiscalPeriodProblem } from '@/lib/bookkeeping/validate-period-duration'
import { luhnValidate } from '@/lib/bankgiro/luhn'
import { roundOre } from '@/lib/money'
import type { NEDeclaration } from './types'

export function k1Allowed(turnover: string, noAnnualReport: boolean) {
  const value = turnover.trim().replace(',', '.')
  return noAnnualReport && /^\d+(?:\.\d{1,2})?$/.test(value) && Number(value) <= 3_000_000
}

export function k1PeriodValid(start: string, end: string) {
  return start >= '2026-01-01' && fiscalPeriodProblem(start, end) === null
}

export function k1IdentityValid(value: string | null) {
  const clean = value?.trim() ?? ''
  if (!/^(?:\d{2})?\d{6}[-+ ]?\d{4}$/.test(clean)) return false
  const digits = clean.replace(/\D/g, '').slice(-10)
  return !/^0+$/.test(digits) && luhnValidate(digits)
}

interface ClosingLine {
  account_number: string
  debit_amount: number | string
  credit_amount: number | string
}

// A matching transfer to 2010 alone cannot prove that each income and expense
// account was closed. Compare with the statement breakdown at öre precision.
export function k1ClosingResult(statement: NEDeclaration, lines: ClosingLine[]) {
  const offsets = new Map<string, number>()
  let result = 0
  for (const line of lines) {
    const debit = Number(line.debit_amount)
    const credit = Number(line.credit_amount)
    if (!Number.isFinite(debit) || !Number.isFinite(credit) || debit < 0 || credit < 0 ||
        (debit > 0) === (credit > 0)) {
      throw new Error('Kontrollera beloppen i bokslutsverifikationen.')
    }
    const account = line.account_number
    if (account === '2010') {
      result = roundOre(result + credit - debit)
    } else {
      offsets.set(account, roundOre((offsets.get(account) ?? 0) + debit - credit))
    }
  }

  for (const [row, { accounts }] of Object.entries(statement.breakdown)) {
    // The presentation uses positive amounts for both revenue and expenses.
    const sign = /^R[1-4]$/.test(row) ? 1 : -1
    for (const { accountNumber, amount } of accounts) {
      if (offsets.get(accountNumber) !== sign * amount) {
        throw new Error(`Bokslutsverifikationen nollställer inte konto ${accountNumber}. Kontrollera bokslutet.`)
      }
      offsets.delete(accountNumber)
    }
  }
  if (offsets.size) throw new Error('Bokslutsverifikationen innehåller resultatkonton som saknas i årsbokslutet.')
  return result
}

export function k1Figures(d: NEDeclaration, bookedResult: number) {
  const b = d.balance
  const r = d.rutor
  const assets = roundOre(b.B1 + b.B2 + b.B3 + b.B4 + b.B5 + b.B6 + b.B7 + b.B8 + b.B9)
  const equity = b.B10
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
  if (d.bookChecks?.k1Errors.length) throw new Error(d.bookChecks.k1Errors.join(' '))
  if (b.B11 !== 0) throw new Error('Stäm av och rätta obeskattade reserver i B11 innan du skriver ut K1.')
  if (!Number.isFinite(assets) || assets !== funds) throw new Error('Balansräkningen stämmer inte.')
  if (!Number.isFinite(result) || result !== r.R11 || result !== roundOre(bookedResult))
    throw new Error('Resultatet avviker från bokslutsverifikationen.')
  const issues = d.warnings.filter((w) => !w.startsWith('Inga bokförda intäkter eller kostnader'))
  if (issues.length) throw new Error(issues.join(' '))
  return {
    company: d.companyInfo,
    year: d.fiscalYear,
    balance: b,
    confirmations: d.bookChecks ? [...d.bookChecks.confirm, ...d.bookChecks.k1Confirm] : [],
    income: r,
    assets,
    funds,
  }
}

// A balanced embedded result can still omit a balanced pair of postings.
export function readK1ClosingLines(
  supabase: SupabaseClient, companyId: string, periodId: string, entryId: string, periodEnd: string,
) {
  return countedRows<ClosingLine & { id: string }>(({ from, to }) =>
    supabase.from('journal_entry_lines')
      .select('id,account_number,debit_amount,credit_amount,journal_entries!inner(id)', { count: 'exact' })
      .eq('journal_entry_id', entryId)
      .eq('journal_entries.company_id', companyId)
      .eq('journal_entries.fiscal_period_id', periodId)
      .eq('journal_entries.status', 'posted')
      .eq('journal_entries.source_type', 'year_end_closing')
      .eq('journal_entries.entry_date', periodEnd)
      .order('id').range(from, to))
}
