import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createMockRequest, createMockRouteParams } from '@/tests/helpers'

const client = vi.fn()
vi.mock('@/lib/supabase/server', () => ({ createClient: () => client(), createServiceClient: () => ({}) }))
vi.mock('@/lib/init', () => ({ ensureInitialized: vi.fn() }))
vi.mock('@/lib/company/context', () => ({
  requireCompanyId: vi.fn().mockResolvedValue('company'),
  getActiveCompanyId: vi.fn().mockResolvedValue('company'),
}))
vi.mock('@/lib/auth/require-write', () => ({
  requireWritePermission: vi.fn().mockResolvedValue({ ok: true }),
}))
vi.mock('@/lib/year-end/access', () => ({
  requireYearEndAccess: vi.fn().mockResolvedValue({ allowed: true }),
}))

const update = vi.fn()
const eq = vi.fn()
const result = vi.fn()
beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-04-28T22:01:00Z'))
  result.mockResolvedValue({ data: { status: 'signed' } })
  client.mockReturnValue({
    auth: { getUser: async () => ({ data: { user: { id: 'user' } } }) },
    from(table: string) {
      const query = {
        eq,
        update,
        select: () => query,
        single: async () => ({ data: { period_end: '2025-12-31' } }),
        maybeSingle: table === 'annual_report_projects' ? async () => ({ data: null }) : result,
      }
      eq.mockReturnValue(query)
      update.mockReturnValue(query)
      return query
    },
  })
})
afterEach(() => {
  vi.useRealTimers()
})

async function patch(signed_at: string) {
  const { PATCH } = await import('../route')
  return PATCH(
    createMockRequest('/api/bookkeeping/fiscal-periods/p/arsredovisning/signatures/s', {
      method: 'PATCH',
      body: { status: 'signed', signed_at },
    }),
    createMockRouteParams({ id: 'p', signatureId: 's' }),
  )
}
it.each(['2025-12-31', '2026-04-30', '2026-02-29', '2099-01-10'])(
  'F140 rejects %s before writing',
  async (date) => {
    expect((await patch(date)).status).toBe(400)
    expect(update).not.toHaveBeenCalled()
  },
)
it.each(['2026-01-01', '2026-04-29'])('F140 accepts %s in Stockholm on the pending request', async (date) => {
  expect((await patch(date)).status).toBe(200)
  expect(update).toHaveBeenCalledWith({ status: 'signed', signed_at: date + 'T12:00:00.000Z' })
  expect(eq).toHaveBeenCalledWith('status', 'pending')
  expect(eq).toHaveBeenCalledWith('id', 's')
  expect(eq).toHaveBeenCalledWith('company_id', 'company')
  expect(eq).toHaveBeenCalledWith('fiscal_period_id', 'p')
})
it('F140 reports a conflicting AGM date as a user input error', async () => {
  result.mockResolvedValue({ error: { message: 'ANNUAL_REPORT_DATE_ORDER' } })
  expect((await patch('2026-04-29')).status).toBe(400)
})
