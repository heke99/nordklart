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

it.each(['complete', 'changed', 'empty', 'duplicate', 'error'] as const)(
  'restarts a capped aggregate in stable account order and rejects inconsistent pages (%s)', async mode => {
    const rows = Array.from({ length: 1001 }, (_, index) => ({
      account_number: String(1000 + index), debit: index + 0.25, credit: 0,
    }))
    const page = vi.fn((from: number, to: number) => ({
      data: from === 0 ? rows.slice(from, to + 1)
        : mode === 'empty' ? [] : mode === 'duplicate' ? [rows[0]] : rows.slice(from,to + 1),
      error: from && mode === 'error' ? { code: '57014' } : null,
      count: from && mode === 'changed' ? 1002 : 1001,
    }))
    const order = vi.fn(() => ({ range: page }))
    const rpc = vi.fn().mockReturnValue({ order })
      .mockResolvedValueOnce({ data: rows.slice(1).reverse(), count: 1001 })
    const fallback = vi.fn()
    const result = fetchAccountSums({ rpc } as never, { companyId:'c', fiscalPeriodId:'fp' }, fallback)
    if (mode === 'complete') {
      const sums = await result
      expect(sums.size).toBe(1001)
      expect(sums.get('1000')?.debit).toBe(0.25)
      expect(sums.get('2000')?.debit).toBe(1000.25)
    } else await expect(result).rejects.toThrow()
    expect(order).toHaveBeenCalledWith('account_number')
    expect(page.mock.calls).toEqual([[0,999],[1000,1000]])
    expect(fallback).not.toHaveBeenCalled()
  },
)

it('stops when PostgREST cannot confirm the exact count', async () => {
  const rpc = vi.fn().mockResolvedValue({ data: [], count: null, error: null })
  await expect(fetchAccountSums({ rpc } as never, { companyId:'c', fiscalPeriodId:'fp' }, vi.fn()))
    .rejects.toThrow('Antalet kontosummor')
})
