import { createClient } from '@supabase/supabase-js'
import { expect, it } from 'vitest'
import { encodeSieToPc8, generateSIEExport } from '../sie-export'

// SIE_VOLUME_ROWS=100000 node_modules/.bin/vitest run lib/reports/__tests__/sie-current-volume.test.ts
// The client generates real PostgREST requests. Only transport is simulated.
// Build one page at a time so the fixture never holds a second full ledger.
const total = Number(process.env.SIE_VOLUME_ROWS || 2001)
const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const timestamp = '2025-01-02T03:04:05.000000+00:00'
const period = { id: id(1), period_start: '2025-01-01', period_end: '2025-12-31', opening_balance_entry_id: null }

function select(columns: string, row: Record<string, unknown>) {
  if (columns === '*') return row
  return Object.fromEntries(columns.split(',').map(key => [key, row[key]]))
}

function voucher(n: number, header: string, line: string) {
  const entry = select(header, {
    id: id(n), company_id: id(2), user_id: id(3), fiscal_period_id: period.id,
    voucher_series: 'B', voucher_number: n, entry_date: '2025-01-02', description: 'Försäljning ' + n,
    source_type: 'manual', source_id: null, status: 'posted', committed_at: timestamp, created_at: timestamp,
    updated_at: timestamp, notes: null, attachment_urls: null, reversed_by_id: null, reverses_id: null,
    correction_of_id: null, source_voucher_series: null, source_voucher_number: null,
  })
  const lines = [['1930', 125, 0], ['3001', 0, 100], ['2611', 0, 25]].map(
    ([account_number, debit_amount, credit_amount], sort_order) => select(line, {
      id: id(n * 3 + sort_order), journal_entry_id: id(n), account_id: null, account_number, debit_amount,
      credit_amount, cost_center: null, project: null, line_description: sort_order === 0 ? 'Insättning' : null,
      currency: 'SEK', amount_in_currency: null, exchange_rate: null, tax_code: null, dimensions: null,
      sort_order, created_at: timestamp,
    }),
  )
  return { ...entry, lines, line_count: [{ count: lines.length }] }
}

it('F17 limits the current-year voucher payload and checks every exported transaction', async () => {
  let pages = 0
  let keyPages = 0
  let bytes = 0
  const client = createClient('http://127.0.0.1:1', 'local-test', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async input => {
      const url = new URL(String(input))
      const q = url.searchParams
      const table = url.pathname.split('/').at(-1)
      if (table === 'fiscal_periods') return Response.json(q.has('id') ? period : [])
      if (table !== 'journal_entries') return Response.json([], { headers: { 'Content-Range': '*/0' } })
      const fields = q.get('select')?.match(/^(.+),lines:journal_entry_lines\(([^)]+)\),line_count:journal_entry_lines\(count\)$/)
      const offset = Number(q.get('offset'))
      const first = fields ? Number(q.getAll('voucher_number')[0].slice(4)) : 1
      const last = fields ? Number(q.getAll('voucher_number')[1].slice(4)) : total
      if (fields && (q.get('voucher_series') !== 'eq.B' || last - first >= 1000)) throw new Error('Unbounded embedded query')
      const count = last - first + 1
      const length = Math.min(Number(q.get('limit')), count - offset)
      const rows = Array.from({ length }, (_, i) => {
        const n = first + offset + i
        return fields ? voucher(n, fields[1], fields[2]) : { id: id(n), voucher_series: 'B', voucher_number: n }
      })
      const payload = JSON.stringify(rows)
      bytes += Buffer.byteLength(payload)
      if (fields) pages++
      else keyPages++
      return new Response(payload, { headers: { 'Content-Range': `${offset}-${offset + length - 1}/${count}` } })
    } },
  })
  const start = performance.now()
  const sie = await generateSIEExport(client, id(2), {
    fiscal_period_id: period.id, company_name: 'Test AB', org_number: null, program_name: 'Test',
  })
  const file = encodeSieToPc8(sie)
  const ms = Math.round(performance.now() - start)
  let position = sie.indexOf('#VER ')
  for (let n = 1; n <= total; n++) {
    const expected = [
      `#VER "B" ${n} 20250102 "Försäljning ${n}"`, '{',
      '\t#TRANS 1930 {} 125.00 20250102 "Insättning"',
      '\t#TRANS 3001 {} -100.00 20250102',
      '\t#TRANS 2611 {} -25.00 20250102', '}', '',
    ].join('\r\n')
    if (!sie.startsWith(expected, position)) throw new Error('Wrong or missing voucher ' + n)
    position += expected.length
  }
  expect(sie.slice(position)).toBe(
    `#UB 0 1930 ${125 * total}.00\r\n#UB 0 2611 -${25 * total}.00\r\n#RES 0 3001 -${100 * total}.00\r\n`,
  )
  expect(keyPages).toBe(pages)
  expect(pages).toBe(Math.ceil(total / 1000))
  if (process.env.SIE_VOLUME_ROWS) process.stdout.write(JSON.stringify({ total, pages, keyPages, bytes, pc8: file.length, ms }) + "\n")
  // Under 1 KiB of uncompressed JSON per three-line voucher in this fixture.
  expect(bytes).toBeLessThan(1024 * total)
}, 120000)
