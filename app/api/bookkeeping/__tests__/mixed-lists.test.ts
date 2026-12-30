import { createClient } from '@supabase/supabase-js'
import { expect, it, vi } from 'vitest'
import { GET as history } from '../../reports/audit-trail/route'
import { GET as accounts } from '../accounts/route'
import { GET as suppliers } from '../../supplier-invoices/route'
import { GET as vouchers } from '../journal-entries/route'
import { GET as invoices } from '../../invoices/route'

vi.mock('@/lib/init', () => ({ ensureInitialized: vi.fn() }))
vi.mock('@/lib/api/with-route-context', () => ({
  withRouteContext: (_key: string, handler: (request: Request, ctx: unknown) => Promise<Response>) =>
    (request: Request) => handler(request, { companyId: 'company', supabase: db, log: { error: vi.fn() } }),
}))

let db: ReturnType<typeof createClient>
const params = { params: Promise.resolve({}) }
const request = (query = '') => new Request('http://127.0.0.1/test' + query)
const stamp = '2025-01-01T10:00:00Z'

function fixture(size: number, cap: number, mode: 'ok' | 'duplicate' | 'late' = 'ok') {
  const calls: URLSearchParams[] = []
  const rows = Array.from({ length: size }, (_, i) => ({
    id: String(10000 - i), created_at: stamp, record_id: 'entry-' + i, status: 'posted',
  }))
  db = createClient('http://127.0.0.1:1', 'local-test', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (input, init) => {
      const query = new URL(String(input)).searchParams
      calls.push(query)
      const before = query.get('or')?.match(/id\.lt\.(\d+)/)?.[1]
      const visible = before ? rows.filter(row => Number(row.id) < Number(before)) : rows
      if (before && mode === 'late') visible.unshift({ ...rows[0], id: String(Number(before) - 0.5) })
      const offset = Number(query.get('offset'))
      const limit = Math.min(cap, Number(query.get('limit') ?? 1000))
      const page = visible.slice(offset, offset + limit)
      if (offset && mode === 'duplicate') page[0] = rows[0]
      const count = new Headers(init?.headers).get('prefer')?.includes('count=exact') ? visible.length : '*'
      return Response.json(page, { status: 206, headers: { 'content-range': `${offset}-${offset+page.length-1}/${count}` } })
    } },
  })
  return { calls, rows }
}

it.each([350, 1])('F17 streams all history rows at a %i-row cap and an exact page boundary', async cap => {
  const { rows, calls } = fixture(2 * cap, cap)
  const response = await history(request('?table_name=companies'), params)
  expect((await response.json()).data).toEqual(rows)
  expect(calls.every(query => query.get('table_name') === 'eq.companies')).toBe(true)
})

it('F17 rejects a late insertion below the cursor even at an exact short boundary', async () => {
  const { calls } = fixture(700, 350, 'late')
  const response = await history(request(), params)
  await expect(response.text()).rejects.toThrow(/Antalet poster/)
  expect(calls).toHaveLength(2)
})

it.each([['accounts', accounts], ['supplier invoices', suppliers]] as const)(
  'F70 gets every %s row and rejects a repeated id on a later page', async (_, get) => {
    const { rows, calls } = fixture(1001,350)
    const response = await get(request(), params)
    const body = await response.json()
    expect(body.data.length).toBe(1001)
    expect(body.data).toEqual(rows)
    expect(calls.map(q => q.get('offset'))).toEqual(['0','350','700'])
    expect(calls.every(q => q.get('company_id') === 'eq.company' && q.get('order')?.endsWith('id.asc'))).toBe(true)
    fixture(351,350,'duplicate')
    expect((await get(request(), params)).status).toBe(500)
  })

it.each([['voucher_asc', vouchers], ['date_desc', vouchers], ['invoice', invoices]] as const)(
  'F70 uses a unique last sort column for %s pages', async (sort, get) => {
    const { rows, calls } = fixture(101,350)
    const response = await get(request('?limit=10&offset=10&sort_by=' + sort), params)
    expect(await response.json()).toMatchObject({ count: 101, data: rows.slice(10,20) })
    expect(calls[0].get('order')).toMatch(/,id\.asc$/)
  })
