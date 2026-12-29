import { createDraftEntry, createJournalEntry, findFiscalPeriod } from './engine'
import { resolveSekAmount, buildCurrencyMetadata } from './currency-utils'
import {
  generateReverseChargeLines,
  generateReverseChargeBasisLines,
  generateImportVatLines,
  generateImportBasisLines,
  isReverseChargeBasisAccount,
  resolveReverseChargeRate,
} from './vat-entries'
import { createLogger } from '@/lib/logger'
import { roundOre } from '@/lib/money'
import { resolveBookingAccount } from '@/lib/bookkeeping/accruals/account-suggestions'
import {
  getVatDeductionPercent,
  splitDeductibleVat,
  buildNonDeductibleVatLine,
} from '@/lib/vat/deduction'
import type { SupabaseClient } from '@supabase/supabase-js'
import type {
  CreateJournalEntryInput,
  CreateJournalEntryLineInput,
  JournalEntry,
  SupplierInvoice,
  SupplierInvoiceItem,
} from '@/types'

const log = createLogger('supplier-invoice-entries')

/**
 * Build a BFL-compliant verifikation description with event type, counterparty, and suffix.
 * Falls back to prefix + invoiceNumber + suffix if name is not provided (backward compat).
 */
function buildSupplierDescription(
  prefix: string, invoiceNumber: string, supplierName?: string, suffix?: string
): string {
  const base = supplierName
    ? `${prefix} ${invoiceNumber}, ${supplierName}`
    : `${prefix} ${invoiceNumber}`
  return suffix ? `${base} ${suffix}` : base
}

/**
 * The expense account carrying the largest amount — where the non-deductible
 * VAT portion books in a blandad verksamhet (IL 16 kap 16 §: the
 * non-deductible VAT is part of the acquisition cost).
 */
function largestExpenseAccount(expenseByAccount: Map<string, number>): string {
  let best = '6991'
  let bestAmount = -Infinity
  for (const [account, amount] of expenseByAccount) {
    if (amount > bestAmount) {
      best = account
      bestAmount = amount
    }
  }
  return best
}

/**
 * Apply proportionell avdragsrätt (blandad verksamhet) to the input side of
 * a fiktiv-moms/importmoms pair. The debit (input VAT) line is split into the
 * deductible part (stays on 2645/2647) and a cost line for the rest. Output
 * VAT is always reported in full — only the DEDUCTION is proportional.
 */
function applyInputVatDeduction(
  vatLines: CreateJournalEntryLineInput[],
  deductionPercent: number,
  costAccount: string,
): CreateJournalEntryLineInput[] {
  if (deductionPercent >= 100) return vatLines
  const out: CreateJournalEntryLineInput[] = []
  for (const line of vatLines) {
    if (line.debit_amount > 0) {
      const { deductible, nonDeductible } = splitDeductibleVat(line.debit_amount, deductionPercent)
      if (deductible > 0) out.push({ ...line, debit_amount: deductible })
      if (nonDeductible > 0) out.push(buildNonDeductibleVatLine(nonDeductible, costAccount, deductionPercent))
    } else {
      out.push(line)
    }
  }
  return out
}

/**
 * Create journal entry when a supplier invoice is registered (accrual method)
 *
 * Swedish domestic (25% VAT):
 *   Debit  5xxx/6xxx (per item's account_number)   [item line_total]
 *   Debit  2641 Ingående moms (per rate)            [VAT per rate group]
 *   Credit 2440 Leverantörsskulder                  [total incl VAT]
 *
 * EU/non-EU reverse charge (services):
 *   Debit  5xxx/6xxx (per item)                     [total]
 *   Debit  2645 Beräknad ingående moms (per rate)   [fiktiv VAT per rate]
 *   Credit 26x4 Utgående moms omvänd (per rate)     [fiktiv VAT per rate]
 *   Credit 2440 Leverantörsskulder                  [total]
 *
 * Note: Goods imports via Tullverket (customs) use a different accounting path
 * (2615/2645) and are not handled here — only services use reverse charge.
 */
export async function createSupplierInvoiceRegistrationEntry(
  supabase: SupabaseClient,
  companyId: string,
  userId: string,
  invoice: SupplierInvoice,
  items: SupplierInvoiceItem[],
  supplierType: string,
  supplierName?: string
): Promise<JournalEntry | null> {
  const fiscalPeriodId = await findFiscalPeriod(supabase, companyId, invoice.invoice_date)
  if (!fiscalPeriodId) {
    log.warn('No open fiscal period found for invoice date:', invoice.invoice_date)
    return null
  }

  const desc = buildSupplierDescription('Leverantörsfaktura', invoice.supplier_invoice_number, supplierName, `(ankomst ${invoice.arrival_number})`)
  const lines = await supplierRegistrationLines(supabase, companyId, invoice, items, supplierType, desc)
  const input: CreateJournalEntryInput = {
    fiscal_period_id: fiscalPeriodId,
    entry_date: invoice.invoice_date,
    description: desc,
    source_type: 'supplier_invoice_registered',
    source_id: invoice.id,
    lines,
  }

  return createJournalEntry(supabase, companyId, userId, input)
}

async function supplierRegistrationLines(
  supabase: SupabaseClient,
  companyId: string,
  invoice: SupplierInvoice,
  items: SupplierInvoiceItem[],
  supplierType: string,
  desc: string,
): Promise<CreateJournalEntryLineInput[]> {
  const lines: CreateJournalEntryLineInput[] = []
  const isForeign = invoice.currency !== 'SEK'

  // Aggregate expense amounts by account number and convert to SEK
  const expenseByAccount = new Map<string, number>()
  for (const item of items) {
    const bookingAccount = resolveBookingAccount('expense', item, item.account_number)
    const current = expenseByAccount.get(bookingAccount) || 0
    const itemSek = resolveSekAmount(item.line_total, null, invoice.currency, invoice.exchange_rate)
    expenseByAccount.set(bookingAccount, current + itemSek)
  }

  // Debit: Expense accounts (in SEK)
  const debitLines: CreateJournalEntryLineInput[] = []
  for (const [accountNumber, amount] of expenseByAccount) {
    debitLines.push({
      account_number: accountNumber,
      debit_amount: roundOre(amount),
      credit_amount: 0,
      line_description: desc,
    })
  }
  lines.push(...debitLines)

  const rcType = invoice.reverse_charge_type ?? null
  const isImport = invoice.reverse_charge && rcType === 'import'
  const isReverseCharge = !isImport && (supplierType === 'eu_business' || supplierType === 'non_eu_business' || supplierType === 'swedish_business') && invoice.reverse_charge
  // Domestic RC input VAT books to 2647 — either inferred from a Swedish
  // supplier or explicitly classified (byggtjänster/elektronik).
  const isDomesticRC = invoice.reverse_charge &&
    (supplierType === 'swedish_business' || rcType === 'construction' || rcType === 'electronics')

  // Blandad verksamhet: proportionell avdragsrätt (ML 13 kap 29 §). 100 for
  // ordinary companies — no behaviour change. Fetched only when VAT applies.
  const vatDeductionPercent = (invoice.reverse_charge || invoice.vat_amount > 0)
    ? await getVatDeductionPercent(supabase, companyId)
    : 100
  const nonDeductibleCostAccount = largestExpenseAccount(expenseByAccount)

  if (isImport) {
    // Import (införsel från land utanför EU): importmoms declared via the
    // momsdeklaration (ruta 50 basis + ruta 60-62 output + ruta 48 input).
    //   Debit 2645 / Credit 2615-2635 per rate, plus 4545-4547/4598 basis.
    const baseByRate = groupBaseByRate(items, invoice.currency, invoice.exchange_rate)
    for (const [rate, baseAmount] of baseByRate) {
      if (rate > 0 && baseAmount > 0) {
        lines.push(...applyInputVatDeduction(
          generateImportVatLines(baseAmount, rate), vatDeductionPercent, nonDeductibleCostAccount,
        ))
        lines.push(...generateImportBasisLines(baseAmount, rate))
      }
    }
  } else if (isReverseCharge) {
    // Reverse charge: fiktiv moms entries per rate group
    // Domestic (byggtjänster etc.): 2647/26x4, EU/non-EU: 2645/26x4
    //
    // Also generate basbeloppsrader on 44xx/45xx + motkonto 4598 so SKV's
    // momsdeklaration ruta 20-24 reflects the underlying purchase amount.
    // Without these the fiktiv moms (2614/2624/2634) populates ruta 30-32
    // but ruta 20-24 stay at 0, which Skatteverket rejects with felkod
    // FK004 ("silent netting prohibited"; ML 13 kap kräver båda sidor).
    //
    // The basis-account check is done per (rate, account) bucket: if the user
    // booked an item directly to a 44xx/45xx basis account at a given rate,
    // that item's belopp already populates ruta 20-24 via the expense line —
    // we only emit basbeloppsrader for the portion of that rate's base that
    // went to NON-basis accounts. Mixed invoices (4535 + 6540 at 25%) used to
    // skip basis lines entirely under a per-invoice flag, leaving ruta 30
    // larger than ruta 21 by the 6540 portion — the exact FK004 pattern.
    //
    // Drive iteration off the basis (line_total per rate), not stored
    // vat_amount — fiktiv moms is always statutory base × rate. This keeps
    // RC immune to per-line manual VAT overrides (which only make sense for
    // domestic deductible-VAT adjustments).
    const baseByRate = groupBaseByRate(items, invoice.currency, invoice.exchange_rate)
    const nonBasisBaseByRate = groupNonBasisBaseByRate(items, invoice.currency, invoice.exchange_rate)
    const rcSupplierType = supplierType as 'eu_business' | 'non_eu_business' | 'swedish_business'
    for (const [rate, baseAmount] of baseByRate) {
      if (rate > 0 && baseAmount > 0) {
        const rcLines = generateReverseChargeLines(baseAmount, rate, isDomesticRC)
        lines.push(...applyInputVatDeduction(rcLines, vatDeductionPercent, nonDeductibleCostAccount))
        const nonBasisBase = nonBasisBaseByRate.get(rate) || 0
        if (nonBasisBase > 0) {
          const basisLines = generateReverseChargeBasisLines(nonBasisBase, rate, rcSupplierType, rcType)
          lines.push(...basisLines)
        }
      }
    }
  } else if (invoice.vat_amount > 0) {
    // Domestic standard: Debit ingående moms per rate group. In a blandad
    // verksamhet only the deductible share books to 2641 — the rest is a
    // cost (IL 16 kap 16 §).
    const vatByRate = groupVatByRate(items, invoice.vat_amount, invoice.currency, invoice.exchange_rate)
    for (const [rate, amount] of vatByRate) {
      if (amount > 0) {
        const { deductible, nonDeductible } = splitDeductibleVat(amount, vatDeductionPercent)
        if (deductible > 0) {
          lines.push({
            account_number: '2641',
            debit_amount: deductible,
            credit_amount: 0,
            line_description: `Ingående moms ${Math.round(rate * 100)}% ${desc}`,
          })
        }
        if (nonDeductible > 0) {
          lines.push(buildNonDeductibleVatLine(nonDeductible, nonDeductibleCostAccount, vatDeductionPercent))
        }
      }
    }
  }

  // Credit: Leverantörsskulder — balance guarantee: ensures sum(debits) === sum(credits)
  // For reverse charge, intermediate credits (2614/2624/2634) already exist, so we subtract them
  const totalDebits = lines.reduce((sum, l) => sum + l.debit_amount, 0)
  const totalCredits = lines.reduce((sum, l) => sum + l.credit_amount, 0)
  lines.push({
    account_number: '2440',
    debit_amount: 0,
    credit_amount: roundOre((totalDebits - totalCredits)),
    line_description: desc,
    ...buildCurrencyMetadata(invoice.currency, isForeign ? invoice.total : undefined, invoice.exchange_rate),
  })

  return lines
}

/**
 * Create journal entry when a supplier invoice is paid (accrual method)
 *
 *   Debit  2440 Leverantörsskulder   [payment amount]
 *   Credit 1930 Företagskonto        [payment amount]
 *
 * With exchange rate difference:
 *   Debit  2440 Leverantörsskulder   [original SEK amount]
 *   Credit 1930 Företagskonto        [actual SEK paid]
 *   Credit/Debit 3960/7960           [difference]
 */
export async function createSupplierInvoicePaymentEntry(
  supabase: SupabaseClient,
  companyId: string,
  userId: string,
  invoice: SupplierInvoice,
  paymentAmount: number,
  paymentDate: string,
  exchangeRateDifference?: number,
  supplierName?: string,
  paymentAccount?: string,
  options?: { draftOnly?: boolean }
): Promise<JournalEntry | null> {
  const input = await planSupplierInvoicePaymentEntry(
    supabase,
    companyId,
    invoice,
    paymentAmount,
    paymentDate,
    exchangeRateDifference,
    supplierName,
    paymentAccount,
  )
  if (!input) return null

  return options?.draftOnly
    ? createDraftEntry(supabase, companyId, userId, input)
    : createJournalEntry(supabase, companyId, userId, input)
}

/**
 * Line-building half of createSupplierInvoicePaymentEntry with no writes.
 *
 * Settlement commits the voucher inside the database transaction, so the entry
 * has to exist as data first. The derivation rules stay in TypeScript — the
 * ledger must not have two sources of truth for how a payment is booked.
 */
export async function planSupplierInvoicePaymentEntry(
  supabase: SupabaseClient,
  companyId: string,
  invoice: SupplierInvoice,
  paymentAmount: number,
  paymentDate: string,
  exchangeRateDifference?: number,
  supplierName?: string,
  paymentAccount?: string,
): Promise<CreateJournalEntryInput | null> {
  const creditAccount = paymentAccount || '1930'
  const fiscalPeriodId = await findFiscalPeriod(supabase, companyId, paymentDate)
  if (!fiscalPeriodId) {
    log.warn('No open fiscal period found for payment date:', paymentDate)
    return null
  }

  const desc = buildSupplierDescription('Utbetalning leverantörsfaktura', invoice.supplier_invoice_number, supplierName, `(ankomst ${invoice.arrival_number})`)
  const lines: CreateJournalEntryLineInput[] = []

  if (exchangeRateDifference && exchangeRateDifference !== 0) {
    // Foreign currency with exchange rate difference
    const originalSekAmount = paymentAmount
    const actualSekPaid = paymentAmount - exchangeRateDifference

    // Debit: Clear leverantörsskulder at original booked SEK amount
    lines.push({
      account_number: '2440',
      debit_amount: roundOre(originalSekAmount),
      credit_amount: 0,
      line_description: desc,
    })

    // Credit: Bank at actual SEK paid
    lines.push({
      account_number: creditAccount,
      debit_amount: 0,
      credit_amount: roundOre(actualSekPaid),
      line_description: desc,
    })

    // Exchange rate difference
    if (exchangeRateDifference > 0) {
      // Gain: Credit 3960
      lines.push({
        account_number: '3960',
        debit_amount: 0,
        credit_amount: roundOre(Math.abs(exchangeRateDifference)),
        line_description: 'Valutakursvinst',
      })
    } else {
      // Loss: Debit 7960
      lines.push({
        account_number: '7960',
        debit_amount: roundOre(Math.abs(exchangeRateDifference)),
        credit_amount: 0,
        line_description: 'Valutakursförlust',
      })
    }
  } else {
    // Standard SEK payment
    lines.push({
      account_number: '2440',
      debit_amount: roundOre(paymentAmount),
      credit_amount: 0,
      line_description: desc,
    })

    lines.push({
      account_number: creditAccount,
      debit_amount: 0,
      credit_amount: roundOre(paymentAmount),
      line_description: desc,
    })
  }

  return {
    fiscal_period_id: fiscalPeriodId,
    entry_date: paymentDate,
    description: desc,
    source_type: 'supplier_invoice_paid',
    source_id: invoice.id,
    lines,
  }
}

/**
 * Create journal entry for cash method (kontantmetoden)
 * Combined entry at payment time:
 *
 *   Debit  5xxx/6xxx (per item)      [line_total]
 *   Debit  2641 Ingående moms        [total VAT]
 *   Credit 1930 Företagskonto        [total incl VAT]
 */
export async function createSupplierInvoiceCashEntry(
  supabase: SupabaseClient,
  companyId: string,
  userId: string,
  invoice: SupplierInvoice,
  items: SupplierInvoiceItem[],
  paymentDate: string,
  supplierType: string,
  supplierName?: string,
  paymentAccount?: string,
  // SEK that actually settled the invoice (the amount that left the bank). For
  // a foreign-currency invoice this pins the whole entry to the PAYMENT-date
  // rate — see the kontantmetoden note below. Omit for SEK invoices and the
  // behaviour is byte-identical to before.
  settledBankSek?: number,
  options?: { draftOnly?: boolean }
): Promise<JournalEntry | null> {
  const input = await planSupplierInvoiceCashEntry(
    supabase,
    companyId,
    invoice,
    items,
    paymentDate,
    supplierType,
    supplierName,
    paymentAccount,
    settledBankSek,
  )
  if (!input) return null

  return options?.draftOnly
    ? createDraftEntry(supabase, companyId, userId, input)
    : createJournalEntry(supabase, companyId, userId, input)
}

/** Line-building half of createSupplierInvoiceCashEntry with no writes. See planSupplierInvoicePaymentEntry. */
export async function planSupplierInvoiceCashEntry(
  supabase: SupabaseClient,
  companyId: string,
  invoice: SupplierInvoice,
  items: SupplierInvoiceItem[],
  paymentDate: string,
  supplierType: string,
  supplierName?: string,
  paymentAccount?: string,
  settledBankSek?: number,
): Promise<CreateJournalEntryInput | null> {
  const creditAccount = paymentAccount || '1930'
  const fiscalPeriodId = await findFiscalPeriod(supabase, companyId, paymentDate)
  if (!fiscalPeriodId) {
    log.warn('No open fiscal period found for payment date:', paymentDate)
    return null
  }

  // Under kontantmetoden the booked affärshändelse IS the payment (BFL 5 kap —
  // "bokföring vid betalningstillfället"), so the entire verifikat is translated
  // at the PAYMENT-date rate (ÅRL 4 kap 6 §). There is no kursvinst/kursförlust
  // because no leverantörsskuld was ever carried at a historical rate — that
  // only happens under faktureringsmetoden (handled by the 2440-clearing path
  // with 7960/3960). When the caller passes the SEK that actually settled the
  // invoice, we derive the implied payment-date rate from it so the payment-
  // account credit equals the bank movement to the öre. For SEK invoices, or
  // when no settlement SEK is supplied, we keep the invoice's stored rate.
  const isForeign = invoice.currency !== 'SEK'
  const useSettlementRate =
    settledBankSek != null && settledBankSek > 0 && isForeign && invoice.total > 0
  const effectiveRate = useSettlementRate
    ? settledBankSek / invoice.total
    : invoice.exchange_rate

  const desc = buildSupplierDescription('Kontantbetalning leverantörsfaktura', invoice.supplier_invoice_number, supplierName)
  const lines: CreateJournalEntryLineInput[] = []
  // Expense debit lines tracked separately so a sub-öre translation residual
  // can be folded into the largest one (öresavrundning step below).
  const expenseLines: CreateJournalEntryLineInput[] = []

  // Aggregate expense amounts by account number and convert to SEK
  const expenseByAccount = new Map<string, number>()
  for (const item of items) {
    const current = expenseByAccount.get(item.account_number) || 0
    const itemSek = resolveSekAmount(item.line_total, null, invoice.currency, effectiveRate)
    expenseByAccount.set(item.account_number, current + itemSek)
  }

  // Debit: Expense accounts (in SEK)
  for (const [accountNumber, amount] of expenseByAccount) {
    const line: CreateJournalEntryLineInput = {
      account_number: accountNumber,
      debit_amount: roundOre(amount),
      credit_amount: 0,
      line_description: desc,
    }
    lines.push(line)
    expenseLines.push(line)
  }

  const rcType = invoice.reverse_charge_type ?? null
  const isImport = invoice.reverse_charge && rcType === 'import'
  const isReverseCharge = !isImport && (supplierType === 'eu_business' || supplierType === 'non_eu_business' || supplierType === 'swedish_business') && invoice.reverse_charge
  const isDomesticRC = invoice.reverse_charge &&
    (supplierType === 'swedish_business' || rcType === 'construction' || rcType === 'electronics')

  // Blandad verksamhet: proportionell avdragsrätt (ML 13 kap 29 §).
  const vatDeductionPercent = (invoice.reverse_charge || invoice.vat_amount > 0)
    ? await getVatDeductionPercent(supabase, companyId)
    : 100
  const nonDeductibleCostAccount = largestExpenseAccount(expenseByAccount)

  if (isImport) {
    // Import: importmoms via momsdeklaration (ruta 50 + 60-62 + 48).
    const baseByRate = groupBaseByRate(items, invoice.currency, effectiveRate)
    for (const [rate, baseAmount] of baseByRate) {
      if (rate > 0 && baseAmount > 0) {
        lines.push(...applyInputVatDeduction(
          generateImportVatLines(baseAmount, rate), vatDeductionPercent, nonDeductibleCostAccount,
        ))
        lines.push(...generateImportBasisLines(baseAmount, rate))
      }
    }
  } else if (isReverseCharge) {
    // Reverse charge: fiktiv moms entries per rate group
    // Domestic (byggtjänster etc.): 2647/26x4, EU/non-EU: 2645/26x4
    //
    // Also generate basbeloppsrader on 44xx/45xx + motkonto 4598 so SKV's
    // momsdeklaration ruta 20-24 reflects the underlying purchase amount.
    // Without these the fiktiv moms (2614/2624/2634) populates ruta 30-32
    // but ruta 20-24 stay at 0, which Skatteverket rejects with felkod
    // FK004 ("silent netting prohibited"; ML 13 kap kräver båda sidor).
    // Per-rate bucketing: see registration entry above for the FK004 rationale.
    // Drive iteration off the basis (line_total per rate) — fiktiv moms is
    // always statutory base × rate; manual vat_amount overrides don't apply.
    // effectiveRate (payment-date rate under kontantmetoden) keeps the fiktiv
    // moms base consistent with the expense lines above.
    const baseByRate = groupBaseByRate(items, invoice.currency, effectiveRate)
    const nonBasisBaseByRate = groupNonBasisBaseByRate(items, invoice.currency, effectiveRate)
    const rcSupplierType = supplierType as 'eu_business' | 'non_eu_business' | 'swedish_business'
    for (const [rate, baseAmount] of baseByRate) {
      if (rate > 0 && baseAmount > 0) {
        const rcLines = generateReverseChargeLines(baseAmount, rate, isDomesticRC)
        lines.push(...applyInputVatDeduction(rcLines, vatDeductionPercent, nonDeductibleCostAccount))
        const nonBasisBase = nonBasisBaseByRate.get(rate) || 0
        if (nonBasisBase > 0) {
          const basisLines = generateReverseChargeBasisLines(nonBasisBase, rate, rcSupplierType, rcType)
          lines.push(...basisLines)
        }
      }
    }
  } else if (invoice.vat_amount > 0) {
    // Domestic standard: Debit ingående moms per rate group (at the payment-
    // date rate when settling a foreign invoice — see effectiveRate above).
    // Blandad verksamhet: only the deductible share books to 2641.
    const vatByRate = groupVatByRate(items, invoice.vat_amount, invoice.currency, effectiveRate)
    for (const [rate, amount] of vatByRate) {
      if (amount > 0) {
        const { deductible, nonDeductible } = splitDeductibleVat(amount, vatDeductionPercent)
        if (deductible > 0) {
          lines.push({
            account_number: '2641',
            debit_amount: deductible,
            credit_amount: 0,
            line_description: `Ingående moms ${Math.round(rate * 100)}% ${desc}`,
          })
        }
        if (nonDeductible > 0) {
          lines.push(buildNonDeductibleVatLine(nonDeductible, nonDeductibleCostAccount, vatDeductionPercent))
        }
      }
    }
  }

  // Öresavrundning: when translating a foreign invoice at the payment-date
  // rate, per-line rounding can drift the implied bank total by an öre or two.
  // Fold that residual into the largest expense line so the payment-account
  // credit lands exactly on the SEK that left the bank (1930 reconciles to the
  // bank transaction). Immaterial to the momsdeklaration — rutor are whole
  // kronor. The |residual| ≤ 1 guard ensures we only absorb rounding noise,
  // never a real shortfall (a partial settlement is blocked upstream).
  if (useSettlementRate && expenseLines.length > 0) {
    const debitSum = lines.reduce((sum, l) => sum + l.debit_amount, 0)
    const creditSum = lines.reduce((sum, l) => sum + l.credit_amount, 0)
    const provisionalCredit = roundOre(debitSum - creditSum)
    const residual = roundOre(settledBankSek! - provisionalCredit)
    if (residual !== 0 && Math.abs(residual) <= 1) {
      const target = expenseLines.reduce((a, b) => (b.debit_amount >= a.debit_amount ? b : a))
      target.debit_amount = roundOre(target.debit_amount + residual)
    }
  }

  // Credit: payment account — balance guarantee: ensures sum(debits) === sum(credits)
  // For reverse charge, intermediate credits (2614/2624/2634) already exist, so we subtract them
  const totalDebits = lines.reduce((sum, l) => sum + l.debit_amount, 0)
  const totalCredits = lines.reduce((sum, l) => sum + l.credit_amount, 0)
  lines.push({
    account_number: creditAccount,
    debit_amount: 0,
    credit_amount: roundOre((totalDebits - totalCredits)),
    line_description: desc,
  })

  return {
    fiscal_period_id: fiscalPeriodId,
    entry_date: paymentDate,
    description: desc,
    source_type: 'supplier_invoice_cash_payment',
    source_id: invoice.id,
    lines,
  }
}

/**
 * Create journal entry for an invoice paid with the owner's private funds
 * (eget utlägg). The AP leg is bypassed entirely — instead of crediting 2440
 * and later debiting it on mark-paid, the expense lines book straight against
 * the owner's payable/equity account:
 *
 *   Debit  5xxx/6xxx (per item)      [line_total in SEK]
 *   Debit  2641 Ingående moms        [VAT per rate]
 *   Credit 2893 / 2018               [total incl VAT]
 *
 * Reverse charge is intentionally not supported here. RC invoices are
 * never "I paid this cash at a kiosk" cases — they're EU/byggtjänster from
 * registered businesses with formal invoices, which always go through AP.
 * The API route guards against this combo before calling us.
 */
export async function createSupplierInvoicePrivatelyPaidEntry(
  supabase: SupabaseClient,
  companyId: string,
  userId: string,
  invoice: SupplierInvoice,
  items: SupplierInvoiceItem[],
  entityType: 'aktiebolag' | 'enskild_firma',
  supplierName?: string
): Promise<JournalEntry | null> {
  const fiscalPeriodId = await findFiscalPeriod(supabase, companyId, invoice.invoice_date)
  if (!fiscalPeriodId) {
    log.warn('No open fiscal period found for invoice date:', invoice.invoice_date)
    return null
  }

  const ownerAccount = entityType === 'aktiebolag' ? '2893' : '2018'
  const desc = buildSupplierDescription('Eget utlägg', invoice.supplier_invoice_number, supplierName, `(ankomst ${invoice.arrival_number})`)
  const lines: CreateJournalEntryLineInput[] = []

  // Debit: Expense accounts (in SEK), aggregated per account
  const expenseByAccount = new Map<string, number>()
  for (const item of items) {
    const bookingAccount = resolveBookingAccount('expense', item, item.account_number)
    const current = expenseByAccount.get(bookingAccount) || 0
    const itemSek = resolveSekAmount(item.line_total, null, invoice.currency, invoice.exchange_rate)
    expenseByAccount.set(bookingAccount, current + itemSek)
  }
  for (const [accountNumber, amount] of expenseByAccount) {
    lines.push({
      account_number: accountNumber,
      debit_amount: roundOre(amount),
      credit_amount: 0,
      line_description: desc,
    })
  }

  // Debit: Ingående moms per rate group (mixed-rate kvitto support).
  // Blandad verksamhet: only the deductible share books to 2641.
  if (invoice.vat_amount > 0) {
    const vatDeductionPercent = await getVatDeductionPercent(supabase, companyId)
    const nonDeductibleCostAccount = largestExpenseAccount(expenseByAccount)
    const vatByRate = groupVatByRate(items, invoice.vat_amount, invoice.currency, invoice.exchange_rate)
    for (const [rate, amount] of vatByRate) {
      if (amount > 0) {
        const { deductible, nonDeductible } = splitDeductibleVat(amount, vatDeductionPercent)
        if (deductible > 0) {
          lines.push({
            account_number: '2641',
            debit_amount: deductible,
            credit_amount: 0,
            line_description: `Ingående moms ${Math.round(rate * 100)}% ${desc}`,
          })
        }
        if (nonDeductible > 0) {
          lines.push(buildNonDeductibleVatLine(nonDeductible, nonDeductibleCostAccount, vatDeductionPercent))
        }
      }
    }
  }

  // Credit: Owner payable/equity — balance guarantee
  const totalDebits = lines.reduce((sum, l) => sum + l.debit_amount, 0)
  lines.push({
    account_number: ownerAccount,
    debit_amount: 0,
    credit_amount: roundOre(totalDebits),
    line_description: desc,
  })

  const input: CreateJournalEntryInput = {
    fiscal_period_id: fiscalPeriodId,
    entry_date: invoice.invoice_date,
    description: desc,
    source_type: 'supplier_invoice_privately_paid',
    source_id: invoice.id,
    lines,
  }

  return createJournalEntry(supabase, companyId, userId, input)
}

/**
 * Create journal entry for a supplier credit note (reversal of registration)
 *
 *   Debit  2440 Leverantörsskulder                 [total]
 *   Credit 5xxx/6xxx (per item)                    [line_total]
 *   Credit 2641 Ingående moms                      [total VAT]
 */
export async function createSupplierCreditNoteEntry(
  supabase: SupabaseClient,
  companyId: string,
  userId: string,
  creditNote: SupplierInvoice,
  items: SupplierInvoiceItem[],
  supplierType: string,
  supplierName?: string
): Promise<JournalEntry | null> {
  const fiscalPeriodId = await findFiscalPeriod(supabase, companyId, creditNote.invoice_date)
  if (!fiscalPeriodId) {
    log.warn('No open fiscal period found for credit note date:', creditNote.invoice_date)
    return null
  }

  let desc = buildSupplierDescription('Kreditfaktura leverantör', creditNote.supplier_invoice_number, supplierName, `(ankomst ${creditNote.arrival_number})`)
  let sale: CreateJournalEntryLineInput[]
  if (creditNote.credited_invoice_id) {
    // All full-credit routes link the source invoice. Reverse its posted lines
    // exactly, including deduction splits and the original exchange rate.
    const { data, error } = await supabase
      .from('journal_entries')
      .select('voucher_series, voucher_number, lines:journal_entry_lines(account_number, debit_amount, credit_amount, currency, amount_in_currency, exchange_rate, tax_code, cost_center, project)')
      .eq('company_id', companyId)
      .eq('source_type', 'supplier_invoice_registered')
      .eq('source_id', creditNote.credited_invoice_id)
      .eq('status', 'posted')
      .single()
    if (error || !data?.lines?.length) throw new Error('Ursprungsverifikation saknas för leverantörskrediten.')
    if (data.voucher_series && data.voucher_number) {
      desc += ` (avser verifikation ${data.voucher_series}-${data.voucher_number})`
    }
    sale = data.lines
    const debt = roundOre(sale.reduce((sum, line) => line.account_number === '2440'
      ? sum + line.credit_amount - line.debit_amount : sum, 0))
    if (debt <= 0 || (creditNote.currency === 'SEK' && debt !== Math.abs(creditNote.total))) {
      throw new Error('Kreditens belopp stämmer inte med ursprungsverifikationen.')
    }
  } else {
    // Standalone credits have no linked voucher. Use the same VAT split,
    // basis and account mapping as a registration of the equivalent purchase.
    sale = await supplierRegistrationLines(supabase, companyId, {
      ...creditNote,
      vat_amount: Math.abs(creditNote.vat_amount),
      total: Math.abs(creditNote.total),
    }, items.map(item => ({
      ...item,
      line_total: Math.abs(item.line_total),
      vat_amount: item.vat_amount == null ? item.vat_amount : Math.abs(item.vat_amount),
    })), supplierType, desc)
  }

  const lines = sale.map(line => ({
    ...line,
    debit_amount: line.credit_amount,
    credit_amount: line.debit_amount,
    line_description: desc,
  })).sort((a, b) => Number(b.account_number === '2440') - Number(a.account_number === '2440'))

  const input: CreateJournalEntryInput = {
    fiscal_period_id: fiscalPeriodId,
    entry_date: creditNote.invoice_date,
    description: desc,
    source_type: 'supplier_credit_note',
    source_id: creditNote.id,
    lines,
  }

  return createJournalEntry(supabase, companyId, userId, input)
}

/**
 * Group items by VAT rate and sum the stored VAT amount per rate.
 * Returns a Map<rate, totalVatAmount> in SEK for per-rate 2641 journal lines.
 *
 * Reads `item.vat_amount` directly — set by the API from the line's manual
 * override when present, else computed line_total × rate. This is the path
 * for partial-deductible cases (bilförmån 50%, representation 300 kr-tak),
 * foreign-currency rounding, and supplier POS rounding.
 *
 * An explicit zero is a manual override. Recover old imports with only
 * default zeros only when recalculation fully agrees with the VAT header.
 *
 * Reverse-charge fiktiv moms doesn't use this — see groupBaseByRate, which
 * derives the basis directly so fiktiv VAT is always base × statutory rate.
 */
function groupVatByRate(
  items: SupplierInvoiceItem[],
  invoiceVat: number,
  currency: string,
  exchangeRate: number | null,
): Map<number, number> {
  const vatByRate = new Map<number, number>()
  const legacyZero = invoiceVat > 0 && items.every(item => !item.vat_amount)
  let vatTotal = 0
  for (const item of items) {
    const rate = item.vat_rate ?? 0.25
    const sourceVat = item.vat_amount == null || legacyZero
      ? roundOre(item.line_total * rate)
      : item.vat_amount
    vatTotal += sourceVat
    const vatSek = resolveSekAmount(sourceVat, null, currency, exchangeRate)
    vatByRate.set(rate, (vatByRate.get(rate) || 0) + vatSek)
  }
  if (legacyZero && roundOre(vatTotal) !== invoiceVat) {
    throw new Error('Leverantörsfakturans moms kan inte styrkas från raderna.')
  }
  return vatByRate
}

/**
 * Group items by their self-assessed reverse-charge rate and sum the base
 * (line_total) per rate. Used by reverse-charge paths to compute fiktiv moms
 * from the basis, decoupled from any manual VAT override on the items.
 *
 * The grouping key is the *self-assessed* rate (resolveReverseChargeRate), not
 * the line's vat_rate: under omvänd skattskyldighet the supplier charges 0%, so
 * the line vat_rate is 0, but the buyer self-assesses at 25% (huvudregeln) or
 * the explicit per-item reverse_charge_rate. Without this a 0%-rate RC line
 * would key on rate 0 and the `rate > 0` guard below would skip its VAT lines.
 */
function groupBaseByRate(
  items: SupplierInvoiceItem[],
  currency: string,
  exchangeRate: number | null,
  useAbsoluteValues = false
): Map<number, number> {
  const baseByRate = new Map<number, number>()
  for (const item of items) {
    const rate = resolveReverseChargeRate(item)
    let baseSek = resolveSekAmount(item.line_total, null, currency, exchangeRate)
    if (useAbsoluteValues) baseSek = Math.abs(baseSek)
    baseByRate.set(rate, (baseByRate.get(rate) || 0) + baseSek)
  }
  return baseByRate
}

/**
 * Sum, per VAT rate, the base (line_total in SEK) of items booked to
 * non-basis expense accounts. Items already booked to a 44xx/45xx basis
 * account populate ruta 20-24 directly via the expense line, so they must be
 * excluded here to avoid double-counting in basbeloppsraderna.
 */
function groupNonBasisBaseByRate(
  items: SupplierInvoiceItem[],
  currency: string,
  exchangeRate: number | null,
  useAbsoluteValues = false
): Map<number, number> {
  const baseByRate = new Map<number, number>()
  for (const item of items) {
    if (isReverseChargeBasisAccount(item.account_number)) continue
    const rate = resolveReverseChargeRate(item)
    let itemSek = resolveSekAmount(item.line_total, null, currency, exchangeRate)
    if (useAbsoluteValues) itemSek = Math.abs(itemSek)
    baseByRate.set(rate, (baseByRate.get(rate) || 0) + itemSek)
  }
  return baseByRate
}
