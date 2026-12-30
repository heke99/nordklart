import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  createMockRequest,
  parseJsonResponse,
  createMockRouteParams,
  createQueuedMockSupabase,
} from '@/tests/helpers'

const { supabase: mockSupabase, enqueue, reset } = createQueuedMockSupabase()
vi.mock('@/lib/supabase/server', () => ({
  createClient: () => Promise.resolve(mockSupabase),
}))

vi.mock('@/lib/company/context', () => ({
  requireCompanyId: vi.fn().mockResolvedValue('company-1'),
  getActiveCompanyId: vi.fn().mockResolvedValue('company-1'),
}))

const mockRequireWrite = vi.fn().mockResolvedValue({ ok: true })
vi.mock('@/lib/auth/require-write', () => ({
  requireWritePermission: (...args: unknown[]) => mockRequireWrite(...args),
}))

import { PUT, DELETE } from '../route'

const mockUser = { id: 'user-1', email: 'test@test.se' }

describe('F62 account references', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    reset()
    mockRequireWrite.mockResolvedValue({ ok: true })
    mockSupabase.auth.getUser.mockResolvedValue({ data: { user: mockUser } })
  })

  const params = () => createMockRouteParams({ number: '3999' })
  const request = () => createMockRequest('/api/bookkeeping/accounts/3999', { method: 'DELETE' })

  it.each([
    [2, 'Kontot används i utkast.'],
    [1, 'Kontot används i både utkast och bokförda verifikationer.'],
    [0, 'Kontot används i bokförda verifikationer.'],
  ] as const)('reports usage when %i of two rows are drafts', async (count, reason) => {
    enqueue({ data: { id: 'account', is_system_account: false } })
    enqueue({ count: 2 })
    enqueue({ count })
    const response = await DELETE(request(), params())
    const { status, body } = await parseJsonResponse<{ error: string }>(response)
    expect(status).toBe(400)
    expect(body.error).toContain(reason)
  })

  it('returns 404 if the account was removed while deleting', async () => {
    enqueue({ data: { id: 'account', is_system_account: false } })
    enqueue({ count: 0 })
    enqueue({ count: 0 })
    expect((await DELETE(request(), params())).status).toBe(404)
  })

  it('returns 404 for an update to a deleted account', async () => {
    enqueue({ error: { code: 'PGRST116', message: 'No row' } })
    const update = createMockRequest('/api/bookkeeping/accounts/3999', { method: 'PUT', body: { is_active: false } })
    expect((await PUT(update, params())).status).toBe(404)
  })
})
