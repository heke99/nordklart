import type { SupabaseClient } from '@supabase/supabase-js'
import { parseInvoiceDateRange } from './date-range-parser'

export type PeriodiseringSource = 'invoice' | 'supplier_invoice'
export type PeriodiseringConfidence = 'high' | 'medium' | 'low'

export interface PeriodiseringSuggestion {
  /** Underlying source invoice id (invoices.id or supplier_invoices.id). */
  source_invoice_id: string
  source_item_id?: string
  source_account?: string
  source_type: PeriodiseringSource
  /** Net amount of this line or invoice (subtotal — excludes VAT, since VAT is
   *  reported in its own period and not periodiserad). */
  original_amount: number
  /** Portion of `original_amount` that falls AFTER period_end and should be
   *  reclassified to 17xx / 2970. Rounded to öre to match the
   *  manual prepaid/accrued helpers. */
  periodisering_amount: number
  /** Inclusive ISO start of the parsed service window. */
  parsed_start: string
  /** Inclusive ISO end of the parsed service window. */
  parsed_end: string
  confidence: PeriodiseringConfidence
  /** One-sentence Swedish explanation for the wizard card. */
  reason: string
  /** Human-readable label of the source (supplier name / customer name +
   *  invoice number) for the wizard card. */
  source_label: string
  /** Suggested BAS accounts. For supplier invoices: prepaid (1710) ← expense
   *  (the source line's account_number, fallback 5800). For customer
   *  invoices: deferred revenue (2970) ← revenue (3001 default). */
  suggested_prepaid_account: string | null
  suggested_deferred_account: string | null
}

interface DetectionLine {
  id: string
  line_total: number
  description: string
  account_number?: string
  revenue_account?: string
  accrual_period_start: string | null
  accrual_period_end: string | null
}

interface InvoiceRow {
  id: string
  invoice_number: string | null
  invoice_date: string
  subtotal: number
  notes: string | null
  customers: { name: string } | null
  invoice_items: DetectionLine[] | null
}

interface SupplierInvoiceRow {
  id: string
  supplier_invoice_number: string
  invoice_date: string
  subtotal: number
  notes: string | null
  suppliers: { name: string } | null
  supplier_invoice_items: DetectionLine[] | null
}

/** Compute the inclusive number of days between two ISO dates. */
function daysBetweenInclusive(startIso: string, endIso: string): number {
  const start = new Date(startIso + 'T00:00:00Z').getTime()
  const end = new Date(endIso + 'T00:00:00Z').getTime()
  const days = Math.round((end - start) / 86_400_000) + 1
  return days
}

/** First ISO date strictly after `iso`. */
function nextDayIso(iso: string): string {
  const d = new Date(iso + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

/**
 * Build a suggestion if the parsed window extends beyond `periodEnd`. The
 * portion AFTER period_end is the periodiseringsbelopp — pro-rated over
 * total days in the parsed window.
 *
 * Returns null when:
 *   - no parseable range in the description / line items
 *   - parsed range ends on or before period_end (nothing to periodisera)
 *   - parsed range starts on or after the day after period_end (entire
 *     window is in the next year — that's a true prepaid for the next year,
 *     but it was booked in THIS year; pro-rate is 100%)
 */
function buildSuggestion(args: {
  sourceId: string
  sourceType: PeriodiseringSource
  netAmount: number
  description: string | null
  fromItem: boolean
  sourceLabel: string
  periodEnd: string
}): PeriodiseringSuggestion | null {
  const { sourceId, sourceType, netAmount, description, fromItem, sourceLabel, periodEnd } = args
  if (!Number.isFinite(netAmount) || netAmount <= 0) return null

  const parsed = parseInvoiceDateRange(description)
  if (!parsed) return null

  // If the parsed range ends within the period, nothing to periodisera.
  if (parsed.endDate <= periodEnd) return null

  const totalDays = daysBetweenInclusive(parsed.startDate, parsed.endDate)
  if (totalDays <= 0) return null

  const periodisationStart = parsed.startDate > periodEnd ? parsed.startDate : nextDayIso(periodEnd)
  const daysAfterPeriodEnd = daysBetweenInclusive(periodisationStart, parsed.endDate)
  if (daysAfterPeriodEnd <= 0) return null

  const ratio = daysAfterPeriodEnd / totalDays
  const periodisationAmount = Math.round(netAmount * ratio * 100) / 100

  if (periodisationAmount <= 0) return null

  // Confidence policy: parsed from the head description wins "high"; parsed
  // from a line item lands at "medium" since the head text is the canonical
  // location. "low" is reserved for future heuristics that catch e.g. a
  // single date + interpretation rules.
  const confidence: PeriodiseringConfidence = fromItem ? 'medium' : 'high'

  const isSupplier = sourceType === 'supplier_invoice'
  const reason = isSupplier
    ? `Leverantörsfakturan löper ${parsed.startDate} – ${parsed.endDate}. ${daysAfterPeriodEnd} av ${totalDays} dagar avser nästa räkenskapsår.`
    : `Kundfakturan löper ${parsed.startDate} – ${parsed.endDate}. ${daysAfterPeriodEnd} av ${totalDays} dagar avser nästa räkenskapsår.`

  return {
    source_invoice_id: sourceId,
    source_type: sourceType,
    original_amount: netAmount,
    periodisering_amount: periodisationAmount,
    parsed_start: parsed.startDate,
    parsed_end: parsed.endDate,
    confidence,
    reason,
    source_label: sourceLabel,
    suggested_prepaid_account: isSupplier ? '1710' : null,
    suggested_deferred_account: isSupplier ? null : '2970',
  }
}

/**
 * Auto-detect candidate periodiseringar for a fiscal period. Scans:
 *   - customer invoices (sent / partially_paid / paid) issued within the
 *     period whose notes / line items mention a service window
 *   - supplier invoices (approved or paid) registered within the period,
 *     same parsing
 *
 * The returned suggestions are NEVER posted automatically — the wizard
 * surfaces them with a confidence badge and the user accepts/rejects each.
 */
export async function detectPeriodisering(
  supabase: SupabaseClient,
  companyId: string,
  fiscalPeriodId: string,
): Promise<PeriodiseringSuggestion[]> {
  // Resolve the fiscal period window. We scope candidate invoices to those
  // dated within the period — anything outside is either an opening-balance
  // carryover (its own concern) or a future invoice (no period to detect).
  const { data: period, error: periodError } = await supabase
    .from('fiscal_periods')
    .select('id, period_start, period_end')
    .eq('id', fiscalPeriodId)
    .eq('company_id', companyId)
    .single()
  if (periodError || !period) return []

  const periodStart = period.period_start as string
  const periodEnd = period.period_end as string

  // Customer invoices — only "real" ones (sent/paid). Drafts and overdue
  // get skipped: drafts haven't moved through the engine, overdue is just a
  // status label that overlaps with sent here.
  const { data: invoiceRows } = await supabase
    .from('invoices')
    .select('id, invoice_number, invoice_date, subtotal, notes, customers(name), invoice_items(id, description, line_total, revenue_account, accrual_period_start, accrual_period_end)')
    .eq('company_id', companyId)
    .gte('invoice_date', periodStart)
    .lte('invoice_date', periodEnd)
    .in('status', ['sent', 'partially_paid', 'paid', 'overdue'])

  // Supplier invoices — approved or paid (registration journal entry exists).
  const { data: supplierRows } = await supabase
    .from('supplier_invoices')
    .select(
      'id, supplier_invoice_number, invoice_date, subtotal, notes, suppliers(name), supplier_invoice_items(id, description, line_total, account_number, accrual_period_start, accrual_period_end)',
    )
    .eq('company_id', companyId)
    .gte('invoice_date', periodStart)
    .lte('invoice_date', periodEnd)
    .in('status', ['approved', 'partially_paid', 'paid'])

  const suggestions: PeriodiseringSuggestion[] = []

  function addLines(row: InvoiceRow | SupplierInvoiceRow, sourceLabel: string) {
    const supplier = 'supplier_invoice_items' in row
    const sourceType = supplier ? 'supplier_invoice' : 'invoice'
    const items = (supplier ? row.supplier_invoice_items : row.invoice_items) ?? []
    const hasLineDates = items.some(item => parseInvoiceDateRange(item.description))
    if (items.length === 0) {
      const proposal = buildSuggestion({sourceId: row.id, sourceType, sourceLabel, periodEnd,
        netAmount: Number(row.subtotal), description: row.notes, fromItem: false})
      if (proposal) suggestions.push(proposal)
      return
    }
    for (const item of items) {
      if (item.accrual_period_start || item.accrual_period_end) continue
      // Where individual windows exist, an undated line requires manual allocation.
      const proposal = buildSuggestion({
        sourceId: row.id, sourceType, periodEnd,
        sourceLabel: items.length > 1 ? `${sourceLabel} · ${item.description}` : sourceLabel,
        netAmount: Number(item.line_total ?? (items.length === 1 ? row.subtotal : 0)),
        description: hasLineDates ? item.description : row.notes,
        fromItem: hasLineDates,
      })
      if (proposal) suggestions.push({
        ...proposal, source_item_id: item.id, source_account: item.account_number ?? item.revenue_account ?? undefined,
      })
    }
  }

  for (const row of (invoiceRows ?? []) as unknown as InvoiceRow[]) {
    const name = row.customers?.name ?? 'Okänd kund'
    addLines(row, row.invoice_number ? `${name} (faktura ${row.invoice_number})` : name)
  }
  for (const row of (supplierRows ?? []) as unknown as SupplierInvoiceRow[]) {
    addLines(row, `${row.suppliers?.name ?? 'Okänd leverantör'} (lev.faktura ${row.supplier_invoice_number})`)
  }

  // Sort by confidence (high first) then by amount desc so the wizard shows
  // the biggest, most-confident proposals at the top.
  suggestions.sort((a, b) => {
    const order: Record<PeriodiseringConfidence, number> = { high: 0, medium: 1, low: 2 }
    if (order[a.confidence] !== order[b.confidence]) return order[a.confidence] - order[b.confidence]
    return b.periodisering_amount - a.periodisering_amount
  })

  return suggestions
}
