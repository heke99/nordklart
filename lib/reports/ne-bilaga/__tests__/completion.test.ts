import { describe, expect, it } from 'vitest'
import { completeNE, neCompletionSchema, type NECompletionInput } from '../completion'
import type { NEDeclaration } from '../types'

const books = {
  fiscalYear: { id: 'fp', name: '2026', start: '2026-01-01', end: '2026-12-31', isClosed: true },
  rutor: { R1: 230000, R2: 0, R3: 0, R4: 0, R5: 20000, R6: 0, R7: 0, R8: 0, R9: 0, R10: 0, R11: 210000 },
  balance: { B1: 0, B2: 0, B3: 0, B4: 0, B5: 0, B6: 0, B7: 0, B8: 0, B9: 210000, B10: 210000,
    B11: 0, B12: 0, B13: 0, B14: 0, B15: 0, B16: 0 },
} satisfies Pick<NEDeclaration, 'fiscalYear' | 'balance' | 'rutor'>

const reviewed: NECompletionInput = {
  businessDescription: 'Åkeri och bud', category: 'full', leasedCar: false, assisted: true,
  outsideEEA: false, simplified: true, ceased: false, allocationCapital: 0, savedAllocation: 0,
  employerPaidIncome: 0, reserveOpening: 0, expansionOpening: 0, reviewed: true,
}

const run = (input: NECompletionInput = {}) => completeNE(books, { ...reviewed, ...input })

describe('NE page 2', () => {
  it('carries R11 through every printed subtotal before the pension, fee and benefit adjustments', () => {
    const result = run({
      R13: 2000, R14: 1000, R15: 3000, R16: 1000, R18: 3000, R19: 4000, R20: -1000,
      shareSource: 'lead', responsiblePerson: '198001011231', R22: 2000, R23: 1000, R24: 4000, R25: 3000, R26: 5000,
      R27: 2000, R28: 5000, depositType: 'forest', depositPaid: 5000, forestLimit: 7000, depositSurplus: 212000,
      R30: 5000, allocationCapital: 100000, savedAllocation: 1000,
      R32: 8000, reserveOpening: 25000, reserveDue: 8000, R34: 50000, R36: 10000, expansionCapital: 15000,
      R38: 10000, pensionBasis: 50000, R40: 4000, R41: 5000, R44: 1000,
    })
    expect(result.errors).toEqual([])
    expect(result.ready).toBe(true)
    expect(Object.keys(result.rows)).toHaveLength(37)
    expect(result.rows).toMatchObject({
      R12: 210000, R17: 213000, R21: 213000, R29: 207000, R31: 0, R33: 210000, R35: 160000,
      R39: 2426, R42: 136574, R43: 34143, R47: 103431, R48: 0,
    })
    expect(result.savedAllocationClosing).toBe(4550)
    expect(result.expansionClosing).toBe(10000)
  })

  it.each([
    ['full', 52500], ['reduced', 21000], ['none', 0], ['passive', 42000],
  ] as const)('uses the %s rate before R44', (category, expected) => {
    const result = run({ category, R44: 2000 })
    expect(result.ready).toBe(true)
    expect(result.rows.R43).toBe(expected)
    expect(result.rows.R47).toBe(212000 - expected)
  })

  it('keeps zero distinct from auto, handles a reversed assessment and restricts pension tax to the taxable part', () => {
    const result = run({ R38: 10000, pensionExempt: 5000, pensionBasis: 30000, R41: -500, R43: 0 })
    expect(result.rows).toMatchObject({ R39: 1213, R42: 199287, R43: 0, R47: 199287 })
    expect(result.errors).toEqual([])
  })

  it('uses the legal threshold and offsets saved interest before R31', () => {
    expect(run({ otherNegativeCapital: 0, allocationCapital: -500000 }).rows.R31).toBe(0)
    const result = run({ otherNegativeCapital: 0, allocationCapital: -600000, savedAllocation: 2000 })
    expect(result.rows).toMatchObject({ R31: 19300, R33: 229300 })
    expect(result.savedAllocationClosing).toBe(0)
    const earlier = completeNE({ ...books, fiscalYear: { ...books.fiscalYear, start: '2025-01-01', end: '2025-12-31' } },
      { ...reviewed, allocationCapital: 100000 })
    expect(earlier.savedAllocationClosing).toBe(7960)
  })

  it('includes mandatory fund reversals in R30 room only when closing the business', () => {
    const input = { R24: 210000, allocationCapital: 100000, R30: 8000, reserveOpening: 5000,
      R32: 5000, reserveDue: 1000, expansionOpening: 3000, R37: 3000 }
    expect(run(input).ready).toBe(false)
    const result = completeNE({ ...books, balance: { ...books.balance, B9: 0, B10: 0 } }, { ...reviewed, ...input, ceased: true })
    expect(result.ready).toBe(true)
    expect(result.savedAllocationClosing).toBe(0)
    expect(result.rows.R47).toBe(0)
  })

  it('checks used loss against the actual remaining loss and carries only the residual to R48', () => {
    const result = run({ R16: 310000, R45: 30000, lossStartYear: 2022, R46: 25000, capitalLoss: 25000 })
    expect(result.errors).toEqual([])
    expect(result.rows).toMatchObject({ R43: 0, R47: 0, R48: 45000 })
    expect(run({ R16: 350000, R45: 110000, artisticLoss: 120000 }).ready).toBe(true)
  })

  it('requires a valid year and complete accounting rows and permits a first year with no opening funds', () => {
    const period = (start: string, end: string, isClosed = true) => ({
      ...books, fiscalYear: { ...books.fiscalYear, start, end, isClosed },
    })
    expect(completeNE(period('2026-10-10', '2026-12-31'), reviewed).ready).toBe(true)
    expect(completeNE(period('2025-07-01', '2026-12-31'), reviewed).ready).toBe(true)
    expect(completeNE(period('2026-10-10', '2026-12-31'), { ...reviewed, allocationCapital: 100 }).ready).toBe(false)
    expect(completeNE(period('2026-10-10', '2026-12-31', false), reviewed).ready).toBe(false)
    expect(completeNE(period('2025-06-30', '2026-12-31'), reviewed).ready).toBe(false)
    expect(completeNE(period('2027-01-01', '2027-12-31'), reviewed).ready).toBe(false)
    expect(completeNE({ ...books, rutor: { ...books.rutor, R11: 1 } }, reviewed).ready).toBe(false)
    expect(completeNE({ ...books, balance: { ...books.balance, B10: 1 } }, reviewed).ready).toBe(false)
    const reserves = { ...books, balance: { ...books.balance, B10: 200000, B11: 10000 } }
    expect(completeNE(reserves, reviewed).ready).toBe(false)
    expect(completeNE(reserves, { ...reviewed, simplified: false }).ready).toBe(true)
  })

  it.each([
    { reviewed: false }, { assisted: undefined }, { simplified: undefined }, { category: undefined },
    { leasedCar: undefined }, { outsideEEA: undefined }, { businessDescription: '' }, { businessDescription: '€' },
    { businessDescription: 'Test#rad' }, { allocationCapital: undefined }, { savedAllocation: undefined },
    { expansionOpening: undefined }, { reserveOpening: undefined }, { reserveOpening: 5000 },
    { R18: 50 }, { R19: 100, responsiblePerson: '198001011232' }, { R28: 4999 },
    { R30: 1 }, { R30: 8551, allocationCapital: 100000 }, { R32: 1 },
    { R32: 3000, reserveOpening: 8000, reserveDue: 4000 }, { R34: 63001 },
    { R36: 1 }, { R36: 210001, expansionCapital: 300000 }, { R37: 1 },
    { expansionOpening: 12595, expansionCapital: 10000 }, { R36: 100, R37: 50, expansionOpening: 50, expansionCapital: 100 },
    { ceased: true, reserveOpening: 500 }, { ceased: true, R34: 100 },
    { R38: 1 }, { R38: 100, category: 'passive', pensionBasis: 300 }, { R38: 351, pensionBasis: 1000 },
    { R38: 592001, pensionBasis: 2000000 }, { pensionExempt: 1 }, { R43: 52501 }, { R45: 500 },
    { R16: 300000, R45: 30000, lossStartYear: 2021 }, { R16: 300000, R46: 4000, capitalLoss: 3999 },
    { R16: 300000, R45: 60000, lossStartYear: 2025, R46: 31000, capitalLoss: 31000 },
    { replacementFunds: 500 },
  ] satisfies NECompletionInput[])('blocks incomplete or inconsistent values %j', input => {
    expect(run(input).ready).toBe(false)
  })

  it.each([{ R47: 5 }, { R13: -1 }, { R45: 1.1 }, { R18: '12' }, { reviewed: 'true' },
    { R20: -1_000_000_000_000 }, { businessDescription: 'a'.repeat(81) }])('rejects invalid raw input %j', bad => {
    expect(neCompletionSchema.safeParse(bad).success).toBe(false)
    expect(completeNE(books, { ...reviewed, ...bad }).ready).toBe(false)
  })
})

describe('R28 account-specific evidence', () => {
  const author = {
    depositType: 'author', depositPaid: 70000, R28: 60000, depositSurplus: 90000,
    authorIncome: 60000, priorAuthorIncome: 45000, earlierAuthorIncome: 40000,
  } as const
  const nature = {
    depositType: 'nature', depositPaid: 50000, R28: 45000, depositSurplus: 50000,
    natureAgreement: '2026-04-01', natureCompensation: 50000, natureYears: 5,
  } as const

  it('accepts either comparator and rejects incomplete year-on-year and surplus evidence', () => {
    expect(run(author).errors).toEqual([])
    expect(run({ ...author, priorAuthorIncome: 0, earlierAuthorIncome: undefined }).ready).toBe(true)
    for (const change of [
      { earlierAuthorIncome: 40001 }, { earlierAuthorIncome: undefined },
      { authorIncome: undefined }, { authorIncome: 59999, earlierAuthorIncome: 0 },
      { depositSurplus: 89999 }, { depositSurplus: undefined },
      { R28: 10000, depositSurplus: 39999 }, { R28: 9900 }, { R28: 10500 },
      { depositPaid: 59999 }, { depositPaid: undefined }, { depositType: 'review' as const },
    ]) expect(run({ ...author, ...change }).ready, JSON.stringify(change)).toBe(false)
  })

  it('checks nature account effective date, minimum term, threshold and 90 percent ceiling', () => {
    expect(run(nature).errors).toEqual([])
    expect(run({ ...nature, R28: 25000 }).ready).toBe(true)
    for (const change of [
      { natureAgreement: '2026-03-31' }, { natureAgreement: '2026-06-31' }, { natureAgreement: '2027-01-01' },
      { natureAgreement: undefined }, { natureYears: 4 }, { natureCompensation: 49999 },
      { R28: 24900 }, { R28: 25001 }, { R28: 45100 }, { authorIncome: 10 },
    ]) expect(run({ ...nature, ...change }).ready, JSON.stringify(change)).toBe(false)
    const fiscalYear = { ...books.fiscalYear, start: '2025-01-01', end: '2025-12-31' }
    expect(completeNE({ ...books, fiscalYear }, { ...reviewed, ...nature }).ready).toBe(false)
  })

  it.each([['forest', 5000], ['damage', 50000]] as const)('checks the %s limit and whole hundreds', (depositType, minimum) => {
    const deposit = { depositType, R28: minimum, depositPaid: 60000, depositSurplus: 60000, forestLimit: 60000 }
    expect(run(deposit).errors).toEqual([])
    for (const change of [
      { R28: minimum - 100 }, { R28: minimum + 1 }, { forestLimit: minimum - 1 }, { forestLimit: undefined },
      { depositSurplus: minimum - 1 }, { priorAuthorIncome: 0 }, { natureAgreement: '2026-04-01' },
      { depositType: undefined }, { R28: 0 },
    ]) expect(run({ ...deposit, ...change }).ready, JSON.stringify(change)).toBe(false)
  })
})
