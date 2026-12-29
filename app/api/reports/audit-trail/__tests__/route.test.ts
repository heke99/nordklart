import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createMockRequest, emptyRouteParams } from '@/tests/helpers'

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(),
}))

vi.mock('@/lib/core/audit/audit-service', () => ({
  getAuditLog: vi.fn(),
}))

vi.mock('@/lib/company/context', () => ({
  requireCompanyId: vi.fn().mockResolvedValue('company-1'),
  getActiveCompanyId: vi.fn().mockResolvedValue('company-1'),
}))

import { createClient } from '@/lib/supabase/server'
import { getAuditLog } from '@/lib/core/audit/audit-service'
import { GET } from '../route'

const mockCreateClient = vi.mocked(createClient)
const mockGetAuditLog = vi.mocked(getAuditLog)

function mockAuth(userId: string | null) {
  mockCreateClient.mockResolvedValue({
    auth: {
      getUser: vi.fn().mockResolvedValue({
        data: { user: userId ? { id: userId } : null },
      }),
    },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any)
}

const sampleEntries = [
  {
    id: '1',
    user_id: 'user-1',
    action: 'INSERT' as const,
    table_name: 'journal_entries',
    record_id: 'rec-1',
    actor_id: null,
    old_state: null,
    new_state: { description: 'Test entry' },
    description: 'Created journal entry',
    created_at: '2024-06-15T10:00:00Z',
  },
  {
    id: '2',
    user_id: 'user-1',
    action: 'COMMIT' as const,
    table_name: 'journal_entries',
    record_id: 'rec-1',
    actor_id: null,
    old_state: { status: 'draft' },
    new_state: { status: 'posted' },
    description: 'Committed journal entry',
    created_at: '2024-06-15T10:01:00Z',
  },
]

beforeEach(() => {
  vi.clearAllMocks()
})

describe('GET /api/reports/audit-trail', () => {
  it('returns 401 when not authenticated', async () => {
    mockAuth(null)
    const req = createMockRequest('/api/reports/audit-trail')
    const res = await GET(req, emptyRouteParams())
    expect(res.status).toBe(401)
  })

  it('returns CSV format with correct headers', async () => {
    mockAuth('user-1')
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    mockGetAuditLog.mockResolvedValue({ data: sampleEntries as any, count: 2 })

    const req = createMockRequest('/api/reports/audit-trail', {
      searchParams: { format: 'csv' },
    })
    const res = await GET(req, emptyRouteParams())

    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('text/csv; charset=utf-8')
    expect(res.headers.get('Content-Disposition')).toBe('attachment; filename="audit-trail.csv"')

    const text = await res.text()
    const lines = text.split('\n')
    expect(lines[0]).toBe('timestamp,action,table_name,record_id,description,old_state,new_state')
    expect(lines).toHaveLength(3) // header + 2 entries
    expect(lines[1]).toContain('INSERT')
    expect(lines[1]).toContain('journal_entries')
  })

  it('returns JSON format as downloadable file', async () => {
    mockAuth('user-1')
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    mockGetAuditLog.mockResolvedValue({ data: sampleEntries as any, count: 2 })

    const req = createMockRequest('/api/reports/audit-trail', {
      searchParams: { format: 'json' },
    })
    const res = await GET(req, emptyRouteParams())

    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('application/json')
    expect(res.headers.get('Content-Disposition')).toBe('attachment; filename="audit-trail.json"')

    const body = await res.json()
    expect(body.data).toHaveLength(2)
    expect(body.count).toBe(2)
  })

  it('paginates through all entries', async () => {
    mockAuth('user-1')

    // First call returns 500 entries (full page), second returns 100 (last page)
    const bigPage = Array.from({ length: 500 }, (_, i) => ({
      ...sampleEntries[0],
      id: `entry-${i}`,
    }))
    const lastPage = Array.from({ length: 100 }, (_, i) => ({
      ...sampleEntries[0],
      id: `entry-${500 + i}`,
    }))

    mockGetAuditLog
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .mockResolvedValueOnce({ data: bigPage as any, count: 600 })
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .mockResolvedValueOnce({ data: lastPage as any, count: 600 })

    const req = createMockRequest('/api/reports/audit-trail', {
      searchParams: { format: 'json' },
    })
    const res = await GET(req, emptyRouteParams())
    const body = await res.json()

    expect(body.data).toHaveLength(600)
    expect(mockGetAuditLog).toHaveBeenCalledTimes(2)
    expect(mockGetAuditLog.mock.calls[1][2]?.before).toEqual({
      id: 'entry-499', created_at: sampleEntries[0].created_at,
    })
    expect(new Set(body.data.map((row: { id: string }) => row.id)).size).toBe(600)
  })

  it('does not fetch the next page when the response is cancelled', async () => {
    mockAuth('user-1')
    mockGetAuditLog.mockResolvedValueOnce({
      data: Array(500).fill(sampleEntries[0]), count: 25000,
    })
    const res = await GET(createMockRequest('/api/reports/audit-trail'), emptyRouteParams())
    await res.body!.cancel()
    expect(mockGetAuditLog).toHaveBeenCalledTimes(1)
  })

  it('fails the stream on a short page instead of returning a partial report', async () => {
    mockAuth('user-1')
    mockGetAuditLog.mockResolvedValueOnce({ data: Array(500).fill(sampleEntries[0]), count: 501 })
      .mockResolvedValueOnce({ data: [], count: 0 })
    const res = await GET(createMockRequest('/api/reports/audit-trail'), emptyRouteParams())
    await expect(res.text()).rejects.toThrow(/Antalet poster/)
  })
})
