import { describe, expect, it } from 'vitest'
import { hasCompleteBankBooking, isBankRowReserved, matchesBankLeg } from '../transaction-booking'

describe('bank leg and bulk allocations', () => {
  const tx = { amount: -50, currency: 'SEK', cash_account_id: null, amount_sek: null, exchange_rate: null }
  const bank = { account_number: '1930', debit_amount: 0, credit_amount: 55 }
  it('uses the signed net on the exact settlement account', () => {
    expect(matchesBankLeg(tx, [bank, { ...bank, debit_amount: 5, credit_amount: 0 }])).toBe(true)
    expect(matchesBankLeg(tx, [bank, { ...bank, account_number: '1931', debit_amount: 5, credit_amount: 0 }])).toBe(false)
  })
  it('requires both the source amount and its SEK equivalent', () => {
    const eur = { ...tx, currency: 'EUR', exchange_rate: 11 }
    const converted = { ...bank, currency: 'EUR', credit_amount: 550, amount_in_currency: 50 }
    expect(matchesBankLeg(eur, [converted])).toBe(true)
    expect(matchesBankLeg(eur, [{ ...converted, amount_in_currency: 51 }])).toBe(false)
    expect(matchesBankLeg(eur, [{ ...converted, credit_amount: 549.99 }])).toBe(false)
  })
  it('reserves partial links without counting them as complete, and releases deleted links', () => {
    const row = { ...tx, journal_entry_id: null, transaction_voucher_links: [{ journal_entry_id: 'a', allocated_amount: -40 }] }
    expect(isBankRowReserved(row)).toBe(true)
    expect(hasCompleteBankBooking(row)).toBe(false)
    row.transaction_voucher_links.push({ journal_entry_id: 'b', allocated_amount: -10 })
    expect(hasCompleteBankBooking(row)).toBe(true)
    row.transaction_voucher_links = []
    expect(isBankRowReserved(row)).toBe(false)
  })
})
