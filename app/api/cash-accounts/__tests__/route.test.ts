import { describe, expect, it, vi } from 'vitest'
import { GET } from '../route'

const lookup = vi.hoisted(() => vi.fn())
vi.mock('@/lib/auth/require-auth', () => ({ requireAuth: async () => ({ user: { id: 'user' } }) }))
vi.mock('@/lib/company/context', () => ({ getActiveCompanyId: async () => 'company' }))
vi.mock('@/lib/supabase/server', () => ({
  createClient: () => ({
    from: () => ({
      select() { return this },
      eq() { return this },
      order() { return this },
      then(resolve: (result: unknown) => void) { resolve(lookup()) },
    }),
  }),
}))

describe('cash-account prerequisites for reconciliation', () => {
  const request = () => GET(new Request('https://example.test/api/cash-accounts'))
  it('distinguishes an empty company from a failed lookup and recovers on retry', async () => {
    lookup.mockReturnValueOnce({ data: [], error: null })
      .mockReturnValueOnce({ data: null, error: { message: 'lookup failed' } })
      .mockReturnValueOnce({ data: [{ ledger_account: '1932', currency: 'EUR' }], error: null })
    expect(await (await request()).json()).toEqual({ data: [] })
    const failure = await request()
    expect(failure.status).toBe(503)
    expect(await failure.text()).toContain('CASH_ACCOUNTS_UNAVAILABLE')
    expect(await (await request()).json()).toEqual({ data: [{ ledger_account: '1932', currency: 'EUR' }] })
  })
})
