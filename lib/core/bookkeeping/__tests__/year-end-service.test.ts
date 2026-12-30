import { describe, it, expect, vi, beforeEach } from 'vitest'
import { eventBus } from '@/lib/events/bus'
import { makeFiscalPeriod } from '@/tests/helpers'

// ============================================================
// Mock — separate client (no .then) from query builder (thenable)
// ============================================================

let resultIdx: number
let results: Array<{ data?: unknown; error?: unknown; count?: number | null }>

function makeBuilder() {
  const b: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'insert', 'update', 'delete', 'lte', 'gte', 'in', 'neq', 'not', 'or', 'order', 'limit', 'is']) {
    b[m] = vi.fn().mockReturnValue(b)
  }
  b.single = vi.fn().mockImplementation(async () => results[resultIdx++] ?? { data: null, error: null })
  b.maybeSingle = vi.fn().mockImplementation(async () => results[resultIdx++] ?? { data: null, error: null })
  b.then = (resolve: (v: unknown) => void) => resolve(results[resultIdx++] ?? { data: null, error: null })
  return b
}

function makeClient() {
  return {
    from: vi.fn().mockImplementation(() => makeBuilder()),
    rpc: vi.fn().mockImplementation(async () => results[resultIdx++] ?? { data: null, error: null }),
  }
}

vi.mock('@/lib/reports/continuity-check', () => ({
  validateBalanceContinuity: vi.fn().mockResolvedValue({ valid: true }),
}))

vi.mock('@/lib/reports/trial-balance', () => ({
  generateTrialBalance: vi.fn(),
}))

vi.mock('@/lib/reports/income-statement', () => ({
  generateIncomeStatement: vi.fn(),
}))

vi.mock('@/lib/bookkeeping/engine', () => ({
  createJournalEntry: vi.fn(),
  reverseEntry: vi.fn(),
}))

vi.mock('@/lib/bookkeeping/currency-revaluation', () => ({
  computeRevaluationSnapshotKey: vi.fn(() => 'fixture'),
  previewCurrencyRevaluation: vi.fn().mockResolvedValue({
    items: [],
    lines: [],
    closingRates: {},
    totalGain: 0,
    totalLoss: 0,
    netEffect: 0,
  }),
  executeCurrencyRevaluation: vi.fn().mockResolvedValue(null),
}))

vi.mock('../period-service', () => ({
  lockPeriod: vi.fn(),
  closePeriod: vi.fn(),
  createNextPeriod: vi.fn(),
  findNextPeriod: vi.fn().mockResolvedValue(null),
}))

import { executeYearEndClosing, validateYearEndReadiness, previewYearEndClosing } from '../year-end-service'
import { generateTrialBalance } from '@/lib/reports/trial-balance'
import { generateIncomeStatement } from '@/lib/reports/income-statement'
import { findNextPeriod } from '../period-service'

beforeEach(() => {
  vi.clearAllMocks()
  eventBus.clear()
  resultIdx = 0
  results = []
})

describe('validateYearEndReadiness', () => {
  // Helper: standard results for no-gap, single-series validation
  function noGapResults(period: ReturnType<typeof makeFiscalPeriod>, overrides: {
    draftCount?: number
    postedCount?: number
    revalCount?: number
    fxReceivables?: number
    fxPayables?: number
  } = {}) {
    return [
      { data: period, error: null },                                          // fetch period (.single)
      { data: null, error: null, count: overrides.draftCount ?? 0 },          // count drafts (thenable)
      { data: [{ voucher_series: 'A' }], error: null },                       // voucher_sequences (thenable)
      { data: [], error: null },                                              // detect_voucher_gaps RPC
      // no gaps → gap_explanations query skipped
      { data: { last_number: 10 }, error: null },                             // reconciliation: voucher_sequences.last_number (.single)
      { data: { voucher_number: 10 }, error: null },                          // reconciliation: journal_entries max (.maybeSingle)
      // trial balance mocked separately
      { data: null, error: null, count: overrides.postedCount ?? 5 },         // count posted (thenable)
      { data: null, error: null, count: overrides.revalCount ?? 0 },          // count revaluation (thenable)
      { data: null, error: null, count: overrides.fxReceivables ?? 0 },       // fx receivables (thenable)
      { data: null, error: null, count: overrides.fxPayables ?? 0 },          // fx payables (thenable)
    ]
  }

  it('blocks year-end readiness on a locked open period', async () => {
    results = noGapResults(makeFiscalPeriod({ is_closed: false, locked_at: '2025-12-31T23:59:59Z' }))
    vi.mocked(generateTrialBalance).mockResolvedValue({ rows: [], isBalanced: true } as never)
    const result = await validateYearEndReadiness(makeClient() as never, 'company-1', 'user-1', 'fp-1')
    expect(result.ready).toBe(false)
    expect(result.errors).toContain('Unlock the fiscal period before previewing or posting year-end closing')
  })

  it('returns errors when drafts exist', async () => {
    const period = makeFiscalPeriod({ id: 'fp-1', is_closed: false, closing_entry_id: null })
    results = noGapResults(period, { draftCount: 3, postedCount: 10 })

    vi.mocked(generateTrialBalance).mockResolvedValue({
      rows: [],
      isBalanced: true,
      totalDebit: 0,
      totalCredit: 0,
    } as never)

    const supabase = makeClient()
    const result = await validateYearEndReadiness(supabase as never, 'company-1', 'user-1', 'fp-1')
    expect(result.ready).toBe(false)
    expect(result.errors.some((e: string) => e.includes('draft'))).toBe(true)
  })

  it('returns errors when trial balance is unbalanced', async () => {
    const period = makeFiscalPeriod({ id: 'fp-1', is_closed: false, closing_entry_id: null })
    results = noGapResults(period)

    vi.mocked(generateTrialBalance).mockResolvedValue({
      rows: [],
      isBalanced: false,
      totalDebit: 10000,
      totalCredit: 9500,
    } as never)

    const supabase = makeClient()
    const result = await validateYearEndReadiness(supabase as never, 'company-1', 'user-1', 'fp-1')
    expect(result.ready).toBe(false)
    expect(result.trialBalanceBalanced).toBe(false)
    expect(result.errors.some((e: string) => e.includes('Trial balance'))).toBe(true)
  })

  it('returns error when period has not yet ended', async () => {
    const period = makeFiscalPeriod({
      id: 'fp-1',
      is_closed: false,
      closing_entry_id: null,
      period_end: '2099-12-31',
    })
    results = noGapResults(period)

    vi.mocked(generateTrialBalance).mockResolvedValue({
      rows: [],
      isBalanced: true,
      totalDebit: 0,
      totalCredit: 0,
    } as never)

    const supabase = makeClient()
    const result = await validateYearEndReadiness(supabase as never, 'company-1', 'user-1', 'fp-1')
    expect(result.ready).toBe(false)
    expect(result.errors.some((e: string) => e.includes('not yet ended'))).toBe(true)
  })

  it('warns on explained voucher gaps', async () => {
    const period = makeFiscalPeriod({ id: 'fp-1', is_closed: false, closing_entry_id: null })

    const builder = makeBuilder()
    const supabase = {
      from: vi.fn().mockImplementation(() => builder),
      rpc: vi.fn().mockResolvedValue({
        data: [{ gap_start: 5, gap_end: 7 }],
        error: null,
      }),
    }

    resultIdx = 0
    results = [
      { data: period, error: null },                                                                          // fetch period
      { data: null, error: null, count: 0 },                                                                  // count drafts
      { data: [{ voucher_series: 'A' }], error: null },                                                       // voucher_sequences
      // rpc for detect_voucher_gaps handled by custom mock
      { data: [{ voucher_series: 'A', gap_start: 5, gap_end: 7 }], error: null },                            // gap_explanations
      { data: { last_number: 10 }, error: null },                                                              // reconciliation: last_number
      { data: { voucher_number: 10 }, error: null },                                                           // reconciliation: max voucher
      { data: null, error: null, count: 5 },                                                                  // count posted
      { data: null, error: null, count: 0 },                                                                  // count revaluation
      { data: null, error: null, count: 0 },                                                                  // fx receivables
      { data: null, error: null, count: 0 },                                                                  // fx payables
    ]

    vi.mocked(generateTrialBalance).mockResolvedValue({
      rows: [],
      isBalanced: true,
      totalDebit: 10000,
      totalCredit: 10000,
    } as never)

    const result = await validateYearEndReadiness(supabase as never, 'company-1', 'user-1', 'fp-1')
    expect(result.warnings.some((w: string) => w.includes('documented'))).toBe(true)
    expect(result.voucherGaps).toHaveLength(1)
    expect(result.voucherGaps[0].series).toBe('A')
    expect(result.unexplainedGaps).toHaveLength(0)
    expect(result.ready).toBe(true)
  })

  it('blocks on unexplained voucher gaps', async () => {
    const period = makeFiscalPeriod({ id: 'fp-1', is_closed: false, closing_entry_id: null })

    const builder = makeBuilder()
    const supabase = {
      from: vi.fn().mockImplementation(() => builder),
      rpc: vi.fn().mockResolvedValue({
        data: [{ gap_start: 5, gap_end: 7 }],
        error: null,
      }),
    }

    resultIdx = 0
    results = [
      { data: period, error: null },                                           // fetch period
      { data: null, error: null, count: 0 },                                   // count drafts
      { data: [{ voucher_series: 'A' }], error: null },                        // voucher_sequences
      // rpc for detect_voucher_gaps handled by custom mock
      { data: [], error: null },                                               // gap_explanations — empty
      { data: { last_number: 10 }, error: null },                              // reconciliation: last_number
      { data: { voucher_number: 10 }, error: null },                           // reconciliation: max voucher
      { data: null, error: null, count: 5 },                                   // count posted
      { data: null, error: null, count: 0 },                                   // count revaluation
      { data: null, error: null, count: 0 },                                   // fx receivables
      { data: null, error: null, count: 0 },                                   // fx payables
    ]

    vi.mocked(generateTrialBalance).mockResolvedValue({
      rows: [],
      isBalanced: true,
      totalDebit: 10000,
      totalCredit: 10000,
    } as never)

    const result = await validateYearEndReadiness(supabase as never, 'company-1', 'user-1', 'fp-1')
    expect(result.ready).toBe(false)
    expect(result.errors.some((e: string) => e.includes('Unexplained voucher gap'))).toBe(true)
    expect(result.unexplainedGaps).toHaveLength(1)
    expect(result.unexplainedGaps[0]).toEqual({ gap_start: 5, gap_end: 7, series: 'A' })
  })

  it('detects gaps across multiple voucher series', async () => {
    const period = makeFiscalPeriod({ id: 'fp-1', is_closed: false, closing_entry_id: null })

    const builder = makeBuilder()
    let rpcCallCount = 0
    const supabase = {
      from: vi.fn().mockImplementation(() => builder),
      rpc: vi.fn().mockImplementation(() => {
        rpcCallCount++
        if (rpcCallCount === 1) {
          return Promise.resolve({ data: [{ gap_start: 3, gap_end: 3 }], error: null })
        }
        return Promise.resolve({ data: [{ gap_start: 1, gap_end: 2 }], error: null })
      }),
    }

    resultIdx = 0
    results = [
      { data: period, error: null },                                                    // fetch period
      { data: null, error: null, count: 0 },                                            // count drafts
      { data: [{ voucher_series: 'A' }, { voucher_series: 'B' }], error: null },        // voucher_sequences
      // rpc calls handled by custom mock
      { data: [], error: null },                                                         // gap_explanations — empty
      { data: { last_number: 5 }, error: null },                                         // reconciliation A: last_number
      { data: { voucher_number: 5 }, error: null },                                      // reconciliation A: max voucher
      { data: { last_number: 3 }, error: null },                                         // reconciliation B: last_number
      { data: { voucher_number: 3 }, error: null },                                      // reconciliation B: max voucher
      { data: null, error: null, count: 5 },                                            // count posted
      { data: null, error: null, count: 0 },                                            // count revaluation
      { data: null, error: null, count: 0 },                                            // fx receivables
      { data: null, error: null, count: 0 },                                            // fx payables
    ]

    vi.mocked(generateTrialBalance).mockResolvedValue({
      rows: [],
      isBalanced: true,
      totalDebit: 10000,
      totalCredit: 10000,
    } as never)

    const result = await validateYearEndReadiness(supabase as never, 'company-1', 'user-1', 'fp-1')
    expect(result.voucherGaps).toHaveLength(2)
    expect(result.voucherGaps[0]).toEqual({ gap_start: 3, gap_end: 3, series: 'A' })
    expect(result.voucherGaps[1]).toEqual({ gap_start: 1, gap_end: 2, series: 'B' })
    expect(result.unexplainedGaps).toHaveLength(2)
    expect(result.errors.some((e: string) => e.includes('series A'))).toBe(true)
    expect(result.errors.some((e: string) => e.includes('series B'))).toBe(true)
  })

  it('detects sequence counter mismatch (counter < actual)', async () => {
    const period = makeFiscalPeriod({ id: 'fp-1', is_closed: false, closing_entry_id: null })

    results = [
      { data: period, error: null },                                           // fetch period
      { data: null, error: null, count: 0 },                                   // count drafts
      { data: [{ voucher_series: 'A' }], error: null },                        // voucher_sequences
      { data: [], error: null },                                               // detect_voucher_gaps RPC
      // no gaps → gap_explanations skipped
      { data: { last_number: 5 }, error: null },                               // reconciliation: last_number (counter behind!)
      { data: { voucher_number: 10 }, error: null },                           // reconciliation: max voucher
      { data: null, error: null, count: 5 },                                   // count posted
      { data: null, error: null, count: 0 },                                   // count revaluation
      { data: null, error: null, count: 0 },                                   // fx receivables
      { data: null, error: null, count: 0 },                                   // fx payables
    ]

    vi.mocked(generateTrialBalance).mockResolvedValue({
      rows: [],
      isBalanced: true,
      totalDebit: 10000,
      totalCredit: 10000,
    } as never)

    const supabase = makeClient()
    const result = await validateYearEndReadiness(supabase as never, 'company-1', 'user-1', 'fp-1')
    expect(result.ready).toBe(false)
    expect(result.errors.some((e: string) => e.includes('Sequence counter integrity error'))).toBe(true)
    expect(result.sequenceMismatches).toHaveLength(1)
    expect(result.sequenceMismatches[0]).toEqual({ series: 'A', sequenceCounter: 5, actualMax: 10 })
  })

  it('warns when sequence counter is ahead of actual (burned numbers)', async () => {
    const period = makeFiscalPeriod({ id: 'fp-1', is_closed: false, closing_entry_id: null })

    results = [
      { data: period, error: null },                                           // fetch period
      { data: null, error: null, count: 0 },                                   // count drafts
      { data: [{ voucher_series: 'A' }], error: null },                        // voucher_sequences
      { data: [], error: null },                                               // detect_voucher_gaps RPC
      // no gaps → gap_explanations skipped
      { data: { last_number: 12 }, error: null },                              // reconciliation: last_number (counter ahead)
      { data: { voucher_number: 10 }, error: null },                           // reconciliation: max voucher
      { data: null, error: null, count: 5 },                                   // count posted
      { data: null, error: null, count: 0 },                                   // count revaluation
      { data: null, error: null, count: 0 },                                   // fx receivables
      { data: null, error: null, count: 0 },                                   // fx payables
    ]

    vi.mocked(generateTrialBalance).mockResolvedValue({
      rows: [],
      isBalanced: true,
      totalDebit: 10000,
      totalCredit: 10000,
    } as never)

    const supabase = makeClient()
    const result = await validateYearEndReadiness(supabase as never, 'company-1', 'user-1', 'fp-1')
    expect(result.ready).toBe(true) // warning, not blocking
    expect(result.warnings.some((w: string) => w.includes('Sequence counter ahead'))).toBe(true)
    expect(result.sequenceMismatches).toHaveLength(1)
  })

  it('warns (not errors) when next period already exists without IB', async () => {
    const period = makeFiscalPeriod({ id: 'fp-1', is_closed: false, closing_entry_id: null })
    results = noGapResults(period)

    vi.mocked(generateTrialBalance).mockResolvedValue({
      rows: [],
      isBalanced: true,
      totalDebit: 10000,
      totalCredit: 10000,
    } as never)

    vi.mocked(findNextPeriod).mockResolvedValueOnce({
      id: 'fp-2',
      name: 'FY 2025',
      opening_balance_entry_id: null,
    } as never)

    const supabase = makeClient()
    const result = await validateYearEndReadiness(supabase as never, 'company-1', 'user-1', 'fp-1')
    expect(result.ready).toBe(true)
    // Period name intentionally not interpolated into the warning — see
    // year-end-service for rationale. We assert on the stable English
    // substring instead.
    expect(result.warnings.some((w: string) => w.includes('Next fiscal period already exists'))).toBe(true)
  })

  it('defers an existing opening balance to the atomic database verification', async () => {
    const period = makeFiscalPeriod({ id: 'fp-1', is_closed: false, closing_entry_id: null })
    results = noGapResults(period)

    vi.mocked(generateTrialBalance).mockResolvedValue({
      rows: [],
      isBalanced: true,
      totalDebit: 10000,
      totalCredit: 10000,
    } as never)

    vi.mocked(findNextPeriod).mockResolvedValueOnce({
      id: 'fp-2',
      name: 'FY 2025',
      opening_balance_entry_id: 'ib-1',
    } as never)

    const supabase = makeClient()
    const result = await validateYearEndReadiness(supabase as never, 'company-1', 'user-1', 'fp-1')
    expect(result.ready).toBe(true)
    expect(result.warnings.some((warning: string) => warning.includes('verified and reused'))).toBe(true)
  })
})

describe('previewYearEndClosing', () => {
  it('includes staged adjustments without posting them', async () => {
    results = [
      { data: { entity_type: 'aktiebolag' }, error: null },
      {
        data: [{
          id: 'adjustment-1',
          adjustment_group: 'accrual',
          adjustment_kind: 'expense_accrual',
          stable_key: 'accrual:invoice-1',
          description: 'Upplupen kostnad',
          entry_date: '2024-12-31',
          reversal_date: '2025-01-01',
          journal_lines: [
            {
              account_number: '6990',
              debit_amount: 10000,
              credit_amount: 0,
              line_description: 'Upplupen kostnad',
            },
            {
              account_number: '2990',
              debit_amount: 0,
              credit_amount: 10000,
              line_description: 'Upplupen kostnad',
            },
          ],
          ruleset_version: 'se-year-end-2024-v1',
          status: 'approved',
          version: 1,
        }],
        error: null,
      },
      { data: { period_end: '2024-12-31' }, error: null },
    ]

    vi.mocked(generateIncomeStatement).mockResolvedValue({ net_result: 50000 } as never)
    vi.mocked(generateTrialBalance).mockResolvedValue({
      rows: [
        {
          account_number: '3001',
          account_name: 'Intäkter',
          account_class: 3,
          closing_debit: 0,
          closing_credit: 50000,
        },
      ],
      isBalanced: true,
      totalDebit: 0,
      totalCredit: 50000,
    } as never)

    const supabase = makeClient()
    const preview = await previewYearEndClosing(
      supabase as never,
      'company-1',
      'user-1',
      'fp-1',
    )

    expect(preview.netResult).toBe(40000)
    expect(preview.stagedEntries).toEqual([
      expect.objectContaining({
        id: 'adjustment-1',
        group: 'accrual',
        reversalDate: '2025-01-01',
      }),
    ])
    expect(supabase.rpc).not.toHaveBeenCalledWith('create_journal_entry', expect.anything())
  })

  it('calculates net result from class 3-8 accounts', async () => {
    results = [
      // 0: fetch company_settings (.single)
      { data: { entity_type: 'aktiebolag' }, error: null },
      // 1: staged adjustments included in the preview
      { data: [], error: null },
      // 2: fetch fiscal period for closing date (.single)
      { data: { period_end: '2024-12-31' }, error: null },
    ]

    vi.mocked(generateIncomeStatement).mockResolvedValue({
      net_result: 150000,
    } as never)

    vi.mocked(generateTrialBalance).mockResolvedValue({
      rows: [
        { account_number: '3001', account_name: 'Tjänsteintäkter', account_class: 3, closing_debit: 0, closing_credit: 500000 },
        { account_number: '5010', account_name: 'Lokalhyra', account_class: 5, closing_debit: 200000, closing_credit: 0 },
        { account_number: '6570', account_name: 'Bankavgifter', account_class: 6, closing_debit: 150000, closing_credit: 0 },
      ],
      isBalanced: true,
      totalDebit: 350000,
      totalCredit: 500000,
    } as never)

    const supabase = makeClient()
    const preview = await previewYearEndClosing(supabase as never, 'company-1', 'user-1', 'fp-1')

    expect(preview.netResult).toBe(150000)
    expect(preview.closingAccount).toBe('2099')
    expect(preview.closingAccountName).toBe('Årets resultat')
    expect(preview.closingLines.length).toBeGreaterThanOrEqual(3)
    expect(preview.resultAccountSummary).toHaveLength(3)
  })

  it('uses 2010 for EF entity type', async () => {
    results = [
      { data: { entity_type: 'enskild_firma' }, error: null },
      { data: [], error: null },
      // fetch fiscal period for closing date (.single)
      { data: { period_end: '2024-12-31' }, error: null },
    ]

    vi.mocked(generateIncomeStatement).mockResolvedValue({ net_result: 50000 } as never)
    vi.mocked(generateTrialBalance).mockResolvedValue({
      rows: [
        { account_number: '3001', account_name: 'Intäkter', account_class: 3, closing_debit: 0, closing_credit: 100000 },
        { account_number: '5010', account_name: 'Kostnader', account_class: 5, closing_debit: 50000, closing_credit: 0 },
      ],
      isBalanced: true,
      totalDebit: 50000,
      totalCredit: 100000,
    } as never)

    const supabase = makeClient()
    const preview = await previewYearEndClosing(supabase as never, 'company-1', 'user-1', 'fp-1')

    expect(preview.closingAccount).toBe('2010')
    expect(preview.closingAccountName).toBe('Eget kapital')
  })
})

describe('Å2 – record a failed readiness check', () => {
  it.each([
    [{ blocker: 'fx_revaluation' }, 'YE_NOT_READY [fx_revaluation]'],
    [{ blockers: ['draft_entries', 'draft_entries', 'tax_reconciliation', 'free text', 'private_field'] },
      'YE_NOT_READY [draft_entries,tax_reconciliation]'],
    [{ blockers: 'not an array' }, 'YE_NOT_READY'],
  ])('persists only known control codes from %j', async (details, message) => {
    const client = makeClient()
    results = [
      { data: makeFiscalPeriod() },
      { error: { code: '55000', message: 'YE_NOT_READY', details: JSON.stringify({
        code: 'YE_NOT_READY', ...details, technical_error: 'not a control code',
      }) } },
      { data: '11111111-1111-4111-8111-111111111111', error: null },
    ]
    await expect(executeYearEndClosing(client as never, 'company', 'user', 'period', { previewId: 'preview' }))
      .rejects.toMatchObject({ code: 'YE_NOT_READY' })
    expect(client.rpc).toHaveBeenLastCalledWith('record_year_end_failure', expect.objectContaining({
      p_technical_error: message, p_error_code: 'YE_NOT_READY', p_company_id: 'company', p_fiscal_period_id: 'period',
    }))
  })
})

describe('Å2 – interrupted close', () => {
  const options = { previewId: '55555555-5555-4555-8555-555555555555', correlationId: 'req-a' }
  const offline = { code: '', message: 'TypeError: fetch failed' }
  const run = (client: ReturnType<typeof makeClient>) =>
    executeYearEndClosing(client as never, 'company', 'user', 'period', options)

  it('distinguishes an unavailable fiscal period lookup from an absent period', async () => {
    const client = makeClient()
    results = [{ error: offline }, { error: { code: 'PGRST116', message: 'No rows' } }]
    await expect(run(client)).rejects.toMatchObject({ code: 'YE_DATABASE_UNAVAILABLE', retryable: true })
    await expect(run(client)).rejects.toMatchObject({ code: 'YE_PERIOD_NOT_FOUND' })
    expect(client.rpc).not.toHaveBeenCalled()
  })

  const committed = {
    run_id: '11111111-1111-4111-8111-111111111111',
    closing_entry_id: '22222222-2222-4222-8222-222222222222',
    opening_balance_entry_id: '33333333-3333-4333-8333-333333333333',
    next_period_id: '44444444-4444-4444-8444-444444444444',
    opening_balance_created: true, next_period_created: true, preview_id: options.previewId,
    revaluation_entry_id: null, revaluation_reversal_entry_id: null,
    ledger_hash: 'ledger', readiness_hash: 'readiness', adjustment_hash: 'adjustment',
    ruleset_version: 'test', idempotent: false,
  }

  it.each(['preview', 'run'])('rejects a saved receipt for a different %s', async mismatch => {
    const client = makeClient()
    const other = '88888888-8888-4888-8888-888888888888'
    const wrong = { ...committed, preview_id: other }
    results = [
      { data: makeFiscalPeriod() }, { data: wrong },
      { data: { id: committed.run_id, result_payload: mismatch === 'preview' ? wrong : { ...committed, run_id: other } } },
      { data: 'failure' },
    ]
    await expect(run(client)).rejects.toMatchObject({ code: 'YE_RESULT_INVALID' })
  })

  it('accepts a complete matching close without any revaluation', async () => {
    const client = makeClient()
    results = [
      { data: makeFiscalPeriod() }, { data: committed },
      { data: { id: committed.closing_entry_id } }, { data: { id: committed.opening_balance_entry_id } },
      { data: makeFiscalPeriod() },
    ]
    await expect(run(client)).resolves.toMatchObject({
      resultViewComplete: true, runId: committed.run_id, revaluationEntry: null,
    })
    expect(client.rpc).toHaveBeenCalledTimes(1)
  })

  it('checks the saved run when the close request rejects after commit', async () => {
    const client = makeClient()
    client.rpc.mockRejectedValueOnce(new TypeError('fetch failed'))
    results = [{ data: makeFiscalPeriod() }, { data: { id: committed.run_id, result_payload: committed } }]
    await expect(run(client)).resolves.toMatchObject({
      resultViewComplete: false, status: 'executed', runId: committed.run_id,
    })
    expect(client.rpc).toHaveBeenCalledTimes(1)
  })

  it('keeps the confirmed close when a journal read rejects', async () => {
    const client = makeClient()
    const failed = makeBuilder()
    failed.single = vi.fn().mockRejectedValue(new TypeError('fetch failed'))
    client.from.mockReturnValueOnce(makeBuilder()).mockReturnValueOnce(failed)
    results = [{ data: makeFiscalPeriod() }, { data: committed }]
    await expect(run(client)).resolves.toMatchObject({
      status: 'executed', resultViewComplete: false, runId: committed.run_id,
      warning: { code: 'YEAR_END_RESULT_REFRESH_FAILED' },
    })
    expect(client.rpc).toHaveBeenCalledTimes(1)
  })

  it('does not present a missing revaluation voucher as a complete result', async () => {
    const client = makeClient()
    results = [
      { data: makeFiscalPeriod() },
      { data: { ...committed, revaluation_entry_id: '66666666-6666-4666-8666-666666666666' } },
      { data: { id: committed.closing_entry_id } }, { data: { id: committed.opening_balance_entry_id } },
      { data: makeFiscalPeriod() }, { data: null, error: null },
    ]
    await expect(run(client)).resolves.toMatchObject({
      status: 'executed', resultViewComplete: false, warning: { code: 'YEAR_END_RESULT_REFRESH_FAILED' },
    })
    expect(client.rpc).toHaveBeenCalledTimes(1)
  })

  it('distinguishes a rejected failure log write from the original close error', async () => {
    const client = makeClient()
    results = [{ data: makeFiscalPeriod() }]
    client.rpc.mockResolvedValueOnce({ error: { code: '55000', message: 'YE_NOT_READY', details: '{"code":"YE_NOT_READY"}' } })
      .mockRejectedValueOnce(new TypeError('terminated'))
    await expect(run(client)).rejects.toMatchObject({
      code: 'YE_FAILURE_RECORDING_FAILED', details: { originalCode: 'YE_NOT_READY' },
    })
  })

  it('checks the saved run after losing the close response before recording failure', async () => {
    const client = makeClient()
    results = [
      { data: makeFiscalPeriod() }, { error: offline }, { data: { id: committed.run_id, result_payload: committed } },
      { error: offline }, { error: offline }, { error: offline },
    ]
    await expect(run(client)).resolves.toMatchObject({
      resultViewComplete: false, status: 'executed', runId: committed.run_id,
    })
    expect(client.rpc).toHaveBeenCalledTimes(1)
    expect(client.rpc).toHaveBeenCalledWith('execute_year_end_closing', expect.anything())
  })

  it('does not claim the failure was saved without a returned run ID', async () => {
    const client = makeClient()
    results = [
      { data: makeFiscalPeriod() },
      { error: { code: '55000', message: 'YE_NOT_READY', details: '{"code":"YE_NOT_READY"}' } },
      { data: null, error: null },
    ]
    await expect(run(client)).rejects.toMatchObject({
      code: 'YE_FAILURE_RECORDING_FAILED', details: { originalCode: 'YE_NOT_READY' },
    })
  })
})
