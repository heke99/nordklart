import { afterEach, expect, it, vi } from 'vitest'
import { GET as vat } from '@/app/api/reports/vat-declaration/ruta/[ruta]/sources/route'
import { GET as trial } from '@/app/api/reports/trial-balance/account/[accountNumber]/sources/route'
import { requireAuth } from '@/lib/auth/require-auth'
import { fetchTrialBalanceSources, fetchVatSources } from '../journal-sources'

vi.mock('@/lib/auth/require-auth', () => ({ requireAuth: vi.fn() }))
vi.mock('@/lib/company/context', () => ({ getActiveCompanyId: async () => 'company-1' }))
afterEach(() => vi.unstubAllGlobals())

const id = (i: number) => 'eeeeeeee-eeee-4eee-8eee-' + String(i).padStart(12, '0')
const period = new URLSearchParams({ periodType: 'monthly', year: '2026', period: '5' })

it.each(['vat', 'trial'])('loads every line in %s even with a smaller PostgREST cap and equal voucher numbers', async report => {
  const rows = Array.from({ length: 1003 }, (_, i) => ({
    id: id(i),
    debit_amount: 0,
    credit_amount: 1,
    journal_entries: {
      id: i === 1002 ? 'je-a' : 'je-b',
      voucher_number: 1, voucher_series: i === 1002 ? 'A' : 'B',
      entry_date: '2026-05-01', description: 'Prov',
    },
  }))
  const supabase = {
    from() {
      let selected = rows
      let limit = 0
      return {
        select() { return this }, in() { return this }, eq() { return this },
        gte() { return this }, lte() { return this }, or() { return this },
        maybeSingle: async () => ({ data: { account_number: '2611', account_name: 'Moms' } }),
        order(key: string) { expect(key).toBe('id'); return this },
        gt(key: string, value: string) {
          expect(key).toBe('id')
          selected = selected.filter(row => row.id > value)
          return this
        },
        limit(n: number) { limit = Math.min(n, 400); return this },
        then(done: (result: unknown) => void) {
          done({ data: selected.slice(0, limit), count: selected.length, error: null })
        },
      }
    },
  }
  vi.mocked(requireAuth).mockResolvedValue({ user: { id: 'user' }, supabase } as never)
  const cursors: (string | null)[] = []
  vi.stubGlobal('fetch', async (path: string) => {
    const url = new URL(path, 'http://localhost')
    cursors.push(url.searchParams.get('cursor'))
    if (report === 'trial') {
      expect(url.pathname).toBe('/api/reports/trial-balance/account/2611/sources')
      expect(url.searchParams.get('fiscal_period_id')).toBe('fp')
      return trial(new Request(url), { params: Promise.resolve({ accountNumber: '2611' }) })
    }
    expect(url.pathname).toBe('/api/reports/vat-declaration/ruta/10/sources')
    expect(url.searchParams.get('period')).toBe('5')
    return vat(new Request(url), { params: Promise.resolve({ ruta: '10' }) })
  })
  const result = await (report === 'vat' ? fetchVatSources('10', period) : fetchTrialBalanceSources('2611', 'fp'))
  expect(result.next_cursor).toBeNull()
  expect(cursors).toEqual([null, id(399), id(799)])
  expect(period.has('cursor')).toBe(false)
  expect(result.lines).toHaveLength(1003)
  expect(result.lines[0].voucher_series).toBe('A')
  expect(new Set(result.lines.map(row => row.journal_entry_line_id))).toEqual(new Set(rows.map(row => row.id)))
})

it.each(['truncated', 'duplicate', 'changed', 'error'])('rejects a %s page without caching a partial result', async mode => {
  const row = { journal_entry_line_id: id(1) }
  const response = vi.fn()
    .mockResolvedValueOnce(Response.json({ data: { lines: [row], next_cursor: id(1), remaining: 1 } }))
    .mockResolvedValueOnce(mode === 'error'
      ? Response.json({ error: { message: 'Avbrott' } }, { status: 500 })
      : Response.json({ data: {
          lines: mode === 'truncated' ? [] : [{ journal_entry_line_id: id(mode === 'duplicate' ? 1 : 2) }],
          next_cursor: null, remaining: mode === 'changed' ? 1 : 0,
        } }))
  vi.stubGlobal('fetch', response)
  await expect(fetchVatSources('10', period)).rejects.toThrow(mode === 'error' ? 'Avbrott' : 'Verifikationsrader')
  expect(response).toHaveBeenCalledTimes(2)
})
