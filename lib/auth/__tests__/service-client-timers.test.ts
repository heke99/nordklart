import { afterEach, expect, it, vi } from 'vitest'
import { checkDurableRateLimit } from '../rate-limit-durable'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('leaves no refresh timers when the database rate limiter creates cookie-free service clients', async () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test.invalid')
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'unit-test')
  vi.stubEnv('UPSTASH_REDIS_REST_URL', undefined)
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', undefined)
  vi.useFakeTimers()
  // Use the real service client. Only the database response is simulated.
  const fetcher = vi.fn(async (url: string) => {
    expect(new URL(url).pathname).toBe('/rest/v1/rpc/consume_rate_limit')
    return Response.json({ allowed: true })
  })
  vi.stubGlobal('fetch', fetcher)
  const baseline = vi.getTimerCount()
  const remaining = []
  for (let i = 0; i < 3; i++) {
    const result = await checkDurableRateLimit({
      prefix: 'agency:client-link', identifier: 'test-user', maxRequests: 30, windowMs: 3_600_000,
    })
    expect(result.ok).toBe(true)
    await vi.advanceTimersByTimeAsync(30_000)
    remaining.push(vi.getTimerCount() - baseline)
  }
  expect(fetcher).toHaveBeenCalledTimes(3)
  expect(remaining).toEqual([0, 0, 0])
})
