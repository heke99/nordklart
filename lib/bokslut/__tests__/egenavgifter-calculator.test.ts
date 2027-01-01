import { describe, it, expect } from 'vitest'
import { calculateEgenavgifter } from '../enskild-firma/egenavgifter-calculator'

describe('calculateEgenavgifter', () => {
  it('full rate: 25 % schablonavdrag on positive surplus', () => {
    const r = calculateEgenavgifter({
      surplusBeforeEgenavgifter: 200_000,
      category: 'full',
    })
    // No prior-year adjustments → net = 200 000, schablon 25 % = 50 000
    expect(r.amount).toBe(50_000)
    expect(r.ne_ruta).toBe('R43')
  })

  it('pensioner: 10 % schablonavdrag', () => {
    const r = calculateEgenavgifter({
      surplusBeforeEgenavgifter: 200_000,
      category: 'pensioner',
    })
    expect(r.amount).toBe(20_000)
  })

  it('passive: 20 % schablonavdrag (SLP base)', () => {
    const r = calculateEgenavgifter({
      surplusBeforeEgenavgifter: 200_000,
      category: 'passive',
    })
    expect(r.amount).toBe(40_000)
  })

  it('honors prior-year add-back / actual deduct', () => {
    // Net surplus = 200 000 + 30 000 (R40) − 25 000 (R41) = 205 000
    // Schablon 25 % = 51 250 → floor → 51 250
    const r = calculateEgenavgifter({
      surplusBeforeEgenavgifter: 200_000,
      category: 'full',
      priorYearSchablonavdrag: 30_000,
      priorYearActualCharged: 25_000,
    })
    expect(r.amount).toBe(51_250)
  })

  it('returns 0 amount on loss year and emits warning', () => {
    const r = calculateEgenavgifter({
      surplusBeforeEgenavgifter: -10_000,
      category: 'full',
    })
    expect(r.amount).toBe(0)
    expect(r.warnings).toContainEqual(expect.stringMatching(/inget överskott/i))
  })

  it('surfaces the 7.5 % nedsättning hint for active surplus > 40 000', () => {
    const r = calculateEgenavgifter({
      surplusBeforeEgenavgifter: 100_000,
      category: 'full',
    })
    expect(r.warnings.some((w) => /7,5/.test(w))).toBe(true)
  })
})

it.each([
  ['full', 50_000, 150_000, 43_455],
  ['pensioner', 20_000, 180_000, 18_378],
  ['passive', 40_000, 160_000, 38_816],
] as const)('estimates %s fees on net income after R43', (category, deduction, basis, estimate) => {
  const result = calculateEgenavgifter({ surplusBeforeEgenavgifter: 200_000, category })
  expect(result.amount).toBe(deduction)
  expect(result.computation).toMatchObject({
    estimatedContributionBasis: basis,
    estimatedEgenavgifter: estimate,
  })
})

it.each(['full', 'pensioner', 'passive'] as const)('does not estimate %s fees below the minimum', category => {
  const result = calculateEgenavgifter({ surplusBeforeEgenavgifter: 1_000, category })
  expect(result.computation.estimatedEgenavgifter).toBe(0)
})

it('tests the reduction threshold after the standard deduction', () => {
  const result = calculateEgenavgifter({ surplusBeforeEgenavgifter: 50_000, category: 'full' })
  expect(result.warnings.some(w => w.includes('7,5'))).toBe(false)
})
