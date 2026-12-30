import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  createMockRequest,
  createMockRouteParams,
  parseJsonResponse,
  createQueuedMockSupabase,
} from '@/tests/helpers'

const { supabase: mockSupabase, enqueue, reset } = createQueuedMockSupabase()
vi.mock('@/lib/supabase/server', () => ({
  createClient: () => Promise.resolve(mockSupabase),
}))

const getActiveCompanyIdMock = vi.fn()
vi.mock('@/lib/company/context', () => ({
  getActiveCompanyId: (...args: unknown[]) => getActiveCompanyIdMock(...args),
}))

const requireWritePermissionMock = vi.fn()
vi.mock('@/lib/auth/require-write', () => ({
  requireWritePermission: (...args: unknown[]) => requireWritePermissionMock(...args),
}))

const getCompanyWriteAccessMock = vi.fn()
vi.mock('@/lib/access/route-guards', () => ({
  getCompanyWriteAccess: (...args: unknown[]) => getCompanyWriteAccessMock(...args),
  getCompanyReadAccess: (...args: unknown[]) => getCompanyWriteAccessMock(...args),
}))

import { GET, POST } from '../route'
import { PATCH } from '../[id]/route'

const mockUser = { id: 'user-1', email: 'test@test.se' }

const writeAccess = {
  companyId: 'company-1',
  accessSource: 'direct',
  agencyId: null,
  effectiveRole: 'client_user',
  canRead: true,
  canWrite: true,
  canReview: false,
  canManageCompany: false,
  canManageAgency: false,
  canManagePlatform: false,
}

beforeEach(() => {
  vi.clearAllMocks()
  reset()
  mockSupabase.auth.getUser.mockResolvedValue({ data: { user: mockUser } })
  getActiveCompanyIdMock.mockResolvedValue('company-1')
  requireWritePermissionMock.mockResolvedValue({ ok: true })
  getCompanyWriteAccessMock.mockResolvedValue(writeAccess)
})

describe('GET /api/agent/memory', () => {
  it('returns 401 when not authenticated', async () => {
    mockSupabase.auth.getUser.mockResolvedValue({ data: { user: null } })
    const response = await GET(createMockRequest('/api/agent/memory'))
    const { status, body } = await parseJsonResponse<{ error: string }>(response)
    expect(status).toBe(401)
    expect(body.error).toBe('Unauthorized')
  })

  it('returns 400 when no active company', async () => {
    getActiveCompanyIdMock.mockResolvedValue(null)
    const response = await GET(createMockRequest('/api/agent/memory'))
    const { status } = await parseJsonResponse(response)
    expect(status).toBe(400)
  })

  it('returns rows for the active company', async () => {
    const rows = [
      {
        id: 'mem-1',
        kind: 'fact',
        content: 'Räkenskapsår jan–dec',
        source: 'composer',
        source_ref: null,
        relevance_score: 0.5,
        is_pinned: false,
        is_active: true,
        last_accessed_at: null,
        created_at: '2026-05-10T09:00:00Z',
        updated_at: '2026-05-10T09:00:00Z',
      },
    ]
    enqueue({ data: rows })
    const response = await GET(createMockRequest('/api/agent/memory'))
    const { status, body } = await parseJsonResponse<{ data: typeof rows }>(response)
    expect(status).toBe(200)
    expect(body.data).toHaveLength(1)
    expect(body.data[0].id).toBe('mem-1')
  })

  it('does not require write permission for read', async () => {
    enqueue({ data: [] })
    await GET(createMockRequest('/api/agent/memory'))
    expect(requireWritePermissionMock).not.toHaveBeenCalled()
  })
})

describe('POST /api/agent/memory', () => {
  it('returns 401 when not authenticated', async () => {
    mockSupabase.auth.getUser.mockResolvedValue({ data: { user: null } })
    const response = await POST(
      createMockRequest('/api/agent/memory', {
        method: 'POST',
        body: { content: 'hello world' },
      }),
    )
    expect(response.status).toBe(401)
  })

  it('blocks viewers via requireWritePermission', async () => {
    const { NextResponse } = await import('next/server')
    requireWritePermissionMock.mockResolvedValue({
      ok: false,
      response: NextResponse.json({ error: 'forbidden' }, { status: 403 }),
    })
    const response = await POST(
      createMockRequest('/api/agent/memory', {
        method: 'POST',
        body: { content: 'hello world' },
      }),
    )
    expect(response.status).toBe(403)
  })

  it('rejects too-short content', async () => {
    const response = await POST(
      createMockRequest('/api/agent/memory', {
        method: 'POST',
        body: { content: 'x' },
      }),
    )
    expect(response.status).toBe(400)
  })

  it('inserts and returns the row on happy path', async () => {
    const inserted = {
      id: 'mem-2',
      kind: 'fact',
      content: 'En sak att komma ihåg',
      source: 'user_taught',
      source_ref: null,
      relevance_score: 1,
      is_pinned: false,
      is_active: true,
      last_accessed_at: null,
      created_at: '2026-05-18T10:00:00Z',
      updated_at: '2026-05-18T10:00:00Z',
    }
    // Defense-in-depth: body company_id write-access re-check happens after
    // requireWritePermission via getCompanyWriteAccess (mocked). POST flow
    // now is: (1) insert.
    enqueue({ data: inserted })
    const response = await POST(
      createMockRequest('/api/agent/memory', {
        method: 'POST',
        body: { content: 'En sak att komma ihåg' },
      }),
    )
    const { status, body } = await parseJsonResponse<{ data: typeof inserted }>(response)
    expect(status).toBe(200)
    expect(body.data.id).toBe('mem-2')
  })

  it('rejects when user lacks write access in the target company', async () => {
    getCompanyWriteAccessMock.mockResolvedValue(null)
    const response = await POST(
      createMockRequest('/api/agent/memory', {
        method: 'POST',
        body: { content: 'En sak att komma ihåg' },
      }),
    )
    expect(response.status).toBe(403)
  })
})

describe('PATCH /api/agent/memory/[id]', () => {
  it('returns 401 when not authenticated', async () => {
    mockSupabase.auth.getUser.mockResolvedValue({ data: { user: null } })
    const response = await PATCH(
      createMockRequest('/api/agent/memory/mem-1', {
        method: 'PATCH',
        body: { is_pinned: true },
      }),
      createMockRouteParams({ id: 'mem-1' }),
    )
    expect(response.status).toBe(401)
  })

  it('blocks viewers via requireWritePermission', async () => {
    const { NextResponse } = await import('next/server')
    requireWritePermissionMock.mockResolvedValue({
      ok: false,
      response: NextResponse.json({ error: 'forbidden' }, { status: 403 }),
    })
    const response = await PATCH(
      createMockRequest('/api/agent/memory/mem-1', {
        method: 'PATCH',
        body: { is_pinned: true },
      }),
      createMockRouteParams({ id: 'mem-1' }),
    )
    expect(response.status).toBe(403)
  })

  it('rejects empty patch body', async () => {
    const response = await PATCH(
      createMockRequest('/api/agent/memory/mem-1', { method: 'PATCH', body: {} }),
      createMockRouteParams({ id: 'mem-1' }),
    )
    expect(response.status).toBe(400)
  })

  it('returns 404 when row not found / not visible via RLS', async () => {
    // Row lookup returns null → defense-in-depth 404 before update.
    enqueue({ data: null })
    const response = await PATCH(
      createMockRequest('/api/agent/memory/mem-x', {
        method: 'PATCH',
        body: { is_pinned: true },
      }),
      createMockRouteParams({ id: 'mem-x' }),
    )
    expect(response.status).toBe(404)
  })

  it('returns 404 when user has no write access in row company', async () => {
    enqueue({ data: { company_id: 'company-2' } })
    getCompanyWriteAccessMock.mockResolvedValue(null)
    const response = await PATCH(
      createMockRequest('/api/agent/memory/mem-1', {
        method: 'PATCH',
        body: { is_pinned: true },
      }),
      createMockRouteParams({ id: 'mem-1' }),
    )
    expect(response.status).toBe(404)
  })

  it('pins a row', async () => {
    const updated = {
      id: 'mem-1',
      kind: 'fact',
      content: 'X',
      source: 'composer',
      source_ref: null,
      relevance_score: 0.5,
      is_pinned: true,
      is_active: true,
      last_accessed_at: null,
      created_at: '2026-05-10T09:00:00Z',
      updated_at: '2026-05-18T10:00:00Z',
    }
    // PATCH flow: (1) row lookup, (2) update. Write access is mocked.
    enqueue({ data: { company_id: 'company-1' } })
    enqueue({ data: updated })
    const response = await PATCH(
      createMockRequest('/api/agent/memory/mem-1', {
        method: 'PATCH',
        body: { is_pinned: true },
      }),
      createMockRouteParams({ id: 'mem-1' }),
    )
    const { status, body } = await parseJsonResponse<{ data: typeof updated }>(response)
    expect(status).toBe(200)
    expect(body.data.is_pinned).toBe(true)
  })

  it('dismisses a row by setting is_active=false', async () => {
    const updated = {
      id: 'mem-1',
      kind: 'fact',
      content: 'X',
      source: 'composer',
      source_ref: null,
      relevance_score: 0.5,
      is_pinned: false,
      is_active: false,
      last_accessed_at: null,
      created_at: '2026-05-10T09:00:00Z',
      updated_at: '2026-05-18T10:00:00Z',
    }
    enqueue({ data: { company_id: 'company-1' } })
    enqueue({ data: updated })
    const response = await PATCH(
      createMockRequest('/api/agent/memory/mem-1', {
        method: 'PATCH',
        body: { is_active: false },
      }),
      createMockRouteParams({ id: 'mem-1' }),
    )
    const { status, body } = await parseJsonResponse<{ data: typeof updated }>(response)
    expect(status).toBe(200)
    expect(body.data.is_active).toBe(false)
  })

  it('rejects content shorter than 2 chars', async () => {
    const response = await PATCH(
      createMockRequest('/api/agent/memory/mem-1', {
        method: 'PATCH',
        body: { content: 'x' },
      }),
      createMockRouteParams({ id: 'mem-1' }),
    )
    expect(response.status).toBe(400)
  })
})

describe('retry and input boundaries', () => {
  const requestId = 'c0e0cbf5-cfba-402c-95cb-5405279547ce'
  const save = (content: string) => POST(createMockRequest('/api/agent/memory', {
    method: 'POST', body: { content, request_id: requestId },
  }))

  it('rejects whitespace before insert and update', async () => {
    expect((await save('    ')).status).toBe(400)
    expect((await PATCH(createMockRequest('/api/agent/memory/1', {
      method: 'PATCH', body: { content: '   ' },
    }), createMockRouteParams({ id: '1' }))).status).toBe(400)
  })
  it.each([1999, 2000, 2001])('enforces the 2000 character boundary at %i', async length => {
    enqueue({ data: { id: 'note' } })
    expect((await save('x'.repeat(length))).status).toBe(length <= 2000 ? 200 : 400)
  })
  it.each(['Anteckning', 'Ändrad text'])('returns only the same active memory on retry for %s', async previous => {
    enqueue({ error: { code: '23505' } })
    enqueue({ data: { id: 'note', kind: 'fact', content: previous, source: 'user_taught', source_ref: null, is_active: true } })
    expect((await save(' Anteckning ')).status).toBe(previous === 'Anteckning' ? 200 : 409)
  })
})
