import { describe, expect, it } from 'vitest'
import { assessFramework, FrameworkAssessmentSchema, type FrameworkAssessmentInput } from '../framework-assessment'

const lower = { employees: 3, balance: 1_500_000, turnover: 3_000_000 }
const higher = { employees: 50, balance: 40_000_000, turnover: 80_000_000 }
const base: FrameworkAssessmentInput = {
  periodStart: '2026-01-01', periodEnd: '2026-12-31',
  entity: 'private_ab', history: 'established', regulatedMarket: false, specialRegulated: false,
  groupRole: 'standalone', previous: lower, penultimate: lower, foreignBranch: false,
  shareBasedPurchases: false, compoundInstruments: false, crypto: 'none',
  articlesRequireAudit: false, registeredAuditorAtYearEnd: false,
}
const run = (input: Partial<FrameworkAssessmentInput>) => assessFramework({ ...base, ...input })
const newBusiness = { history: 'first', previous: null, penultimate: null } as const
const parent = {
  groupRole: 'parent', groupHistory: 'established', groupRegulatedMarket: false,
  groupSpecialRegulated: false, groupConsolidated: true, preparesGroupAccounts: false,
  groupPrevious: lower, groupPenultimate: lower,
} as const
const medium = { previous: higher, penultimate: higher, materialDeferredTax: false, priorK2: false }

describe('K2 and K3 effective years', () => {
  it.each([
    ['2024-06-30', '2025-06-29', null, 'missing'],
    ['2024-07-01', '2025-06-30', 'previous', 'eligible'],
    ['2025-01-01', '2025-12-31', 'previous', 'eligible'],
    ['2025-07-01', '2026-12-30', 'previous', 'eligible'],
    ['2025-07-01', '2026-12-31', 'new', 'ineligible'],
    ['2025-12-31', '2026-12-31', 'new', 'ineligible'],
    ['2026-01-01', '2026-12-31', 'new', 'ineligible'],
  ] as const)('new business %s – %s with branch', (periodStart, periodEnd, version, status) => {
    expect(run({ ...newBusiness, periodStart, periodEnd, foreignBranch: true })).toMatchObject({ version, status })
  })
  it('distinguishes extended first year from a changed year and absent history', () => {
    const periodStart = '2025-07-01'
    expect(run({ periodStart, foreignBranch: true })).toMatchObject({ version: 'previous', status: 'eligible' })
    expect(run({ ...newBusiness, periodStart, history: null })).toMatchObject({ version: null, status: 'missing' })
  })
  it.each([
    { periodEnd: '2026-02-29' }, { periodEnd: '2025-12-31' }, { periodEnd: '2027-07-01' },
    { history: 'first' }, { history: 'second' }, { buildingRevenuePercent: 101 }, { previous: { employees: -1 } },
  ])('rejects invalid input %o', input => {
    expect(FrameworkAssessmentSchema.safeParse({ ...base, ...input }).success).toBe(false)
  })
})

describe('ÅRL 1:3 and ABL 9:1', () => {
  it('requires the same two exceeded conditions in both years', () => {
    const previous = { ...higher, employees: 51, balance: 40_000_001 }
    const penultimate = { ...higher, employees: 51, turnover: 80_000_001 }
    expect(run({ previous, penultimate }).size).toBe('small')
    expect(run({ previous, penultimate: previous })).toMatchObject({ size: 'large', status: 'ineligible' })
    expect(run(medium).size).toBe('small')
    expect(run({}).auditRequired).toBe(false)
    expect(run({ ...newBusiness, regulatedMarket: true })).toMatchObject({ size: 'large', status: 'ineligible' })
  })
  it('does not silently substitute zero for missing prior years', () => {
    expect(run(newBusiness)).toMatchObject({ status: 'eligible', size: 'small' })
    expect(run({ history: 'second', penultimate: null }).status).toBe('eligible')
    expect(run({ penultimate: null })).toMatchObject({ status: 'missing', size: null, auditRequired: null })
    expect(run({ penultimate: { employees: 1 } }).status).toBe('missing')
    expect(run({ regulatedMarket: null }).status).toBe('missing')
  })
  it('applies separate group thresholds, including the gross alternative', () => {
    const figures = { employees: 12, balance: 48_000_000, turnover: 96_000_000 }
    const group = { ...parent, groupPrevious: figures, groupPenultimate: figures }
    expect(run(group)).toMatchObject({ size: 'small', groupSize: 'large', status: 'ineligible' })
    expect(run({ ...group, groupConsolidated: false })).toMatchObject({ groupSize: 'small', status: 'eligible', auditRequired: null })
    expect(run({ ...group, groupRole: 'subsidiary' })).toMatchObject({ groupSize: 'large', status: 'eligible' })
    expect(run({ ...parent, groupRegulatedMarket: true }).status).toBe('ineligible')
    expect(run({ ...parent, groupSpecialRegulated: true }).status).toBe('ineligible')
    expect(run({ ...parent, preparesGroupAccounts: true }).status).toBe('ineligible')
    expect(run({ ...parent, groupConsolidated: null }).status).toBe('missing')
  })
  it('assesses audit independently of K2 permission', () => {
    const above = { ...lower, employees: 3.1, turnover: 3_000_001 }
    const changed = { ...lower, employees: 3.1, balance: 1_500_001 }
    expect(run({ ...newBusiness, registeredAuditorAtYearEnd: true }).auditRequired).toBe(true)
    expect(run({ articlesRequireAudit: true }).auditRequired).toBe(true)
    expect(run({ articlesRequireAudit: null })).toMatchObject({ auditRequired: null, status: 'eligible' })
    expect(run({ previous: above, penultimate: changed }).auditRequired).toBe(false)
    expect(run({ previous: above, penultimate: above }).auditRequired).toBe(true)
    expect(run({ ...parent, auditGroupPrevious: above, auditGroupPenultimate: above }).auditRequired).toBe(true)
    expect(run({ ...parent, auditGroupPrevious: above, auditGroupPenultimate: changed }).auditRequired).toBe(false)
  })
})

describe('K2 1.1A–C', () => {
  it.each([
    { entity: 'public_ab' }, { entity: 'sole_trader' }, { entity: 'estate' }, { entity: 'housing' },
    { specialRegulated: true }, { foreignBranch: true }, { shareBasedPurchases: true },
    { compoundInstruments: true }, { crypto: 'other' },
  ] as const)('does not apply 1.1C to %o', input => {
    expect(run({ ...input, priorK2: true, normallyOutside1B: true }).status).toBe('ineligible')
  })
  it('distinguishes occasional payment from a missing answer', () => {
    expect(run({ crypto: 'occasional_payment' }).status).toBe('eligible')
    expect(run({ crypto: null }).status).toBe('missing')
    expect(run({ crypto: null, foreignBranch: true }).status).toBe('ineligible')
  })
  it('checks 75 percent inclusively and only where 1.1B applies', () => {
    for (const buildingRevenuePercent of [74.99, 75]) {
      expect(run({ buildingRevenuePercent }).status).toBe('eligible')
      expect(run({ ...medium, buildingRevenuePercent }).status).toBe(buildingRevenuePercent === 75 ? 'ineligible' : 'eligible')
      expect(run({ ...medium, buildingRevenuePercent, priorK2: true, normallyOutside1B: true }).status).toBe('eligible')
    }
    expect(run({ ...medium, buildingRevenuePercent: 75, priorK2: true }).status).toBe('missing')
    expect(run({ ...medium, buildingRevenuePercent: 75, priorK2: true, normallyOutside1B: false }).status).toBe('ineligible')
    expect(run({ ...medium, materialDeferredTax: true }).status).toBe('ineligible')
    expect(run({ ...medium, materialDeferredTax: true, priorK2: true, normallyOutside1B: true }).status).toBe('eligible')
    expect(run(medium).status).toBe('missing')
  })
})

it('does not roll an August start over into March when checking eighteen months', () => {
  const periodStart = '2025-08-31'
  expect(run({ ...newBusiness, periodStart, periodEnd: '2027-02-28' }).status).toBe('eligible')
  expect(run({ ...newBusiness, periodStart, periodEnd: '2027-03-01' }).status).toBe('missing')
})
