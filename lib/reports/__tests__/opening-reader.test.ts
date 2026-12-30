import { expect, it, vi } from 'vitest'
import { createOpeningBalanceReader } from '../opening-balances'

it('shares a pending IB for one page and isolates month changes, companies and broken fiscal years', async () => {
  const rpc = vi.fn(async () => ({ data: [{ account_number: '1930', debit: '123.45', credit: 0 }] }))
  const db = { rpc } as never
  const read = createOpeningBalanceReader()
  const year = { period_start: '2025-07-01', opening_balance_entry_id: null }
  const [m, y] = await Promise.all([read(db, 'a', year), read(db, 'a', { ...year })])
  expect(rpc).toHaveBeenCalledTimes(1)
  m.balances.get('1930')!.debit += 50
  expect(y.balances.get('1930')?.debit).toBe(123.45)
  await read(db, 'b', year)
  await read(db, 'a', { ...year, period_start: '2026-07-01' })
  await createOpeningBalanceReader()(db, 'a', year)
  expect(rpc).toHaveBeenCalledTimes(4)
})
