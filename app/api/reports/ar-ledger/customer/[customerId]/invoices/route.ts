import { validBalanceDate } from '@/lib/reports/ledger-date'
import { errorResponseFromCode } from '@/lib/errors/get-structured-error'
import { getHistoricalOpenInvoices } from '@/lib/invoices/historical-open-items'
import { roundOre } from '@/lib/money'
import { fetchAllRows } from '@/lib/supabase/fetch-all'
import { withRouteContext } from '@/lib/api/with-route-context'
import { NextResponse } from 'next/server'
import { resolveSekAmount } from '@/lib/bookkeeping/currency-utils'
import type { ReportSourceLine } from '@/lib/reports/source-lines'

/**
 * GET /api/reports/ar-ledger/customer/[customerId]/invoices
 *
 * Returns the invoices that contribute to a customer's outstanding balance.
 * Each row exposes the registration journal entry (if any) via
 * `journal_entry_id`, so the UI can link directly to `/bookkeeping/[id]`.
 *
 * If an invoice has no posted registration entry yet (still draft), the
 * `journal_entry_id` is null and the UI must fall back to `/invoices/[id]`.
 */
type SourceInvoice = {
  id: string
  invoice_number: string | null
  invoice_date: string
  due_date: string | null
  total: number
  paid_amount: number
  currency: string
  exchange_rate: number | null
  remaining_amount: number | null
}

export const GET = withRouteContext<{ params: Promise<{ customerId: string }> }>(
  'reports.ar_ledger.customer.customerId.invoices',
  async (request, ctx, { params }) => {
    const { supabase, companyId } = ctx
    const { customerId } = await params

    // Verify customer belongs to the company.
    const { data: customer } = await supabase
      .from('customers')
      .select('id, name')
      .eq('id', customerId)
      .eq('company_id', companyId)
      .maybeSingle()

    if (!customer) {
      return NextResponse.json({ error: 'Kund saknas' }, { status: 404 })
    }

    const asOf = new URL(request.url).searchParams.get('as_of_date') || undefined
    if (asOf && !validBalanceDate(asOf)) return errorResponseFromCode('REPORT_INVALID_DATE', ctx.log, { requestId: ctx.requestId })

    const invoices: SourceInvoice[] = asOf
      ? (await getHistoricalOpenInvoices(supabase, companyId, asOf))
        .filter(item => item.customer_id === customerId)
        .map(item => ({
          id: item.id, invoice_number: item.reference, invoice_date: item.invoice_date, due_date: item.due_date,
          total: item.total, paid_amount: roundOre(item.total - item.open_amount), currency: item.currency,
          exchange_rate: item.exchange_rate, remaining_amount: item.open_amount,
        }))
      : await fetchAllRows<SourceInvoice>(({ from, to }) => supabase
          .from('invoices')
          .select('id, invoice_number, invoice_date, due_date, total, paid_amount, currency, exchange_rate, remaining_amount')
          .eq('company_id', companyId)
          .eq('customer_id', customerId)
          .in('status', ['sent', 'partially_paid', 'overdue', 'disputed', 'collection_ready', 'credited'])
          .order('invoice_date').order('id').range(from, to))
    const ids = invoices.map((i) => i.id)
    const entryMap = new Map<
      string,
      { id: string; voucher_number: number; voucher_series: string; description: string | null }
    >()

    for (let offset = 0; offset < ids.length; offset += 100) {
      const { data: entries, error } = await supabase
        .from('journal_entries')
        .select('id, voucher_number, voucher_series, description, source_id')
        .eq('company_id', companyId)
        .eq('source_type', 'invoice_created')
        .in('source_id', ids.slice(offset, offset + 100))
        .in('status', ['posted', 'reversed'])

      if (error || !entries) return errorResponseFromCode('REPORT_GENERATION_FAILED', ctx.log, { requestId: ctx.requestId })
      for (const e of entries) {
        entryMap.set(e.source_id, {
          id: e.id,
          voucher_number: e.voucher_number,
          voucher_series: e.voucher_series || 'A',
          description: e.description,
        })
      }
    }

    // Shape each invoice as a ReportSourceLine. The "debit" column carries
    // the outstanding SEK amount (it's a receivable on 1510); "credit" is 0
    // unless the invoice is fully a credit note.
    const lines: (ReportSourceLine & {
      invoice_id: string
      invoice_number: string | null
      outstanding: number
      outstanding_sek: number | null
      currency: string
      paid_amount: number
      due_date: string | null
    })[] = invoices.map((inv) => {
      const entry = entryMap.get(inv.id)
      const paidAmount = Number(inv.paid_amount) || 0
      const total = Number(inv.total) || 0
      const outstanding = roundOre(Number(inv.remaining_amount ?? (total - paidAmount)))
      const isFx = inv.currency && inv.currency !== 'SEK'
      const hasRate = inv.exchange_rate != null && Number(inv.exchange_rate) > 0
      const outstandingSek =
        isFx && !hasRate
          ? null
          : resolveSekAmount(outstanding, null, inv.currency, inv.exchange_rate)

      return {
        journal_entry_id: entry?.id ?? '',
        voucher_number: entry?.voucher_number ?? 0,
        voucher_series: entry?.voucher_series ?? 'A',
        date: inv.invoice_date || '',
        description:
          entry?.description ?? `Faktura ${inv.invoice_number || '(utkast)'}`,
        debit: outstandingSek ?? 0,
        credit: 0,
        invoice_id: inv.id,
        invoice_number: inv.invoice_number,
        outstanding,
        outstanding_sek: outstandingSek,
        currency: inv.currency || 'SEK',
        paid_amount: paidAmount,
        due_date: inv.due_date,
      }
    })

    return NextResponse.json({
      data: {
        customer_id: customer.id,
        customer_name: customer.name,
        lines,
        next_cursor: null,
      },
    })
  },
)
