import type { SupabaseClient } from '@supabase/supabase-js'
import { roundOre } from '@/lib/money'
import { fetchAllRows } from '@/lib/supabase/fetch-all'
import { YEAR_END_CLOSING_SOURCE_TYPES } from './period-account-nets'

interface Voucher {
  id: string
  source_type: string
  source_id: string | null
  lines: { account_number: string; debit_amount: number; credit_amount: number }[]
}

const fields = 'id, source_type, source_id, lines:journal_entry_lines(account_number, debit_amount, credit_amount)'
const registrations = ['invoice_created', 'supplier_invoice_registered']
const payments = ['invoice_paid', 'supplier_invoice_paid']

/** Keep each posted voucher intact. Trial-balance net changes cannot distinguish
 * a debt conversion from a share issue and a separate loan repayment. */
export async function readCashPayments(
  db: SupabaseClient, companyId: string, periodId: string, openingId: string | null,
) {
  const entries = await fetchAllRows<Voucher>(({ from, to }) => {
    let query = db.from('journal_entries').select(fields)
      .eq('company_id', companyId).eq('fiscal_period_id', periodId)
      .in('status', ['posted', 'reversed'])
    for (const type of YEAR_END_CLOSING_SOURCE_TYPES) query = query.neq('source_type', type)
    if (openingId) query = query.neq('id', openingId)
    return query.order('id').range(from, to)
  })

  // Look up unpaid purchases and disposals originating before this year by
  // invoice ID. Never attribute a settlement by matching only its amount.
  const source = new Map<string, Voucher>()
  const pending = new Set<string>()
  for (const entry of entries) {
    assertBalanced(entry)
    if (!entry.source_id) continue
    if (registrations.includes(entry.source_type)) source.set(entry.source_id, entry)
    if (payments.includes(entry.source_type)) pending.add(entry.source_id)
  }
  const ids = [...pending].filter(id => !source.has(id))
  for (let i = 0; i < ids.length; i += 50) {
    const prior = await fetchAllRows<Voucher>(({ from, to }) =>
      db.from('journal_entries').select(fields).eq('company_id', companyId)
        .in('source_type', registrations).in('source_id', ids.slice(i, i + 50))
        .eq('status', 'posted').order('id').range(from, to))
    for (const entry of prior) {
      assertBalanced(entry)
      if (entry.source_id) source.set(entry.source_id, entry)
    }
  }
  return classify(entries, source)
}

const value = (entry: Voucher, pattern: RegExp) => roundOre(entry.lines.reduce((sum, line) =>
  pattern.test(line.account_number) ? sum + Number(line.credit_amount) - Number(line.debit_amount) : sum, 0))

function assertBalanced(entry: Voucher) {
  if (!entry.lines?.length || value(entry, /./) !== 0) {
    throw new Error('Kassaflödet kan inte beräknas. En verifikation saknar rader eller balanserar inte.')
  }
}

// Ordinary Swedish income tax is paid either directly or via clearing on
// account 1630. Deferred tax (1370, 2240, 8940) never enters this bucket.
const currentTax = /^(1640|251[012789]|89[123])/
const investments = /^(1[0128]|13(?!70))/
const receivables = /^1[567]/
const payables = /^24[4-7]/
const loan = /^(23|241|248|2893)/
const equityIssue = /^(208[127]|2097)/
const otherFunding = /^(20(?!8[127]|97)|88[23])/
const disposalResult = /^(397|797|802|812|822|835)/
const interest = /^(82[56]|83[16]|84[0126]|1740|1760|2960)/
const dividend = /^(801|811|821|834)/

function investmentValue(entry: Voucher) {
  const fixed = value(entry, investments)
  // 3013 and 7813 are also used for disposals of intangibles. A normal
  // depreciation entry is cancelled by the corresponding 77xx/78xx debit.
  const result = value(entry, disposalResult) + (value(entry, /^10/) ? value(entry, /^3013/) : 0)
  return roundOre(fixed + result + (fixed ? value(entry, /^7[78]/) : 0))
}

function covered(amount: number, cash: number) {
  if (amount * cash <= 0) return 0
  return Math.sign(cash) * Math.min(Math.abs(amount), Math.abs(cash))
}

function classify(entries: Voucher[], source: Map<string, Voucher>) {
  let purchases = 0, sales = 0, disposalAdjustment = 0
  let receivableAdjustment = 0, payableAdjustment = 0
  let borrowing = 0, repayments = 0, issues = 0, dividendsPaid = 0, otherFinancing = 0
  let interestReceived = 0, interestPaid = 0, dividendsReceived = 0
  let taxPaid = 0, taxRefunded = 0
  let bankDebits = 0, bankCredits = 0

  for (const entry of entries) {
    for (const line of entry.lines) {
      if (!line.account_number.startsWith('19')) continue
      bankDebits += Number(line.debit_amount)
      bankCredits += Number(line.credit_amount)
    }
    const cash = -value(entry, /^19/)
    const tax = covered(value(entry, currentTax), cash || -value(entry, /^1630$/))
    taxPaid += Math.min(0, tax)
    taxRefunded += Math.max(0, tax)

    const result = value(entry, disposalResult) + (value(entry, /^10/) ? value(entry, /^3013/) : 0)
    disposalAdjustment -= result
    const basis = investmentValue(entry)
    let investment = covered(basis, cash)
    const original = entry.source_id && payments.includes(entry.source_type) ? source.get(entry.source_id) : null
    if (original && cash && !basis) {
      const account = entry.source_type === 'invoice_paid' ? /^151/ : /^244/
      const outstanding = -value(original, account)
      const settled = covered(value(entry, account), cash)
      if (outstanding * settled > 0) {
        investment = covered(roundOre(investmentValue(original) * Math.min(1, settled / outstanding)), cash)
      }
    }
    // Remove the unpaid investment share from the movements in working
    // capital on registration and remove the settled share on payment.
    const reclassification = roundOre(basis - investment)
    if (value(entry, receivables)) receivableAdjustment += reclassification
    else if (value(entry, payables)) payableAdjustment += reclassification
    purchases += Math.min(0, investment)
    sales += Math.max(0, investment)

    if (!cash) continue
    const borrowingFlow = covered(value(entry, loan), cash)
    borrowing += Math.max(0, borrowingFlow)
    repayments += Math.min(0, borrowingFlow)
    issues += covered(value(entry, equityIssue), cash)
    dividendsPaid += covered(value(entry, /^2898$/), cash)
    otherFinancing += covered(value(entry, otherFunding), cash)
    const paidInterest = covered(value(entry, interest), cash)
    interestReceived += Math.max(0, paidInterest)
    interestPaid += Math.min(0, paidInterest)
    dividendsReceived += covered(value(entry, dividend), cash)
  }
  return { purchases, sales, disposalAdjustment, receivableAdjustment, payableAdjustment,
    borrowing, repayments, issues, dividendsPaid, otherFinancing,
    interestReceived, interestPaid, dividendsReceived, taxPaid, taxRefunded, bankDebits, bankCredits }
}
