import { NextResponse } from 'next/server'
import { withRouteContext } from '@/lib/api/with-route-context'
import { fetchAllRows } from '@/lib/supabase/fetch-all'
import { batchInvoiceCandidates, scoreInvoiceMatches } from '@/lib/invoices/invoice-matching'
import type { Transaction } from '@/types'

/**
 * POST /api/transactions/batch-match-invoices
 * Run invoice matching for all uncategorized income transactions without potential_invoice_id
 */
export const POST = withRouteContext(
  'transaction.batch_match_invoices',
  async (_request, { supabase, companyId, log }) => {

    let matched = 0
    try {
      // Finish paging before updating any candidates. Earlier suggestions
      // reserve their invoices, including suggestions from another session.
      const transactions = await fetchAllRows<Transaction>(({ from, to }) => supabase
        .from('transactions').select('*').eq('company_id', companyId)
        .is('is_business', null).eq('is_ignored', false).gt('amount', 0)
        .is('invoice_id', null).is('supplier_invoice_id', null).is('journal_entry_id', null)
        .is('potential_supplier_invoice_id', null)
        .order('date', { ascending: false }).order('id').range(from, to))
      const reserved = new Set(transactions.map(tx => tx.potential_invoice_id).filter(Boolean))
      const pending = transactions.filter(tx => !tx.potential_invoice_id)
      if (!pending.length) return NextResponse.json({ processed: 0, matched })
      const candidates = (await batchInvoiceCandidates(supabase, companyId)).filter(row => !reserved.has(row.id))
      // Give exact OCR matches priority over newer amount-only suggestions.
      const ranked = pending.map(tx => ({ tx, proposals: scoreInvoiceMatches(tx, candidates) }))
        .sort((a, b) => (b.proposals[0]?.confidence ?? 0) - (a.proposals[0]?.confidence ?? 0))
      for (const { tx, proposals } of ranked) {
        const match = proposals.find(item => !reserved.has(item.invoice.id))
        if (!match) continue
        const { data, error } = await supabase.from('transactions')
          .update({ potential_invoice_id: match.invoice.id })
          .eq('company_id', companyId).eq('id', tx.id)
          .eq('is_ignored', false).is('is_business', null).is('journal_entry_id', null)
          .is('invoice_id', null).is('supplier_invoice_id', null)
          .is('potential_invoice_id', null).is('potential_supplier_invoice_id', null)
          .eq('amount', tx.amount).eq('currency', tx.currency)
          .select('potential_invoice_id').maybeSingle()
        if (error?.code === '23505') {
          reserved.add(match.invoice.id)
          continue
        }
        if (error) throw error
        if (data?.potential_invoice_id !== match.invoice.id) continue
        reserved.add(match.invoice.id)
        matched++
      }
      return NextResponse.json({ processed: pending.length, matched })
    } catch (error) {
      log.error('Could not complete invoice matching', error as Error, { matched })
      return NextResponse.json({ error: 'Failed to fetch transactions', matched }, { status: 500 })
    }
  },
  { requireWrite: true },
)
