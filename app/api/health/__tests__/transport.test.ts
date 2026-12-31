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

it('settles every caller even when the transport ignores cancellation', async () => {
  vi.resetModules()
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test.invalid')
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'unit-test')
  vi.useFakeTimers()
  let release!: () => void
  const stuck = new Promise<Response>(resolve => { release = () => resolve(new Response(null, { status: 200 })) })
  const fetcher = vi.fn().mockReturnValueOnce(stuck).mockResolvedValue(new Response(null, { status: 503 }))
  vi.stubGlobal('fetch', fetcher)
  const { GET } = await import('../route')
  const statuses: number[] = []
  const checks = Array.from({ length: 50 }, () => GET().then(r => statuses.push(r.status)))
  await vi.advanceTimersByTimeAsync(2100)
  expect.soft(statuses).toEqual(Array(50).fill(503))
  expect(fetcher).toHaveBeenCalledTimes(1)
  release()
  await Promise.all(checks)
  expect((await GET()).status).toBe(503)
})

it('does not accumulate Supabase session refresh timers across health cache misses', async () => {
  vi.resetModules()
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test.invalid')
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'unit-test')
  vi.useFakeTimers()
  // Keep the real SDK. Its background interval can survive the completed HEAD.
  const fetcher = vi.fn(async (_url: unknown, _init?: RequestInit) => new Response(null, { status: 200 }))
  vi.stubGlobal('fetch', fetcher)
  const { GET } = await import('../route')
  const baseline = vi.getTimerCount()
  const remaining = []
  for (let i = 0; i < 3; i++) {
    expect((await GET()).status).toBe(200)
    await vi.advanceTimersByTimeAsync(5001)
    remaining.push(vi.getTimerCount() - baseline)
  }
  expect(fetcher.mock.calls.map(([, init]) => init?.method)).toEqual(['HEAD', 'HEAD', 'HEAD'])
  expect(remaining).toEqual([0, 0, 0])
})
