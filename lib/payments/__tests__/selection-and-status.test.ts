import { expect, it } from 'vitest'
import { applyStatusReport } from '../status-report'
import { parsePain002 } from '../pain002-parser'
import { isPayableInSek } from '../selection'
import { invoiceTab, remainingReceivableSek, sumReceivablesSek } from '@/lib/invoices/outstanding'
import { supplierClearingLines, supplierPaymentAmounts } from '@/lib/bookkeeping/supplier-payment-lines'
import { buildInvoicePaymentClearingLines } from '@/lib/bookkeeping/invoice-payment-lines'

const payments = ['A', 'B'].map(end_to_end_id => ({ end_to_end_id, status: 'exported' }))
const report = (...pairs: string[]) => parsePain002(`<CstmrPmtStsRpt><OrgnlGrpInfAndSts><OrgnlMsgId>file</OrgnlMsgId></OrgnlGrpInfAndSts>${pairs.map(pair => {
  const [id, status] = pair.split('-')
  return `<TxInfAndSts><OrgnlEndToEndId>${id}</OrgnlEndToEndId><TxSts>${status}</TxSts></TxInfAndSts>`
}).join('')}</CstmrPmtStsRpt>`)

it('F52 ignores unknown references, resists late pending and requires every original row before settling', () => {
  expect(applyStatusReport(payments, report('X-ACSC'))).toBeNull()
  expect(applyStatusReport(payments, report('A-RJCT', 'A-ACSC'))).toBeNull()
  const first = applyStatusReport(payments, report('B-ACSC', 'X-ACSC'))!
  expect(first.unknown).toEqual(['X'])
  expect(first.status).toBe('pending')
  const final = applyStatusReport(first.payments, report('B-PDNG', 'A-ACSC'))!
  expect(final.status).toBe('settled')
  expect(applyStatusReport(final.payments, report('A-PDNG'))!.payments).toEqual(final.payments)
  expect(applyStatusReport(payments, report('B-RJCT', 'A-ACSC'))!.status).toBe('partially_accepted')
})

it('F53 lists only outstanding approved SEK invoices including partials', () => {
  const rows = [['approved', 125.25, 'SEK'], ['partially_paid', 125, 'SEK'], ['approved', 100, 'EUR'],
    ['registered', 100, 'SEK'], ['paid', 0, 'SEK']] as const
  expect(rows.map(([status, remaining_amount, currency]) => ({ status, remaining_amount, currency }))
    .filter(isPayableInSek).reduce((sum, row) => sum + row.remaining_amount, 0)).toBe(250.25)
})

it('V1–2 retains unpaid filter, values residuals in SEK and never treats missing FX as SEK', () => {
  expect(invoiceTab('unpaid')).toBe('unpaid')
  expect(invoiceTab('unknown')).toBe('all')
  const eur = { currency: 'EUR', total: 100, remaining_amount: 100, total_sek: 1100, paid_amount: 0, exchange_rate: 11 }
  expect(remainingReceivableSek(eur)).toBe(1100)
  expect(remainingReceivableSek({ ...eur, remaining_amount: 50 })).toBe(550)
  expect(sumReceivablesSek([eur, { ...eur, total_sek: null, exchange_rate: null }])).toBeNull()
})

it.each([9, 10, 11])('F34 and M12 split foreign payments and FX at rate %d', rate => {
  const bank = { currency: 'EUR', amount: 50, amount_sek: 50 * rate, exchange_rate: rate }
  const invoice = { currency: 'EUR', exchange_rate: 10, total: 100, paid_amount: 0, remaining_amount: 100 }
  const ar = buildInvoicePaymentClearingLines(bank, invoice, 'payment')
  expect(ar.arSek).toBe(500)
  expect(ar.bankSek).toBe(50 * rate)
  expect(ar.fxDiffSek).toBe(500 - 50 * rate)
  if (rate === 11) expect(ar.lines[2]).toMatchObject({ account_number: '3960', credit_amount: 50 })
  const ap = supplierPaymentAmounts({ ...bank, currency: 'SEK', amount: -50 * rate }, invoice, 50)!
  const lines = supplierClearingLines(ap.bookedSek, ap.exchangeRateDifference, '1930', 'payment')
  expect(lines[0].debit_amount).toBe(500)
  expect(lines[1].credit_amount).toBe(50 * rate)
  if (rate !== 10) expect(lines[2].account_number).toBe(rate === 11 ? '7960' : '3960')
})

it('F34 previews 125 EUR at 11 as 1375 SEK on both bank and supplier liability', () => {
  const ap = supplierPaymentAmounts({ currency: 'EUR', amount: -125, amount_sek: -1375 },
    { currency: 'EUR', remaining_amount: 125, exchange_rate: 11 })!
  expect(ap).toMatchObject({ bookedSek: 1375, bankSek: 1375, exchangeRateDifference: 0 })
})
