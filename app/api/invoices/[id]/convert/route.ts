import { withRouteContext } from '@/lib/api/with-route-context'
import { stockholmToday } from '@/lib/dates/stockholm'
import { NextResponse } from 'next/server'
import { eventBus } from '@/lib/events'
import { ensureInitialized } from '@/lib/init'
import { requireWritePermission } from '@/lib/auth/require-write'
import { buildInvoiceWriteData } from '@/lib/invoices/build-invoice-write'
import { errorResponse, errorResponseFromCode } from '@/lib/errors/get-structured-error'
import type { Invoice } from '@/types'

ensureInitialized()

// Validate against current VAT rules, accounting settings and exchange rate,
// then lock, copy, cancel and number the proforma in one database transaction.
export const POST = withRouteContext<{ params: Promise<{ id: string }> }>(
  'invoices.convert',
  async (_request, ctx, { params }) => {
    const { supabase, companyId, user } = ctx
    const { id } = await params

    const writeCheck = await requireWritePermission(supabase, user.id)
    if (!writeCheck.ok) return writeCheck.response

    const { data: proforma, error: proformaError } = await supabase
      .from('invoices')
      .select('*, items:invoice_items(*), customer:customers(id, customer_type, vat_number, vat_number_validated, archived_at)')
      .eq('id', id)
      .eq('company_id', companyId)
      .single()

    if (proformaError || !proforma) {
      return NextResponse.json({ error: 'Proformafakturan hittades inte' }, { status: 404 })
    }

    if (proforma.document_type !== 'proforma') {
      return NextResponse.json(
        { error: 'Endast proformafakturor kan konverteras' },
        { status: 400 }
      )
    }

    if (proforma.status === 'cancelled') {
      return NextResponse.json(
        { error: 'Denna proformafaktura har redan makulerats' },
        { status: 400 }
      )
    }

    if (!proforma.customer || proforma.customer.archived_at || !proforma.items?.length) {
      return NextResponse.json({ error: 'Kontrollera kunden och fakturaraderna.' }, { status: 400 })
    }
    const invoiceDate = stockholmToday()
    const build = await buildInvoiceWriteData({
      supabase, companyId, customer: proforma.customer, documentType: 'invoice',
      input: { ...proforma, invoice_date: invoiceDate },
    })
    if (!build.ok) {
      if ('dbError' in build) return errorResponse(build.dbError, ctx.log, { requestId: ctx.requestId })
      return errorResponseFromCode(build.code, ctx.log, { requestId: ctx.requestId, details: build.details })
    }
    const fields = build.invoiceFields
    if (fields.total !== proforma.total || fields.vat_amount !== proforma.vat_amount
      || fields.vat_treatment !== proforma.vat_treatment || fields.deduction_total
      || build.items.some((line, i) => line.line_total !== proforma.items[i].line_total
        || line.vat_amount !== proforma.items[i].vat_amount || line.vat_rate !== proforma.items[i].vat_rate)) {
      return NextResponse.json({ error: 'Belopp eller moms har ändrats. Kontrollera proformafakturan.' }, { status: 409 })
    }
    const { data: invoiceId, error: conversionError } = await supabase.rpc('convert_proforma_invoice', {
      p_company_id: companyId, p_proforma_id: id, p_updated_at: proforma.updated_at,
      p_invoice_date: invoiceDate, p_exchange_rate: fields.exchange_rate, p_rate_date: fields.exchange_rate_date,
    })
    if (conversionError || !invoiceId) {
      if (conversionError?.code === 'P0002') {
        return NextResponse.json({ error: 'Proformafakturan har ändrats. Ladda om sidan.' }, { status: 409 })
      }
      return errorResponse(conversionError, ctx.log, { requestId: ctx.requestId })
    }

    const { data: completeInvoice } = await supabase
      .from('invoices')
      .select('*, customer:customers(*), items:invoice_items(*)')
      .eq('id', invoiceId)
      .eq('company_id', companyId)
      .single()

    if (!completeInvoice) return NextResponse.json({ data: { id: invoiceId } })
    if (completeInvoice) {
      await eventBus.emit({
        type: 'invoice.created',
        payload: { invoice: completeInvoice as Invoice, companyId, userId: user.id },
      })
    }

    return NextResponse.json({ data: completeInvoice })
  },
)
