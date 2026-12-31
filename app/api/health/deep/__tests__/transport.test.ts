import { afterEach, expect, it, vi } from 'vitest'
import { GET } from '../route'

vi.mock('@/lib/platform/integration-readiness', () => ({ computeIntegrationReadiness: () => [] }))

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('leaves no Supabase refresh timer after each deep monitoring check', async () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test.invalid')
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'unit-test')
  vi.stubEnv('CRON_SECRET', 'test-monitor')
  vi.stubEnv('MAINTENANCE_MODE', 'off')
  vi.useFakeTimers()
  // Exercise the actual SDK, including storage, without contacting a service.
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'HEAD') return new Response(null, { headers: { 'Content-Range': '*/0' } })
    if (String(url).includes('/storage/v1/bucket/documents')) return Response.json({ id: 'documents' })
    return Response.json([])
  })
  vi.stubGlobal('fetch', fetcher)
  const baseline = vi.getTimerCount()
  const remaining = []
  for (let i = 0; i < 3; i++) {
    const response = await GET(new Request('http://localhost/api/health/deep', {
      headers: { authorization: 'Bearer test-monitor' },
    }))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ status: 'healthy' })
    await vi.advanceTimersByTimeAsync(30_000)
    remaining.push(vi.getTimerCount() - baseline)
  }
  expect(fetcher.mock.calls.filter(([, init]) => init?.method === 'HEAD')).toHaveLength(12)
  expect(remaining).toEqual([0, 0, 0])
})
