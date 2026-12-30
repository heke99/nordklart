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

it('accepts a missing settings row without changing the registered legal form', async () => {
  const { dashboardSettings } = await import('../dashboard-session')
  const { companyEntityTypeFromRow, EntityTypeMissingError } = await import('@/lib/company/entity-type')
  const query = {
    from: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: null, error: { code: 'unavailable' } }),
  }
  const client = query as unknown as Parameters<typeof dashboardSettings>[0]
  expect(await dashboardSettings(client, 'A')).toBeNull()
  expect(query.eq).toHaveBeenCalledWith('company_id', 'A')
  expect(companyEntityTypeFromRow('A', 'aktiebolag')).toBe('aktiebolag')
  expect(companyEntityTypeFromRow('B', 'enskild_firma')).toBe('enskild_firma')
  expect(() => companyEntityTypeFromRow('C', null)).toThrow(EntityTypeMissingError)
  await expect(dashboardSettings(client, 'B')).rejects.toThrow('Företagsinställningarna')
})
