import { fiscalPeriodProblem } from '@/lib/bookkeeping/validate-period-duration'
import { z } from 'zod'

// The two years immediately BEFORE the report year. Use the actual age of the
// company/group, never the number of years imported into the application.
const history = z.enum(['first', 'second', 'established']).nullish()
const flag = z.boolean().nullish()
// Keep decimal averages and annualised turnover, but reject integers that
// cannot be represented reliably by the browser or a JSON number.
const amount = z.number().nonnegative().finite().max(Number.MAX_SAFE_INTEGER).nullish()
const figures = z.object({
  employees: amount, // annual average
  balance: amount,   // SEK
  turnover: amount,  // SEK, adjusted to a twelve-month year
}).nullish()

export const FrameworkAssessmentSchema = z.object({
  periodStart: z.iso.date(),
  periodEnd: z.iso.date(),
  entity: z.enum(['private_ab', 'public_ab', 'sole_trader', 'estate', 'housing', 'other']).nullish(),
  history,
  // K2 5.5 needs one more year than the two-year size and audit tests.
  // Optional for drafts, purchase reviews and assessments saved before this field.
  overviewHistory: z.enum(['third', 'fourth_or_later']).nullish(),
  regulatedMarket: flag, // includes equivalent markets outside the EEA
  specialRegulated: flag, // entities subject to ÅRKL or ÅRFL
  previous: figures,
  penultimate: figures,
  groupRole: z.enum(['standalone', 'parent', 'subsidiary']).nullish(),
  hasConsolidatingParent: flag, // ÅRL 5:21, disclosure only, independent of K2 eligibility
  groupHistory: history,
  groupRegulatedMarket: flag, // parent or any subsidiary
  groupSpecialRegulated: flag, // subsidiary subject to ÅRKL or ÅRFL
  groupConsolidated: flag, // figures after ÅRL 1:3 eliminations
  groupPrevious: figures,
  groupPenultimate: figures,
  preparesGroupAccounts: flag,
  foreignBranch: flag,
  shareBasedPurchases: flag,
  compoundInstruments: flag,
  // Occasional payments only. Keeping the assets for an extended period is 'other'.
  crypto: z.enum(['none', 'occasional_payment', 'other']).nullish(),
  // K2 1.1B, latest completed annual report. Exclude untaxed reserves.
  materialDeferredTax: flag,
  buildingRevenuePercent: z.number().min(0).max(100).nullish(),
  priorK2: flag,
  firstK2Application: flag,
  normallyOutside1B: flag,
  articlesRequireAudit: flag, // false only when the articles allow opting out
  registeredAuditorAtYearEnd: flag,
  // ABL 9:1 a, 5 and 28. A voluntary appointment can also entail a
  // report for this year, independently of year-end registration.
  voluntaryAuditorForYear: flag,
  auditGroupPrevious: figures, // after the specific eliminations in ABL 9:1
  auditGroupPenultimate: figures,
}).superRefine((input, ctx) => {
  if (fiscalPeriodProblem(input.periodStart, input.periodEnd)) {
    ctx.addIssue({ code: 'custom', path: ['periodEnd'], message: 'Kontrollera räkenskapsårets datum och längd (BFL 3 kap. 3 §).' })
  }
  if (input.history === 'first' && input.priorK2) {
    ctx.addIssue({ code: 'custom', path: ['priorK2'], message: 'Ett första räkenskapsår kan inte ha ett föregående år med K2.' })
  }
  for (const [age, last, earlier, path] of [
    [input.history, input.previous, input.penultimate, 'history'],
    [input.groupHistory, input.groupPrevious, input.groupPenultimate, 'groupHistory'],
    [input.groupHistory, input.auditGroupPrevious, input.auditGroupPenultimate, 'groupHistory'],
  ] as const) {
    const present = (year: typeof last) => year && Object.values(year).some(value => value != null)
    if ((age === 'first' && present(last)) || ((age === 'first' || age === 'second') && present(earlier))) {
      ctx.addIssue({ code: 'custom', path: [path], message: 'Antalet räkenskapsår motsäger jämförelsetalen.' })
    }
  }
})

export type FrameworkAssessmentInput = z.infer<typeof FrameworkAssessmentSchema>

/** A corrected fiscal period needs a new review, even when its ID is unchanged. */
export function assessmentForPeriod(
  period: { period_start: string; period_end: string },
  saved?: FrameworkAssessmentInput | null,
  hasPrior = false,
  hasTwoPrior = false,
): FrameworkAssessmentInput {
  if (saved?.periodStart === period.period_start && saved.periodEnd === period.period_end) {
    if (((hasPrior || hasTwoPrior) && saved.history === 'first') || (hasTwoPrior && saved.history === 'second')) {
      return { ...saved, history: undefined }
    }
    return saved
  }
  return { periodStart: period.period_start, periodEnd: period.period_end }
}

type Size = 'small' | 'large' | null
export interface FrameworkAssessment {
  /** K2 eligibility only. Product support, K3 transition and audit are separate. */
  status: 'eligible' | 'ineligible' | 'missing'
  version: 'previous' | 'new' | null
  size: Size
  groupSize: Size
  auditRequired: boolean | null
  reasons: string[]
  missing: string[]
  versionReason: string
}

const large = { employees: 50, balance: 40_000_000, turnover: 80_000_000 }
const grossGroup = { employees: 50, balance: 48_000_000, turnover: 96_000_000 }
const lower = { employees: 3, balance: 1_500_000, turnover: 3_000_000 }

// ÅRL 1:3, ABL 9:1 and BFNAR 2016:10 1.1C. Count criteria, not years.
function exceeds(
  age: FrameworkAssessmentInput['history'],
  first: FrameworkAssessmentInput['previous'],
  second: FrameworkAssessmentInput['previous'],
  limits: typeof large,
): boolean | null {
  if (age === 'first' || age === 'second') return false
  if (!first || !second) return null
  let count = 0
  let incomplete = false
  for (const key of ['employees', 'balance', 'turnover'] as const) {
    const a = first[key]
    const b = second[key]
    if (a == null || b == null) incomplete = true
    else if (a > limits[key] && b > limits[key]) count++
  }
  if (count >= 2) return true
  // Figures alone cannot confirm which years the company or group has completed.
  return incomplete || !age ? null : false
}

function classify(...grounds: (boolean | null | undefined)[]): Size {
  if (grounds.includes(true)) return 'large'
  return grounds.every(v => v === false) ? 'small' : null
}

// BFNAR 2024:4, BFNAR 2025:2 and 2025:3, commencement provisions.
function selectVersion(i: FrameworkAssessmentInput): Pick<FrameworkAssessment, 'version' | 'versionReason'> {
  if (i.periodStart < '2024-07-01') {
    return { version: null, versionReason: 'Äldre period kräver separat versionskontroll.' }
  }
  if (i.periodStart >= '2026-01-01') {
    return { version: 'new', versionReason: 'Räkenskapsåret inleddes efter 31 december 2025.' }
  }
  if (i.periodStart > '2025-06-30' && i.periodEnd >= '2026-12-31') {
    if (i.history == null) return { version: null, versionReason: 'Ange om detta är verksamhetens första räkenskapsår.' }
    if (i.history === 'first') {
      return { version: 'new', versionReason: 'Nystart efter 30 juni 2025 med förlängt första år som slutar tidigast 31 december 2026.' }
    }
  }
  return { version: 'previous', versionReason: 'Räkenskapsåret inleddes 1 juli 2024–31 december 2025 utan undantag för nystart.' }
}

function classifyGroup(i: FrameworkAssessmentInput, companySize: Size): Size {
  if (i.groupRole !== 'parent' && i.groupRole !== 'subsidiary') return null

  // ÅRL 1:3 p. 6. Either the parent or a subsidiary can be traded on a
  // regulated market. The special reporting regime applies to subsidiaries.
  const market = i.regulatedMarket || i.groupRegulatedMarket
  const special = (i.groupRole === 'subsidiary' && i.specialRegulated) || i.groupSpecialRegulated

  // BFNAR 2006:11 pp. 13–15. In year one the parent's own classification
  // matters. No choice of gross/net thresholds is needed without two years.
  if (i.groupHistory === 'first') {
    const parentLarge = i.groupRole === 'parent' && companySize !== null ? companySize === 'large' : null
    return classify(market, special, parentLarge)
  }
  const threshold = i.groupHistory === 'second' ? false
    : i.groupConsolidated == null ? null
    : exceeds(i.groupHistory, i.groupPrevious, i.groupPenultimate, i.groupConsolidated ? large : grossGroup)
  return classify(market, special, threshold)
}

function audit(i: FrameworkAssessmentInput, companyExceeds: boolean | null): boolean | null {
  if (i.entity === 'public_ab') return true
  if (i.entity !== 'private_ab') return null
  if (i.articlesRequireAudit || i.registeredAuditorAtYearEnd || i.voluntaryAuditorForYear || companyExceeds) return true
  // A company preparing its own consolidated accounts must be assessed as
  // a parent for ABL 9:1, even if it is also a subsidiary of another company.
  if (i.preparesGroupAccounts && i.groupRole !== 'parent') return null
  const groupExceeds = i.groupRole === 'parent'
    ? exceeds(i.groupHistory, i.auditGroupPrevious, i.auditGroupPenultimate, lower)
    : false
  if (groupExceeds) return true
  // Older reviews lack this question. Only an explicit no rules out an appointment.
  if (!i.groupRole || groupExceeds == null || companyExceeds == null || i.articlesRequireAudit == null ||
      i.registeredAuditorAtYearEnd == null || i.voluntaryAuditorForYear == null ||
      i.specialRegulated !== false || i.regulatedMarket !== false) return null
  return false
}

export function assessFramework(input: FrameworkAssessmentInput): FrameworkAssessment {
  const parsed = FrameworkAssessmentSchema.safeParse(input)
  if (!parsed.success) {
    return {
      status: 'missing', version: null, size: null, groupSize: null, auditRequired: null,
      reasons: [], missing: parsed.error.issues.map(issue => issue.path.join('.') + ': ' + issue.message),
      versionReason: 'Kontrollera prövningsunderlaget.',
    }
  }
  const i = parsed.data
  const missing: string[] = []
  const reminders: string[] = []
  // ÅRL 1:3 and ABL 9:1 have different monetary eliminations, but use
  // the same average headcount for the same group and comparison year.
  // On the parsed copy only, set disputed counts aside in both tests.
  // Independent grounds (e.g. two financial criteria) still apply.
  if (i.groupRole === 'parent' && i.groupHistory === 'established') {
    for (const [companyYear, sizeYear, auditYear, label] of [
      ['previous', 'groupPrevious', 'auditGroupPrevious', 'föregående räkenskapsår'],
      ['penultimate', 'groupPenultimate', 'auditGroupPenultimate', 'året dessförinnan'],
    ] as const) {
      // BFNAR 2006:11, 12A b. Before eliminations, group assets
      // include the parent's full balance. The separate ABL figures and
      // the net method (12 b) can legitimately be lower.
      const parentBalance = i[companyYear]?.balance
      const groupBalance = i[sizeYear]?.balance
      if (i.groupConsolidated === false && parentBalance != null && groupBalance != null && groupBalance < parentBalance) {
        missing.push(`Koncernens balansomslutning före eliminering för ${label} är lägre än moderföretagets. Kontrollera beloppen och vald metod.`)
        i[sizeYear] = { ...i[sizeYear], balance: undefined }
      }
      // ABL 9:1 and BFNAR 2006:11, 12A b use different bases. A larger
      // audit amount warrants a review, not a ruling on consolidation
      // adjustments. Never compare two net amounts or alter either test.
      const auditBalance = i[auditYear]?.balance
      if (i.groupConsolidated === false && groupBalance != null && auditBalance != null && auditBalance > groupBalance) {
        reminders.push(`Kontrollera koncernens balansomslutning för ${label}. Beloppet efter eliminering i revisionsprövningen är högre än beloppet före eliminering i storleksprövningen. Kontrollera att båda avser samma år och koncern.`)
      }
      const sizeCount = i[sizeYear]?.employees
      const auditCount = i[auditYear]?.employees
      // Even two matching entries can omit the parent. Check the same
      // comparison year only. Do not equate financial amounts across methods.
      const parentCount = i[companyYear]?.employees
      const groupCount = sizeCount ?? auditCount
      if (sizeCount != null && auditCount != null && sizeCount !== auditCount) {
        missing.push(`Koncernens medelantal anställda för ${label} skiljer sig åt. Kontrollera antalet i både storleksprövningen och revisionsprövningen.`)
      } else if (parentCount != null && groupCount != null && groupCount < parentCount) {
        missing.push(`Koncernens medelantal anställda för ${label} är lägre än moderföretagets. Kontrollera att moderföretaget ingår i koncernens underlag.`)
      } else {
        continue
      }
      if (i[sizeYear]) i[sizeYear] = { ...i[sizeYear], employees: undefined }
      if (i[auditYear]) i[auditYear] = { ...i[auditYear], employees: undefined }
    }
  }
  const { version, versionReason } = selectVersion(i)
  const size = classify(i.regulatedMarket, exceeds(i.history, i.previous, i.penultimate, large))
  const groupSize = classifyGroup(i, size)
  const companyExceeds = exceeds(i.history, i.previous, i.penultimate, lower)
  const auditRequired = audit(i, companyExceeds)
  const reasons: string[] = []
  const check = (v: boolean | null | undefined, question: string, reason: string) => {
    if (v == null) missing.push(question)
    else if (v) reasons.push(reason)
  }

  if (!version) missing.push(versionReason)
  if (!i.entity || i.entity === 'other') missing.push('Kontrollera företagsformen särskilt.')
  if (i.entity === 'public_ab') reasons.push('Publika aktiebolag får inte tillämpa K2.')
  if (i.entity === 'sole_trader' || i.entity === 'estate') reasons.push('Fysiska personer och dödsbon omfattas inte av K2 för årsredovisning. Pröva bokslutsreglerna separat.')
  check(i.specialRegulated, 'Ange om särskild årsredovisningslag gäller.', 'Företaget omfattas av särskild årsredovisningslag.')
  if (size === 'large') reasons.push(i.regulatedMarket ? 'Handel på reglerad eller motsvarande marknad gör företaget större.' : 'Företaget är större enligt ÅRL 1 kap. 3 §.')
  if (size == null) {
    if (i.regulatedMarket == null) missing.push('Ange om överlåtbara värdepapper handlas på reglerad eller motsvarande marknad.')
    if (exceeds(i.history, i.previous, i.penultimate, large) == null) missing.push('Ange företagets faktiska ålder och jämförelsetal för de två föregående åren.')
  }
  if (!i.groupRole) missing.push('Ange företagets koncernroll.')
  // K2 1.1 b–c (previous) and 1.1A b–c (new). A subgroup parent may
  // have been entered as a subsidiary. Its own consolidation still rules out K2.
  if (i.preparesGroupAccounts) reasons.push('Moderföretag som upprättar koncernredovisning får inte tillämpa K2.')
  if (i.groupRole === 'parent') {
    if (groupSize === 'large') reasons.push('Moderföretag i en större koncern får inte tillämpa K2.')
    else {
      if (!groupSize) {
        missing.push(i.groupHistory === 'first' || i.groupHistory === 'second'
          ? 'Kontrollera moderföretagets storlek, reglerad handel och specialreglerade dotterföretag.'
          : 'Ange koncernens jämförelsetal, elimineringar, reglerad handel och specialreglerade dotterföretag.')
      }
      if (i.preparesGroupAccounts == null) missing.push('Ange om koncernredovisning upprättas.')
    }
  }
  let exception: string | null = null
  if (version === 'new') {
    if (i.entity === 'housing') reasons.push('Bostadsrättsföreningar och bostadsföreningar omfattas inte av nya K2.')
    check(i.foreignBranch, 'Ange om utländsk filial funnits under året.', 'Utländsk filial under året hindrar K2.')
    check(i.shareBasedPurchases, 'Ange om köp gjorts mot aktierelaterad ersättning.', 'Förvärv mot aktierelaterad ersättning hindrar K2.')
    check(i.compoundInstruments, 'Ange om instrument enligt K2 1.1A h funnits under året.', 'Sammansatta finansiella instrument enligt K2 1.1A h hindrar K2.')
    if (!i.crypto) missing.push('Ange eventuell användning och innehav av kryptotillgångar.')
    if (i.crypto === 'other') reasons.push('Kryptotillgångarna omfattas inte av undantaget för enstaka betalningar.')

    if (companyExceeds === false) exception = 'Undantag enligt K2 1.1C första stycket.'
    else if (i.priorK2 && i.normallyOutside1B) exception = 'Fortsatt K2 enligt 1.1C andra stycket.'
    else {
      const building = i.buildingRevenuePercent == null ? null : i.buildingRevenuePercent >= 75
      const blocked = i.materialDeferredTax || building
      const possibleException = companyExceeds == null || (i.priorK2 !== false && i.normallyOutside1B !== false)
      if (blocked && possibleException) missing.push('Pröva undantagen i 1.1C med tvåårstal, tidigare K2 och normala förhållanden.')
      else if (blocked) {
        if (i.materialDeferredTax) reasons.push('Väsentlig uppskjuten skatteskuld enligt K2 1.1B a.')
        if (building) reasons.push('Byggnader genererar minst 75 procent av nettoomsättningen enligt K2 1.1B b.')
      } else {
        if (i.materialDeferredTax == null) missing.push('Bedöm väsentlig uppskjuten skatteskuld enligt senaste färdigställda årsredovisning.')
        if (building == null) missing.push('Ange byggnadernas andel av nettoomsättningen enligt senaste färdigställda årsredovisning.')
      }
    }
  }
  const status = reasons.length ? 'ineligible' : missing.length ? 'missing' : 'eligible'
  if (status === 'eligible') {
    reasons.push('Mindre företag enligt ÅRL 1 kap. 3 § utan tillämpligt K2-hinder.')
    if (exception) reasons.push(exception)
  }
  return { status, version, versionReason, size, groupSize, auditRequired, reasons: [...reasons, ...reminders], missing }
}
