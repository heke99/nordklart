import { afterEach, expect, it, vi } from 'vitest'

const { select, limit } = vi.hoisted(() => {
  const limit = vi.fn(async () => ({ error: null }))
  return { limit, select: vi.fn(() => ({ abortSignal: () => ({ limit }) })) }
})
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ from: () => ({ select }) }),
}))

import { GET } from '../route'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

it('shares a bounded probe during a burst and repeats it only when the cache expires', async () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test.invalid')
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'unit-test')
  vi.useFakeTimers()
  const responses = await Promise.all(Array.from({ length: 250 }, () => GET()))
  expect(responses.every(response => response.status === 200)).toBe(true)
  expect(select).toHaveBeenCalledExactlyOnceWith('id', { head: true })
  expect(limit).toHaveBeenCalledExactlyOnceWith(1)
  await GET()
  expect(limit).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(5001)
  await GET()
  expect(limit).toHaveBeenCalledTimes(2)
})
