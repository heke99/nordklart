import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createMockRequest, createQueuedMockSupabase } from '@/tests/helpers'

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

import { createMockRouteParams } from '@/tests/helpers'
import { DELETE } from '../route'
import { POST } from '../cancel/route'

const url = '/api/supplier-invoices/inv-1'
const registration = '52f56e18-ff96-4f34-955d-5b41060be90d'
const params = () => createMockRouteParams({ id: 'inv-1' })

describe('registered supplier invoice', () => {
  it('rejects deletion before touching any items', async () => {
    enqueue({ data: { status: 'registered', registration_journal_entry_id: registration } })
    expect((await DELETE(createMockRequest(url, { method: 'DELETE' }), params())).status).toBe(409)
    expect(supabase.from).not.toHaveBeenCalledWith('supplier_invoice_items')
  })

  it('reports a registration that raced with deletion', async () => {
    enqueue({ data: { status: 'registered', registration_journal_entry_id: null } })
    enqueue({ data: null })
    expect((await DELETE(createMockRequest(url, { method: 'DELETE' }), params())).status).toBe(409)
    expect(supabase.from).not.toHaveBeenCalledWith('supplier_invoice_items')
  })

  it('refuses an unavailable company registration before invoking the RPC', async () => {
    enqueue({ data: null })
    const response = await POST(createMockRequest(url + '/cancel', {
      method: 'POST', body: { registration_journal_entry_id: registration },
    }), params())
    expect(response.status).toBe(409)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('returns a structured conflict if cancellation is refused', async () => {
    enqueue({ data: { id: 'inv-1' } })
    rpc.mockResolvedValueOnce({ error: { code: 'P0001' } })
    const response = await POST(createMockRequest(url + '/cancel', {
      method: 'POST', body: { registration_journal_entry_id: registration },
    }), params())
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ error: { code: 'CONFLICT' } })
  })

  it('cancels the exact registration shown to the user', async () => {
    enqueue({ data: { id: 'inv-1' } })
    rpc.mockResolvedValueOnce({ data: 'reversal' })
    const response = await POST(createMockRequest(url + '/cancel', {
      method: 'POST', body: { registration_journal_entry_id: registration },
    }), params())
    expect(response.status).toBe(200)
    expect(rpc).toHaveBeenCalledWith('cancel_registered_supplier_invoice', {
      p_company_id: 'company-1', p_invoice_id: 'inv-1', p_actor_user_id: 'user-1', p_registration_id: registration,
    })
  })
})
