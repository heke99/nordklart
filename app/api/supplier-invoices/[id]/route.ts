import { errorResponseFromCode } from '@/lib/errors/get-structured-error'
import { checkSupplierReference } from '@/lib/supplier-invoices/edit-check'
import { NextResponse } from 'next/server'
import { validateBody } from '@/lib/api/validate'
import { UpdateSupplierInvoiceSchema } from '@/lib/api/schemas'
import { withRouteContext } from '@/lib/api/with-route-context'

export const GET = withRouteContext<{ params: Promise<{ id: string }> }>(
  'supplier_invoice.get',
  async (_request, { supabase, companyId }, { params }) => {
  const { id } = await params

  const { data: invoice, error } = await supabase
    .from('supplier_invoices')
    .select(
      '*, supplier:suppliers(*), items:supplier_invoice_items(*), payments:supplier_invoice_payments(*)'
    )
    .eq('id', id)
    .eq('company_id', companyId)
    .single()

  if (error || !invoice) {
    return NextResponse.json({ error: 'Supplier invoice not found' }, { status: 404 })
  }

  // The self-reference embed can resolve to the inverse (list) relation.
  // Read the original explicitly by id, in the same company.
  if (invoice.is_credit_note && invoice.credited_invoice_id) {
    const { data: original, error: originalError } = await supabase.from('supplier_invoices')
      .select('id, supplier_invoice_number, arrival_number')
      .eq('company_id', companyId).eq('id', invoice.credited_invoice_id).maybeSingle()
    if (originalError) return NextResponse.json({ error: 'Kunde inte läsa originalfaktura' }, { status: 500 })
    return NextResponse.json({ data: { ...invoice, credited_original: original } })
  }
  if (invoice.status === 'credited' && !invoice.is_credit_note) {
    // Re-crediting can leave earlier, reversed notes on the same original.
    const { data: notes, error: notesError } = await supabase.from('supplier_invoices')
      .select('id, supplier_invoice_number, arrival_number')
      .eq('company_id', companyId).eq('credited_invoice_id', id)
      .eq('is_credit_note', true).neq('status', 'reversed').order('arrival_number')
    if (notesError) return NextResponse.json({ error: 'Kunde inte läsa kreditfaktura' }, { status: 500 })
    return NextResponse.json({ data: { ...invoice, credit_notes: notes ?? [] } })
  }
  return NextResponse.json({ data: invoice })
  },
)

export const PUT = withRouteContext<{ params: Promise<{ id: string }> }>(
  'supplier_invoice.update',
  async (request, { supabase, companyId, log, requestId }, { params }) => {
  const { id } = await params

  // Only allow editing registered invoices
  const { data: existing } = await supabase
    .from('supplier_invoices')
    .select('id,status,supplier_id,invoice_date,payment_reference,registration_journal_entry_id,payment_journal_entry_id')
    .eq('id', id)
    .eq('company_id', companyId)
    .single()

  if (!existing) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  if (existing.status !== 'registered') {
    return NextResponse.json(
      { error: 'Kan bara redigera registrerade fakturor' },
      { status: 400 }
    )
  }

  const validation = await validateBody(request, UpdateSupplierInvoiceSchema)
  if (!validation.success) return validation.response
  const body = validation.data
  const conflict = await checkSupplierReference(supabase, companyId, existing.supplier_id, body, existing)
  if (conflict) return errorResponseFromCode(conflict.code, log, {
    requestId, details: 'details' in conflict ? conflict.details : undefined,
  })

  const { data, error } = await supabase
    .from('supplier_invoices')
    .update(body)
    .eq('status', 'registered')
    .eq('id', id)
    .eq('company_id', companyId)
    .select()
    .single()

  if (error?.code === '23505') return errorResponseFromCode(
    error.message.includes('payment reference') ? 'SI_CREATE_DUPLICATE_PAYMENT_REFERENCE' : 'SI_CREATE_DUPLICATE_INVOICE_NUMBER',
    log, { requestId },
  )
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json({ data })
  },
  { requireWrite: true },
)

export const DELETE = withRouteContext<{ params: Promise<{ id: string }> }>(
  'supplier_invoice.delete',
  async (_request, { supabase, companyId }, { params }) => {
  const { id } = await params

  // Only allow deleting registered invoices without journal entries
  const { data: existing } = await supabase
    .from('supplier_invoices')
    .select('status, registration_journal_entry_id, is_credit_note')
    .eq('id', id)
    .eq('company_id', companyId)
    .single()

  if (!existing) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  // Block direct deletion of credit notes — deleting just the row would orphan the
  // posted reversal JE and silently break momsdeklaration. The user must instead
  // run "Ångra kreditering" on the original, which storno-reverses the JE and
  // restores the original's status atomically.
  if (existing.is_credit_note) {
    return NextResponse.json(
      {
        error:
          'Kreditfakturor kan inte tas bort direkt. Gå till originalfakturan och välj "Ångra kreditering" för att frigöra numret och återställa bokföringen.',
      },
      { status: 400 }
    )
  }

  if (existing.status !== 'registered') {
    return NextResponse.json(
      { error: 'Kan bara ta bort registrerade fakturor' },
      { status: 400 }
    )
  }

  if (existing.registration_journal_entry_id) {
    return NextResponse.json({ error: 'Bokförda fakturor måste makuleras.' }, { status: 409 })
  }

  // The invoice FK cascades to its items in the same statement. Never delete
  // items separately before the status, registration and company checks.
  const { data: removed, error } = await supabase
    .from('supplier_invoices')
    .delete()
    .eq('id', id)
    .eq('company_id', companyId)
    .eq('status', 'registered')
    .eq('is_credit_note', false)
    .is('registration_journal_entry_id', null)
    .is('payment_journal_entry_id', null)
    .select('id')
    .maybeSingle()

  if (error?.code === '23514' || (!error && !removed)) {
    return NextResponse.json({ error: 'Fakturan har ändrats eller är redan bokförd.' }, { status: 409 })
  }
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json({ success: true })
  },
  { requireWrite: true },
)

