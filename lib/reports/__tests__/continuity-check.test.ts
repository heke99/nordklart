import { describe, it, expect, vi, beforeEach } from 'vitest'

// ============================================================
// Mock Supabase — table-keyed result queues
// ============================================================

type MockResult = { data?: unknown; error?: unknown; count?: number }
let mockResults: Record<string, MockResult[]>

function makeBuilder(tableName: string) {
  const b: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'in', 'lt', 'neq', 'order', 'limit', 'range', 'update']) {
    b[m] = vi.fn().mockReturnValue(b)
  }
  const consume = (): MockResult => {
    const queue = mockResults[tableName]
    if (!queue || queue.length === 0) return { data: null, error: null }
    return queue.shift()!
  }
  b.maybeSingle = vi.fn().mockImplementation(async () => consume())
  b.single = vi.fn().mockImplementation(async () => consume())
  b.then = (resolve: (v: unknown) => void) => {
    const page = consume()
    if (tableName === 'journal_entry_lines' && Array.isArray(page.data)) {
      page.data = page.data.map((line, i) => ({ id: String(i), ...line }))
    }
    resolve({ count: Array.isArray(page.data) ? page.data.length : null, ...page })
  }
  return b
}

function makeClient() {
  const rpc = vi.fn().mockImplementation(async (fn: string) => {
    // These suites drive the row-level aggregation; account_period_sums
    // (covered in account-sums.test.ts) reports "not deployed" so the
    // row fallback runs.
    if (fn === 'account_period_sums' && !mockResults[`rpc:${fn}`]) {
      return { data: null, error: { code: 'PGRST202', message: 'function not found' } }
    }
    const queue = mockResults[`rpc:${fn}`]
    if (!queue || queue.length === 0) return { data: [], error: null }
    return queue.shift()!
  })
  return {
    from: vi.fn().mockImplementation((table: string) => makeBuilder(table)),
    rpc,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any
}

import { validateBalanceContinuity } from '../continuity-check'

let supabase: ReturnType<typeof makeClient>

beforeEach(() => {
  vi.clearAllMocks()
  mockResults = {}
  supabase = makeClient()
})

describe('validateBalanceContinuity', () => {
  it('returns valid for first period (no previous_period_id)', async () => {
    mockResults = {
      fiscal_periods: [
        { data: { id: 'p1', name: 'FY2024', period_start: '2024-01-01', previous_period_id: null, opening_balance_entry_id: null } },
      ],
    }

    const result = await validateBalanceContinuity(supabase, 'company-1', 'p1')

    expect(result.valid).toBe(true)
    expect(result.discrepancies).toEqual([])
    expect(result.checked_accounts).toBe(0)
    expect(result.previous_period_name).toBeNull()
  })

  it('returns valid when IB matches UB', async () => {
    mockResults = {
      fiscal_periods: [
        // Target period
        { data: { id: 'p2', name: 'FY2025', period_start: '2025-01-01', previous_period_id: 'p1', opening_balance_entry_id: 'ob-1' } },
        // Previous period (for name)
        { data: { id: 'p1', name: 'FY2024' } },
        // Previous period (for generateTrialBalance)
        { data: { period_start: '2024-01-01', opening_balance_entry_id: null } },
      ],
      journal_entry_lines: [
        // Previous period lines (trial balance — prior OB comes from RPC, defaults empty)
        {
          data: [
            { account_number: '1930', debit_amount: 50000, credit_amount: 0 },
            { account_number: '2099', debit_amount: 0, credit_amount: 60000 },
            { account_number: '1510', debit_amount: 10000, credit_amount: 0 },
          ],
        },
        // Current period OB entry lines (getOpeningBalances)
        {
          data: [
            { account_number: '1930', debit_amount: 50000, credit_amount: 0 },
            { account_number: '2099', debit_amount: 0, credit_amount: 60000 },
            { account_number: '1510', debit_amount: 10000, credit_amount: 0 },
          ],
        },
      ],
      chart_of_accounts: [
        {
          data: [
            { account_number: '1510', account_name: 'Kundfordringar', account_class: 1 },
            { account_number: '1930', account_name: 'Företagskonto', account_class: 1 },
            { account_number: '2099', account_name: 'Årets resultat', account_class: 2 },
          ],
        },
      ],
    }

    const result = await validateBalanceContinuity(supabase, 'company-1', 'p2')

    expect(result.valid).toBe(true)
    expect(result.discrepancies).toEqual([])
    expect(result.checked_accounts).toBe(3)
    expect(result.period_name).toBe('FY2025')
    expect(result.previous_period_name).toBe('FY2024')
  })

  it('detects discrepancy in one account', async () => {
    mockResults = {
      fiscal_periods: [
        { data: { id: 'p2', name: 'FY2025', period_start: '2025-01-01', previous_period_id: 'p1', opening_balance_entry_id: 'ob-1' } },
        { data: { id: 'p1', name: 'FY2024' } },
        { data: { period_start: '2024-01-01', opening_balance_entry_id: null } },
      ],
      journal_entry_lines: [
        // Previous UB: 1930 = 50000 debit
        {
          data: [
            { account_number: '1930', debit_amount: 50000, credit_amount: 0 },
            { account_number: '2099', debit_amount: 0, credit_amount: 50000 },
          ],
        },
        // Current IB: 1930 = 49000 debit (mismatch!)
        {
          data: [
            { account_number: '1930', debit_amount: 49000, credit_amount: 0 },
            { account_number: '2099', debit_amount: 0, credit_amount: 50000 },
          ],
        },
      ],
      chart_of_accounts: [
        {
          data: [
            { account_number: '1930', account_name: 'Företagskonto', account_class: 1 },
            { account_number: '2099', account_name: 'Årets resultat', account_class: 2 },
          ],
        },
      ],
    }

    const result = await validateBalanceContinuity(supabase, 'company-1', 'p2')

    expect(result.valid).toBe(false)
    expect(result.discrepancies).toHaveLength(1)
    expect(result.discrepancies[0].account_number).toBe('1930')
    expect(result.discrepancies[0].previous_ub_net).toBe(50000)
    expect(result.discrepancies[0].current_ib_net).toBe(49000)
    expect(result.discrepancies[0].difference).toBe(1000)
  })

  it('detects account present in UB but not IB', async () => {
    mockResults = {
      fiscal_periods: [
        { data: { id: 'p2', name: 'FY2025', period_start: '2025-01-01', previous_period_id: 'p1', opening_balance_entry_id: 'ob-1' } },
        { data: { id: 'p1', name: 'FY2024' } },
        { data: { period_start: '2024-01-01', opening_balance_entry_id: null } },
      ],
      journal_entry_lines: [
        // Previous UB has 1510 and 2440
        {
          data: [
            { account_number: '1510', debit_amount: 10000, credit_amount: 0 },
            { account_number: '2440', debit_amount: 0, credit_amount: 10000 },
          ],
        },
        // Current IB only has 1510 (2440 missing)
        {
          data: [
            { account_number: '1510', debit_amount: 10000, credit_amount: 0 },
          ],
        },
      ],
      chart_of_accounts: [
        {
          data: [
            { account_number: '1510', account_name: 'Kundfordringar', account_class: 1 },
            { account_number: '2440', account_name: 'Leverantörsskulder', account_class: 2 },
          ],
        },
      ],
    }

    const result = await validateBalanceContinuity(supabase, 'company-1', 'p2')

    expect(result.valid).toBe(false)
    expect(result.discrepancies).toHaveLength(1)
    expect(result.discrepancies[0].account_number).toBe('2440')
    expect(result.discrepancies[0].previous_ub_net).toBe(-10000)
    expect(result.discrepancies[0].current_ib_net).toBe(0)
  })

  it('detects account present in IB but not UB', async () => {
    mockResults = {
      fiscal_periods: [
        { data: { id: 'p2', name: 'FY2025', period_start: '2025-01-01', previous_period_id: 'p1', opening_balance_entry_id: 'ob-1' } },
        { data: { id: 'p1', name: 'FY2024' } },
        { data: { period_start: '2024-01-01', opening_balance_entry_id: null } },
      ],
      journal_entry_lines: [
        // Previous UB: only 1930
        {
          data: [
            { account_number: '1930', debit_amount: 50000, credit_amount: 0 },
          ],
        },
        // Current IB: 1930 + 1510 (1510 shouldn't be here)
        {
          data: [
            { account_number: '1930', debit_amount: 50000, credit_amount: 0 },
            { account_number: '1510', debit_amount: 5000, credit_amount: 0 },
          ],
        },
      ],
      chart_of_accounts: [
        {
          data: [
            { account_number: '1930', account_name: 'Företagskonto', account_class: 1 },
          ],
        },
      ],
    }

    const result = await validateBalanceContinuity(supabase, 'company-1', 'p2')

    expect(result.valid).toBe(false)
    expect(result.discrepancies).toHaveLength(1)
    expect(result.discrepancies[0].account_number).toBe('1510')
    expect(result.discrepancies[0].previous_ub_net).toBe(0)
    expect(result.discrepancies[0].current_ib_net).toBe(5000)
  })

  it('treats sub-öre float drift as valid (ORE_TOLERANCE = 0.005 SEK)', async () => {
    mockResults = {
      fiscal_periods: [
        { data: { id: 'p2', name: 'FY2025', period_start: '2025-01-01', previous_period_id: 'p1', opening_balance_entry_id: 'ob-1' } },
        { data: { id: 'p1', name: 'FY2024' } },
        { data: { period_start: '2024-01-01', opening_balance_entry_id: null } },
      ],
      journal_entry_lines: [
        {
          data: [
            { account_number: '2099', debit_amount: 0, credit_amount: 50000 },
            { account_number: '1930', debit_amount: 50000.001, credit_amount: 0 },
          ],
        },
        {
          data: [
            { account_number: '2099', debit_amount: 0, credit_amount: 50000 },
            { account_number: '1930', debit_amount: 50000, credit_amount: 0 },
          ],
        },
      ],
      chart_of_accounts: [
        {
          data: [
            { account_number: '1930', account_name: 'Företagskonto', account_class: 1 },
          ],
        },
      ],
    }

    const result = await validateBalanceContinuity(supabase, 'company-1', 'p2')

    expect(result.valid).toBe(true)
    expect(result.discrepancies).toEqual([])
  })

  it('throws when period not found', async () => {
    mockResults = {
      fiscal_periods: [
        { data: null, error: { message: 'not found' } },
      ],
    }

    await expect(
      validateBalanceContinuity(supabase, 'company-1', 'nonexistent')
    ).rejects.toThrow('Fiscal period not found')
  })

  it('throws when previous period not found', async () => {
    mockResults = {
      fiscal_periods: [
        { data: { id: 'p2', name: 'FY2025', period_start: '2025-01-01', previous_period_id: 'p1', opening_balance_entry_id: null } },
        { data: null, error: { message: 'not found' } },
      ],
    }

    await expect(
      validateBalanceContinuity(supabase, 'company-1', 'p2')
    ).rejects.toThrow('Previous fiscal period not found')
  })
})

it('F73 refuses matching class 1–2 rows when the result was never transferred', async () => {
  mockResults = {
    fiscal_periods: [
      {data:{id:'p2', name:'2026', period_start:'2026-01-01',previous_period_id:'p1',opening_balance_entry_id:null}},
      {data:{id:'p1',name:'2025'}},
      {data:{period_start:'2025-01-01',opening_balance_entry_id:null}},
    ],
    journal_entry_lines:[{data:[
      {account_number:'1930',debit_amount:125,credit_amount:0},
      {account_number:'2611',debit_amount:0,credit_amount:25},
      {account_number:'3001',debit_amount:0,credit_amount:100},
    ]}],
    'rpc:compute_prior_opening_balances_snapshot':[{data:[]},{data:[
      {account_number:'1930',debit:125,credit:0},
      {account_number:'2611',debit:0,credit:25},
    ]}],
    chart_of_accounts:[{ data: [] }],
  }
  const result = await validateBalanceContinuity(supabase,'company-1','p2')
  expect(result.valid).toBe(false)
  expect(result.discrepancies[0].difference).toBe(-100)
})

it('F15 does not certify continuity without a link to an earlier year', async () => {
  mockResults = {fiscal_periods:[
    {data:{id:'p2',name:'2026',period_start:'2026-01-01',previous_period_id:null}},
    {data:{name:'2025'}},
  ]}
  const result = await validateBalanceContinuity(supabase,'company-1','p2')
  expect(result).toMatchObject({valid:false,checked_accounts:0,previous_period_name:'2025'})
  expect(result.reason).toContain('Kopplingen')
})
