import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockRequest, createQueuedMockSupabase } from '@/tests/helpers'
import { POST } from '../route'

const COMPANY_ID = '33333333-3333-4333-8333-333333333333'
const other = '44444444-4444-4444-8444-444444444444'
const { supabase, enqueue, reset } = createQueuedMockSupabase()
const portal = vi.fn()
const manage = vi.fn()
vi.mock('@/lib/auth/require-auth', () => ({ requireAuth: async () => ({ user: { id: 'owner' }, supabase }) }))
vi.mock('@/lib/company/context', () => ({ getActiveCompanyId: async () => COMPANY_ID }))
vi.mock('@/lib/billing/access', () => ({ canManageCompanyBilling: () => manage() }))
vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => supabase }))
vi.mock('@/lib/billing/stripe', () => ({
  isStripeConfigured: () => true,
  createStripePortalSession: (...args: unknown[]) => portal(...args),
  StripeRequestError: class extends Error {},
}))

function open(companyId?: string) {
  return POST(createMockRequest('/api/billing/portal', { method: 'POST', body: { companyId } }))
}

describe('Å1 billing portal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    reset()
    manage.mockResolvedValue(true)
    enqueue({ data: { stripe_customer_id: 'cus_local' } })
    portal.mockResolvedValue({ url: 'https://stripe.test/portal' })
  })

  it.each([[other, 409], [undefined, 422], ['invalid', 422]] as const)(
    'stops a stale or unbound view (%s) before looking up a payment profile', async (id, status) => {
      const response = await open(id)
      expect(response.status).toBe(status)
      expect((await response.json()).error).toMatch(/ladda om/i)
      expect(supabase.from).not.toHaveBeenCalled()
      expect(portal).not.toHaveBeenCalled()
    },
  )

  it('checks permission even if company matches', async () => {
    manage.mockResolvedValue(false)
    expect((await open(COMPANY_ID)).status).toBe(403)
    expect(portal).not.toHaveBeenCalled()
  })

  it('opens the authorized company profile', async () => {
    expect((await open(COMPANY_ID)).status).toBe(200)
    expect(portal).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ customerId: 'cus_local' }))
  })
})
