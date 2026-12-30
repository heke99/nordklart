import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

vi.mock('server-only', () => ({}))
vi.unmock('@/lib/platform/entitlements')

import { checkFeatureAccess, featureAccessError, listCompanyFeatureAccess } from '@/lib/platform/entitlements'

const rpc = vi.fn()
const db = { rpc } as unknown as SupabaseClient

// Keep the real PostgREST request builder and retry policy. Replace only
// transport so no request can reach an external service or database.
function syntheticClient(reply: (attempt: number) => Response) {
  const attempts: { url: URL; method: string; retry: string | null }[] = []
  const client = createClient('http://127.0.0.1:58431', 'synthetic', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input, init) => {
        attempts.push({
          url: new URL(String(input)),
          method: init?.method ?? 'GET',
          retry: new Headers(init?.headers).get('X-Retry-Count'),
        })
        return reply(attempts.length)
      },
    },
  })
  return { client, attempts }
}

describe('F17 feature reads during temporary transport failures', () => {
  const companyId = 'c636c7a6-6020-457c-a18c-c08449be5c35'
  const feature = 'invoicing.core'

  it.each([true, false])('recovers a closed socket and honours the returned decision (allowed=%s)', async allowed => {
    const { client, attempts } = syntheticClient(attempt => {
      if (attempt === 1) throw new TypeError('fetch failed', { cause: { code: 'UND_ERR_SOCKET' } })
      return Response.json([{ allowed, reason: allowed ? null : 'missing_entitlement' }])
    })
    const access = await checkFeatureAccess(client, companyId, feature)
    expect(access).toEqual(allowed ? { allowed } : { allowed, reason: 'missing_entitlement' })
    expect(attempts.map(({ method, retry }) => [method, retry])).toEqual([['GET', null], ['GET', '1']])
    for (const { url } of attempts) {
      expect(url.pathname).toBe('/rest/v1/rpc/company_feature_access')
      expect(url.searchParams.get('p_company_id')).toBe(companyId)
      expect(url.searchParams.get('p_feature_code')).toBe(feature)
    }
  })

  it('retries the catalogue before using a degraded view', async () => {
    const { client, attempts } = syntheticClient(attempt => {
      if (attempt === 1) throw new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } })
      return Response.json([{ feature_code: feature, enabled: true, source_type: 'subscription_item' }])
    })
    const catalog = await listCompanyFeatureAccess(client, companyId)
    expect(catalog).toMatchObject([{ feature_code: feature, enabled: true, degraded: false, source_type: 'subscription_item' }])
    expect(attempts).toHaveLength(2)
    for (const { url, method } of attempts) {
      expect(method).toBe('GET')
      expect(url.pathname).toBe('/rest/v1/rpc/company_feature_access_catalog')
      expect(url.searchParams.get('p_company_id')).toBe(companyId)
    }
  })

  it.each([[403, 1], [503, 4]])('preserves database_error after HTTP %i with %i attempts', async (status, count) => {
    const { client, attempts } = syntheticClient(() =>
      Response.json({ message: 'unavailable' }, { status, headers: { 'Retry-After': '0' } }))
    const access = await checkFeatureAccess(client, companyId, feature)
    expect(access).toEqual({ allowed: false, reason: 'database_error' })
    expect(featureAccessError(feature, access.reason).status).toBe(503)
    expect(attempts).toHaveLength(count)
  })
})

describe('canonical feature access resolution', () => {
  beforeEach(() => {
    rpc.mockReset()
  })

  it('does not misclassify an RPC failure as a missing entitlement', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'schema cache unavailable' } })

    await expect(checkFeatureAccess(db, 'company-1', 'bookkeeping.core')).resolves.toEqual({
      allowed: false,
      reason: 'database_error',
    })
  })

  it('preserves a real missing-entitlement decision from PostgreSQL', async () => {
    rpc.mockResolvedValue({
      data: [{
        allowed: false,
        reason: 'missing_entitlement',
        source_type: null,
        source_id: null,
        expires_at: null,
        limit_value: null,
        limit_unit: null,
      }],
      error: null,
    })

    await expect(checkFeatureAccess(db, 'company-1', 'bookkeeping.core')).resolves.toMatchObject({
      allowed: false,
      reason: 'missing_entitlement',
    })
  })

  it('returns a retryable 503 without an upgrade URL for technical failures', async () => {
    const response = featureAccessError('bookkeeping.core', 'database_error')
    const body = await response.json()

    expect(response.status).toBe(503)
    expect(response.headers.get('Retry-After')).toBe('5')
    expect(body).toMatchObject({
      error: 'FEATURE_ACCESS_UNAVAILABLE',
      feature: 'bookkeeping.core',
      reason: 'database_error',
      retryable: true,
    })
    expect(body).not.toHaveProperty('upgrade_url')
  })

  it('keeps a genuine product denial on the upgrade flow', async () => {
    const response = featureAccessError('bookkeeping.core', 'missing_entitlement')
    const body = await response.json()

    expect(response.status).toBe(403)
    expect(body).toMatchObject({
      error: 'FEATURE_NOT_ENABLED',
      reason: 'missing_entitlement',
      upgrade_url: expect.stringContaining('/settings/billing'),
    })
  })
})
