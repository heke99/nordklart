import { beforeEach, describe, expect, it, vi } from 'vitest'
import { POST } from '@/app/api/bookkeeping/fiscal-periods/[id]/arsredovisning/narrative/route'
import { validData } from './annual-fixture'
import { runAnnualReportPreflight } from '../preflight'
import { annualIntegrityProblems } from '../k2-integrity'
import { assessmentForPeriod, assessFramework } from '../framework-assessment'

const { save, rpc } = vi.hoisted(() => ({ save: vi.fn(), rpc: vi.fn() }))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/platform/entitlements', () => ({}))
vi.mock('@/lib/api/with-route-context', () => ({
  withRouteContext: (_name: string, handler: unknown) => handler,
}))
vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => ({ rpc }) }))
vi.mock('../narrative-service', () => ({ upsertNarrative: save }))

const first = {
  periodStart: '2025-01-01', periodEnd: '2025-12-31', history: 'first',
  entity: 'private_ab', regulatedMarket: false, specialRegulated: false,
  groupRole: 'standalone', foreignBranch: true, shareBasedPurchases: false,
  compoundInstruments: false, crypto: 'none', articlesRequireAudit: false,
  registeredAuditorAtYearEnd: false, voluntaryAuditorForYear: false,
} as const
const year = { period_start: first.periodStart, period_end: first.periodEnd }
const handler = POST as unknown as (...args: unknown[]) => Promise<Response>
function post(payload: object, period: object = year, projectError = false, earlier = 0) {
  const supabase = {
    from(table: string) {
      const q = {
        select: () => q,
        eq: () => q,
        lt: () => earlier === -1 ? { error: new Error('Unavailable') } : { count: earlier === -2 ? null : earlier },
        maybeSingle: () => table === 'fiscal_periods'
          ? { data: period }
          : projectError ? { error: new Error('Project unavailable') } : { data: { annual_report_locked: false } },
      }
      return q
    },
  }
  return handler(new Request('http://local.invalid/', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
  }), { user: { id: 'user' }, companyId: 'company', supabase, log: { error: vi.fn(), warn: vi.fn() } },
  { params: Promise.resolve({ id: 'period' }) })
}

describe.each(['feature_entitlement', 'one_time_purchase'])('annual review for %s', source => {
  beforeEach(() => {
    vi.clearAllMocks()
    rpc.mockResolvedValue({ data: [{ allowed: true, access_source: source }] })
    save.mockImplementation(async (...args) => args[4])
  })

  it.each([
    ['2025-01-01', '2025-12-31', 'previous'],
    ['2026-01-01', '2026-09-30', 'new'],
  ] as const)('Å4 saves overview history independently of K2 eligibility for %s to %s', async (periodStart, periodEnd, version) => {
    const figures = { employees: 1, balance: 25150, turnover: 21300 }
    const base = { ...first, periodStart, periodEnd, foreignBranch: false,
      history: 'established', previous: figures, penultimate: figures } as const
    const eligibility = assessFramework(base)
    expect(eligibility).toMatchObject({ status: 'eligible', auditRequired: false, version })
    for (const overviewHistory of [undefined, 'third', 'fourth_or_later'] as const) {
      const answers = { ...base, ...(overviewHistory && { overviewHistory }) }
      const response = await post({ report_framework: 'k2', framework_assessment: answers },
        { period_start: periodStart, period_end: periodEnd }, false, 2)
      expect(response.status).toBe(200)
      const { data } = await response.json()
      expect(data.framework_assessment).toEqual(answers)
      expect(assessFramework(data.framework_assessment)).toEqual(eligibility)
      expect(data.framework_version).toBe(version)
    }
  })

  it.each([
    ['2025-01-01', '2025-12-31', 'previous', 'eligible'],
    ['2025-07-01', '2026-12-31', 'new', 'ineligible'],
    ['2026-01-01', '2026-12-31', 'new', 'ineligible'],
  ])('applies the period version to a foreign branch draft starting %s', async (periodStart, periodEnd, version, status) => {
    const answers = { ...first, periodStart, periodEnd }
    const response = await post({ report_framework: 'k2', framework_assessment: answers, framework_version: 'previous' },
      { period_start: periodStart, period_end: periodEnd })
    expect(response.status).toBe(200)
    expect(rpc).toHaveBeenCalledWith('resolve_year_end_period_capability_for_user', {
      p_company_id: 'company', p_user_id: 'user', p_fiscal_period_id: 'period', p_require_write: true,
    })
    const { data } = await response.json()
    expect(data).toMatchObject({ report_framework: 'k2', framework_version: version, framework_assessment: answers })
    expect(assessFramework(data.framework_assessment).status).toBe(status)
  })

  it.each([
    ['2025-06-30', '2026-11-30', 'first', 'previous'],
    ['2025-07-01', '2026-11-30', 'first', 'previous'],
    ['2025-07-01', '2026-12-31', 'first', 'new'],
    ['2025-07-01', '2026-12-31', 'second', 'previous'],
    ['2025-07-01', '2026-12-31', null, null],
    ['2025-08-01', '2027-01-31', 'first', 'new'],
  ] as const)('Å3 checks the same commencement dates for K2 and K3 (%s to %s, %s)',
    async (periodStart, periodEnd, history, expected) => {
      for (const framework of ['k2', 'k3'] as const) {
        const dates = { periodStart, periodEnd, history }
        const answers = framework === 'k3' ? dates : { ...first, ...dates }
        const response = await post({
          report_framework: framework, framework_assessment: answers,
          framework_version: expected === 'previous' ? 'new' : 'previous',
        }, { period_start: periodStart, period_end: periodEnd }, false, history === 'second' ? 1 : 0)
        expect(response.status).toBe(200)
        const { data } = await response.json()
        expect(data).toMatchObject({ report_framework: framework, framework_version: expected, framework_assessment: answers })
        if (framework === 'k2') {
          const report = validData()
          Object.assign(report.fiscal_period, { period_start: periodStart, period_end: periodEnd })
          Object.assign(report, { framework_assessment: data.framework_assessment, framework_version: data.framework_version })
          const blocked = () => annualIntegrityProblems(report).some(problem => problem.code === 'FRAMEWORK_ASSESSMENT_REQUIRED')
          // A foreign branch disqualifies this company under new K2. An
          // unresolved version cannot pass the annual assessment either.
          expect(blocked()).toBe(expected !== 'previous')
          report.framework_version = expected === 'previous' ? 'new' : 'previous'
          expect(blocked()).toBe(true)
        }
      }
    })

  it('Å3 rejects 30 June 2025 to 31 December 2026 before choosing either version', async () => {
    for (const report_framework of ['k2', 'k3']) {
      const response = await post({
        report_framework,
        framework_assessment: { periodStart: '2025-06-30', periodEnd: '2026-12-31', history: 'first' },
      }, { period_start: '2025-06-30', period_end: '2026-12-31' })
      expect(response.status).toBe(400)
      expect((await response.json()).errors[0].message).toContain('BFL 3 kap. 3 §')
    }
    expect(save).not.toHaveBeenCalled()
  })

  it.each([
    ['first', 1, 422], ['second', 1, 200], ['second', 2, 422], ['second', -1, 503], ['second', -2, 503],
  ] as const)('checks %s against %i earlier years even without a direct link', async (history, count, status) => {
    const response = await post({ report_framework: 'k2', framework_assessment: { ...first, history } }, year, false, count)
    expect(response.status).toBe(status)
    if (status !== 200) expect(save).not.toHaveBeenCalled()
  })

  // ABL 9:1 counts the same criteria exceeded in both previous years.
  // Art. 1 a permits a voluntary appointment. Sections 5 and 28 still apply.
  const limit = { employees: 3, balance: 1_500_000, turnover: 3_000_000 }
  const both = { ...limit, balance: 1_500_000.01, turnover: 3_000_000.01 }
  const changed = { ...limit, employees: 3.01, turnover: 3_000_000.01 }
  const parent = {
    groupRole: 'parent', hasConsolidatingParent: false, groupHistory: 'established', groupRegulatedMarket: false, groupSpecialRegulated: false,
    groupConsolidated: true, groupPrevious: limit, groupPenultimate: limit, preparesGroupAccounts: false,
    auditGroupPrevious: both,
  }
  it.each([
    ['exact limits', { history: 'established', previous: limit, penultimate: limit }, false],
    ['two different pairs', { history: 'established', previous: both, penultimate: changed }, false],
    ['two repeated excesses', { history: 'established', previous: both, penultimate: both }, true],
    ['partial previous year', { history: 'established', previous: both, penultimate: { turnover: 3_000_001 } }, null],
    ['group after eliminations', { ...parent, auditGroupPenultimate: both }, true],
    ['group with different pairs', { ...parent, groupPenultimate: changed, auditGroupPenultimate: changed }, false],
    ['group with contradictory headcounts', { ...parent, auditGroupPenultimate: changed }, null],
    ['articles', { articlesRequireAudit: true }, true],
    ['registered at year end', { registeredAuditorAtYearEnd: true }, true],
    ['voluntarily appointed auditor', { voluntaryAuditorForYear: true }, true],
  ] as const)('Å3 checks the audit report independently of K2 permission (%s)', async (_, changes, expected) => {
    const answers = { ...first, ...changes }
    const response = await post({ report_framework: 'k2', framework_assessment: answers })
    expect(response.status).toBe(200)
    const { data } = await response.json()
    expect(data.framework_assessment).toMatchObject(changes)
    expect(assessFramework(data.framework_assessment).auditRequired).toBe(expected)
    const report = validData()
    report.framework_assessment = data.framework_assessment
    const result = runAnnualReportPreflight(report, { period_closed: true, ledger_locked: true, closing_entry_id: 'closed' })
    const issue = result.issues.find(item => item.code === 'AUDIT_REPORT_EXTERNAL')
    expect(Boolean(issue)).toBe(expected === true)
    if (expected) {
      expect(issue).toMatchObject({ severity: 'warning', requires_reopen: false })
      expect(issue?.message).toMatch(/hänvisning.*revisionsberättelse/)
    }
    if (expected == null) expect(result.issues.some(item => item.code === 'FRAMEWORK_ASSESSMENT_REQUIRED')).toBe(true)
    if (expected == null) expect(result.preflight_status).toBe('failed')
    else if (answers.history === 'first') expect(result.preflight_status).toBe('passed')
  })

  it.each([
    ['2025-07-01', '2026-06-30', 'first', 'previous'],
    ['2025-07-01', '2026-12-31', 'first', 'new'],
    ['2025-07-01', '2026-12-31', 'second', 'previous'],
    ['2026-02-01', '2027-01-31', 'first', 'new'],
  ] as const)('Å3 keeps audit separate for %s to %s, %s', async (periodStart, periodEnd, history, version) => {
    const period = { period_start: periodStart, period_end: periodEnd }
    for (const voluntaryAuditorForYear of [undefined, false, true]) {
      const input = { ...first, periodStart, periodEnd, history, foreignBranch: false, voluntaryAuditorForYear }
      const response = await post({ report_framework: 'k2', framework_assessment: input }, period, false, history === 'second' ? 1 : 0)
      expect(response.status).toBe(200)
      const { data } = await response.json()
      expect(data.framework_version).toBe(version)
      expect(assessFramework(data.framework_assessment)).toMatchObject({
        status: 'eligible', version, auditRequired: voluntaryAuditorForYear ?? null,
      })
      const report = validData()
      Object.assign(report.fiscal_period, period)
      Object.assign(report, { framework_assessment: data.framework_assessment, framework_version: version })
      const issues = annualIntegrityProblems(report)
      expect(issues.some(issue => issue.code === 'FRAMEWORK_ASSESSMENT_REQUIRED')).toBe(voluntaryAuditorForYear === undefined)
    }
  })

  it.each([undefined, null])('Å3 saves the draft but blocks finalization with a missing voluntary auditor answer (%s)', async voluntaryAuditorForYear => {
    const answers = { ...first, voluntaryAuditorForYear }
    const response = await post({ report_framework: 'k2', framework_assessment: answers })
    expect(response.status).toBe(200)
    const { data } = await response.json()
    expect(data.framework_assessment.voluntaryAuditorForYear).toBe(voluntaryAuditorForYear)
    const report = validData()
    report.framework_assessment = data.framework_assessment
    const check = () => annualIntegrityProblems(report).some(item => item.code === 'FRAMEWORK_ASSESSMENT_REQUIRED')
    expect(check()).toBe(true)
    report.framework_assessment = { ...answers, voluntaryAuditorForYear: false }
    expect(check()).toBe(false)
  })

  it('Å3 saves disputed gross assets for correction but blocks finalization and preserves the audit warning', async () => {
    const own = { ...limit, balance: 48_000_001 }
    const gross = { ...own, employees: 51 }
    const net = { ...gross, balance: 40_000_000 }
    const answers = {
      ...first, ...parent, history: 'established', previous: own, penultimate: own,
      groupConsolidated: false, groupPrevious: { ...gross, balance: 48_000_000 }, groupPenultimate: gross,
      auditGroupPrevious: net, auditGroupPenultimate: net,
    }
    const response = await post({ report_framework: 'k2', framework_assessment: answers }, year, false, 2)
    expect(response.status).toBe(200)
    const { data } = await response.json()
    expect(data.framework_assessment).toEqual(answers)
    const report = validData()
    report.framework_assessment = data.framework_assessment
    const state = { period_closed: true, ledger_locked: true, closing_entry_id: 'closed' }
    const issues = runAnnualReportPreflight(report, state).issues
    expect(issues).toContainEqual(expect.objectContaining({ code: 'AUDIT_REPORT_EXTERNAL', severity: 'warning' }))
    expect(issues).toContainEqual(expect.objectContaining({ code: 'FRAMEWORK_ASSESSMENT_REQUIRED', severity: 'blocking' }))
  })

  it('rejects first year with a linked earlier period', async () => {
    const response = await post({ report_framework: 'k2', framework_assessment: first }, { ...year, previous_period_id: 'prior' })
    expect(response.status).toBe(422)
    expect((await response.json()).error.details.code).toBe('K2_COMPARATIVE_HISTORY')
    expect(save).not.toHaveBeenCalled()
  })
  it('rejects an assessment for other dates', async () => {
    expect((await post({ report_framework: 'k2', framework_assessment: first }, { ...year, period_start: '2025-02-01' })).status).toBe(422)
    expect(save).not.toHaveBeenCalled()
  })
  it('requires a period framework with the annual answers but allows independent narrative changes', async () => {
    expect((await post({ framework_assessment: first })).status).toBe(422)
    expect(save).not.toHaveBeenCalled()
    expect((await post({ description: 'Verksamhet' })).status).toBe(200)
  })
  it('does not save new answers if the document lock could not be checked', async () => {
    const response = await post({ report_framework: 'k2', framework_assessment: first }, year, true)
    expect(response.status).toBeGreaterThanOrEqual(500)
    expect(save).not.toHaveBeenCalled()
  })
})

it('preserves matching answers and starts a fresh review when either date changes', () => {
  expect(assessmentForPeriod(year, first)).toBe(first)
  expect(assessmentForPeriod(year, first, true)).toEqual({ ...first, history: undefined })
  const second = { ...first, history: 'second' } as const
  expect(assessmentForPeriod(year, second, true)).toBe(second)
  expect(assessmentForPeriod(year, second, true, true)).toEqual({ ...second, history: undefined })
  for (const period of [{ ...year, period_start: '2025-02-01' }, { ...year, period_end: '2025-11-30' }]) {
    expect(assessmentForPeriod(period, first)).toEqual({ periodStart: period.period_start, periodEnd: period.period_end })
  }
})

it('checks an old second-year answer against the full overview before finalizing', () => {
  const data = validData()
  data.framework_assessment!.history = 'second'
  data.prior_period = { id: 'prior', name: '2024', source_type: null, source_label: null, verified_at: null, verified_by: null }
  const years = data.forvaltningsberattelse.flerarsoversikt
  years.unshift({ ...years[0], year: '2024' })
  const historyIssue = () => annualIntegrityProblems(data).some(p => p.code === 'K2_COMPARATIVE_HISTORY')
  expect(historyIssue()).toBe(false)
  years.unshift({ ...years[0], year: '2023' })
  expect(historyIssue()).toBe(true)
})
