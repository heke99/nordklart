import { createClient } from '@supabase/supabase-js'
import { expect, it } from 'vitest'
import { getDashboardWorklist, getWorklistCounts } from '../aggregate'

function setup(range: string | null, fallback = '0-0/17') {
  const hints: Record<string, string>[] = []
  const methods: string[] = []
  const companies: (string | null)[] = []
  const client = createClient('http://127.0.0.1', 'synthetic', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input, init) => {
        const { pathname, searchParams } = new URL(String(input))
        const table = pathname.split('/').at(-1)
        const method = init?.method ?? 'GET'
        methods.push(method)
        companies.push(searchParams.get('company_id'))
        if (table === 'transactions' && searchParams.has('or')) {
          const prefer = new Headers(init?.headers).get('prefer') ?? ''
          hints.push({ ...Object.fromEntries(searchParams), method, prefer })
          if (method === 'HEAD') return new Response(null, { headers: { 'Content-Range': fallback } })
          if (range === 'error') return Response.json({ message: 'failed' }, { status: 400 })
          return Response.json([
            { id: 'a', potential_invoice_id: 'i', date: '2026-04-01', amount: 100 },
            { id: 'b', potential_invoice_id: 'deleted', date: '2026-03-31', amount: 200 },
          ], { headers: range ? { 'Content-Range': range } : {} })
        }
        if (table === 'invoices' && method === 'GET') return Response.json([{ id: 'i', total: 100 }])
        return new Response(null, { headers: { 'Content-Range': table === 'transactions' ? '0-0/50' : '*/0' } })
      },
    },
  })
  return { client, hints, methods, companies }
}

const head = {
  company_id: 'eq.company', is_business: 'is.null', is_ignored: 'eq.false',
  or: '(potential_invoice_id.not.is.null,potential_supplier_invoice_id.not.is.null)',
  method: 'HEAD', prefer: 'count=exact', select: 'id',
}

it('keeps the counts-only API head-only and excludes suggested matches from the total', async () => {
  const db = setup(null)
  const worklist = await getWorklistCounts(db.client, 'company')
  expect(Object.keys(worklist).sort()).toEqual(['counts', 'total'])
  expect(worklist.counts.suggested_match).toBe(17)
  expect(worklist.total).toBe(50)
  expect(db.hints).toEqual([head])
  expect(db.methods).toEqual(Array(8).fill('HEAD'))
})

it('counts all hints before the page limit and before dropping missing invoices', async () => {
  const db = setup('0-1/42')
  const { worklist, suggestedMatches } = await getDashboardWorklist(db.client, 'company', 2)
  expect(worklist.counts.suggested_match).toBe(42)
  expect(worklist.total).toBe(50)
  expect(suggestedMatches.map(row => row.transaction_id)).toEqual(['a'])
  expect(db.hints).toEqual([expect.objectContaining({ method: 'GET', limit: '2', prefer: 'count=exact' })])
  expect(new Set(db.companies)).toEqual(new Set(['eq.company']))
})

it.each([null, '0-1/*', '0-1/1', '0-1/-1', '0-1/9007199254740992', 'error'])(
  'uses an exact standalone count after an invalid total or list failure (%s)', async range => {
    const db = setup(range)
    const { worklist, suggestedMatches } = await getDashboardWorklist(db.client, 'company', 2)
    expect(db.hints).toEqual([expect.objectContaining({ method: 'GET' }), head])
    expect(worklist.counts.suggested_match).toBe(17)
    expect(worklist.total).toBe(50)
    expect(suggestedMatches.map(row => row.transaction_id)).toEqual(range === 'error' ? [] : ['a'])
  },
)

it('keeps valid suggestions if the fallback also returns an unknown total', async () => {
  const db = setup(null, '*/*')
  const { worklist, suggestedMatches } = await getDashboardWorklist(db.client, 'company', 2)
  expect(worklist.counts.suggested_match).toBe(0)
  expect(suggestedMatches.map(row => row.transaction_id)).toEqual(['a'])
  expect(db.hints).toHaveLength(2)
})
