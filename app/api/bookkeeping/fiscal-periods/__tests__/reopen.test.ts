import { expect, it, vi } from 'vitest'

vi.mock('@/lib/api/with-route-context', () => ({
  withRouteContext: (_key: string, handler: unknown) => handler,
}))
vi.mock('@/lib/year-end/access', () => ({ requireYearEndAccess: async () => ({ allowed: true }) }))
vi.mock('@/lib/api/validate', () => ({
  validateBody: async () => ({ success: true, data: { approval_note: 'Granskad' } }),
}))

import { POST } from '../[id]/reopen/[requestId]/approve/route'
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
