import { createClient } from '@supabase/supabase-js'
import { afterEach, expect, it, vi } from 'vitest'
import { emptyRouteParams } from '@/tests/helpers'
import { GET as accounts } from '../accounts/route'
import { GET as journal } from '../journal-entries/route'
import { GET as invoices } from '../../supplier-invoices/route'

const auth = vi.hoisted(() => vi.fn())
vi.mock('@/lib/auth/require-auth', () => ({ requireAuth: auth }))
vi.mock('@/lib/company/context', () => ({ getActiveCompanyId: async () => 'company-1' }))
vi.mock('@/lib/init', () => ({ ensureInitialized: vi.fn() }))
afterEach(() => vi.useRealTimers())

const routes = [
  ['/api/bookkeeping/accounts', accounts],
  ['/api/supplier-invoices', invoices],
  ['/api/bookkeeping/journal-entries?period_id=period&include_related=false', journal],
  ['/api/bookkeeping/journal-entries?period_id=period', journal],
  ['/api/bookkeeping/journal-entries?missingUnderlag=true', journal],
] as const

// Keep the real SDK's retry and error conversion. Only replace its transport.
async function load(path: string, handler: typeof accounts, reply: (attempt: number) => Response) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  let attempts = 0
  const supabase = createClient('http://127.0.0.1:58431', 'synthetic', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async () => reply(++attempts) },
  })
  auth.mockResolvedValue({ user: { id: 'user' }, supabase, error: null })
  const pending = handler(new Request('https://example.test' + path), emptyRouteParams())
  await vi.runAllTimersAsync()
  return { response: await pending, attempts }
}

function disconnected(): never {
  throw new TypeError('fetch failed', { cause: { code: 'UND_ERR_SOCKET' } })
}

it.each(routes)('F17 reports an exhausted transport failure on %s without returning data', async (path, handler) => {
  const { response } = await load(path, handler, disconnected)
  expect(response.status).toBe(503)
  expect(response.headers.get('Retry-After')).toBe('5')
  const body = await response.json()
  expect(body).toMatchObject({
    code: 'DATABASE_QUERY_FAILED', retryable: true, http_status: 503,
    request_id: response.headers.get('X-Request-Id'),
  })
  expect(body).not.toHaveProperty('data')
  expect(JSON.stringify(body)).not.toContain('fetch failed')
})

it.each(routes)('keeps a database exception on %s separate even with the same message', async (path, handler) => {
  const { response, attempts } = await load(path, handler, () =>
    Response.json({ code: 'P0001', message: 'TypeError: fetch failed' }, { status: 400 }))
  expect(response.status).toBe(500)
  expect(response.headers.has('Retry-After')).toBe(false)
  expect(attempts).toBe(1)
})

it.each(routes.slice(0, 3))('keeps automatic GET recovery for %s', async (path, handler) => {
  const { response, attempts } = await load(path, handler, attempt => attempt === 1
    ? disconnected()
    : Response.json([{ id: 'saved' }], { headers: { 'Content-Range': '0-0/1' } }))
  expect(attempts).toBe(2)
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({ data: [{ id: 'saved' }] })
})

it.each(routes.slice(0, 2))('rejects a partial list from %s when the second page is unavailable', async (path, handler) => {
  const { response } = await load(path, handler, attempt => attempt === 1
    ? Response.json([{ id: 'partial' }], { headers: { 'Content-Range': '0-0/2' } })
    : Response.json({ message: 'unavailable' }, { status: 503, headers: { 'Retry-After': '0' } }))
  expect(response.status).toBe(503)
  expect(await response.json()).not.toHaveProperty('data')
})

it.each(routes.slice(0, 2))('keeps missing counts distinct on %s', async (path, handler) => {
  const { response } = await load(path, handler, () => Response.json([{ id: 'missing-total' }]))
  expect(response.status).toBe(500)
  expect(response.headers.has('Retry-After')).toBe(false)
})
