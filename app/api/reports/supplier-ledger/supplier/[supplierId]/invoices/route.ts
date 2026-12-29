import { errorResponseFromCode } from '@/lib/errors/get-structured-error'
import { validBalanceDate } from '@/lib/reports/supplier-reconciliation'
import { supplierOpenInvoices } from '@/lib/reports/supplier-ledger'
import { withRouteContext } from '@/lib/api/with-route-context'
import { NextResponse } from 'next/server'
import { resolveSekAmount } from '@/lib/bookkeeping/currency-utils'
import type { ReportSourceLine } from '@/lib/reports/source-lines'

/**
 * GET /api/reports/supplier-ledger/supplier/[supplierId]/invoices
 *
 * Returns the supplier invoices behind a supplier's outstanding balance.
 * Each row's `journal_entry_id` points at the registration journal entry
 * (when posted) so the UI can link to `/bookkeeping/[id]`.
 */

export const GET = withRouteContext<{ params: Promise<{ supplierId: string }> }>(
  'reports.supplier_ledger.supplier.supplierId.invoices',
  async (request, ctx, { params }) => {
    const { supabase, companyId } = ctx
    const { supplierId } = await params

    const { data: supplier } = await supabase
      .from('suppliers')
      .select('id, name')
      .eq('id', supplierId)
      .eq('company_id', companyId)
      .maybeSingle()

    if (!supplier) {
      return NextResponse.json({ error: 'Leverantör saknas' }, { status: 404 })
    }

    const asOf = new URL(request.url).searchParams.get('as_of_date') || undefined
    if (asOf && !validBalanceDate(asOf)) return errorResponseFromCode('REPORT_INVALID_DATE', ctx.log, { requestId: ctx.requestId })
    const invoices = await supplierOpenInvoices(supabase, companyId, asOf, supplierId)
    const entryIds = [...new Set(invoices.map(i => i.registration_journal_entry_id)
      .filter((id): id is string => !!id))]
    const entryMap = new Map<
      string,
      { voucher_number: number; voucher_series: string; description: string | null; entry_date: string }
    >()
    for (let offset = 0; offset < entryIds.length; offset += 100) {
      const { data: entries, error } = await supabase
        .from('journal_entries')
        .select('id, voucher_number, voucher_series, description, entry_date')
        .eq('company_id', companyId)
        .in('id', entryIds.slice(offset, offset + 100))
        .in('status', ['posted', 'reversed'])
      if (error || !entries) return errorResponseFromCode('REPORT_GENERATION_FAILED', ctx.log, { requestId: ctx.requestId })
      for (const e of entries) {
        entryMap.set(e.id, {
          voucher_number: e.voucher_number,
          voucher_series: e.voucher_series || 'A',
          description: e.description,
          entry_date: e.entry_date,
        })
      }
    }

    const lines: (ReportSourceLine & {
      supplier_invoice_id: string
      supplier_invoice_number: string
      remaining_sek: number | null
      currency: string
      paid_amount?: number
      due_date: string
    })[] = invoices.map((inv) => {
      const entry = inv.registration_journal_entry_id
        ? entryMap.get(inv.registration_journal_entry_id)
        : undefined

      const remaining = Number(inv.remaining_amount) || 0
      const isFx = inv.currency && inv.currency !== 'SEK'
      const hasRate = inv.exchange_rate != null && Number(inv.exchange_rate) > 0
      const remainingSek =
        isFx && !hasRate
          ? null
          : resolveSekAmount(remaining, null, inv.currency, inv.exchange_rate)

      return {
        journal_entry_id: inv.registration_journal_entry_id || '',
        voucher_number: entry?.voucher_number ?? 0,
        voucher_series: entry?.voucher_series ?? 'A',
        date: inv.invoice_date || entry?.entry_date || '',
        description: remainingSek === null ? `Faktura ${inv.supplier_invoice_number} · ${remaining} ${inv.currency} · kurs saknas, ej i SEK-summan` :
          entry?.description ??
          `Leverantörsfaktura ${inv.supplier_invoice_number || ''}`,
        debit: 0,
        // For an unpaid AP entry, the open balance is a credit on 2440.
        credit: remainingSek ?? 0,
        supplier_invoice_id: inv.id,
        supplier_invoice_number: inv.supplier_invoice_number || '',
        remaining_sek: remainingSek,
        currency: inv.currency || 'SEK',
        ...(asOf ? {} : { paid_amount: Number(inv.paid_amount) || 0 }),
        due_date: inv.due_date,
      }
    })

    return NextResponse.json({
      data: {
        supplier_id: supplier.id,
        supplier_name: supplier.name,
        lines,
        next_cursor: null,
      },
    })
  },
)
