import { createDraftEntry, createJournalEntry, findFiscalPeriod } from './engine'
import { getRevenueAccount, getOutputVatAccount } from './revenue-accounts'
import { resolveSekAmount, buildCurrencyMetadata } from './currency-utils'
import { generateSalesVatLines } from './vat-entries'
import { getVatTreatmentForRate } from '@/lib/invoices/vat-rules'
import { computeDeduction } from '@/lib/invoices/rot-rut-rules'
import { resolveBookingAccount, itemHasAccrual } from '@/lib/bookkeeping/accruals/account-suggestions'
import { createLogger } from '@/lib/logger'
import type { SupabaseClient } from '@supabase/supabase-js'
import type {
  CreateJournalEntryInput,
  CreateJournalEntryLineInput,
  EntityType,
  Invoice,
  InvoiceItem,
  JournalEntry,
  SaleType,
  VatTreatment,
} from '@/types'
import { roundOre } from '@/lib/money'

const log = createLogger('invoice-entries')

/**
 * Build the invoice identifier used in line_description. Prefers the assigned
 * invoice number; falls back to a draft tag with the first 8 chars of the
 * invoice UUID so the verifikation still identifies *vad affärshändelsen avser*
 * per BFL 5 kap 6§ p.3 even if a journal entry is somehow created against an
 * unnumbered invoice. The send path always assigns a number first, so this
 * fallback is defensive — but it leaves no ambiguity if a future caller skips
 * ensureInvoiceNumber.
 */
function invoiceTag(invoice: Pick<Invoice, 'id' | 'invoice_number'>): string {
  return invoice.invoice_number ?? `utkast ${invoice.id.slice(0, 8)}`
}

/**
 * Build a BFL-compliant verifikation description with event type and counterparty.
 * Falls back to prefix + invoiceNumber if name is not provided (backward compat).
 */
function buildInvoiceDescription(
  prefix: string, invoiceNumber: string | null, counterpartyName?: string,
  invoiceId?: string,
): string {
  const tag = invoiceNumber ?? (invoiceId ? `utkast ${invoiceId.slice(0, 8)}` : null)
  const tagPart = tag ? ` ${tag}` : ''
  return counterpartyName
    ? `${prefix}${tagPart}, ${counterpartyName}`
    : `${prefix}${tagPart}`
}

/**
 * Group invoice items by VAT rate and generate per-rate revenue + VAT lines.
 * Returns signed sales and VAT lines. The caller adds the receivable.
 */
function generatePerRateLines(
  items: InvoiceItem[],
  invoiceVatTreatment: VatTreatment,
  entityType: EntityType,
  invoiceTagText: string,
  currency?: string | null,
  exchangeRate?: number | null,
  saleType: SaleType = 'services',
): CreateJournalEntryLineInput[] {
  const lines: CreateJournalEntryLineInput[] = []
  const isForeign = currency != null && currency !== 'SEK'

  // Helper: convert item amount to SEK when dealing with foreign currency
  const toSek = (amount: number): number => {
    if (!isForeign) return amount
    if (exchangeRate != null && exchangeRate > 0) {
      return roundOre(amount * exchangeRate)
    }
    return amount // fallback for legacy data
  }

  // Check if items have per-line vat_rate set (new invoices)
  const hasPerLineVat = items.some((item) => item.vat_rate !== undefined && item.vat_rate !== null)

  if (!hasPerLineVat) {
    // Legacy fallback: single rate from invoice level
    const revenueAccount = getRevenueAccount(invoiceVatTreatment, entityType, saleType)
    const subtotal = items.reduce((sum, item) => sum + item.line_total, 0)
    const subtotalSek = toSek(subtotal)
    lines.push({
      account_number: revenueAccount,
      debit_amount: 0,
      credit_amount: subtotalSek,
      line_description: `Försäljning faktura ${invoiceTagText}`,
    })

    const totalVat = items.reduce((sum, item) => sum + (item.vat_amount || 0), 0)
    if (totalVat > 0) {
      if (isForeign) {
        // For foreign currency, compute VAT in SEK directly
        const vatSek = toSek(totalVat)
        const vatAccount = getOutputVatAccount(invoiceVatTreatment)
        lines.push({
          account_number: vatAccount,
          debit_amount: 0,
          credit_amount: vatSek,
          line_description: `Utgående moms faktura ${invoiceTagText}`,
        })
      } else {
        const vatLines = generateSalesVatLines({
          vatTreatment: invoiceVatTreatment,
          baseAmount: subtotal,
          direction: 'sales',
        })
        lines.push(...vatLines)
      }
    }
    return lines
  }

  // Group net revenue by both VAT rate and booking account. Deferred
  // items are booked to the 29xx interim account while ordinary items stay on
  // the revenue account. VAT remains grouped by statutory rate and untouched.
  const netGroups = new Map<string, { rate: number; account: string; subtotal: number }>()
  const vatGroups = new Map<number, { vatAmount: number; treatment: VatTreatment }>()
  for (const item of items) {
    if (item.line_type === 'text') continue
    const rate = item.vat_rate ?? 0
    const treatment = rate === 0 && (invoiceVatTreatment === 'reverse_charge' || invoiceVatTreatment === 'export')
      ? invoiceVatTreatment
      : getVatTreatmentForRate(rate)
    const revenueAccount = getRevenueAccount(treatment, entityType, saleType)
    const bookingAccount = treatment === 'reverse_charge' || treatment === 'export'
      ? revenueAccount
      : resolveBookingAccount('revenue', item, revenueAccount)
    const key = `${rate}:${bookingAccount}`
    const netGroup = netGroups.get(key) || { rate, account: bookingAccount, subtotal: 0 }
    netGroup.subtotal += item.line_total
    netGroups.set(key, netGroup)

    const vatGroup = vatGroups.get(rate) || { vatAmount: 0, treatment }
    vatGroup.vatAmount += item.vat_amount || 0
    vatGroups.set(rate, vatGroup)
  }

  for (const group of netGroups.values()) {
    const roundedSubtotal = roundOre(toSek(group.subtotal))
    if (roundedSubtotal === 0) continue
    lines.push({
      account_number: group.account,
      debit_amount: roundedSubtotal < 0 ? -roundedSubtotal : 0,
      credit_amount: roundedSubtotal > 0 ? roundedSubtotal : 0,
      line_description: `Försäljning faktura ${invoiceTagText}`,
    })
  }

  for (const [rate, group] of vatGroups) {
    const roundedVat = roundOre(toSek(group.vatAmount))
    if (roundedVat !== 0) {
      const vatAccount = getOutputVatAccount(group.treatment)
      lines.push({
        account_number: vatAccount,
        debit_amount: roundedVat < 0 ? -roundedVat : 0,
        credit_amount: roundedVat > 0 ? roundedVat : 0,
        line_description: `Utgående moms ${rate}% faktura ${invoiceTagText}`,
      })
    }
  }

  return lines
}

/**
 * Generate ROT/RUT-avdrag debit lines from invoice items.
 *
 * For each item flagged with `deduction_type`, produces a debit on BAS 1513
 * (Övriga kortfristiga fordringar — Skatteverket) for the computed
 * deduction amount. The caller must REDUCE the 1510 debit (kundfordringar)
 * by the same total — the customer only owes the post-deduction amount;
 * Skatteverket pays the rest via Husavdragstjänsten. Returns both the
 * lines and the total so callers can apply both adjustments atomically.
 *
 * Foreign-currency invoices: ROT/RUT-avdrag is a Sweden-only rule, so
 * receivables on 1513 are always recorded in SEK. We use the same SEK
 * conversion as the rest of the entry (toSek closure logic on the caller
 * side reproduced here for parity with generatePerRateLines).
 */
function generateRotRutLines(
  items: InvoiceItem[],
  invoiceTagText: string,
  currency?: string | null,
  exchangeRate?: number | null,
): { lines: CreateJournalEntryLineInput[]; totalSek: number } {
  const lines: CreateJournalEntryLineInput[] = []
  const isForeign = currency != null && currency !== 'SEK'

  const toSek = (amount: number): number => {
    if (!isForeign) return amount
    if (exchangeRate != null && exchangeRate > 0) {
      return roundOre(amount * exchangeRate)
    }
    return amount
  }

  let totalSek = 0

  for (const item of items) {
    if (!item.deduction_type) continue
    // Never increase a stored (manual or historical) reduction on posting.
    // Reapply the statutory upper bound using the VAT on the original line.
    const amount = computeDeduction({
      unit_price: item.unit_price,
      quantity: item.quantity,
      deduction_type: item.deduction_type,
      line_type: item.line_type,
      vat_rate: item.vat_rate,
      vat_amount: item.vat_amount,
      deduction_limit: item.deduction_amount,
    })
    if (amount <= 0) continue
    const amountSek = roundOre(toSek(amount))
    if (amountSek <= 0) continue
    totalSek += amountSek
    const kind = item.deduction_type === 'rot' ? 'ROT' : 'RUT'
    lines.push({
      account_number: '1513',
      debit_amount: amountSek,
      credit_amount: 0,
      line_description: `${kind}-avdrag faktura ${invoiceTagText}`,
    })
  }

  return { lines, totalSek: roundOre(totalSek) }
}

/**
 * Create journal entry when an invoice is created (status != draft)
 *
 * Supports mixed VAT rates per line item. Groups items by vat_rate
 * and creates separate revenue + VAT lines per rate.
 *
 * Standard domestic invoice (25% VAT):
 *   Debit  1510 Kundfordringar     [total incl VAT]
 *   Credit 30xx Försäljning         [subtotal per rate]
 *   Credit 26xx Utgående moms       [vat per rate]
 *
 * EU reverse charge:
 *   Debit  1510 Kundfordringar     [subtotal]
 *   Credit 3308 Försäljning tjänst EU [subtotal]
 *
 * Export (non-EU):
 *   Debit  1510 Kundfordringar     [subtotal]
 *   Credit 3305 Försäljning tjänst Export [subtotal]
 */
export async function createInvoiceJournalEntry(
  supabase: SupabaseClient,
  companyId: string,
  userId: string,
  invoice: Invoice,
  entityType: EntityType = 'enskild_firma',
  customerName?: string,
  /**
   * Overrides for non-standard sales that still book identically to a customer
   * invoice. Used by self-billing received (mottagen självfaktura): the
   * verifikation should read "Självfaktura <external number>" rather than
   * "Kundfaktura <our number>", and the number tag must be the counterparty's
   * external number because the row has no own `invoice_number`.
   */
  options?: { descriptionPrefix?: string; numberOverride?: string | null }
): Promise<(JournalEntry & { accrualWarning?: string }) | null> {
  const fiscalPeriodId = await findFiscalPeriod(supabase, companyId, invoice.invoice_date)
  if (!fiscalPeriodId) {
    log.warn('No open fiscal period found for invoice date:', invoice.invoice_date)
    return null
  }

  const lines: CreateJournalEntryLineInput[] = []
  const isForeign = invoice.currency !== 'SEK'
  const tag = options?.numberOverride ?? invoiceTag(invoice)

  // Credit lines: revenue + VAT per rate group (compute first to guarantee balance)
  const creditLines: CreateJournalEntryLineInput[] = []

  if (invoice.items && invoice.items.length > 0) {
    creditLines.push(...generatePerRateLines(
      invoice.items, invoice.vat_treatment, entityType, tag,
      invoice.currency, invoice.exchange_rate, invoice.sale_type ?? 'services'
    ))
  } else {
    // Fallback: no items available, use invoice-level amounts
    const revenueAccount = getRevenueAccount(invoice.vat_treatment, entityType, invoice.sale_type ?? 'services')
    const subtotalSek = resolveSekAmount(invoice.subtotal, invoice.subtotal_sek, invoice.currency, invoice.exchange_rate)

    creditLines.push({
      account_number: revenueAccount,
      debit_amount: 0,
      credit_amount: subtotalSek,
      line_description: `Försäljning faktura ${tag}`,
    })

    if (invoice.vat_amount > 0) {
      if (isForeign) {
        const vatSek = resolveSekAmount(invoice.vat_amount, invoice.vat_amount_sek, invoice.currency, invoice.exchange_rate)
        const vatAccount = getOutputVatAccount(invoice.vat_treatment)
        creditLines.push({
          account_number: vatAccount,
          debit_amount: 0,
          credit_amount: vatSek,
          line_description: `Utgående moms faktura ${tag}`,
        })
      } else {
        const vatLines = generateSalesVatLines({
          vatTreatment: invoice.vat_treatment,
          baseAmount: invoice.subtotal,
          direction: 'sales',
        })
        creditLines.push(...vatLines)
      }
    }
  }

  // ROT/RUT-avdrag debit lines (1513 Skatteverket). When present, they
  // reduce the 1510 debit by the same total so the verifikation stays
  // balanced (debits 1510 + 1513 = credits revenue + VAT). The customer
  // only owes the post-deduction amount; Skatteverket pays the rest.
  const rotRut = invoice.items && invoice.items.length > 0
    ? generateRotRutLines(invoice.items, tag, invoice.currency, invoice.exchange_rate)
    : { lines: [], totalSek: 0 }

  // Debit: Kundfordringar — balance guarantee: debit = sum of all credit
  // lines MINUS the ROT/RUT total which goes to 1513 instead.
  const totalCredits = creditLines.reduce((sum, l) => sum + l.credit_amount - l.debit_amount, 0)
  const debitAmount = isForeign
    ? roundOre(totalCredits)
    : resolveSekAmount(invoice.total, invoice.total_sek, invoice.currency, invoice.exchange_rate)
  const arAmount = roundOre((debitAmount - rotRut.totalSek))

  lines.push({
    account_number: '1510',
    debit_amount: arAmount,
    credit_amount: 0,
    line_description: `Faktura ${tag}`,
    ...buildCurrencyMetadata(invoice.currency, isForeign ? invoice.total : undefined, invoice.exchange_rate),
  })

  lines.push(...rotRut.lines)
  lines.push(...creditLines)

  const input: CreateJournalEntryInput = {
    fiscal_period_id: fiscalPeriodId,
    entry_date: invoice.invoice_date,
    description: buildInvoiceDescription(
      options?.descriptionPrefix ?? 'Kundfaktura',
      options?.numberOverride ?? invoice.invoice_number,
      customerName,
      invoice.id,
    ),
    source_type: 'invoice_created',
    source_id: invoice.id,
    lines,
  }

  const entry = await createJournalEntry(supabase, companyId, userId, input)
  if (!entry || !invoice.items?.some(itemHasAccrual) || invoice.credited_invoice_id) return entry
  // The voucher is committed. A scheduling error must never cause the caller
  // to roll back the invoice status or post a new voucher on retry.
  try {
    const { createSchedulesForCustomerInvoice } = await import('./accruals/from-invoices')
    const result = await createSchedulesForCustomerInvoice(
      supabase, companyId, userId, invoice, invoice.items, entry.id, entityType,
    )
    if (!result.failed) return entry
  } catch (error) {
    log.error('Could not create revenue schedule', error as Error, { invoiceId: invoice.id })
  }
  return { ...entry, accrualWarning: 'Fakturan är bokförd. Kontrollera periodiseringsschemat innan bokslutet.' }
}

/**
 * Create journal entry when an invoice is marked as paid
 *
 *   Debit  1930 Företagskonto       [total]
 *   Credit 1510 Kundfordringar      [total]
 */
export async function createInvoicePaymentJournalEntry(
  supabase: SupabaseClient,
  companyId: string,
  userId: string,
  invoice: Invoice,
  paymentDate: string,
  exchangeRateDifference?: number,
  customerName?: string,
  paymentAmount?: number,
  options?: { draftOnly?: boolean }
): Promise<JournalEntry | null> {
  const input = await planInvoicePaymentJournalEntry(
    supabase,
    companyId,
    invoice,
    paymentDate,
    exchangeRateDifference,
    customerName,
    paymentAmount,
  )
  if (!input) return null

  return options?.draftOnly
    ? createDraftEntry(supabase, companyId, userId, input)
    : createJournalEntry(supabase, companyId, userId, input)
}

/**
 * Line-building half of createInvoicePaymentJournalEntry with no writes.
 *
 * Settlement is committed by a single database transaction that creates the
 * voucher itself, so the caller needs the entry as data before anything is
 * persisted. The rules for deriving those lines are domain logic and stay in
 * TypeScript — reimplementing them in PL/pgSQL would give the ledger two
 * sources of truth.
 */
export async function planInvoicePaymentJournalEntry(
  supabase: SupabaseClient,
  companyId: string,
  invoice: Invoice,
  paymentDate: string,
  exchangeRateDifference?: number,
  customerName?: string,
  paymentAmount?: number,
): Promise<CreateJournalEntryInput | null> {
  const fiscalPeriodId = await findFiscalPeriod(supabase, companyId, paymentDate)
  if (!fiscalPeriodId) {
    log.warn('No open fiscal period found for payment date:', paymentDate)
    return null
  }

  const isPartial = paymentAmount != null
  const desc = buildInvoiceDescription(
    isPartial ? 'Delbetalning kundfaktura' : 'Inbetalning kundfaktura',
    invoice.invoice_number,
    customerName,
    invoice.id,
  )

  // When paymentAmount is provided, use it for the 1930/1510 line amounts.
  // Otherwise use the full invoice total (backward compatible).
  const bookedSekAmount = isPartial
    ? resolveSekAmount(paymentAmount, null, invoice.currency, invoice.exchange_rate)
    : resolveSekAmount(invoice.total, invoice.total_sek, invoice.currency, invoice.exchange_rate)

  const lines: CreateJournalEntryLineInput[] = []

  if (exchangeRateDifference && exchangeRateDifference !== 0) {
    // Foreign currency with exchange rate difference. This applies to both
    // full and partial settlements; paymentAmount is converted at the original
    // invoice rate and the bank line uses the actual SEK delta.
    // For receivables: positive diff = gain (received more), negative = loss (received less)
    const actualSekReceived = bookedSekAmount + exchangeRateDifference

    // Debit: Bank at actual SEK received
    lines.push({
      account_number: '1930',
      debit_amount: roundOre(actualSekReceived),
      credit_amount: 0,
      line_description: desc,
    })

    // Credit: Clear kundfordringar at original booked SEK amount
    lines.push({
      account_number: '1510',
      debit_amount: 0,
      credit_amount: roundOre(bookedSekAmount),
      line_description: desc,
    })

    // Exchange rate difference
    if (exchangeRateDifference > 0) {
      // Gain: Credit 3960 (received more than booked)
      lines.push({
        account_number: '3960',
        debit_amount: 0,
        credit_amount: roundOre(exchangeRateDifference),
        line_description: 'Valutakursvinst',
      })
    } else {
      // Loss: Debit 7960 (received less than booked)
      lines.push({
        account_number: '7960',
        debit_amount: roundOre(Math.abs(exchangeRateDifference)),
        credit_amount: 0,
        line_description: 'Valutakursförlust',
      })
    }
  } else {
    // Standard SEK payment or no exchange rate difference
    lines.push(
      {
        account_number: '1930',
        debit_amount: roundOre(bookedSekAmount),
        credit_amount: 0,
        line_description: desc,
      },
      {
        account_number: '1510',
        debit_amount: 0,
        credit_amount: roundOre(bookedSekAmount),
        line_description: desc,
      }
    )
  }

  return {
    fiscal_period_id: fiscalPeriodId,
    entry_date: paymentDate,
    description: desc,
    source_type: 'invoice_paid',
    source_id: invoice.id,
    lines,
  }
}

/**
 * Create journal entry for a credit note (reversed version of original invoice entry)
 * Supports per-item VAT rates with reversed debit/credit sides.
 *
 *   Debit  30xx Försäljning         [subtotal per rate]
 *   Debit  26xx Utgående moms       [vat per rate]
 *   Credit 1510 Kundfordringar      [total]
 */
export async function createCreditNoteJournalEntry(
  supabase: SupabaseClient,
  companyId: string,
  userId: string,
  creditNote: Invoice,
  entityType: EntityType = 'enskild_firma',
  customerName?: string,
  /**
   * Original voucher reference (e.g. "A-42") to embed in the JE description and
   * line-level descriptions. BFL 5 kap. 5 § requires a correction to point back
   * to the corrected verifikation; the invoice number alone is insufficient
   * because it doesn't identify the entry in the verifikationsserie.
   */
  originalVoucherRef?: string,
  original?: Pick<Invoice, 'deduction_total' | 'items'>,
): Promise<JournalEntry | null> {
  const fiscalPeriodId = await findFiscalPeriod(supabase, companyId, creditNote.invoice_date)
  if (!fiscalPeriodId) {
    log.warn('No open fiscal period found for credit note date:', creditNote.invoice_date)
    return null
  }

  const lines: CreateJournalEntryLineInput[] = []
  const tag = invoiceTag(creditNote)
  const lineSuffix = originalVoucherRef ? ` (avser ${originalVoucherRef})` : ''

  // Generate reversed revenue + VAT lines per rate group (debit side for credit notes)
  const debitLines: CreateJournalEntryLineInput[] = []

  if (creditNote.items && creditNote.items.length > 0) {
    // Reconstruct the signed sale before grouping/conversion, then swap sides.
    // A discount on a separate account debits that account on the sale.
    const saleItems = creditNote.items.map(item => ({
      ...item,
      line_total: -item.line_total,
      vat_amount: -(item.vat_amount ?? 0),
    }))
    const creditLines = generatePerRateLines(
      saleItems, creditNote.vat_treatment, entityType, tag,
      creditNote.currency, creditNote.exchange_rate, creditNote.sale_type ?? 'services'
    )
    for (const line of creditLines) {
      debitLines.push({
        ...line,
        debit_amount: line.credit_amount,
        credit_amount: line.debit_amount,
        line_description: `Kreditfaktura ${tag}${lineSuffix}`,
      })
    }
  } else {
    // Fallback: invoice-level amounts
    const revenueAccount = getRevenueAccount(creditNote.vat_treatment, entityType, creditNote.sale_type ?? 'services')
    const absSubtotal = Math.abs(resolveSekAmount(creditNote.subtotal, creditNote.subtotal_sek, creditNote.currency, creditNote.exchange_rate))
    const absVat = Math.abs(resolveSekAmount(creditNote.vat_amount, creditNote.vat_amount_sek, creditNote.currency, creditNote.exchange_rate))

    debitLines.push({
      account_number: revenueAccount,
      debit_amount: absSubtotal,
      credit_amount: 0,
      line_description: `Kreditfaktura ${tag}`,
    })

    if (absVat > 0) {
      const vatAccount = getOutputVatAccount(creditNote.vat_treatment)
      debitLines.push({
        account_number: vatAccount,
        debit_amount: absVat,
        credit_amount: 0,
        line_description: `Moms kreditfaktura ${tag}${lineSuffix}`,
      })
    }
  }

  lines.push(...debitLines)

  // Use the historical split, never today's ROT/RUT rates. The credit note
  // itself is not a new tax deduction request.
  const gross = roundOre(debitLines.reduce((sum, l) => sum + l.debit_amount - l.credit_amount, 0))
  if (creditNote.currency === 'SEK' && roundOre(gross + creditNote.total) !== 0) {
    throw new Error('Kreditfakturans rader stämmer inte med totalbeloppet.')
  }
  const deduction = original?.deduction_total ?? 0
  let deductionSek = 0
  if (deduction > 0) {
    const amounts = (original?.items ?? []).map(item => item.deduction_amount ?? 0)
    if (roundOre(amounts.reduce((sum, amount) => sum + amount, 0)) !== deduction) {
      throw new Error('ROT/RUT-avdraget stämmer inte med ursprungsraderna.')
    }
    const rate = creditNote.currency === 'SEK' ? 1 : creditNote.exchange_rate
    if (!rate || rate <= 0) throw new Error('Valutakurs saknas för avdraget.')
    deductionSek = roundOre(amounts.reduce((sum, amount) => sum + roundOre(amount * rate), 0))
    if (deductionSek > gross) throw new Error('Avdraget överstiger krediterat belopp.')
    lines.push({
      account_number: '1513',
      debit_amount: 0,
      credit_amount: deductionSek,
      line_description: `ROT/RUT kreditfaktura ${tag}${lineSuffix}`,
    })
  }
  lines.push({
    account_number: '1510',
    debit_amount: 0,
    credit_amount: roundOre(gross - deductionSek),
    line_description: `Kreditfaktura ${tag}`,
  })

  const baseDescription = buildInvoiceDescription('Kreditfaktura', creditNote.invoice_number, customerName, creditNote.id)
  const input: CreateJournalEntryInput = {
    fiscal_period_id: fiscalPeriodId,
    entry_date: creditNote.invoice_date,
    description: originalVoucherRef
      ? `${baseDescription} (avser verifikation ${originalVoucherRef})`
      : baseDescription,
    source_type: 'credit_note',
    source_id: creditNote.id,
    lines,
  }

  return createJournalEntry(supabase, companyId, userId, input)
}

/**
 * Create journal entry for kontantmetoden (cash method) when payment is received.
 * Supports per-item VAT rates. Revenue + VAT recognised at payment.
 *
 *   Debit  1930 Företagskonto       [total]
 *   Credit 30xx Försäljning         [subtotal per rate]
 *   Credit 26xx Utgående moms       [vat per rate]  (if applicable)
 */
export async function createInvoiceCashEntry(
  supabase: SupabaseClient,
  companyId: string,
  userId: string,
  invoice: Invoice,
  paymentDate: string,
  entityType: EntityType = 'enskild_firma',
  customerName?: string,
  options?: { draftOnly?: boolean }
): Promise<JournalEntry | null> {
  const input = await planInvoiceCashEntry(
    supabase,
    companyId,
    invoice,
    paymentDate,
    entityType,
    customerName,
  )
  if (!input) return null

  return options?.draftOnly
    ? createDraftEntry(supabase, companyId, userId, input)
    : createJournalEntry(supabase, companyId, userId, input)
}

/** Line-building half of createInvoiceCashEntry with no writes. See planInvoicePaymentJournalEntry. */
export async function planInvoiceCashEntry(
  supabase: SupabaseClient,
  companyId: string,
  invoice: Invoice,
  paymentDate: string,
  entityType: EntityType = 'enskild_firma',
  customerName?: string,
): Promise<CreateJournalEntryInput | null> {
  const fiscalPeriodId = await findFiscalPeriod(supabase, companyId, paymentDate)
  if (!fiscalPeriodId) {
    log.warn('No open fiscal period found for payment date:', paymentDate)
    return null
  }

  const lines: CreateJournalEntryLineInput[] = []
  const isForeign = invoice.currency !== 'SEK'
  const tag = invoiceTag(invoice)

  // Credit lines: revenue + VAT per rate group (compute first to guarantee balance)
  const creditLines: CreateJournalEntryLineInput[] = []

  if (invoice.items && invoice.items.length > 0) {
    creditLines.push(...generatePerRateLines(
      invoice.items, invoice.vat_treatment, entityType, tag,
      invoice.currency, invoice.exchange_rate, invoice.sale_type ?? 'services'
    ))
  } else {
    // Fallback: invoice-level amounts
    const revenueAccount = getRevenueAccount(invoice.vat_treatment, entityType, invoice.sale_type ?? 'services')
    const subtotalSek = resolveSekAmount(invoice.subtotal, invoice.subtotal_sek, invoice.currency, invoice.exchange_rate)

    creditLines.push({
      account_number: revenueAccount,
      debit_amount: 0,
      credit_amount: subtotalSek,
      line_description: `Försäljning faktura ${tag}`,
    })

    if (invoice.vat_amount > 0) {
      const vatSek = resolveSekAmount(invoice.vat_amount, invoice.vat_amount_sek, invoice.currency, invoice.exchange_rate)
      const vatAccount = getOutputVatAccount(invoice.vat_treatment)
      creditLines.push({
        account_number: vatAccount,
        debit_amount: 0,
        credit_amount: vatSek,
        line_description: `Utgående moms faktura ${tag}`,
      })
    }
  }

  // ROT/RUT-avdrag debit lines (1513 Skatteverket). On cash method the
  // bank account (1930) receives only the post-deduction amount in real
  // life; the rest comes from Skatteverket later. We model that by
  // splitting the debit: 1930 = total - deduction, 1513 = deduction.
  const rotRut = invoice.items && invoice.items.length > 0
    ? generateRotRutLines(invoice.items, tag, invoice.currency, invoice.exchange_rate)
    : { lines: [], totalSek: 0 }

  // Debit: Företagskonto — balance guarantee: debit = sum of credit lines
  // minus the ROT/RUT total which goes to 1513 instead.
  const totalCredits = creditLines.reduce((sum, l) => sum + l.credit_amount - l.debit_amount, 0)
  const cashDebit = isForeign
    ? roundOre(totalCredits)
    : resolveSekAmount(invoice.total, invoice.total_sek, invoice.currency, invoice.exchange_rate)
  const bankAmount = roundOre((cashDebit - rotRut.totalSek))
  lines.push({
    account_number: '1930',
    debit_amount: bankAmount,
    credit_amount: 0,
    line_description: buildInvoiceDescription('Kontantbetalning kundfaktura', invoice.invoice_number, customerName, invoice.id),
  })

  lines.push(...rotRut.lines)
  lines.push(...creditLines)

  return {
    fiscal_period_id: fiscalPeriodId,
    entry_date: paymentDate,
    description: buildInvoiceDescription('Kontantbetalning kundfaktura', invoice.invoice_number, customerName, invoice.id),
    source_type: 'invoice_cash_payment',
    source_id: invoice.id,
    lines,
  }
}

