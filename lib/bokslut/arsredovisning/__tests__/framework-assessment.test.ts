import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { FrameworkReview } from '@/components/bookkeeping/year-end/FrameworkReview'
import { describe, expect, it } from 'vitest'
import { assessFramework, FrameworkAssessmentSchema, type FrameworkAssessmentInput } from '../framework-assessment'

const lower = { employees: 3, balance: 1_500_000, turnover: 3_000_000 }
const higher = { employees: 50, balance: 40_000_000, turnover: 80_000_000 }
const base: FrameworkAssessmentInput = {
  periodStart: '2026-01-01', periodEnd: '2026-12-31',
  entity: 'private_ab', history: 'established', regulatedMarket: false, specialRegulated: false,
  groupRole: 'standalone', previous: lower, penultimate: lower, foreignBranch: false,
  shareBasedPurchases: false, compoundInstruments: false, crypto: 'none',
  articlesRequireAudit: false, registeredAuditorAtYearEnd: false, voluntaryAuditorForYear: false,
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
  it('Å3 compares the already annualised turnover once for the 18-month first year in BFNAR 2006:11 p. 5', () => {
    // The form requests twelve-month figures. BFN's example converts
    // SEK 120m for 18 months to exactly SEK 80m for the size comparison.
    const previous = { ...higher, employees: 51, turnover: 80_000_001 }
    const assess = (firstYearTurnover: number) => run({
      ...medium, buildingRevenuePercent: 0, previous,
      penultimate: { ...previous, turnover: firstYearTurnover * 12 / 18 },
    })
    expect(assess(120_000_000)).toMatchObject({ status: 'eligible', size: 'small', auditRequired: true })
    expect(assess(120_000_000.01)).toMatchObject({ status: 'ineligible', size: 'large', auditRequired: true })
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
  it.each([null, undefined])('Å3 requires a voluntary auditor answer (%s) unless revision is already required', voluntaryAuditorForYear => {
    const unanswered = { voluntaryAuditorForYear }
    expect(run(unanswered)).toMatchObject({ auditRequired: null, status: 'eligible' })
    expect(run({ ...newBusiness, ...unanswered }).auditRequired).toBeNull()
    expect(run({ entity: 'public_ab', ...unanswered }).auditRequired).toBe(true)
    expect(run({ articlesRequireAudit: true, ...unanswered }).auditRequired).toBe(true)
    expect(run({ registeredAuditorAtYearEnd: true, ...unanswered }).auditRequired).toBe(true)
    expect(run({ ...medium, ...unanswered }).auditRequired).toBe(true)
    expect(run({ ...parent, groupPrevious: higher, groupPenultimate: higher,
      auditGroupPrevious: higher, auditGroupPenultimate: higher, ...unanswered }).auditRequired).toBe(true)
    expect(run({ voluntaryAuditorForYear: false }).auditRequired).toBe(false)
    expect(run({ voluntaryAuditorForYear: true }).auditRequired).toBe(true)
  })
  it('assesses audit independently of K2 permission', () => {
    const above = { ...lower, employees: 3.1, turnover: 3_000_001 }
    const changed = { ...lower, employees: 3.1, balance: 1_500_001 }
    expect(run({ ...newBusiness, registeredAuditorAtYearEnd: true }).auditRequired).toBe(true)
    expect(run({ articlesRequireAudit: true }).auditRequired).toBe(true)
    expect(run({ articlesRequireAudit: null })).toMatchObject({ auditRequired: null, status: 'eligible' })
    expect(run({ previous: above, penultimate: changed }).auditRequired).toBe(false)
    expect(run({ previous: above, penultimate: above }).auditRequired).toBe(true)
    const group = { ...parent, groupPrevious: above, auditGroupPrevious: above }
    expect(run({ ...group, groupPenultimate: above, auditGroupPenultimate: above }).auditRequired).toBe(true)
    expect(run({ ...group, groupPenultimate: changed, auditGroupPenultimate: changed }).auditRequired).toBe(false)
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

describe('Å3 — group formation and competing answers', () => {
  const newGroup = {
    ...parent, groupHistory: 'first', groupPrevious: null, groupPenultimate: null,
  } as const
  const above = { ...higher, balance: 40_000_001, turnover: 80_000_001 }

  it.each([
    ['2025-07-01', '2026-06-30', 'previous', 'groupPrevious', 'föregående räkenskapsår'],
    ['2025-07-01', '2026-12-31', 'previous', 'groupPenultimate', 'året dessförinnan'],
    ['2026-02-01', '2027-01-31', 'new', 'groupPrevious', 'föregående räkenskapsår'],
  ] as const)('Å3 separates monetary eliminations from conflicting headcounts %s – %s', (periodStart, periodEnd, version, year, description) => {
    const four = { employees: 4, balance: 1_600_000, turnover: 2_500_000 }
    const three = { ...four, employees: 3 }
    const auditYear = year === 'groupPrevious' ? 'auditGroupPrevious' : 'auditGroupPenultimate'
    const inputs = {
      ...parent, periodStart, periodEnd, groupPrevious: four, groupPenultimate: four,
      auditGroupPrevious: four, auditGroupPenultimate: four,
    }
    for (const groupConsolidated of [true, false]) {
      const conflict = { ...inputs, groupConsolidated, [auditYear]: three }
      const decision = run(conflict)
      expect(decision).toMatchObject({ version, status: 'missing', auditRequired: null })
      expect(decision.missing.join(' ')).toContain(description)
      expect(decision.missing.join(' ')).toContain('medelantal anställda')
      expect(conflict[auditYear].employees).toBe(3)
      expect(run({ ...conflict, registeredAuditorAtYearEnd: true }).auditRequired).toBe(true)
      expect(run({ ...conflict, [year]: three })).toMatchObject({ version, status: 'eligible', auditRequired: false })
      expect(run({ ...inputs, groupConsolidated })).toMatchObject({ version, status: 'eligible', auditRequired: true })
    }
  })

  it('Å3 resolves separate monetary audit grounds even when conflicting employee counts could change group size', () => {
    const group = { employees: 50, balance: 40_000_001, turnover: 4_000_000 }
    const audit = { ...group, employees: 51 }
    const data = { ...parent, groupPrevious: group, groupPenultimate: group, auditGroupPrevious: audit, auditGroupPenultimate: audit }
    expect(run(data)).toMatchObject({ status: 'missing', groupSize: null, auditRequired: true })
    expect(run({ ...data, groupPrevious: audit, groupPenultimate: audit })).toMatchObject({
      status: 'ineligible', groupSize: 'large', auditRequired: true,
    })
  })

  it('BFNAR 2006:11 p. 15 treats a newly formed group of a large parent as large in year one', () => {
    expect(run({ ...newGroup, previous: above, penultimate: above })).toMatchObject({
      status: 'ineligible', size: 'large', groupSize: 'large', auditRequired: true,
    })
    expect(run({ ...newGroup, penultimate: null })).toMatchObject({ status: 'missing', groupSize: null })
  })

  it('does not require an elimination method before the new group has two years of figures', () => {
    const group = { ...newGroup, groupConsolidated: null }
    expect(run(group)).toMatchObject({ status: 'eligible', groupSize: 'small', auditRequired: false })
    expect(run({ ...group, groupSpecialRegulated: true })).toMatchObject({ status: 'ineligible', groupSize: 'large' })
    const incomplete = run({ ...group, groupRegulatedMarket: null })
    expect(incomplete).toMatchObject({ status: 'missing', groupSize: null })
    expect(incomplete.missing.join(' ')).not.toContain('elimineringar')
    expect(run({ ...group, groupHistory: 'second', groupPrevious: above })).toMatchObject({
      status: 'eligible', groupSize: 'small',
    })
    expect(run({ ...group, preparesGroupAccounts: true }).status).toBe('ineligible')
  })

  it('uses the reporting subsidiary’s special regime even when group-wide answers are incomplete', () => {
    expect(run({ groupRole: 'subsidiary', specialRegulated: true })).toMatchObject({
      status: 'ineligible', groupSize: 'large',
    })
    expect(run({ groupRole: 'subsidiary', ...medium, buildingRevenuePercent: 0 })).toMatchObject({
      status: 'eligible', groupSize: null,
    })
  })

  it.each(['2025', '2026'])('does not approve %s K2 for a company preparing consolidated accounts under another role', year => {
    const period = { periodStart: year + '-01-01', periodEnd: year + '-12-31' }
    for (const groupRole of ['standalone', 'subsidiary'] as const) {
      expect(run({ ...period, groupRole, preparesGroupAccounts: true })).toMatchObject({
        status: 'ineligible', auditRequired: null,
      })
      expect(run({ ...period, groupRole, preparesGroupAccounts: true, registeredAuditorAtYearEnd: true }).auditRequired).toBe(true)
      expect(run({ ...period, groupRole, preparesGroupAccounts: false }).status).toBe('eligible')
    }
  })

  it('rejects a claim of prior K2 during the very first financial year', () => {
    expect(run({ ...newBusiness, priorK2: true })).toMatchObject({ status: 'missing', auditRequired: null })
    expect(run({ ...newBusiness, history: 'second', priorK2: true }).status).toBe('eligible')
  })
})

it('Å3 does not interpret two sets of figures as an answer to a missing history question', () => {
  expect(run({history:null})).toMatchObject({status:'missing',auditRequired:null})
  expect(run({...parent,groupHistory:null,auditGroupPrevious:lower,auditGroupPenultimate:lower}))
    .toMatchObject({status:'missing',auditRequired:null})
})

describe('Å3 — reconcile parent and group employee counts for each comparison year', () => {
  const company = { employees: 4, balance: 1_000_000, turnover: 2_500_000 }
  const group = { ...company, balance: 1_600_000 }
  const input = {
    ...parent, previous: company, penultimate: company, groupPrevious: group, groupPenultimate: group,
    auditGroupPrevious: group, auditGroupPenultimate: group,
  }

  it.each([
    ['2025', 'previous', 'groupPrevious', 'auditGroupPrevious', 'föregående räkenskapsår'],
    ['2026', 'penultimate', 'groupPenultimate', 'auditGroupPenultimate', 'året dessförinnan'],
  ] as const)('checks the %s parent even when both group forms agree', (year, own, size, audit, label) => {
    const three = { ...group, employees: 3 }
    for (const groupConsolidated of [true, false]) {
      const valid = { ...input, groupConsolidated, periodStart: year + '-01-01', periodEnd: year + '-12-31' }
      const invalid = { ...valid, [size]: three, [audit]: three }
      expect(run(invalid)).toMatchObject({ status: 'missing', auditRequired: null })
      expect(run(invalid).missing.join(' ')).toContain(label)
      expect(run(invalid).missing.join(' ')).toContain('moderföretagets')
      expect(run({ ...invalid, registeredAuditorAtYearEnd: true }).auditRequired).toBe(true)
      expect(run({ ...invalid, [own]: { ...company, employees: 3 } })).toMatchObject({ status: 'eligible', auditRequired: false })
      expect(run(valid)).toMatchObject({ status: 'eligible', auditRequired: true })
      expect(three.employees).toBe(3)
    }
  })

  it('retains independently established group audit or K2 size grounds', () => {
    const revised = { employees: 3, balance: 1_600_000, turnover: 3_000_001 }
    const invalid = {
      ...input, groupPrevious: revised, groupPenultimate: revised,
      auditGroupPrevious: revised, auditGroupPenultimate: revised,
    }
    expect(run(invalid)).toMatchObject({ status: 'missing', auditRequired: true })
    const large = { ...revised, balance: 40_000_001, turnover: 80_000_001 }
    expect(run({ ...invalid, groupPrevious: large, groupPenultimate: large })).toMatchObject({
      status: 'ineligible', groupSize: 'large', auditRequired: true,
    })
  })

  it('checks a single populated group count without guessing the other one', () => {
    const small = { ...group, employees: 3 }
    expect(run({ ...input, groupPrevious: small, auditGroupPrevious: null })).toMatchObject({
      status: 'missing', auditRequired: null,
    })
    expect(run({ ...input, groupPrevious: null, auditGroupPrevious: small })).toMatchObject({
      status: 'missing', auditRequired: null,
    })
  })
})

describe('Å3 — group assets before eliminations (BFNAR 2006:11, 12A b)', () => {
  const own = { ...lower, balance: 48_000_000.01 }
  const gross = { ...own, employees: 51 }
  const net = { ...gross, balance: 40_000_000 }
  const input = {
    ...parent, previous: own, penultimate: own, groupConsolidated: false,
    groupPrevious: gross, groupPenultimate: gross, auditGroupPrevious: net, auditGroupPenultimate: net,
  }

  it.each([
    ['2025-07-01', '2026-12-31', 'previous', 'groupPrevious', 'föregående räkenskapsår'],
    ['2026-02-01', '2027-01-31', 'new', 'groupPenultimate', 'året dessförinnan'],
  ] as const)('checks the uneliminated balance for %s to %s (%s)', (periodStart, periodEnd, version, year, description) => {
    const valid = { ...input, periodStart, periodEnd }
    const invalid = { ...valid, [year]: { ...gross, balance: 48_000_000 } }
    const decision = run(invalid)
    expect(decision).toMatchObject({ status: 'missing', version, groupSize: null, auditRequired: true })
    expect(decision.missing.join(' ')).toContain(description)
    expect(decision.missing.join(' ')).toContain('balansomslutning före eliminering')
    expect(invalid[year].balance).toBe(48_000_000)
    expect(run(valid)).toMatchObject({ status: 'ineligible', groupSize: 'large', auditRequired: true })
    expect(run({ ...valid, groupConsolidated: true, groupPrevious: net, groupPenultimate: net })).toMatchObject({
      status: 'eligible', groupSize: 'small', auditRequired: true,
    })
  })

  it('retains the independent employee and turnover grounds even if the group assets are disputed', () => {
    const other = { ...gross, balance: 48_000_000, turnover: 96_000_000.01 }
    const decision = run({ ...input, groupPrevious: other, groupPenultimate: other })
    expect(decision).toMatchObject({ status: 'ineligible', groupSize: 'large', auditRequired: true })
    expect(decision.missing.filter(reason => reason.includes('balansomslutning före eliminering'))).toHaveLength(2)
  })
})

it.each(['employees', 'balance', 'turnover'] as const)('Å3 blocks unsafe integer precision for %s before deciding K2 or audit', key => {
  const previous = { ...lower, [key]: Number.MAX_SAFE_INTEGER + 1 }
  const decision = run({ previous })
  expect(decision).toMatchObject({ status: 'missing', auditRequired: null, version: null })
  expect(FrameworkAssessmentSchema.safeParse({ ...base, previous }).success).toBe(false)
})

describe('Å3 — review the gross and audit balances for the same year without changing the decision', () => {
  const high = { employees: 51, balance: 48_000_000.01, turnover: 3_000_000 }
  const boundary = { ...high, balance: 48_000_000 }
  const figures = {
    ...base, ...parent, groupConsolidated: false, groupPrevious: high, groupPenultimate: high,
    auditGroupPrevious: high, auditGroupPenultimate: high,
  }
  it.each([
    ['2025-07-01', '2026-12-31', 'previous', 'groupPrevious', 'auditGroupPrevious', 'föregående räkenskapsår', 'Abonnemang'],
    ['2026-01-01', '2026-12-31', 'new', 'groupPenultimate', 'auditGroupPenultimate', 'året dessförinnan', 'Engångsköp'],
  ] as const)('shows a review prompt for %s (%s, %s)', (periodStart, periodEnd, version, sizeKey, auditKey, label, type) => {
    const value = { ...figures, periodStart, periodEnd, [sizeKey]: boundary }
    const result = run(value)
    const equal = run({ ...value, [auditKey]: boundary })
    expect(result).toMatchObject({ status: 'eligible', groupSize: 'small', auditRequired: true, version, missing: [] })
    const prompt = 'Kontrollera koncernens balansomslutning för ' + label
    expect(result.reasons.at(-1)).toContain(prompt)
    expect({ ...result, reasons: result.reasons.slice(0, -1) }).toEqual(equal)
    expect(run({ ...value, [sizeKey]: high })).toMatchObject({ status: 'ineligible', groupSize: 'large' })
    // ÅRL and ABL have different net amounts. Do not compare them.
    const net = run({ ...value, groupConsolidated: true, [sizeKey]: { ...boundary, balance: 40_000_000 } })
    expect(net).toEqual(equal)
    for (const purchase of [undefined, { type, company: 'Test AB' }]) {
      const html = renderToStaticMarkup(createElement(FrameworkReview, { value, purchase, onChange: () => {} }))
      const status = html.split('role="status"')[1].split('</div>')[0]
      expect(status).toContain(prompt)
      expect(status).toContain('K2 kan användas enligt lämnade uppgifter')
      expect(status).toContain('Revision krävs')
      if (purchase) expect(decodeURIComponent(html.split('charset=utf-8,')[1])).toContain(prompt)
    }
  })
})

it('Å4 asks about overview history only when preparing a K2 report with ambiguous or conflicting years', () => {
  const view = (overviewYears?: number, answer?: FrameworkAssessmentInput['overviewHistory'], framework?: 'k2' | 'k3') =>
    renderToStaticMarkup(createElement(FrameworkReview, {
      value: { ...base, overviewHistory: answer }, overviewYears, framework, onChange: () => {},
    }))
  expect(view(3)).toContain('Tredje räkenskapsåret')
  expect(view(3)).toContain('Fjärde räkenskapsåret eller senare')
  expect(view(3, 'third')).toMatch(/value="third" selected=""/)
  expect(view(4, 'third')).toMatch(/value="third" disabled=""/)
  for (const html of [view(), view(2), view(4), view(3, undefined, 'k3')]) {
    expect(html).not.toContain('annual-overview-history')
  }
})

it('Å4 distinguishes first K2 application from a return without changing the prior-year assessment', async () => {
  const { k2TransitionText } = await import('../k2-transition')
  const prior = { ...base, priorK2: false, periodStart: '2025-01-01', periodEnd: '2025-12-31' }
  expect(k2TransitionText(prior, 'previous')).toBeNull()
  for (const firstK2Application of [true, false]) {
    const value = FrameworkAssessmentSchema.parse({ ...prior, firstK2Application })
    expect(assessFramework(value)).toEqual(assessFramework(prior))
    expect(k2TransitionText(value, 'previous')).toContain(firstK2Application ? 'för första gången' : 'återgått')
    expect(k2TransitionText(value, 'new')).toContain('övergått')
    const html = renderToStaticMarkup(createElement(FrameworkReview, { value, overviewYears: 3, onChange: () => {} }))
    expect(html).toContain('Är det första gången bolaget tillämpar K2?')
  }
})
