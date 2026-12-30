import { afterEach, expect, it, vi } from 'vitest'

vi.mock('@/lib/logger', () => ({ createLogger: () => ({ error: vi.fn() }) }))

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('recovers after a stalled HEAD without stranding concurrent health checks', async () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test.invalid')
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'unit-test')
  vi.useFakeTimers()
  let signal: AbortSignal | undefined
  const fetcher = vi.fn(async (_url: unknown, init?: RequestInit) => {
    if (signal) return new Response(null, { status: 200 })
    signal = init?.signal ?? undefined
    return new Promise<Response>((_, reject) => {
      signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
    })
  })
  vi.stubGlobal('fetch', fetcher)
  const { GET } = await import('../route')
  const responses: Response[] = []
  const pending = Array.from({ length: 50 }, () => GET().then(r => responses.push(r)))
  await vi.advanceTimersByTimeAsync(2100)
  expect(responses).toHaveLength(50)
  await Promise.all(pending)
  expect(signal?.aborted).toBe(true)
  expect(responses.every(r => r.status === 503)).toBe(true)
  expect((await GET()).status).toBe(503)
  expect(fetcher).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(5001)
  expect((await GET()).status).toBe(200)
  expect(fetcher).toHaveBeenCalledTimes(2)
})
