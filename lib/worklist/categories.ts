/**
 * Per-category worklist queries — the single owner of every pending-work
 * predicate. Surfaces (dashboard, sidebar badges, /api/worklist, MCP tools)
 * must call these instead of inlining their own Supabase queries; see
 * lib/worklist/types.ts for each category's pending/done definition.
 *
 * Counts soft-fail to 0 with a logged error: a broken badge must never take
 * down the dashboard layout or the home page.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import { cache } from 'react'
import { createLogger } from '@/lib/logger'
import type { SuggestedMatch } from './types'

const log = createLogger('worklist')

/**
 * Journal-entry source types that require underlag (BFL 5 kap 7§). Source
 * types representing system-generated entries (VAT settlement, year-end,
 * currency revaluation, …) are exempt by omission.
 */
export const NEEDS_DOC_SOURCE_TYPES = [
  'manual',
  'bank_transaction',
  'supplier_invoice_registered',
  'supplier_invoice_paid',
  'supplier_invoice_cash_payment',
  'import',
] as const

function logAndZero(
  category: string,
  companyId: string,
  error: { message?: string } | null,
): number {
  // companyId is a structured field so repeated failures can be correlated
  // to a tenant in monitoring.
  log.error(`worklist count failed: ${category}`, { companyId, reason: error?.message })
  return 0
}

/**
 * Unbooked bank transactions — the canonical "att bokföra" predicate.
 * All booking flows (incl. the bulk-book RPCs) set is_business = true, so
 * is_business IS NULL is sufficient; is_ignored excludes the user's
 * explicitly-suppressed rows. Served by the partial index
 * idx_transactions_company_unbooked. The dashboard and its layout share
 * both badge counts only within one React render for this client and company.
 */
export const countUnbookedTransactions = cache(async (
  supabase: SupabaseClient,
  companyId: string,
): Promise<number> => {
  const { count, error } = await supabase
    .from('transactions')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', companyId)
    .is('is_business', null)
    .eq('is_ignored', false)
  if (error) return logAndZero('book_transaction', companyId, error)
  return count ?? 0
})

/**
 * Unconsumed inbox documents. Mirrors /api/documents/inbox-available:
 * items with a file that have not become a supplier invoice, a journal
 * entry, or a transaction match — and whose document is still unlinked
 * (the stale-column backstop).
 */
export async function countInboxDocuments(
  supabase: SupabaseClient,
  companyId: string,
): Promise<number> {
  // Start from the documents so several inbox items referencing one
  // attachment count once. The empty embed with not.is.null is an EXISTS
  // condition. Exact count is evaluated before the response row limit.
  try {
    const { count, error } = await supabase
      .from('document_attachments')
      .select('id,inbox:invoice_inbox_items!invoice_inbox_items_document_id_fkey()', {
        count: 'exact', head: true,
      })
      .eq('company_id', companyId)
      .eq('is_current_version', true)
      .is('journal_entry_id', null)
      .eq('inbox.company_id', companyId)
      .is('inbox.created_supplier_invoice_id', null)
      .is('inbox.created_journal_entry_id', null)
      .is('inbox.matched_transaction_id', null)
      .not('inbox', 'is', null)
      .limit(1)
    if (error || count == null) {
      return logAndZero('inbox_document', companyId, error ?? { message: 'Missing exact count' })
    }
    return count
  } catch (error) {
    return logAndZero('inbox_document', companyId, error instanceof Error ? error : null)
  }
}

/** The badge and preview count the same hints, before limit and invoice lookup. */
function suggestedTransactions(
  supabase: SupabaseClient,
  companyId: string,
  mode: 'count' | 'list' | 'both',
) {
  const transactions = supabase.from('transactions')
  const query = mode === 'count'
    ? transactions.select('id', { count: 'exact', head: true })
    : transactions.select(
        'id, date, description, amount, currency, potential_invoice_id, potential_supplier_invoice_id',
        mode === 'list' ? {} : { count: 'exact', head: false },
      )
  return query
    .eq('company_id', companyId)
    .is('is_business', null)
    .eq('is_ignored', false)
    .or('potential_invoice_id.not.is.null,potential_supplier_invoice_id.not.is.null')
}

// PostgREST may return an unknown total ("*"), which the SDK parses as NaN.
function validMatchCount(count: number | null, rows = 0): count is number {
  return count != null && Number.isSafeInteger(count) && count >= rows
}

/** Unbooked transactions with an invoice/supplier-invoice match hint. */
export async function countSuggestedMatches(
  supabase: SupabaseClient,
  companyId: string,
): Promise<number> {
  try {
    const { count, error } = await suggestedTransactions(supabase, companyId, 'count')
    if (error || !validMatchCount(count)) {
      return logAndZero('suggested_match', companyId, error ?? { message: 'Missing exact count' })
    }
    return count
  } catch (error) {
    return logAndZero('suggested_match', companyId, error instanceof Error ? error : null)
  }
}

/** Supplier invoices awaiting approval ("attestera"). */
export async function countSupplierInvoicesAwaitingApproval(
  supabase: SupabaseClient,
  companyId: string,
): Promise<number> {
  const { count, error } = await supabase
    .from('supplier_invoices')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', companyId)
    .eq('status', 'registered')
  if (error) return logAndZero('supplier_invoice_approval', companyId, error)
  return count ?? 0
}

/**
 * Posted verifikat without underlag: posted entries of document-requiring
 * source types that have neither a current-version document nor a
 * journal_entry_no_doc_required exemption.
 *
 * Empty embeds with is.null are PostgREST anti-joins. Count the parent
 * rows in one snapshot, independent of page size and attachment multiplicity.
 */
export async function countVerifikatMissingDocument(
  supabase: SupabaseClient,
  companyId: string,
): Promise<number> {
  try {
    const { count, error } = await supabase
      .from('journal_entries')
      .select('id,docs:document_attachments(),exempt:journal_entry_no_doc_required()', {
        head: true,
        count: 'exact',
      })
      .eq('company_id', companyId)
      .eq('status', 'posted')
      .in('source_type', [...NEEDS_DOC_SOURCE_TYPES])
      .eq('docs.company_id', companyId)
      .eq('docs.is_current_version', true)
      .eq('exempt.company_id', companyId)
      .is('docs', null)
      .is('exempt', null)
      .limit(1)

    if (error || count == null) {
      return logAndZero('verifikat_missing_document', companyId, error ?? { message: 'Missing exact count' })
    }
    return count
  } catch (err) {
    return logAndZero(
      'verifikat_missing_document',
      companyId,
      err instanceof Error ? { message: err.message } : null,
    )
  }
}

/** Overdue customer invoices (not credited). */
export async function countOverdueInvoices(
  supabase: SupabaseClient,
  companyId: string,
): Promise<number> {
  const { count, error } = await supabase
    .from('invoices')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', companyId)
    .eq('status', 'overdue')
    .is('credited_invoice_id', null)
  if (error) return logAndZero('overdue_invoice', companyId, error)
  return count ?? 0
}

/**
 * Deadlines needing attention — same predicate as
 * lib/deadlines/status-engine.ts getDeadlinesNeedingAttention(), as a
 * head-count so badges don't fetch rows.
 */
export async function countDeadlinesNeedingAction(
  supabase: SupabaseClient,
  companyId: string,
): Promise<number> {
  const { count, error } = await supabase
    .from('deadlines')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', companyId)
    .eq('is_completed', false)
    .in('status', ['action_needed', 'overdue'])
  if (error) return logAndZero('deadline_action', companyId, error)
  return count ?? 0
}

/** Agent-staged operations awaiting review. */
export const countPendingOperations = cache(async (
  supabase: SupabaseClient,
  companyId: string,
): Promise<number> => {
  const { count, error } = await supabase
    .from('pending_operations')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', companyId)
    .eq('status', 'pending')
  if (error) return logAndZero('pending_operations', companyId, error)
  return count ?? 0
})

interface SuggestedMatchTxRow {
  id: string
  date: string
  description: string | null
  amount: number
  currency: string | null
  potential_invoice_id: string | null
  potential_supplier_invoice_id: string | null
}

/**
 * Suggested transaction↔invoice matches with enough candidate context for a
 * one-click confirm row. Confirm endpoints:
 *   kind 'invoice'           → POST /api/transactions/{id}/match-invoice
 *   kind 'supplier_invoice'  → POST /api/transactions/{id}/match-supplier-invoice
 */
export async function listSuggestedMatches(
  supabase: SupabaseClient,
  companyId: string,
  limit = 20,
): Promise<SuggestedMatch[]> {
  const { rows } = await readMatchHints(supabase, companyId, limit, 'list')
  return resolveMatches(supabase, companyId, rows)
}

export async function listSuggestedMatchesWithCount(
  supabase: SupabaseClient,
  companyId: string,
  limit: number,
) {
  const { rows, count } = await readMatchHints(supabase, companyId, limit, 'both')
  // Missing Content-Range or a failed read must not shrink the badge to
  // the preview size. Run the fallback alongside any usable invoice lookups.
  const [matches, exactCount] = await Promise.all([
    resolveMatches(supabase, companyId, rows),
    validMatchCount(count, rows.length) ? count : countSuggestedMatches(supabase, companyId),
  ])
  return { matches, count: exactCount }
}

async function readMatchHints(
  supabase: SupabaseClient,
  companyId: string,
  limit: number,
  mode: 'list' | 'both',
): Promise<{ rows: SuggestedMatchTxRow[]; count: number | null }> {
  try {
    const { data, count, error } = await suggestedTransactions(supabase, companyId, mode)
      .order('date', { ascending: false })
      .limit(limit)
    if (!error) return { rows: (data ?? []) as SuggestedMatchTxRow[], count }
    log.error('worklist listSuggestedMatches failed', { reason: error.message })
  } catch (error) {
    log.error('worklist listSuggestedMatches failed', { reason: error instanceof Error ? error.message : undefined })
  }
  return { rows: [], count: null }
}

async function resolveMatches(
  supabase: SupabaseClient,
  companyId: string,
  txs: SuggestedMatchTxRow[],
): Promise<SuggestedMatch[]> {
  const invoiceIds = txs.map((t) => t.potential_invoice_id).filter((x): x is string => !!x)
  const supplierInvoiceIds = txs
    .map((t) => t.potential_supplier_invoice_id)
    .filter((x): x is string => !!x)

  const [invoiceRes, supplierRes] = await Promise.all([
    invoiceIds.length > 0
      ? supabase
          .from('invoices')
          .select('id, invoice_number, total, customer:customers(name)')
          .eq('company_id', companyId)
          .in('id', invoiceIds)
      : Promise.resolve({ data: [], error: null }),
    supplierInvoiceIds.length > 0
      ? supabase
          .from('supplier_invoices')
          .select('id, supplier_invoice_number, total, supplier:suppliers(name)')
          .eq('company_id', companyId)
          .in('id', supplierInvoiceIds)
      : Promise.resolve({ data: [], error: null }),
  ])

  type CandidateRow = {
    id: string
    invoice_number?: string | null
    supplier_invoice_number?: string | null
    total: number | null
    customer?: { name: string | null } | null
    supplier?: { name: string | null } | null
  }
  const invoiceById = new Map<string, CandidateRow>(
    ((invoiceRes.data ?? []) as unknown as CandidateRow[]).map((r) => [r.id, r]),
  )
  const supplierById = new Map<string, CandidateRow>(
    ((supplierRes.data ?? []) as unknown as CandidateRow[]).map((r) => [r.id, r]),
  )

  const matches: SuggestedMatch[] = []
  for (const tx of txs) {
    const base = {
      transaction_id: tx.id,
      transaction_date: tx.date,
      transaction_description: tx.description ?? '',
      transaction_amount: tx.amount,
      transaction_currency: tx.currency ?? 'SEK',
    }
    // Mirror the transactions page: an invoice hint wins over a supplier hint
    // when both are present (income matches are rarer and higher-signal).
    const invoice = tx.potential_invoice_id
      ? invoiceById.get(tx.potential_invoice_id)
      : undefined
    if (invoice) {
      matches.push({
        ...base,
        kind: 'invoice',
        candidate_id: invoice.id,
        candidate_number: invoice.invoice_number ?? null,
        counterparty_name: invoice.customer?.name ?? null,
        candidate_total: invoice.total ?? null,
      })
      continue
    }
    const supplierInvoice = tx.potential_supplier_invoice_id
      ? supplierById.get(tx.potential_supplier_invoice_id)
      : undefined
    if (supplierInvoice) {
      matches.push({
        ...base,
        kind: 'supplier_invoice',
        candidate_id: supplierInvoice.id,
        candidate_number: supplierInvoice.supplier_invoice_number ?? null,
        counterparty_name: supplierInvoice.supplier?.name ?? null,
        candidate_total: supplierInvoice.total ?? null,
      })
    }
    // Hint pointing at a deleted/foreign candidate → drop the row rather
    // than render an unconfirmable suggestion.
  }
  return matches
}
