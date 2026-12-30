import { createClient } from '@supabase/supabase-js'
import { expect, it } from 'vitest'
import { generateSIEExport } from '../sie-export'

const limit = 350
const options = { fiscal_period_id: 'period', company_name: 'Test AB', org_number: null }
const period = { id: 'period', period_start: '2025-01-01', period_end: '2025-12-31' }

// Exercise the Supabase client's actual Prefer and Range handling without a network.
function cappedClient(tables: Record<string, unknown[]>, explicitOpening = false) {
  return createClient('http://127.0.0.1:1', 'local-test', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input, init) => {
      const url = new URL(String(input))
      const table = url.pathname.split('/').at(-1)!
      const params = url.searchParams
      if (table === 'fiscal_periods') {
        return Response.json(params.has('id')
          ? { ...period, opening_balance_entry_id: explicitOpening ? 'ob' : null }
          : [])
      }
      const rows = tables[table] ?? []
      const offset = Number(params.get('offset') ?? 0)
      const size = Math.min(Number(params.get('limit') ?? limit), limit)
      const page = rows.slice(offset, offset + size)
      const counted = new Headers(init?.headers).get('prefer')?.includes('count=exact')
      const range = page.length ? `${offset}-${offset + page.length - 1}` : '*'
      const data = table === 'journal_entries'
        ? page.map(row => {
            const entry = row as { lines: unknown[] }
            const countedLines = params.get('select')?.includes('line_count:journal_entry_lines(count)')
            return { ...entry, lines: entry.lines.slice(0, limit),
              line_count: countedLines ? [{ count: entry.lines.length }] : undefined }
          })
        : page
      return Response.json(data, { headers: { 'content-range': `${range}/${counted ? rows.length : '*'}` } })
    } },
  })
}

function voucher(n: number, length = 2) {
  return {
    id: 'v' + n, voucher_number: n, entry_date: '2025-06-02', description: 'Sale',
    lines: Array.from({ length }, (_, i) => ({
      id: 'l' + i, account_number: i % 2 ? '3001' : '1930',
      debit_amount: i % 2 ? 0 : 1, credit_amount: i % 2 ? 1 : 0,
    })),
  }
}

it('exports 351 vouchers even if a gateway serves only 350 at a time', async () => {
  const client = cappedClient({ journal_entries: Array.from({ length: 351 }, (_, i) => voucher(i + 1)) })
  const sie = await generateSIEExport(client, 'company', options)
  expect(sie.match(/#VER /g)?.length).toBe(351)
  expect(sie).toContain('#RES 0 3001 -351.00')
})

it('recovers all 352 lines even when the first 350 are balanced', async () => {
  const entry = voucher(1, 352)
  const client = cappedClient({ journal_entries: [entry], journal_entry_lines: entry.lines })
  const sie = await generateSIEExport(client, 'company', options)
  expect(sie.match(/#TRANS /g)?.length).toBe(352)
  expect(sie).toContain('#UB 0 1930 176.00')
})

it('rejects a balanced but incomplete re-read of a wide voucher', async () => {
  const entry = voucher(1, 352)
  const client = cappedClient({ journal_entries: [entry], journal_entry_lines: entry.lines.slice(0, 350) })
  await expect(generateSIEExport(client, 'company', options)).rejects.toThrow(/verifikationsrader/)
})

it.each([true, false])('keeps all 351 opening balances with explicit voucher = %s', async explicit => {
  const balances = Array.from({ length: 351 }, (_, i) => ({
    id: 'line' + i, account_number: i === 350 ? '2440' : String(1000 + i),
    debit: i === 350 ? 0 : 1, credit: i === 350 ? 350 : 0,
  }))
  const client = cappedClient(explicit
    ? { journal_entry_lines: balances.map(row => ({ ...row, debit_amount: row.debit, credit_amount: row.credit })) }
    : { compute_prior_opening_balances: balances }, explicit)
  const sie = await generateSIEExport(client, 'company', options)
  expect(sie.match(/#IB /g)?.length).toBe(351)
  expect(sie).toContain('#UB 0 2440 -350.00')
})
