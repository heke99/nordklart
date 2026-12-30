import { describe, it, expect, vi, beforeEach } from 'vitest'
import { parseJsonResponse, createQueuedMockSupabase, makeTransaction, createMockRequest, emptyRouteParams } from '@/tests/helpers'

const { supabase: mockSupabase, enqueue, reset } = createQueuedMockSupabase()
vi.mock('@/lib/supabase/server', () => ({
  createClient: () => Promise.resolve(mockSupabase),
}))

const load = vi.fn()
const score = vi.fn()
vi.mock('@/lib/invoices/invoice-matching', () => ({
  batchInvoiceCandidates: (...args: unknown[]) => load(...args),
  scoreInvoiceMatches: (...args: unknown[]) => score(...args),
}))

vi.mock('@/lib/company/context', () => ({
  requireCompanyId: vi.fn().mockResolvedValue('company-1'),
  getActiveCompanyId: vi.fn().mockResolvedValue('company-1'),
}))

vi.mock('@/lib/auth/require-write', () => ({
  requireWritePermission: vi.fn().mockResolvedValue({ ok: true }),
}))

import { POST } from '../route'

describe('POST /api/transactions/batch-match-invoices', () => {
  const mockUser = { id: 'user-1', email: 'test@test.se' }

  beforeEach(() => {
    vi.clearAllMocks()
    reset()
    load.mockResolvedValue([{ id: 'inv-1' }])
    score.mockReturnValue([])
    mockSupabase.auth.getUser.mockResolvedValue({ data: { user: mockUser } })
  })

  it('returns 401 when not authenticated', async () => {
    mockSupabase.auth.getUser.mockResolvedValue({ data: { user: null } })

    const response = await POST(createMockRequest('http://localhost/api/transactions/batch-match-invoices', { method: 'POST' }), emptyRouteParams())
    const { status, body } = await parseJsonResponse(response)

    expect(status).toBe(401)
    expect(body).toEqual({ error: 'Unauthorized' })
  })

  it('calls the invoice matcher with companyId (not user.id) and records the match', async () => {
    const tx = makeTransaction({ id: 'tx-1', amount: 12500 })
    enqueue({ data: [tx], error: null }) // fetch uncategorized income transactions
    enqueue({ data: { potential_invoice_id: 'inv-1' }, error: null }) // update transaction with potential_invoice_id

    score.mockReturnValue([{ invoice: { id: 'inv-1' }, confidence: 0.9 }])

    const response = await POST(createMockRequest('http://localhost/api/transactions/batch-match-invoices', { method: 'POST' }), emptyRouteParams())
    const { status, body } = await parseJsonResponse<{ processed: number; matched: number }>(response)

    expect(status).toBe(200)
    expect(body).toEqual({ processed: 1, matched: 1 })

    // Regression guard: the matcher's 2nd arg is companyId. The bug passed user.id
    // here, which never equals any invoices.company_id, so it silently matched zero.
    expect(load).toHaveBeenCalledWith(expect.anything(), 'company-1')
    expect(score).toHaveBeenCalledWith(expect.objectContaining({ id: 'tx-1' }), [{ id: 'inv-1' }])
  })

  it('finds an older exact hit beyond 1000 rows and skips an already reserved invoice', async () => {
    const page = Array.from({ length: 1000 }, (_, i) => makeTransaction({ id: String(i), amount: 10 }))
    enqueue({ data: page, error: null })
    enqueue({ data: [makeTransaction({ id: 'old', amount: 625 }), makeTransaction({ potential_invoice_id: 'used' })], error: null })
    enqueue({ data: { potential_invoice_id: 'inv-1' }, error: null })
    load.mockResolvedValue([{ id: 'inv-1' }, { id: 'used' }])
    score.mockImplementation(tx => tx.amount === 625 ? [{ invoice: { id: 'inv-1' }, confidence: 0.99 }] : [])
    const response = await POST(createMockRequest('http://localhost/api/transactions/batch-match-invoices', { method: 'POST' }), emptyRouteParams())
    expect(await response.json()).toEqual({ processed: 1001, matched: 1 })
    expect(score).toHaveBeenCalledWith(expect.objectContaining({ id: 'old' }), [{ id: 'inv-1' }])
  })

  it('returns matched: 0 when no invoice meets the confidence threshold', async () => {
    const tx = makeTransaction({ id: 'tx-1', amount: 12500 })
    enqueue({ data: [tx], error: null })



    const response = await POST(createMockRequest('http://localhost/api/transactions/batch-match-invoices', { method: 'POST' }), emptyRouteParams())
    const { status, body } = await parseJsonResponse<{ processed: number; matched: number }>(response)

    expect(status).toBe(200)
    expect(body).toEqual({ processed: 1, matched: 0 })
  })

  it('returns 500 when the transaction fetch fails', async () => {
    enqueue({ data: null, error: { message: 'boom' } })

    const response = await POST(createMockRequest('http://localhost/api/transactions/batch-match-invoices', { method: 'POST' }), emptyRouteParams())
    const { status, body } = await parseJsonResponse<{ error: string }>(response)

    expect(status).toBe(500)
    expect(body.error).toBe('Failed to fetch transactions')
  })
})
