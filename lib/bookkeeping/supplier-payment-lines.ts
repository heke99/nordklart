import { roundOre } from '@/lib/money'
import type { CreateJournalEntryLineInput } from '@/types'

type Payment = { amount: number; amount_sek?: number | null; currency: string; exchange_rate?: number | null }
type Payable = { remaining_amount: number; currency: string; exchange_rate?: number | null; total?: number; total_sek?: number | null }

export function supplierPaymentAmounts(tx: Payment, invoice: Payable, invoiceCurrencyAmount?: number) {
  const amount = Math.abs(Number(tx.amount))
  const same = tx.currency === invoice.currency
  // Different currencies cannot be compared directly. Existing full-payment
  // matches use the outstanding units. A partial can specify its exact units.
  const paymentAmount = same ? amount : invoiceCurrencyAmount ?? Number(invoice.remaining_amount)
  const bankSek = tx.currency === 'SEK' ? amount
    : tx.amount_sek != null ? Math.abs(Number(tx.amount_sek))
    : Number(tx.exchange_rate) > 0 ? roundOre(amount * Number(tx.exchange_rate)) : null
  const rate = Number(invoice.exchange_rate) || (invoice.total && invoice.total_sek ? invoice.total_sek / invoice.total : null)
  const bookedSek = invoice.currency === 'SEK' ? paymentAmount
    : rate && rate > 0 ? roundOre(paymentAmount * rate) : bankSek
  if (bookedSek === null || (!same && bankSek === null)) return null
  return { paymentAmount, bookedSek, bankSek, exchangeRateDifference: roundOre(bookedSek - (bankSek ?? bookedSek)) }
}

export function supplierClearingLines(bookedSek: number, difference: number, account: string, description: string) {
  const lines: CreateJournalEntryLineInput[] = [
    { account_number: '2440', debit_amount: roundOre(bookedSek), credit_amount: 0, line_description: description },
    { account_number: account, debit_amount: 0, credit_amount: roundOre(bookedSek - difference), line_description: description },
  ]
  if (difference) lines.push({
    account_number: difference > 0 ? '3960' : '7960',
    debit_amount: difference < 0 ? roundOre(-difference) : 0,
    credit_amount: difference > 0 ? roundOre(difference) : 0,
    line_description: difference > 0 ? 'Valutakursvinst' : 'Valutakursförlust',
  })
  return lines
}
