import { roundOre, sumOre } from '@/lib/money'

export interface BankBooking {
  journal_entry_id: string | null
  transaction_voucher_links?: { journal_entry_id: string; allocated_amount: number }[]
}

// A partial allocation also reserves the bank row. A full direct booking
// would consume the same money twice, even if the junction only covers part.
export function isBankRowReserved(row: BankBooking): boolean {
  return !!row.journal_entry_id || !!row.transaction_voucher_links?.length
}

export function hasCompleteBankBooking(row: BankBooking & { amount: number | string | null }): boolean {
  if (row.journal_entry_id) return true
  const links = row.transaction_voucher_links
  return !!links?.length && row.amount != null &&
    sumOre(links.map(l => Number(l.allocated_amount))) === roundOre(Number(row.amount))
}

type BankRow = {
  cash_account_id: string | null
  cash_accounts?: { ledger_account: string } | null
  amount: number
  amount_sek: number | null
  exchange_rate: number | null
  currency: string
}

type Line = {
  account_number: string
  debit_amount: number
  credit_amount: number
  currency?: string
  amount_in_currency?: number
}

export function matchesBankLeg(tx: BankRow, lines: Line[]): boolean {
  const account = tx.cash_account_id ? tx.cash_accounts?.ledger_account : '1930'
  const bank = lines.filter(l => l.account_number === account)
  if (!account || !bank.length || !tx.amount) return false
  const currency = tx.currency || 'SEK'
  if (bank.some(l => (l.currency ?? 'SEK') !== currency)) return false
  const net = sumOre(bank.map(l => roundOre(l.debit_amount) - roundOre(l.credit_amount)))
  if (currency === 'SEK') return net === roundOre(tx.amount)
  if (bank.some(l => !l.amount_in_currency || l.amount_in_currency <= 0)) return false
  const original = sumOre(bank.map(l => (l.debit_amount > 0 ? 1 : -1) * (l.amount_in_currency ?? 0)))
  const expected = tx.amount_sek ?? (tx.exchange_rate && tx.exchange_rate > 0 ? tx.amount * tx.exchange_rate : null)
  return expected != null && net === roundOre(expected) && Math.sign(net) === Math.sign(tx.amount) && original === roundOre(tx.amount)
}
