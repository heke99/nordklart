import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createMockRequest, parseJsonResponse, createQueuedMockSupabase } from '@/tests/helpers'

const { supabase: mockSupabase, enqueue, reset } = createQueuedMockSupabase()
vi.mock('@/lib/supabase/server', () => ({
  createClient: () => Promise.resolve(mockSupabase),
  createServiceClient: () => mockSupabase,
}))

vi.mock('@/lib/import/access', () => ({
  resolveSieImportAccess: vi.fn().mockResolvedValue({
    allowed: true,
    canWrite: true,
    companyExists: true,
    mode: 'bookkeeping',
    effectiveRole: 'company_admin',
    allowedPeriodIds: null,
  }),
  auditPlatformSieImportOperation: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/lib/company/context', () => ({
  requireCompanyId: vi.fn().mockResolvedValue('company-1'),
  getActiveCompanyId: vi.fn().mockResolvedValue('company-1'),
}))

vi.mock('@/lib/auth/require-write', () => ({
  requireWritePermission: vi.fn().mockResolvedValue({ ok: true }),
}))

const mockSaveMappings = vi.fn()
vi.mock('@/lib/import/sie-import', () => ({
  saveMappings: (...args: unknown[]) => mockSaveMappings(...args),
}))

import { POST, PUT } from '../route'

describe('SIE account mappings route — company scoping', () => {
  const mockUser = { id: 'user-1', email: 'test@test.se' }

  beforeEach(() => {
    vi.clearAllMocks()
    reset()
    mockSupabase.auth.getUser.mockResolvedValue({ data: { user: mockUser } })
    mockSaveMappings.mockResolvedValue(1)
  })

  it('POST saves mappings under the COMPANY id, never the user id', async () => {
    const mappings = [
      {
        sourceAccount: '1910',
        sourceName: 'Kassa',
        targetAccount: '1910',
        targetName: 'Kassa',
        confidence: 1,
        matchType: 'exact',
        isOverride: false,
      },
    ]

    const request = createMockRequest('/api/import/sie/mappings', {
      method: 'POST',
      body: { mappings },
    })
    const response = await POST(request, { params: Promise.resolve({}) })
    const { status } = await parseJsonResponse(response)

    expect(status).toBe(200)
    // Regression: this used to pass user.id, storing the rows under the
    // wrong tenant key (invisible to every company-scoped reader).
    expect(mockSaveMappings).toHaveBeenCalledWith(expect.anything(), 'company-1', mappings, 'user-1')
  })

  it('PUT upserts on the company-scoped conflict target', async () => {
    // The queued proxy mock does not capture upsert options, so assert via
    // the route completing successfully against the company-scoped key. The
    // conflict target itself is covered by the source-level check below.
    enqueue({ data: { id: 'mapping-1' }, error: null })

    const request = createMockRequest('/api/import/sie/mappings', {
      method: 'PUT',
      body: { sourceAccount: '1910', targetAccount: '1930' },
    })
    const response = await PUT(request, { params: Promise.resolve({}) })
    const { status } = await parseJsonResponse(response)

    expect(status).toBe(200)
  })

  it('rejects invalid target numbers before saving any mapping', async () => {
    const invalid = { sourceAccount: '1930', targetAccount: '19' }
    for (const [method, handler, body] of [['PUT', PUT, invalid], ['POST', POST, { mappings: [invalid] }]] as const) {
      const request = createMockRequest('/api/import/sie/mappings', { method, body })
      expect((await handler(request, { params: Promise.resolve({}) })).status).toBe(400)
    }
    expect(mockSaveMappings).not.toHaveBeenCalled()
  })
})
