import { describe, it, expect } from 'vitest'
import {
  proposeAvsattning,
  listExistingPeriodiseringsfonder,
  proposeAteforing,
  getPeriodiseringsfondCohortAccount,
  cohortYearFromAccount,
  PFOND_AB_RATE,
  PFOND_MAX_HOLD_YEARS,
  type ExistingFond,
} from '../reserves/periodiseringsfond-service'

describe('getPeriodiseringsfondCohortAccount', () => {
  it('maps fiscal year to BAS 212X account', () => {
    expect(getPeriodiseringsfondCohortAccount(2020)).toBe('2120')
    expect(getPeriodiseringsfondCohortAccount(2025)).toBe('2125')
    expect(getPeriodiseringsfondCohortAccount(2026)).toBe('2126')
    expect(getPeriodiseringsfondCohortAccount(2027)).toBe('2127')
  })

  it('returns 2129 for 2019 per BAS collision rule', () => {
    expect(getPeriodiseringsfondCohortAccount(2019)).toBe('2129')
  })
})

describe('cohortYearFromAccount', () => {
  it('reads the year digit from 212X and 213X (nr 2)', () => {
    expect(cohortYearFromAccount('2125', 2026)).toBe(2025)
    expect(cohortYearFromAccount('2135', 2026)).toBe(2025)
    expect(cohortYearFromAccount('2126', 2026)).toBe(2026)
  })

  it('does not wrap into the wrong decade', () => {
    // 2129 is 2019 while closing 2025, but 2029 once the 2029 fund is set aside.
    expect(cohortYearFromAccount('2129', 2025)).toBe(2019)
    expect(cohortYearFromAccount('2129', 2029)).toBe(2029)
    // A 2030 fund on 2120 is not mistaken for 2020 (which would force its return).
    expect(cohortYearFromAccount('2120', 2030)).toBe(2030)
    expect(cohortYearFromAccount('2120', 2031)).toBe(2030)
  })

  it('has no year for the 2110 grouping account', () => {
    expect(cohortYearFromAccount('2110', 2026)).toBeNull()
  })
})

describe('proposeAvsattning', () => {
  it('caps avsättning at 25% of base', () => {
    const result = proposeAvsattning({
      skattemassigtResultatBeforeAvsattning: 400_000,
      desiredAmount: 200_000, // user asks for 50% — should be capped
      fiscalYear: 2025,
    })
    expect(result).not.toBeNull()
    expect(result!.amount).toBe(100_000) // 25% of 400_000
    expect(result!.warnings).toHaveLength(1)
    expect(result!.warnings[0]).toContain('25 %')
    expect(result!.lines[0].account_number).toBe('8811')
    expect(result!.lines[1].account_number).toBe('2125')
  })

  it('defaults to maximum when desiredAmount is omitted', () => {
    const result = proposeAvsattning({
      skattemassigtResultatBeforeAvsattning: 400_000,
      fiscalYear: 2025,
    })
    expect(result!.amount).toBe(100_000)
    expect(result!.warnings).toHaveLength(0)
  })

  it('honors a smaller desiredAmount', () => {
    const result = proposeAvsattning({
      skattemassigtResultatBeforeAvsattning: 400_000,
      desiredAmount: 30_000,
      fiscalYear: 2025,
    })
    expect(result!.amount).toBe(30_000)
    expect(result!.warnings).toHaveLength(0)
  })

  it('returns null when base is negative (loss year)', () => {
    expect(
      proposeAvsattning({
        skattemassigtResultatBeforeAvsattning: -100_000,
        fiscalYear: 2025,
      }),
    ).toBeNull()
  })

  it('returns null when desired is zero', () => {
    expect(
      proposeAvsattning({
        skattemassigtResultatBeforeAvsattning: 400_000,
        desiredAmount: 0,
        fiscalYear: 2025,
      }),
    ).toBeNull()
  })

  it('emits balanced lines (debit 8811 = credit 21XX)', () => {
    const result = proposeAvsattning({
      skattemassigtResultatBeforeAvsattning: 400_000,
      fiscalYear: 2026,
    })
    expect(result!.lines).toHaveLength(2)
    const totalDebit = result!.lines.reduce((s, l) => s + l.debit_amount, 0)
    const totalCredit = result!.lines.reduce((s, l) => s + l.credit_amount, 0)
    expect(totalDebit).toBe(totalCredit)
    expect(result!.lines[1].account_number).toBe('2126')
  })

  it('uses fiscal year for cohort account number', () => {
    const result = proposeAvsattning({
      skattemassigtResultatBeforeAvsattning: 100_000,
      fiscalYear: 2027,
    })
    expect(result!.lines[1].account_number).toBe('2127')
  })
})

describe('proposeAteforing', () => {
  it('forces full reversal of 6+ year old fonder and marks them required', () => {
    const fonder: ExistingFond[] = [
      {
        account_number: '2120',
        cohort_year: 2020,
        balance: 50_000,
        opening_balance: 50_000,
        must_return_this_year: true,
      },
    ]
    const result = proposeAteforing(fonder, { schablonintaktRate: 0.0196 })
    expect(result.proposals).toHaveLength(1)
    expect(result.proposals[0].amount).toBe(50_000)
    expect(result.proposals[0].required).toBe(true)
    expect(result.proposals[0].warnings[0]).toContain('6-årsgränsen')
    // 50_000 × 1,96 % = 980
    expect(result.schablonintaktAmount).toBe(980)
  })

  it('skips non-mandatory fonder when no return amount requested', () => {
    const fonder: ExistingFond[] = [
      {
        account_number: '2122',
        cohort_year: 2022,
        balance: 100_000,
        opening_balance: 100_000,
        must_return_this_year: false,
      },
    ]
    const result = proposeAteforing(fonder, { schablonintaktRate: 0.03 })
    expect(result.proposals).toHaveLength(0)
    // Schablonintäkt is computed regardless of return decision
    expect(result.schablonintaktAmount).toBe(3_000)
  })

  it('computes schablonintäkt on the OPENING balance (Skatteverket example)', () => {
    // Skatteverket: 400 000 kr i periodiseringsfonder vid årets ingång, 2025:
    // 1,96 % × 400 000 = 7 840 kr. A fund set aside this year has no opening
    // balance and adds nothing.
    const fonder: ExistingFond[] = [
      { account_number: '2122', cohort_year: 2022, opening_balance: 400_000, balance: 400_000, must_return_this_year: false },
      { account_number: '2125', cohort_year: 2025, opening_balance: 0, balance: 100_000, must_return_this_year: false },
    ]
    const result = proposeAteforing(fonder, { schablonintaktRate: 0.0196 })
    expect(result.schablonintaktAmount).toBe(7_840)
  })

  it('returns the requested optional amount when user opts in', () => {
    const fonder: ExistingFond[] = [
      {
        account_number: '2123',
        cohort_year: 2023,
        balance: 80_000,
        opening_balance: 80_000,
        must_return_this_year: false,
      },
    ]
    const result = proposeAteforing(fonder, {
      returns: { '2123': 50_000 },
      schablonintaktRate: 0.03,
    })
    expect(result.proposals).toHaveLength(1)
    expect(result.proposals[0].amount).toBe(50_000)
    expect(result.proposals[0].required).toBeFalsy()
  })

  it('caps optional returns to the actual balance', () => {
    const fonder: ExistingFond[] = [
      {
        account_number: '2124',
        cohort_year: 2024,
        balance: 30_000,
        opening_balance: 30_000,
        must_return_this_year: false,
      },
    ]
    const result = proposeAteforing(fonder, {
      returns: { '2124': 100_000 },
      schablonintaktRate: 0.03,
    })
    expect(result.proposals[0].amount).toBe(30_000) // capped to balance
  })

  it('emits balanced lines (debit 21XX = credit 8819)', () => {
    const fonder: ExistingFond[] = [
      {
        account_number: '2120',
        cohort_year: 2020,
        balance: 50_000,
        opening_balance: 50_000,
        must_return_this_year: true,
      },
    ]
    const result = proposeAteforing(fonder, { schablonintaktRate: 0.03 })
    const lines = result.proposals[0].lines
    expect(lines).toHaveLength(2)
    expect(lines[0].account_number).toBe('2120')
    expect(lines[0].debit_amount).toBe(50_000)
    expect(lines[1].account_number).toBe('8819')
    expect(lines[1].credit_amount).toBe(50_000)
  })

  it('exposes constants used by callers', () => {
    expect(PFOND_AB_RATE).toBe(0.25)
    expect(PFOND_MAX_HOLD_YEARS).toBe(6)
  })
})

it.each([
  ['2026-07-01', 1275],
  ['2026-01-01', 2550],
  ['2025-07-01', 3825],
])('B5 computes fund income from %s even after full reversal', (period_start, expected) => {
  const funds = [{ account_number: '2124', cohort_year: 2024, opening_balance: 100000, balance: 0, must_return_this_year: false }]
  const result = proposeAteforing(funds, {
    schablonintaktRate: 0.0255,
    period: { period_start, period_end: '2026-12-31' },
  })
  expect(result.schablonintaktAmount).toBe(expected)
})

describe('periodiseringsfond without opening rows', () => {
  function db(linked: boolean) {
    return {
      from(table: string) {
        let opening = false
        let previous = false
        return {
          select() { return this },
          eq(key: string) { if (key === 'journal_entries.source_type') opening = true; return this },
          in() { return this }, gte() { return this }, lte() { return this },
          lt() { previous = true; return this }, order() { return this }, limit() { return this },
          range: async () => ({ data: opening ? [] : [
            { account_number: '2120', debit_amount: 2000, credit_amount: 0 },
          ], error: null }),
          maybeSingle: async () => {
            expect(table).toBe('fiscal_periods')
            return { data: previous ? { id: 'previous' } : {
              period_start: '2026-01-01', opening_balance_entry_id: linked ? 'ob' : null,
            }, error: null }
          },
        }
      },
      rpc: async (name: string, args: unknown) => {
        expect(name).toBe('compute_prior_opening_balances_snapshot')
        expect(args).toEqual({ p_company_id: 'co', p_period_start: '2026-01-01' })
        return { data: [{ account_number: '2120', credit: 10_000, debit: 0 },
          { account_number: '1930', credit: 0, debit: 10_000 }], error: null }
      },
    } as never
  }

  it('carries forward an older balance once and deducts the partial reversal', async () => {
    const funds = await listExistingPeriodiseringsfonder(db(false), 'co', '2026-12-31', 'current')
    expect(funds).toEqual([{
      account_number: '2120', cohort_year: 2020, opening_balance: 10_000, balance: 8000, must_return_this_year: true,
    }])
    const result = proposeAteforing(funds, { schablonintaktRate: 0.0255 })
    expect(result.schablonintaktAmount).toBe(255)
    expect(result.proposals[0].amount).toBe(8000)
    expect(result.proposals[0].computation?.opening_balance).toBe(10_000)
  })

  it('does not resurrect a prior fund when the linked opening voucher has no fund lines', async () => {
    const funds = await listExistingPeriodiseringsfonder(db(true), 'co', '2026-12-31', 'current')
    expect(funds[0].opening_balance).toBe(0)
  })
})
