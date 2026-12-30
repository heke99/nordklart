import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createMockRequest, createMockRouteParams, createQueuedMockSupabase } from '@/tests/helpers'

const { supabase, enqueue, reset } = createQueuedMockSupabase()
vi.mock('@/lib/supabase/server', () => ({ createClient: () => Promise.resolve(supabase) }))
vi.mock('@/lib/company/context', () => ({ getActiveCompanyId: vi.fn().mockResolvedValue('company-1') }))
vi.mock('@/lib/auth/require-write', () => ({ requireWritePermission: vi.fn().mockResolvedValue({ ok: true }) }))
vi.mock('@/lib/init', () => ({ ensureInitialized: vi.fn() }))

import { PUT } from '../accounts/[number]/route'
import { PATCH } from '../journal-entries/[id]/notes/route'

describe('deleted records', () => {
  beforeEach(() => {
    reset()
    supabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'user-1' } } })
  })

  it('reports a deleted account as missing', async () => {
    enqueue({ data: null, error: { code: 'PGRST116' } })
    const response = await PUT(createMockRequest('/api/bookkeeping/accounts/5999', {
      method: 'PUT', body: { account_name: 'Other' },
    }), createMockRouteParams({ number: '5999' }))
    expect(response.status).toBe(404)
  })

  it('cannot report saved notes when no journal entry changed', async () => {
    enqueue({ data: null, count: 0 })
    const response = await PATCH(createMockRequest('/api/bookkeeping/journal-entries/gone/notes', {
      method: 'PATCH', body: { notes: 'Updated' },
    }), createMockRouteParams({ id: 'gone' }))
    expect(response.status).toBe(404)
  })
})
