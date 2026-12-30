import { expect, it, vi } from 'vitest'
import type { ExtensionContext } from '@/lib/extensions/types'
import { createQueuedMockSupabase } from '@/tests/helpers'
import { skatteverketExtension } from '../index'

vi.mock('@/lib/platform/entitlements', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/platform/entitlements')>(),
  checkFeatureAccess: async () => ({ allowed: true }),
}))

const row = { id: 'tx', status: 'booked', transaktionsdatum: '2025-03-01',
  transaktionstext: 'Inbetalning', belopp_skatteverket: 5, journal_entry_id: null }
const line = (n: number) => ({
  id: 'line-' + n, debit_amount: 5, credit_amount: 0,
  journal_entries: { id: 'voucher-' + n, status: 'posted', entry_date: '2025-03-01' },
})
function fixture() {
  const { supabase, enqueue } = createQueuedMockSupabase()
  const ctx = { supabase, companyId: 'company' } as unknown as ExtensionContext
  const get = skatteverketExtension.apiRoutes!.find(r => r.path === '/skattekonto/transaktioner')!.handler
  const read = () => get(new Request('http://127.0.0.1/skattekonto/transaktioner?from=2025-03-01'), ctx)
  return { enqueue, read }
}

it('groups all transactions even across a short page ending on the same date', async () => {
  const { enqueue, read } = fixture()
  const booked = Array.from({ length: 350 }, (_, i) => ({ ...row, journal_entry_id: 'linked', id: 'tx-' + i }))
  enqueue({ count: 352, data: booked })
  enqueue({ count: 352, data: [
    { ...row, id: 'overdue', status: 'upcoming', forfallodatum: '2025-03-01' },
    { ...row, id: 'upcoming', status: 'upcoming', forfallodatum: '2099-12-01' },
  ] })
  const response = await read()
  expect(response.status).toBe(200)
  const { data } = await response.json()
  expect(data.booked).toHaveLength(350)
  expect(data.overdue).toMatchObject([{ id: 'overdue' }])
  expect(data.upcoming).toMatchObject([{ id: 'upcoming' }])
})

it.each([
  { data: [], count: 2 },
  { data: [row], count: 2 },
  { data: [{ ...row, id: 'second' }], count: 3 },
  { data: null, error: { message: 'timeout' } },
])('rejects a partial result and retries from the start %#', async failed => {
  const { enqueue, read } = fixture()
  const booked = { ...row, journal_entry_id: 'linked' }
  enqueue({ count: 2, data: [booked] })
  enqueue(failed)
  enqueue({ count: 1, data: [booked] })
  const response = await read()
  expect(response.status).toBe(503)
  expect(await response.json()).not.toHaveProperty('data')
  expect(await (await read()).json()).toMatchObject({ data: { booked: [booked] } })
})

it('does not suggest a single match when the second page contains an equal candidate', async () => {
  const { enqueue, read } = fixture()
  enqueue({ count: 1, data: [row] })
  enqueue({ count: 2, data: [line(1)] })
  enqueue({ count: 2, data: [line(2)] })
  enqueue({ count: 0, data: [] })
  expect(await (await read()).json()).toMatchObject({ data: { booked: [{ match_suggestion: null }] } })
})

it('does not suggest a match already linked on the next page', async () => {
  const { enqueue, read } = fixture()
  enqueue({ count: 1, data: [row] })
  enqueue({ count: 2, data: [line(1), { ...line(2), debit_amount: 50 }] })
  enqueue({ count: 2, data: [{ id: 'other', journal_entry_id: 'voucher-2' }] })
  enqueue({ count: 2, data: [{ id: 'linked', journal_entry_id: 'voucher-1' }] })
  expect(await (await read()).json()).toMatchObject({ data: { booked: [{ match_suggestion: null }] } })
})

it.each(['2026-03-31T22:15:00Z', '2026-12-31T23:15:00Z'])(
  'uses Stockholm midnight for overdue transactions at %s', async now => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(new Date(now))
      const { enqueue, read } = fixture()
      enqueue({ count: 1, data: [{ ...row, status: 'upcoming', forfallodatum: now.slice(0, 10) }] })
      const { data } = await (await read()).json()
      expect(data.overdue).toMatchObject([{ id: 'tx' }])
      expect(data.upcoming).toEqual([])
    } finally {
      vi.useRealTimers()
    }
  },
)
