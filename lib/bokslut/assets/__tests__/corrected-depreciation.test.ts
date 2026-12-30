import { describe, expect, it, vi } from 'vitest'
import type { Asset } from '@/types'
import { proposeAnnualPostings } from '../depreciation-engine'
import { disposeAsset } from '../asset-service'
import { commitAssetDisposal } from '../commit-asset-disposal'
import { makeSupabaseForDispose } from './depreciation-fixture'

vi.mock('../commit-asset-disposal', () => ({
  commitAssetDisposal: vi.fn().mockResolvedValue({ asset: {}, disposal_entry: {} }),
}))
vi.mock('@/lib/bookkeeping/engine', () => ({ createDraftEntry: vi.fn() }))
vi.mock('@/lib/events', () => ({ eventBus: {} }))

const asset = {
  company_id: 'co', id: 'a', name: 'Dator', acquisition_date: '2025-01-01', acquisition_cost: 60_000,
  depreciation_method: 'declining_balance_30', category: 'computer', bas_asset_account: '1250',
  bas_accumulated_account: '1259', bas_expense_account: '7835', disposed_at: null, salvage_value: 0,
} as Asset
const entry = { id: 'v1', entry_date: '2025-12-31', status: 'reversed', reversed_by_id: 'v2' }
const schedules = [{ planned_depreciation: 12_000, entry }]
const reversal = { id: 'v2', entry_date: '2025-12-31', status: 'posted', reverses_id: 'v1' }
const correction = {
  id: 'v3', correction_of_id: 'v1', status: 'posted', entry_date: '2025-12-31',
  lines: [
    { account_number: '7835', debit_amount: 9000, credit_amount: 0 },
    { account_number: '1259', debit_amount: 0, credit_amount: 9000 },
  ],
}

describe('Å4 – avskrivningsförslag och avyttring efter rättelse', () => {
  it('beräknar 30 % av det rättade bokförda värdet för följande år', async () => {
    const { supabase } = makeSupabaseForDispose(asset, schedules, [reversal, correction])
    const proposal = await proposeAnnualPostings(supabase, 'co', 'fp')
    expect(proposal.items[0]).toMatchObject({ amount: 15_300, netBookValueAfter: 35_700, existingJournalEntryId: null })
  })

  it('återställer avskrivningsunderlaget efter en ren vändning under det nya året', async () => {
    const { supabase } = makeSupabaseForDispose(asset, schedules, [{ ...reversal, entry_date: '2026-03-01' }])
    const proposal = await proposeAnnualPostings(supabase, 'co', 'fp')
    expect(proposal.items[0]).toMatchObject({ amount: 18_000, netBookValueAfter: 42_000, existingJournalEntryId: null })
  })

  it.each([2025, 2026])('erbjuder ingen dubbel avskrivning när rättelsen bokförts %i', async year => {
    const { supabase } = makeSupabaseForDispose(asset, schedules, [
      reversal, { ...correction, entry_date: `${year}-12-31` },
    ], year)
    const proposal = await proposeAnnualPostings(supabase, 'co', 'fp')
    expect(proposal.items[0]).toMatchObject({ amount: 9000, netBookValueAfter: 51_000, existingJournalEntryId: 'v3' })
  })

  it('stoppar en försäljning före rättelsedagen redan innan bokföringen', async () => {
    const { supabase } = makeSupabaseForDispose(asset, schedules, [
      reversal, { ...correction, entry_date: '2026-05-02' },
    ])
    const calls = vi.mocked(commitAssetDisposal).mock.calls.length
    await expect(disposeAsset(supabase, 'co', 'u', 'a', {
      disposed_at: '2026-05-01', disposed_proceeds: 50_000, fiscal_period_id: 'fp',
    })).rejects.toThrow('senaste bokförda avskrivning')
    expect(vi.mocked(commitAssetDisposal).mock.calls).toHaveLength(calls)
  })

  it('skickar rättad ackumulerad avskrivning och rätt försäljningsresultat till bokföringen', async () => {
    const { supabase } = makeSupabaseForDispose(asset, schedules, [reversal, correction])
    const result = await disposeAsset(supabase, 'co', 'u', 'a', {
      disposed_at: '2026-05-01', disposed_proceeds: 50_000, fiscal_period_id: 'fp',
    })
    expect(result.gain_or_loss).toBe(-1000)
    const call = vi.mocked(commitAssetDisposal).mock.calls.at(-1)!
    expect(call[6]).toBe(9000)
    expect(call[3].lines).toEqual(expect.arrayContaining([
      expect.objectContaining({ account_number: '1259', debit_amount: 9000 }),
      expect.objectContaining({ account_number: '7973', debit_amount: 1000 }),
    ]))
  })
})
