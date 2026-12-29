import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createMockRequest, createQueuedMockSupabase, createMockRouteParams } from '@/tests/helpers'

const { supabase, enqueue, reset } = createQueuedMockSupabase()
const rpc = vi.fn()
vi.mock('@/lib/supabase/server', () => ({
  createClient: () => Promise.resolve(supabase),
  createServiceClient: () => ({ rpc }),
}))
vi.mock('@/lib/init', () => ({ ensureInitialized: vi.fn() }))
vi.mock('@/lib/company/context', () => ({
  requireCompanyId: vi.fn().mockResolvedValue('company-1'),
  getActiveCompanyId: vi.fn().mockResolvedValue('company-1'),
}))
vi.mock('@/lib/auth/require-write', () => ({
  requireWritePermission: vi.fn().mockResolvedValue({ ok: true }),
}))
beforeEach(() => {
  vi.clearAllMocks()
  reset()
  supabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'user-1', email: 'test@test.se' } } })
})

import { POST } from '../route'

const url = '/api/bookkeeping/fix-cash-mismatch'
const ids = ['52f56e18-ff96-4f34-955d-5b41060be90d', '565abe31-66a3-4ba0-9c2c-502245d89ffd']

describe('fix-cash-mismatch', () => {
  it.each([true, false])('uses an atomic repair per payment (single %s)', async (single) => {
    enqueue({ data: ids.map((id) => ({ id: 'old-' + id, source_id: 'invoice-' + id })) })
    enqueue({ data: ids.map((id) => ({ id: 'invoice-' + id, journal_entry_id: 'accrual-' + id })) })
    enqueue({ data: ids.map((id) => ({ id, invoice_id: 'invoice-' + id, journal_entry_id: 'old-' + id })) })
    rpc.mockResolvedValue({ data: { storno_journal_entry_id: 'storno', new_journal_entry_id: 'new' } })
    const response = await POST(createMockRequest(url, { method: 'POST', body: single ? { payment_id: ids[0] } : {} }), createMockRouteParams({}))
    expect(await response.json()).toMatchObject({ fixed: single ? 1 : 2, failed: 0 })
    expect(rpc).toHaveBeenCalledTimes(single ? 1 : 2)
    expect(rpc).toHaveBeenCalledWith('correct_cash_invoice_payment', {
      p_company_id: 'company-1', p_actor_user_id: 'user-1', p_payment_id: ids[0], p_original_id: 'old-' + ids[0],
    })
  })

  it('does not interpret a misspelled payment selection as repair all', async () => {
    const response = await POST(createMockRequest(url, { method: 'POST', body: { payment: ids[0] } }), createMockRouteParams({}))
    expect(response.status).toBe(400)
    expect(rpc).not.toHaveBeenCalled()
  })
})
