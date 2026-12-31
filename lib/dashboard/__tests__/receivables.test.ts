import { createClient } from '@supabase/supabase-js'
import { expect, it } from 'vitest'
import { dashboardReceivables } from '../receivables'

const invoice = {
  total: 25, paid_amount: 15, remaining_amount: 10, currency: 'SEK', status: 'partially_paid',
  total_sek: null, exchange_rate: null, ore_rounding: false,
}
function read(pages: (object[] | null)[], total: number) {
  const calls: URLSearchParams[] = []
  const client = createClient('http://localhost:58431', 'local-test', {
    global: { fetch: async input => {
      const url = new URL(String(input))
      calls.push(url.searchParams)
      const page = pages.shift()
      if (!page) return Response.json({ message: 'unavailable' }, { status: 400 })
      return Response.json(page, { headers: { 'Content-Range': calls.length === 1 ? '*/' + total : '*/*' } })
    } },
  })
  return { calls, result: dashboardReceivables(client, 'A', Promise.resolve({ ore_rounding: true })) }
}

it('counts 1001 invoices and shows only the outstanding booked SEK for overdue invoices', async () => {
  const first = Array.from({ length: 1000 }, (_, i) => ({ ...invoice, id: String(1000 + i) }))
  const last = { ...invoice, id: '2000', status: 'overdue', currency: 'EUR', total_sek: 275, exchange_rate: 12 }
  const { calls, result } = read([first, [last]], 1001)
  expect(await result).toEqual({
    unpaidInvoicesCount: 1001, unpaidInvoicesTotal: 10110, overdueInvoicesCount: 1, overdueInvoicesTotal: 110,
  })
  expect(calls).toHaveLength(2)
  for (const params of calls) {
    expect(params.get('company_id')).toBe('eq.A')
    expect(params.get('credited_invoice_id')).toBe('is.null')
    expect(params.get('document_type')).toBe('eq.invoice')
    expect(params.get('status')).toBe('in.(sent,overdue,partially_paid,disputed,collection_ready)')
    expect(params.get('order')).toBe('id.asc')
  }
  expect(calls[1].get('id')).toBe('gt.1999')
})

it('handles no invoices and a gateway with a smaller page limit', async () => {
  expect(await read([[]], 0).result).toMatchObject({ unpaidInvoicesCount: 0, unpaidInvoicesTotal: 0 })
  const a = { ...invoice, id: 'a', remaining_amount: 1.49 }
  const b = { ...invoice, id: 'b', remaining_amount: 1.49, ore_rounding: null }
  expect(await read([[a], [b]], 2).result).toMatchObject({ unpaidInvoicesTotal: 2.49 })
})

it('hides partial results on a late failure, lost or repeated row, extra invoice or missing FX rate', async () => {
  const a = { ...invoice, id: 'a' }
  const b = { ...invoice, id: 'b' }
  for (const page of [null, [], [a], [b, { ...b, id: 'c' }], [{ ...b, currency: 'EUR' }]]) {
    expect(await read([[a], page], 2).result).toEqual({ error: expect.any(String) })
  }
})
