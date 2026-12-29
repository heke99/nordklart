import { NextResponse } from 'next/server'
import { withRouteContext } from '@/lib/api/with-route-context'
import { ensureInitialized } from '@/lib/init'
import { validateBody } from '@/lib/api/validate'
import { AttachDocumentSchema } from '@/lib/api/schemas'

ensureInitialized()

/**
 * POST /api/transactions/[id]/attach-document
 *
 * Pin an unmatched document_attachments row to a bank transaction. Lets users
 * (or AI agents via MCP) bind a forwarded/uploaded invoice or receipt before
 * the transaction is categorized. When the transaction is later categorized,
 * the categorize route propagates the link to document_attachments.journal_entry_id.
 *
 * Idempotent — overwrites any existing link.
 */
export const POST = withRouteContext(
  'transaction.attach_document',
  async (
    request,
    { supabase, companyId },
    { params }: { params: Promise<{ id: string }> },
  ) => {
  const { id: transactionId } = await params

  const validation = await validateBody(request, AttachDocumentSchema)
  if (!validation.success) return validation.response
  const { document_id } = validation.data

  const { data: transaction, error: txError } = await supabase
    .from('transactions')
    .select('id, document_id')
    .eq('id', transactionId)
    .eq('company_id', companyId)
    .maybeSingle()

  if (txError || !transaction) {
    return NextResponse.json({ error: 'Transaction not found' }, { status: 404 })
  }

  const previousDocumentId = (transaction.document_id as string | null) ?? null

  const { data: document, error: docError } = await supabase
    .from('document_attachments')
    .select('id')
    .eq('id', document_id)
    .eq('company_id', companyId)
    .maybeSingle()

  if (docError || !document) {
    return NextResponse.json({ error: 'Document not found' }, { status: 404 })
  }

  // Both pointers and the audit event are written by the same transaction.
  const change = supabase.from('transactions')
    .update({ document_id }, { count: 'exact' })
    .eq('id', transactionId)
    .eq('company_id', companyId)
  const { count, error: updateError } = await (previousDocumentId
    ? change.eq('document_id', previousDocumentId)
    : change.is('document_id', null))
  if (count === 0 || updateError?.code === '23505') {
    return NextResponse.json({ error: 'Bilagan eller kopplingen har ändrats. Ladda om sidan.' }, { status: 409 })
  }
  if (updateError) {
    const errMsg = (updateError as { message?: string }).message ?? ''
    if (errMsg.includes('BFL_DOCUMENT_IMMUTABILITY')) {
      return NextResponse.json(
        {
          error:
            'Bilagan är kopplad till en bokförd verifikation och kan inte ersättas. Storno verifikationen först.',
        },
        { status: 409 },
      )
    }
    console.error('[attach-document] Failed to attach:', updateError)
    return NextResponse.json({ error: 'Failed to attach document' }, { status: 500 })
  }

  return NextResponse.json({
    data: { transaction_id: transactionId, document_id, previous_document_id: previousDocumentId },
  })
  },
  { requireWrite: true },
)

/**
 * DELETE /api/transactions/[id]/attach-document
 *
 * Detach a document from a transaction.
 *
 * Blocked once the document has propagated into a journal entry (BFL 5 kap 6 §
 * räkenskapsinformation immutability) — at that point the doc is the
 * verifikation's underlag and can only be undone by reversing the entry.
 */
export const DELETE = withRouteContext(
  'transaction.detach_document',
  async (
    _request,
    { supabase, companyId },
    { params }: { params: Promise<{ id: string }> },
  ) => {
  const { id: transactionId } = await params

  const { data: tx, error: fetchError } = await supabase
    .from('transactions')
    .select('id, document_id')
    .eq('id', transactionId)
    .eq('company_id', companyId)
    .maybeSingle()

  if (fetchError || !tx) {
    return NextResponse.json({ error: 'Transaction not found' }, { status: 404 })
  }

  if (tx.document_id) {
    const { data: doc } = await supabase
      .from('document_attachments')
      .select('journal_entry_id')
      .eq('id', tx.document_id)
      .eq('company_id', companyId)
      .maybeSingle()
    if (doc?.journal_entry_id) {
      return NextResponse.json(
        {
          error:
            'Bilagan är kopplad till en bokförd verifikation och kan inte tas bort. Storno verifikationen först.',
        },
        { status: 409 },
      )
    }
  }

  // Both pointers and the audit event are written by the same transaction.
  const change = supabase.from('transactions')
    .update({ document_id: null }, { count: 'exact' })
    .eq('id', transactionId)
    .eq('company_id', companyId)
  const { count, error: updateError } = await (tx.document_id
    ? change.eq('document_id', tx.document_id)
    : change.is('document_id', null))
  if (count === 0 || updateError?.code === '23505') {
    return NextResponse.json({ error: 'Bilagan eller kopplingen har ändrats. Ladda om sidan.' }, { status: 409 })
  }
  if (updateError) {
    // The enforce_transactions_document_immutability trigger raises a
    // P0001 exception with a stable BFL_DOCUMENT_IMMUTABILITY: prefix when the
    // previously-attached doc has already become räkenskapsinformation.
    // Match on the prefix (not on the generic SQLSTATE) so unrelated future
    // exceptions don't get translated into the Swedish underlag message.
    const errMsg = (updateError as { message?: string }).message ?? ''
    if (errMsg.includes('BFL_DOCUMENT_IMMUTABILITY')) {
      return NextResponse.json(
        {
          error:
            'Bilagan är kopplad till en bokförd verifikation och kan inte tas bort. Storno verifikationen först.',
        },
        { status: 409 },
      )
    }
    console.error('[attach-document] Failed to detach:', updateError)
    return NextResponse.json({ error: 'Failed to detach document' }, { status: 500 })
  }

  return NextResponse.json({ data: { transaction_id: transactionId, document_id: null } })
  },
  { requireWrite: true },
)
