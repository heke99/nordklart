import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  calculateSarskildLoneskatt,
  SLP_RATE,
} from '../tax-provision/sarskild-loneskatt-calculator'

vi.mock('server-only', () => ({}))

function makeSupabaseWithPensionLines(
  rows: Array<{ debit_amount: number; credit_amount: number; account_number?: string }>,
  adjustments: Array<{ field_code: string; amount: number; requires_review?: boolean; approved_at?: string }> = [],
) {
  const sums = new Map<string, { account_number: string; debit: number; credit: number }>()
  for (const row of rows) {
    const key = row.account_number ?? '7410'
    const sum = sums.get(key) ?? { account_number: key, debit: 0, credit: 0 }
    sum.debit += row.debit_amount
    sum.credit += row.credit_amount
    sums.set(key, sum)
  }
  const mock = {
    rpc: vi.fn().mockResolvedValue({ data: [...sums.values()] }),
    from: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(),
    order: vi.fn().mockResolvedValue({ data: adjustments }),
  }
  return mock as typeof mock & Parameters<typeof calculateSarskildLoneskatt>[0]
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('calculateSarskildLoneskatt', () => {
  it('applies 24.26% to pension costs and posts 7533/2514', async () => {
    const supabase = makeSupabaseWithPensionLines([
      { debit_amount: 50_000, credit_amount: 0 },
      { debit_amount: 30_000, credit_amount: 0 },
    ])

    const result = await calculateSarskildLoneskatt(supabase, 'co', 'fp')

    expect(result).not.toBeNull()
    // base = 80_000, × 0.2426 = 19_408
    expect(result!.amount).toBe(19_408)
    expect(result!.lines[0].account_number).toBe('7533')
    expect(result!.lines[1].account_number).toBe('2514')
  })

  it('returns null when there are no pension costs', async () => {
    const supabase = makeSupabaseWithPensionLines([])
    const result = await calculateSarskildLoneskatt(supabase, 'co', 'fp')
    expect(result).toBeNull()
  })

  it('honors manual adjustment for pensionsavsättning on 2210', async () => {
    const supabase = makeSupabaseWithPensionLines([])
    const result = await calculateSarskildLoneskatt(supabase, 'co', 'fp', {
      manualAdjustment: 100_000,
    })
    expect(result).not.toBeNull()
    // 100_000 × 0.2426 = 24_260
    expect(result!.amount).toBe(24_260)
  })

  it('nets debits against credits (refund of pension premium reduces base)', async () => {
    const supabase = makeSupabaseWithPensionLines([
      { debit_amount: 50_000, credit_amount: 0 },
      { debit_amount: 0, credit_amount: 10_000 },
    ])
    const result = await calculateSarskildLoneskatt(supabase, 'co', 'fp')
    expect(result).not.toBeNull()
    // base = 40_000, × 0.2426 = 9_704
    expect(result!.amount).toBe(9_704)
  })

  it('exposes the SLP rate constant', () => {
    expect(SLP_RATE).toBe(0.2426)
  })
})

describe('T8 reconciliation', () => {
  const premium = { debit_amount: 100_000, credit_amount: 0 }
  const booked = (debit_amount: number) => ({ account_number: '7533', debit_amount, credit_amount: 0 })
  const approved = (field_code: string, amount: number) => ({ field_code, amount, requires_review: true, approved_at: '2026-06-01' })
  const calculate = (db: ReturnType<typeof makeSupabaseWithPensionLines>) => calculateSarskildLoneskatt(db, 'co', 'fp')

  it('uses net 7533, not 2514 or closing entries, even without projected inputs', async () => {
    const db = makeSupabaseWithPensionLines([premium, booked(24_260),
      { account_number: '2514', debit_amount: 0, credit_amount: 50_000 },
    ])
    expect(await calculate(db)).toBeNull()
    expect(db.rpc).toHaveBeenCalledWith('account_period_sums', expect.objectContaining({
      p_company_id: 'co', p_fiscal_period_id: 'fp', p_exclude_source_types: ['year_end', 'year_end_closing'],
    }), { count: 'exact' })
    expect(db.from).toHaveBeenCalledWith('tax_declaration_adjustments')
    expect(db.eq).toHaveBeenCalledWith('declaration_type', 'INK2')
    const result = await calculate(makeSupabaseWithPensionLines([premium, booked(24_260),
      { account_number: '7533', debit_amount: 0, credit_amount: 4_260.35 },
    ]))
    expect(result?.amount).toBe(4_260.35)
    expect(result?.warnings.length).toBeGreaterThan(0)
  })

  it('uses the approved basis, not the premium or the separate cost disclosure', async () => {
    const result = await calculate(makeSupabaseWithPensionLines([premium, booked(10_000)], [
      approved('7132', 80_000), approved('8022', 120_000),
    ]))
    expect(result).toMatchObject({ amount: 9_408, warnings: [], computation: { base: 80_000, basisSource: 'INK2' } })
    expect(await calculate(makeSupabaseWithPensionLines([premium], [approved('7133', 10_000)]))).toBeNull()
  })

  it('does not post uncertain amounts or reverse excess tax automatically', async () => {
    for (const db of [
      makeSupabaseWithPensionLines([premium, booked(25_000)]),
      makeSupabaseWithPensionLines([premium, booked(1)], [approved('7133', 200)]),
      makeSupabaseWithPensionLines([{ debit_amount: 0, credit_amount: 100 }]),
      makeSupabaseWithPensionLines([premium], [approved('8022', 200)]),
      makeSupabaseWithPensionLines([premium], [{ field_code: '7132', amount: 400, requires_review: true }]),
      makeSupabaseWithPensionLines([premium], [approved('7132', 100), approved('7133', 200)]),
    ]) {
      const result = await calculate(db)
      expect(result).toMatchObject({ amount: 0, lines: [] })
      expect(result?.warnings.length).toBeGreaterThan(0)
    }
  })
})
