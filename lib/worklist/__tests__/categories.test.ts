import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createQueuedMockSupabase } from '@/tests/helpers'
import {
  countDeadlinesNeedingAction,
  countInboxDocuments,
  countOverdueInvoices,
  countPendingOperations,
  countSuggestedMatches,
  countSupplierInvoicesAwaitingApproval,
  countUnbookedTransactions,
  countVerifikatMissingDocument,
  listSuggestedMatches,
} from '../categories'

const { supabase: mockSupabase, enqueue, reset } = createQueuedMockSupabase()
const supabase = mockSupabase as unknown as SupabaseClient
const COMPANY = 'company-1'

beforeEach(() => {
  vi.clearAllMocks()
  reset()
})

it('F70 shares both dashboard badge counts per server render, client and company', () => {
  const probe = fileURLToPath(new URL('./server-render.mjs', import.meta.url))
  execFileSync(process.execPath, ['--conditions=react-server', '--import', 'tsx', probe], { timeout: 20_000 })
}, 25_000)

it('keeps badge counts fresh outside a server render', async () => {
  enqueue({ count: 4 })
  enqueue({ count: 5 })
  enqueue({ count: 6 })
  enqueue({ count: 7 })
  for (const count of [countUnbookedTransactions, countPendingOperations]) {
    const first = await count(supabase, COMPANY)
    expect(await count(supabase, COMPANY)).toBe(first + 1)
  }
  expect(mockSupabase.from).toHaveBeenCalledTimes(4)
})

describe('countUnbookedTransactions', () => {
  it('returns the head count from transactions', async () => {
    enqueue({ count: 4 })
    await expect(countUnbookedTransactions(supabase, COMPANY)).resolves.toBe(4)
    expect(mockSupabase.from).toHaveBeenCalledWith('transactions')
  })

  it('soft-fails to 0 on query error', async () => {
    enqueue({ error: { message: 'boom' } })
    await expect(countUnbookedTransactions(supabase, COMPANY)).resolves.toBe(0)
  })
})

describe('countInboxDocuments', () => {
  it('counts unique current attachments through a scoped inbox existence check in one request', async () => {
    const query = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      not: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue({ count: 1001, error: null }),
    }
    const client = { from: vi.fn().mockReturnValue(query) }
    await expect(countInboxDocuments(client as unknown as SupabaseClient, COMPANY)).resolves.toBe(1001)
    expect(client.from).toHaveBeenCalledExactlyOnceWith('document_attachments')
    expect(query.select).toHaveBeenCalledWith(
      'id,inbox:invoice_inbox_items!invoice_inbox_items_document_id_fkey()',
      { head: true, count: 'exact' },
    )
    expect(query.eq.mock.calls).toEqual([
      ['company_id', COMPANY], ['is_current_version', true], ['inbox.company_id', COMPANY],
    ])
    expect(query.is.mock.calls).toEqual([
      ['journal_entry_id', null], ['inbox.created_supplier_invoice_id', null],
      ['inbox.created_journal_entry_id', null], ['inbox.matched_transaction_id', null],
    ])
    expect(query.not).toHaveBeenCalledWith('inbox', 'is', null)
    expect(query.limit).toHaveBeenCalledWith(1)
  })

  it.each([
    { count: 0 },
    { count: null },
    { count: 12, error: { message: 'boom' } },
  ])('returns zero for no documents or an unavailable count %j', async result => {
    enqueue(result)
    await expect(countInboxDocuments(supabase, COMPANY)).resolves.toBe(0)
    expect(mockSupabase.from).toHaveBeenCalledTimes(1)
  })
})

describe('countVerifikatMissingDocument', () => {
  it('counts parent rows with no current document and no exemption in the same company', async () => {
    const query = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      in: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue({ count: 100118, error: null }),
    }
    const client = { from: vi.fn().mockReturnValue(query) }
    await expect(countVerifikatMissingDocument(client as unknown as SupabaseClient, COMPANY)).resolves.toBe(100118)
    expect(client.from).toHaveBeenCalledExactlyOnceWith('journal_entries')
    expect(query.select).toHaveBeenCalledWith(
      'id,docs:document_attachments(),exempt:journal_entry_no_doc_required()',
      { head: true, count: 'exact' },
    )
    expect(query.eq.mock.calls).toEqual([
      ['company_id', COMPANY], ['status', 'posted'],
      ['docs.company_id', COMPANY], ['docs.is_current_version', true], ['exempt.company_id', COMPANY],
    ])
    expect(query.in).toHaveBeenCalledWith('source_type', [
      'manual', 'bank_transaction', 'supplier_invoice_registered', 'supplier_invoice_paid',
      'supplier_invoice_cash_payment', 'import',
    ])
    expect(query.is.mock.calls).toEqual([['docs', null], ['exempt', null]])
  })

  it.each([
    { count: 0 },
    { count: null },
    { count: 17, error: { message: 'incomplete count' } },
  ])('returns zero for no missing entries or an unavailable count %j', async result => {
    enqueue(result)
    await expect(countVerifikatMissingDocument(supabase, COMPANY)).resolves.toBe(0)
  })
})

describe('simple head counts', () => {
  it.each([
    ['countSuggestedMatches', countSuggestedMatches, 'transactions'],
    ['countSupplierInvoicesAwaitingApproval', countSupplierInvoicesAwaitingApproval, 'supplier_invoices'],
    ['countOverdueInvoices', countOverdueInvoices, 'invoices'],
    ['countDeadlinesNeedingAction', countDeadlinesNeedingAction, 'deadlines'],
    ['countPendingOperations', countPendingOperations, 'pending_operations'],
  ] as const)('%s returns the count and targets the right table', async (_name, fn, table) => {
    enqueue({ count: 3 })
    await expect(fn(supabase, COMPANY)).resolves.toBe(3)
    expect(mockSupabase.from).toHaveBeenCalledWith(table)
  })
})

describe('listSuggestedMatches', () => {
  it('maps invoice and supplier-invoice hints to confirmable rows', async () => {
    enqueue({
      data: [
        {
          id: 'tx-1',
          date: '2026-06-01',
          description: 'ICA BANKEN',
          amount: 423,
          currency: 'SEK',
          potential_invoice_id: 'inv-1',
          potential_supplier_invoice_id: null,
        },
        {
          id: 'tx-2',
          date: '2026-05-30',
          description: 'TELIA',
          amount: -549,
          currency: 'SEK',
          potential_invoice_id: null,
          potential_supplier_invoice_id: 'sinv-1',
        },
      ],
    })
    enqueue({
      data: [
        { id: 'inv-1', invoice_number: 'F-2026-12', total: 423, customer: { name: 'Kund AB' } },
      ],
    })
    enqueue({
      data: [
        {
          id: 'sinv-1',
          supplier_invoice_number: 'TEL-99',
          total: 549,
          supplier: { name: 'Telia AB' },
        },
      ],
    })

    const matches = await listSuggestedMatches(supabase, COMPANY)
    expect(matches).toEqual([
      {
        transaction_id: 'tx-1',
        transaction_date: '2026-06-01',
        transaction_description: 'ICA BANKEN',
        transaction_amount: 423,
        transaction_currency: 'SEK',
        kind: 'invoice',
        candidate_id: 'inv-1',
        candidate_number: 'F-2026-12',
        counterparty_name: 'Kund AB',
        candidate_total: 423,
      },
      {
        transaction_id: 'tx-2',
        transaction_date: '2026-05-30',
        transaction_description: 'TELIA',
        transaction_amount: -549,
        transaction_currency: 'SEK',
        kind: 'supplier_invoice',
        candidate_id: 'sinv-1',
        candidate_number: 'TEL-99',
        counterparty_name: 'Telia AB',
        candidate_total: 549,
      },
    ])
  })

  it('drops rows whose hinted candidate no longer exists', async () => {
    enqueue({
      data: [
        {
          id: 'tx-1',
          date: '2026-06-01',
          description: 'X',
          amount: 100,
          currency: 'SEK',
          potential_invoice_id: 'inv-gone',
          potential_supplier_invoice_id: null,
        },
      ],
    })
    enqueue({ data: [] }) // invoice lookup finds nothing (deleted candidate)
    await expect(listSuggestedMatches(supabase, COMPANY)).resolves.toEqual([])
  })

  it('returns [] on transaction query error', async () => {
    enqueue({ error: { message: 'boom' } })
    await expect(listSuggestedMatches(supabase, COMPANY)).resolves.toEqual([])
  })
})
