import { invoiceLineVat, roundInvoiceLine } from '@/lib/invoices/line-amounts'
import { roundOre, sumOre } from '@/lib/money'
import { computeDeduction, checkDeductionCaps } from '@/lib/invoices/rot-rut-rules'
import type { InvoiceWriteItemInput } from '@/lib/invoices/build-invoice-write'
import { withRouteContext } from '@/lib/api/with-route-context'
import { NextResponse } from 'next/server'
import { renderToBuffer } from '@react-pdf/renderer'
import { InvoicePDF } from '@/lib/invoices/pdf-template'
import { prepareInvoicePdfRender } from '@/lib/invoices/pdf-render-helpers'
import { getVatRules } from '@/lib/invoices/vat-rules'
import type { Invoice, InvoiceItem, Customer, CompanySettings, InvoiceDocumentType } from '@/types'

/**
 * POST /api/invoices/preview-pdf
 *
 * Generates a preview PDF from form data without creating an invoice.
 * Returns the PDF as an inline blob for display in a new browser tab.
 */
export const POST = withRouteContext('invoices.preview_pdf', async (request, ctx) => {
  const { supabase, companyId, user } = ctx
  const body = await request.json()
  const { customer_id, invoice_date, due_date, delivery_date, currency, items, your_reference, our_reference, notes, document_type, invoice_number } = body

  if (!items || items.length === 0) {
    return NextResponse.json({ error: 'Rader krävs' }, { status: 400 })
  }

  // When customer_id is omitted, only allow the synthetic preview if the
  // company has no real customers — this is the settings-preview dead-end
  // case. Derived server-side so a client can't bypass the ownership check
  // by passing a flag.
  const isMockCustomer = !customer_id

  let customer: Customer
  if (isMockCustomer) {
    const { count, error: countError } = await supabase
      .from('customers')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', companyId)

    if (countError || (count ?? 0) > 0) {
      return NextResponse.json({ error: 'Kunduppgifter krävs' }, { status: 400 })
    }

    const nowIso = new Date().toISOString()
    customer = {
      id: 'preview-customer',
      user_id: 'preview-user',
      company_id: 'preview-company',
      name: 'Exempel AB',
      customer_type: 'swedish_business',
      email: 'kund@exempel.se',
      phone: null,
      address_line1: 'Storgatan 1',
      address_line2: null,
      postal_code: '111 22',
      city: 'Stockholm',
      country: 'SE',
      org_number: '556677-8899',
      vat_number: null,
      vat_number_validated: false,
      vat_number_validated_at: null,
      personal_number: null,
      language: 'sv',
      default_payment_terms: 30,
      notes: null,
      created_at: nowIso,
      updated_at: nowIso,
    }
  } else {
    const { data, error: customerError } = await supabase
      .from('customers')
      .select('*')
      .eq('id', customer_id)
      .eq('company_id', companyId)
      .single()

    if (customerError || !data) {
      return NextResponse.json({ error: 'Kunden hittades inte' }, { status: 404 })
    }
    customer = data as Customer
  }

  // Fetch company settings
  const { data: company, error: companyError } = await supabase
    .from('company_settings')
    .select('*')
    .eq('company_id', companyId)
    .single()

  if (companyError || !company) {
    return NextResponse.json({ error: 'Företagsinställningar saknas' }, { status: 404 })
  }

  const vatRules = getVatRules(customer.customer_type, customer.vat_number_validated)

  const docType: InvoiceDocumentType = document_type || 'invoice'
  const isDeliveryNote = docType === 'delivery_note'

  // Build items with line totals and per-item VAT
  const invoiceItems: InvoiceItem[] = items.map((item: InvoiceWriteItemInput, index: number) => {
    const text = item.line_type === 'text'
    const lineTotal = text ? 0 : roundInvoiceLine(item.quantity * item.unit_price)
    const rate = text || company.vat_registered === false ? 0 : item.vat_rate ?? vatRules.rate
    const vat = isDeliveryNote ? 0 : invoiceLineVat(lineTotal, rate)
    const kind = !text && docType === 'invoice' ? item.deduction_type : null
    return {
      id: `preview-${index}`,
      invoice_id: 'preview',
      sort_order: index,
      line_type: item.line_type ?? 'product',
      description: item.description,
      quantity: item.quantity,
      unit: item.unit,
      unit_price: item.unit_price,
      line_total: lineTotal,
      vat_rate: rate,
      vat_amount: vat,
      deduction_type: kind,
      deduction_amount: kind ? computeDeduction({ ...item, vat_amount: vat }) : 0,
      work_type: kind ? item.work_type : null,
      housing_designation: kind ? body.deduction_housing_designation || item.housing_designation : null,
      created_at: new Date().toISOString(),
    }
  })

  const deduction = sumOre(invoiceItems.map(item => item.deduction_amount ?? 0))
  const rot = sumOre(invoiceItems.map(item => item.deduction_type === 'rot' ? item.deduction_amount ?? 0 : 0))
  const caps = checkDeductionCaps(rot, roundOre(deduction - rot), body.deduction_prior_usage)
  if (!caps.valid || caps.overCombined || caps.overRot) {
    return NextResponse.json({ error: 'ROT/RUT överstiger årstaket.' }, { status: 400 })
  }
  const subtotal = sumOre(invoiceItems.map(item => item.line_total))
  const vatAmount = sumOre(invoiceItems.map(item => item.vat_amount))
  const total = isDeliveryNote ? 0 : roundOre(subtotal + vatAmount)

  // Derive vat_rate from items: single rate → that rate, mixed → null
  const itemRates = new Set(invoiceItems.filter(item => item.line_type !== 'text').map(item => item.vat_rate))
  const effectiveVatRate = isDeliveryNote ? 0 : (itemRates.size === 1 ? itemRates.values().next().value! : null)

  // Construct a temporary Invoice-like object
  const previewInvoice = {
    id: 'preview',
    user_id: isMockCustomer ? 'preview-user' : user.id,
    customer_id: customer.id,
    invoice_number: typeof invoice_number === 'string' && invoice_number.trim()
      ? invoice_number
      : isMockCustomer ? '1' : null,
    invoice_date: invoice_date || new Date().toISOString().split('T')[0],
    due_date: due_date || new Date().toISOString().split('T')[0],
    delivery_date: delivery_date || null,
    status: 'draft',
    currency: currency || 'SEK',
    exchange_rate: null,
    exchange_rate_date: null,
    subtotal: isDeliveryNote ? 0 : subtotal,
    subtotal_sek: null,
    vat_amount: vatAmount,
    vat_amount_sek: null,
    total,
    total_sek: null,
    deduction_total: deduction,
    ore_rounding: typeof body.ore_rounding === 'boolean' ? body.ore_rounding : null,
    vat_treatment: company.vat_registered === false ? 'exempt' : vatRules.treatment,
    vat_rate: effectiveVatRate,
    moms_ruta: company.vat_registered === false ? null : vatRules.momsRuta,
    your_reference: your_reference || null,
    our_reference: our_reference || null,
    notes: notes || null,
    reverse_charge_text: company.vat_registered === false ? null : vatRules.reverseChargeText || null,
    credited_invoice_id: null,
    document_type: docType,
    converted_from_id: null,
    paid_at: null,
    paid_amount: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  } as Invoice

  try {
    const { branding } = prepareInvoicePdfRender(company as CompanySettings)
    const pdfBuffer = await renderToBuffer(
      InvoicePDF({
        invoice: previewInvoice,
        customer,
        items: invoiceItems,
        company: company as CompanySettings,
        isPreview: true,
        branding,
      })
    )

    return new Response(new Uint8Array(pdfBuffer), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'inline; filename="forhandsvisning.pdf"',
      },
    })
  } catch (error) {
    console.error('Preview PDF generation error:', error)
    return NextResponse.json(
      { error: 'Kunde inte generera PDF-förhandsgranskning' },
      { status: 500 }
    )
  }
})
