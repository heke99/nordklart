/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createMockRequest, parseJsonResponse, emptyRouteParams } from '@/tests/helpers'

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(),
}))

vi.mock('@/lib/company/context', () => ({
  requireCompanyId: vi.fn().mockResolvedValue('company-1'),
  getActiveCompanyId: vi.fn().mockResolvedValue('company-1'),
}))

vi.mock('@/lib/reports/full-archive-export', () => ({
  generateFullArchive: vi.fn(),
  estimateArchiveSize: vi.fn(),
}))

import { createClient } from '@/lib/supabase/server'
import {
  generateFullArchive,
  estimateArchiveSize,
} from '@/lib/reports/full-archive-export'
import { GET } from '../route'

const mockCreateClient = vi.mocked(createClient)
const mockGenerate = vi.mocked(generateFullArchive)
const mockEstimate = vi.mocked(estimateArchiveSize)

function mockAuth(userId: string | null) {
  mockCreateClient.mockResolvedValue({
    auth: {
      getUser: vi.fn().mockResolvedValue({
        data: { user: userId ? { id: userId } : null },
      }),
    },
  } as any)
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('GET /api/reports/full-archive', () => {
  it('returns 401 when not authenticated', async () => {
    mockAuth(null)
    const { status, body } = await parseJsonResponse(
      await GET(createMockRequest('/api/reports/full-archive'), emptyRouteParams())
    )
    expect(status).toBe(401)
    expect(body).toEqual({ error: 'Unauthorized' })
  })

  it('returns estimate-only response when ?estimate=1', async () => {
    mockAuth('user-1')
    mockEstimate.mockResolvedValue({
      total_bytes: 10_000_000,
      document_bytes: 5_000_000,
      document_count: 7,
    })

    const { status, body } = await parseJsonResponse<{
      data: {
        total_bytes: number
        size_limit_bytes: number
        within_limit: boolean
      }
    }>(
      await GET(
        createMockRequest('/api/reports/full-archive', {
          searchParams: { estimate: '1', scope: 'all' },
        })
      , emptyRouteParams())
    )

    expect(status).toBe(200)
    expect(body.data.total_bytes).toBe(10_000_000)
    expect(body.data.within_limit).toBe(true)
    expect(mockGenerate).not.toHaveBeenCalled()
  })

  it('returns 413 archive_too_large when estimate exceeds limit', async () => {
    mockAuth('user-1')
    mockEstimate.mockResolvedValue({
      total_bytes: 200 * 1024 * 1024,
      document_bytes: 195 * 1024 * 1024,
      document_count: 200,
    })

    const response = await GET(
      createMockRequest('/api/reports/full-archive', {
        searchParams: { scope: 'all' },
      })
    , emptyRouteParams())
    const { status, body } = await parseJsonResponse<{
      error: string
      size_bytes: number
      size_limit_bytes: number
    }>(response)

    expect(status).toBe(413)
    expect(body.error).toBe('archive_too_large')
    expect(body.size_bytes).toBe(200 * 1024 * 1024)
    expect(body.size_limit_bytes).toBe(80 * 1024 * 1024)
    expect(mockGenerate).not.toHaveBeenCalled()
  })

  it('allows a small archive when include_documents=false', async () => {
    mockAuth('user-1')
    mockEstimate.mockResolvedValue({
      total_bytes: 5 * 1024 * 1024,
      document_bytes: 0,
      document_count: 0,
    })
    mockGenerate.mockResolvedValue(new ArrayBuffer(1024))

    const response = await GET(
      createMockRequest('/api/reports/full-archive', {
        searchParams: { scope: 'all', include_documents: 'false' },
      })
    , emptyRouteParams())

    expect(mockEstimate).toHaveBeenCalledWith(expect.anything(), 'company-1', 'all', undefined, false)
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toBe('application/zip')
    expect(mockGenerate).toHaveBeenCalledWith(
      expect.anything(),
      'company-1',
      expect.objectContaining({ scope: 'all', include_documents: false })
    )
  })

  it('blocks reports alone when they exceed the limit even without documents', async () => {
    mockAuth('user-1')
    mockEstimate.mockResolvedValue({ total_bytes: 100_000_000, document_bytes: 0, document_count: 0 })
    const response = await GET(createMockRequest('/api/reports/full-archive', {
      searchParams: { include_documents: 'false' },
    }), emptyRouteParams())
    expect(response.status).toBe(413)
    expect(mockGenerate).not.toHaveBeenCalled()
  })

  it('checks the actual buffer if the estimate missed a large file', async () => {
    mockAuth('user-1')
    mockEstimate.mockResolvedValue({ total_bytes: 100, document_bytes: 0, document_count: 0 })
    mockGenerate.mockResolvedValue({ byteLength: 100_000_000 } as ArrayBuffer)
    const response = await GET(createMockRequest('/api/reports/full-archive'), emptyRouteParams())
    expect(response.status).toBe(413)
    expect(await response.json()).toMatchObject({ size_bytes: 100_000_000 })
  })

  it('defaults to scope=all when no params given', async () => {
    mockAuth('user-1')
    mockEstimate.mockResolvedValue({
      total_bytes: 1_000_000,
      document_bytes: 500_000,
      document_count: 2,
    })
    mockGenerate.mockResolvedValue(new ArrayBuffer(1024))

    const response = await GET(createMockRequest('/api/reports/full-archive'), emptyRouteParams())

    expect(response.status).toBe(200)
    expect(mockGenerate).toHaveBeenCalledWith(
      expect.anything(),
      'company-1',
      expect.objectContaining({ scope: 'all' })
    )
  })

  it('uses scope=period when period_id is provided without explicit scope', async () => {
    mockAuth('user-1')
    mockEstimate.mockResolvedValue({
      total_bytes: 1_000_000,
      document_bytes: 500_000,
      document_count: 2,
    })
    mockGenerate.mockResolvedValue(new ArrayBuffer(1024))

    const response = await GET(
      createMockRequest('/api/reports/full-archive', {
        searchParams: { period_id: 'period-1' },
      })
    , emptyRouteParams())

    expect(response.status).toBe(200)
    expect(mockGenerate).toHaveBeenCalledWith(
      expect.anything(),
      'company-1',
      expect.objectContaining({ scope: 'period', period_id: 'period-1' })
    )
  })

  it('returns 400 when scope=period without period_id', async () => {
    mockAuth('user-1')
    const { status, body } = await parseJsonResponse(
      await GET(
        createMockRequest('/api/reports/full-archive', {
          searchParams: { scope: 'period' },
        })
      , emptyRouteParams())
    )
    expect(status).toBe(400)
    // Canonical envelope now — a stable code the client can branch on, a
    // request id to quote in support, and the specific Swedish message.
    expect(body).toMatchObject({
      code: 'REPORT_PERIOD_REQUIRED',
      error: { code: 'REPORT_PERIOD_REQUIRED', message: 'period_id krävs när scope=period.' },
    })
    expect(mockGenerate).not.toHaveBeenCalled()
    expect(mockEstimate).not.toHaveBeenCalled()
  })

  it('returns 404 when generate throws "not found"', async () => {
    mockAuth('user-1')
    mockEstimate.mockResolvedValue({
      total_bytes: 1_000_000,
      document_bytes: 500_000,
      document_count: 2,
    })
    mockGenerate.mockRejectedValue(new Error('Fiscal period not found'))

    const { status, body } = await parseJsonResponse(
      await GET(
        createMockRequest('/api/reports/full-archive', {
          searchParams: { scope: 'period', period_id: 'nope' },
        })
      , emptyRouteParams())
    )
    expect(status).toBe(404)
    expect(body).toEqual({ error: 'Fiscal period not found' })
  })
})
