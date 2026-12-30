import { afterEach, expect, it, vi } from 'vitest'
import { dashboardFetch, dashboardSession } from '../dashboard-session'

const getUser = vi.hoisted(() => vi.fn())
vi.mock('@/lib/supabase/server', () => ({ createClient: () => ({ auth: { getUser } }) }))
afterEach(() => vi.unstubAllGlobals())

const url = 'http://localhost/auth/v1/user'
const closed = new TypeError('fetch failed', { cause: { code: 'UND_ERR_SOCKET' } })

it('retries a closed user-read socket once, preserving request headers and setting a timeout', async () => {
  const mock = vi.fn().mockRejectedValueOnce(closed).mockResolvedValueOnce(new Response('{}'))
  vi.stubGlobal('fetch', mock)
  const headers = { Accept: 'application/json' }
  expect((await dashboardFetch(url, { method: 'GET', headers })).status).toBe(200)
  expect(mock).toHaveBeenCalledTimes(2)
  expect(mock).toHaveBeenLastCalledWith(url, { method: 'GET', headers, signal: expect.any(AbortSignal) })
})

it.each([
  [url, 'POST'], [url, 'PUT'], ['http://localhost/rest/v1/companies', 'GET'],
  ['http://localhost/auth/v1/token', 'POST'],
])('does not retry %s %s', async (input, method) => {
  const mock = vi.fn().mockRejectedValue(closed)
  vi.stubGlobal('fetch', mock)
  await expect(dashboardFetch(input, { method })).rejects.toBe(closed)
  expect(mock).toHaveBeenCalledTimes(1)
})

it('preserves provider responses and aborts', async () => {
  const mock = vi.fn().mockResolvedValueOnce(new Response('', { status: 503 })).mockRejectedValue(closed)
  vi.stubGlobal('fetch', mock)
  expect((await dashboardFetch(url)).status).toBe(503)
  await expect(dashboardFetch(url, { signal: AbortSignal.abort() })).rejects.toBe(closed)
  expect(mock).toHaveBeenCalledTimes(2)
})

it.each([[401, false], [403, false], [429, true], [503, true]] as const)(
  'distinguishes login required from unavailable for %i', async (status, unavailable) => {
    getUser.mockResolvedValueOnce({ data: { user: null }, error: { status } })
    expect(await dashboardSession()).toMatchObject({ user: null, unavailable })
  },
)
