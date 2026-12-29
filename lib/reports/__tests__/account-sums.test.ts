import { describe, it, expect, vi } from 'vitest'
import { fetchAccountSums } from '../account-sums'

describe('fetchAccountSums', () => {
  it('uses the database aggregate and never fetches rows', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: [{ account_number: '1930', debit: '1500.50', credit: 200 }], error: null })
    const fallback = vi.fn()
    const sums = await fetchAccountSums(
      { rpc } as never,
      { companyId: 'c', fiscalPeriodId: 'fp', excludeSourceTypes: ['year_end', 'year_end_closing'], excludeEntryId: 'ob' },
      fallback,
    )
    expect(sums.get('1930')).toEqual({ debit: 1500.5, credit: 200 })
    expect(fallback).not.toHaveBeenCalled()
    expect(rpc).toHaveBeenCalledWith('account_period_sums', expect.objectContaining({
      p_company_id: 'c', p_fiscal_period_id: 'fp', p_exclude_entry_id: 'ob', p_exclude_source_types: ['year_end', 'year_end_closing'],
    }), { count: 'exact' })
  })

  it('sums rows when the aggregate is not available', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: 'PGRST202' } })
    const sums = await fetchAccountSums({ rpc } as never, { companyId: 'c', fiscalPeriodId: 'fp' }, async () => [
      { account_number: '3001', debit_amount: 0, credit_amount: '1000' },
      { account_number: '3001', debit_amount: null, credit_amount: 250 },
    ])
    expect(sums.get('3001')).toEqual({ debit: 0, credit: 1250 })
  })
})

it('F125 prevents a partial result when the reversal lookup fails', async () => {
  const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: '57014' } })
  const fallback = vi.fn()
  await expect(fetchAccountSums({ rpc } as never,
    { companyId: 'c', fiscalPeriodId: 'fp', excludeSourceTypes: ['year_end'] }, fallback,
  )).rejects.toThrow('vändningar')
  expect(fallback).not.toHaveBeenCalled()
})

it('uses only one fresh snapshot after a booking changes balances without changing account count', async () => {
  const before = Array.from({ length: 1001 }, (_, index) => ({
    account_number: String(1000 + index), debit: 0, credit: 0,
  }))
  const after = before.map(row => ({ ...row }))
  after[0].debit = 123.45
  after[1000].credit = 123.45
  const rpc = vi.fn()
    .mockResolvedValueOnce({ data: before.slice(0, 1000), count: 1001 })
    .mockResolvedValueOnce({ data: after })
  const fallback = vi.fn()
  const sums = await fetchAccountSums({ rpc } as never, {
    companyId: 'c', fiscalPeriodId: 'fp', fromDate: '2026-01-01', toDate: '2026-02-01',
    excludeEntryId: 'ob', excludeSourceTypes: ['year_end', 'year_end_closing'],
  }, fallback)
  expect(sums.size).toBe(1001)
  expect(sums.get('1000')?.debit).toBe(123.45)
  expect(sums.get('2000')?.credit).toBe(123.45)
  expect(rpc).toHaveBeenCalledTimes(2)
  expect(rpc).toHaveBeenLastCalledWith('account_period_sums_snapshot', rpc.mock.calls[0][1])
  expect(fallback).not.toHaveBeenCalled()
})

const account = { account_number: '1930', debit: 100, credit: 0 }
it.each([
  { data: [account] },
  { data: [account, account] },
  { data: [account, { account_number: '3001', debit: null, credit: 100 }] },
  { data: null, error: { code: 'PGRST202' } },
  { data: [], error: { code: '57014' } },
])('rejects incomplete or invalid snapshots without reading pages or falling back (%#)', async snapshot => {
  const rpc = vi.fn().mockResolvedValueOnce({ data: [account], count: 2 }).mockResolvedValueOnce(snapshot)
  const fallback = vi.fn()
  await expect(fetchAccountSums({ rpc } as never, { companyId: 'c', fiscalPeriodId: 'fp' }, fallback))
    .rejects.toThrow('kontosummor')
  expect(rpc).toHaveBeenCalledTimes(2)
  expect(fallback).not.toHaveBeenCalled()
})

it('rejects multi-page legacy rows when the aggregate is missing', async () => {
  const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: 'PGRST202' } })
  const line = { account_number: '1930', debit_amount: 1, credit_amount: 0 }
  await expect(fetchAccountSums({ rpc } as never, { companyId: 'c', fiscalPeriodId: 'fp' },
    async () => Array(1000).fill(line),
  )).rejects.toThrow('samtidigt')
})

it('stops when PostgREST cannot confirm the exact count', async () => {
  const rpc = vi.fn().mockResolvedValue({ data: [], count: null, error: null })
  await expect(fetchAccountSums({ rpc } as never, { companyId:'c', fiscalPeriodId:'fp' }, vi.fn()))
    .rejects.toThrow('Antalet kontosummor')
})
