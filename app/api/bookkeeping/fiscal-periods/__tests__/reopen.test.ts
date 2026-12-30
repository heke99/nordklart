import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/api/with-route-context', () => ({
  withRouteContext: (_key: string, handler: unknown) => handler,
}))
vi.mock('@/lib/year-end/access', () => ({ requireYearEndAccess: async () => ({ allowed: true }) }))
vi.mock('@/lib/api/validate', () => ({
  validateBody: async () => ({ success: true, data: { approval_note: 'Granskad' } }),
}))

import { POST } from '../[id]/reopen/[requestId]/approve/route'
import { GET as history, POST as requestReopen } from '../[id]/reopen/route'
import { GET } from '../period-status/route'

it.each(['requested', 'reopened'])(
  'F141 second approval returns 409 even when first read is %s',
  async (status) => {
    const builder = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: async () => ({ data: { status } }),
    }
    const rpc = vi.fn().mockResolvedValue({ error: { message: 'YEAR_END_REOPEN_REQUEST_NOT_PENDING' } })
    const ctx = {
      supabase: { from: () => builder, rpc },
      companyId: 'c',
      user: { id: 'u' },
      requestId: 'req',
      log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
    }
    const response = await (POST as unknown as (...args: unknown[]) => Promise<Response>)(
      new Request('http://localhost', { method: 'POST' }),
      ctx,
      { params: Promise.resolve({ id: 'year', requestId: 'id' }) },
    )
    expect(response.status).toBe(409)
    expect((await response.json()).error.code).toBe('YEAR_END_REOPEN_REQUEST_NOT_PENDING')
    expect(rpc).toHaveBeenCalledTimes(status === 'requested' ? 1 : 0)
  },
)

it('F75 rejects a non-leap day before fetching period status', async () => {
  const response = await (GET as unknown as (...args: unknown[]) => Promise<Response>)(
    new Request('http://localhost?date=2026-02-29'),
    {},
  )
  expect(response.status).toBe(400)
})

describe('Å2 reopen confirmation', () => {
  function approve(lookup: unknown, result: unknown) {
    const builder = {
      select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle: async () => lookup,
    }
    const rpc = vi.fn().mockResolvedValue({ data: result, error: null })
    const response = (POST as unknown as (...args: unknown[]) => Promise<Response>)(
      new Request('http://localhost', { method: 'POST' }),
      { supabase: { from: () => builder, rpc }, companyId: 'c', user: { id: 'u' },
        requestId: 'req', log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } },
      { params: Promise.resolve({ id: 'year', requestId: 'id' }) },
    )
    return { response, rpc }
  }

  it('does not report a missing request when the lookup failed', async () => {
    const { response, rpc } = approve({ data: null, error: { message: 'fetch failed' } }, null)
    expect((await response).status).toBe(503)
    expect(rpc).not.toHaveBeenCalled()
    expect((await approve({ data: null, error: null }, null).response).status).toBe(404)
  })

  it.each([
    [null, 502],
    [{ status: 'requested', request_id: 'id' }, 502],
    [{ status: 'reopened', request_id: 'other' }, 502],
    [{ status: 'reopened', request_id: 'id' }, 200],
    [{ status: 'blocked', request_id: 'id' }, 409],
    [{ status: 'failed', request_id: 'id', error_message: 'YEAR_END_REOPEN_NEXT_PERIOD_HAS_ACTIVITY' }, 409],
  ] as const)('checks the final approval state %j', async (data, expected) => {
    const { response } = approve({ data: { status: 'requested' } }, data)
    const result = await response
    expect(result.status).toBe(expected)
    if (data?.status === 'failed') {
      expect((await result.json()).message).toMatch(/nästa räkenskapsår/i)
    }
  })
})

it.each([
  [null, 502], [{ status: 'requested' }, 502], [{ id: 'id', status: 'unknown' }, 502],
  [{ id: 'id', status: 'requested' }, 201], [{ id: 'id', status: 'blocked' }, 409],
] as const)('checks the saved reopen request %j', async (data, status) => {
  const response = await (requestReopen as unknown as (...args: unknown[]) => Promise<Response>)(
    new Request('http://localhost', { method: 'POST' }),
    { supabase: { rpc: async () => ({ data }) }, companyId: 'c', user: { id: 'u' },
      requestId: 'req', log: { error: vi.fn() } },
    { params: Promise.resolve({ id: 'year' }) },
  )
  expect(response.status).toBe(status)
})

it('preserves reopen history and translates stored failures on reload', async () => {
  const builder = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    order: async () => ({ data: [
      { id: 'new', status: 'requested', error_message: null },
      { id: 'failed', status: 'failed', error_message: 'YEAR_END_REOPEN_NEXT_PERIOD_HAS_ACTIVITY' },
      { id: 'old', status: 'failed', error_message: 'internal database detail' },
    ] }),
  }
  const response = await (history as unknown as (...args: unknown[]) => Promise<Response>)(
    new Request('http://localhost'), { supabase: { from: () => builder }, companyId: 'c', user: { id: 'u' } },
    { params: Promise.resolve({ id: 'year' }) },
  )
  const { data } = await response.json()
  expect(data[0]).toMatchObject({ status: 'requested', error_message: null })
  expect(data[1].error_message).toMatch(/nästa räkenskapsår/i)
  expect(data[2].error_message).not.toContain('internal database detail')
  expect(response.headers.get('Cache-Control')).toContain('no-store')
})
