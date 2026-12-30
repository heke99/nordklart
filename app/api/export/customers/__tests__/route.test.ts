import { expect, it, vi } from 'vitest'
import readXlsxFile from 'read-excel-file/node'
import { GET } from '../route'
import { GET as suppliers } from '../../suppliers/route'
import { GET as articles } from '../../articles/route'
import { registerList } from '@/lib/api/register-list'

vi.mock('@/lib/api/with-route-context', () => ({
  withRouteContext: (_key: string, handler: unknown) => handler,
}))
vi.mock('@/lib/errors/get-structured-error', () => ({
  errorResponse: () => Response.json({ error: 'incomplete' }, { status: 500 }),
}))

const rows = Array.from({ length: 1001 }, (_, index) => ({
  id: String(index).padStart(4, '0'), name: 'Samma namn', email: 'kund' + index + '@example.test',
  article_number: 'A' + index, active: index !== 1000, archived_at: index === 1000 ? '2026-01-02' : null,
}))

// Simulate different legal tie orders for queries lacking a unique last key.
function database(mode: 'ties' | 'short' | 'duplicate' | 'changed' | 'empty' | 'uncounted', register = 'customers') {
  return {
    from(table: string) {
      let active = false
      let counted = false
      const order: string[] = []
      return {
        select(_fields: string, options?: { count: string }) { counted = options?.count === 'exact'; return this },
        eq(key: string, value: string | boolean) {
          if (key === 'active' && value === true) active = true
          else expect([key, value]).toEqual(['company_id', 'co'])
          return this
        },
        is() { active = true; return this },
        single() { return { data: { company_name: 'Test' } } },
        order(key: string) { order.push(key); return this },
        range(from: number, to: number) {
          expect(table).toBe(register)
          const source = rows.filter(row => !active || !row.archived_at)
          const count = counted && mode !== 'uncounted' ? source.length + Number(mode === 'changed' && from > 0) : null
          if (from && order.at(-1) !== 'id') source.reverse()
          const data = source.slice(from, Math.min(to + 1, from + (mode === 'short' ? 350 : 1000)))
          if (from && mode === 'duplicate') data[0] = rows[0]
          return { data: from && mode === 'empty' ? [] : data, count, error: null }
        },
      }
    },
  }
}

function download(mode: Parameters<typeof database>[0], format = 'csv', register: 'customers' | 'suppliers' | 'articles' = 'customers') {
  const handler = { customers: GET, suppliers, articles }[register] as unknown as (request: Request, ctx: object) => Promise<Response>
  return handler(new Request('http://localhost/api/export/' + register + '?format=' + format), {
    supabase: database(mode, register), companyId: 'co', log: { info: vi.fn(), error: vi.fn() },
  })
}

it.each(['xlsx', 'csv'])('copies all 1001 customers with equal names, including archived, once to %s', async format => {
  const response = await download('ties', format)
  expect(response.status).toBe(200)
  const data = format === 'csv' ? (await response.text()).split('\n').map(line => line.split(';'))
    : await readXlsxFile(Buffer.from(await response.arrayBuffer()))
  expect(data.slice(1).map(row => row[3])).toEqual(rows.map(row => row.email))
}, 30000)

it('continues with the actual page size when PostgREST caps both export and active list at 350', async () => {
  const active = await registerList(database('short') as never, 'co', 'customers', new URLSearchParams())
  expect(active).toHaveLength(1000)
  expect(active).toEqual(rows.slice(0, 1000))
  const exportRows = (await (await download('short')).text()).split('\n')
  expect(exportRows.slice(1).map(line => line.split(';')[3])).toEqual(rows.map(row => row.email))
})

it.each(['duplicate', 'changed', 'empty', 'uncounted'] as const)('does not send partial files for %s pages', async mode => {
  const response = await download(mode)
  expect(response.status).toBe(500)
  expect(response.headers.has('content-disposition')).toBe(false)
})

it.each(['suppliers', 'articles'] as const)('also returns each %s record exactly once', async register => {
  const response = await download('ties', 'csv&include_inactive=1', register)
  expect(response.status).toBe(200)
  const column = register === 'articles' ? 0 : 3
  const lines = (await response.text()).split('\n').slice(1)
  expect(lines.map(line => line.split(';')[column])).toEqual(rows.map(row => register === 'articles' ? row.article_number : row.email))
})

it('preserves the default active-only article filter across capped pages', async () => {
  const response = await download('short', 'csv', 'articles')
  expect(response.status).toBe(200)
  const lines = (await response.text()).split('\n').slice(1)
  expect(lines.map(line => line.split(';')[0])).toEqual(rows.filter(row => row.active).map(row => row.article_number))
})
