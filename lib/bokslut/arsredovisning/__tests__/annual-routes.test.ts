import { createHash } from 'node:crypto'
import { beforeEach, expect, it, vi } from 'vitest'
import { annualReviewBasis, ledgerReviewProblems } from '../ledger-review'
import { validData } from './annual-fixture'
import { GET as pdf } from '@/app/api/bookkeeping/fiscal-periods/[id]/arsredovisning/pdf/route'
import { GET as ixbrl } from '@/app/api/bookkeeping/fiscal-periods/[id]/arsredovisning/ixbrl/route'
import { GET as validate } from '@/app/api/bookkeeping/fiscal-periods/[id]/arsredovisning/ixbrl/validate/route'
import { POST as finalize } from '@/app/api/bookkeeping/fiscal-periods/[id]/arsredovisning/finalize/route'
import { POST as compare } from '@/app/api/bookkeeping/fiscal-periods/[id]/arsredovisning/comparatives/route'
import { POST as move } from '@/app/api/bookkeeping/fiscal-periods/[id]/arsredovisning/reclassifications/route'

vi.mock('@/lib/api/with-route-context', () => ({
  withRouteContext: (_name: string, handler: unknown) => handler,
}))
vi.mock('@/lib/year-end/access', () => ({ requireYearEndAccess: async () => ({ allowed: true }) }))
vi.mock('@/lib/bokslut/arsredovisning/build-data', () => ({ buildArsredovisningData: async () => report }))
vi.mock('@/lib/bokslut/arsredovisning/signature-service', () => ({ listSignatureRequests: async () => [] }))
vi.mock('@/lib/reports/trial-balance', () => ({
  generateTrialBalance: async () => ({
    rows: [{ account_number: '2611', closing_debit: 4144, closing_credit: 0 }],
  }),
}))
vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => ({ rpc: write }) }))

const write = vi.fn()
const record = vi.fn().mockResolvedValue({})
const current = '55555555-5555-4555-8555-555555555555'
const prior = '66666666-6666-4666-8666-666666666666'
let report: ReturnType<typeof validData>
let tables: Record<string, unknown>
beforeEach(() => {
  vi.clearAllMocks()
  report = validData()
  report.fiscal_period.id = current
  tables = {
    fiscal_periods: {
      ...report.fiscal_period,
      previous_period_id: prior,
      is_closed: false,
      ledger_locked: false,
    },
    annual_report_projects: { status: 'draft', annual_report_locked: false, document_revision: 1 },
    annual_report_presentation_reclassifications: [],
  }
})
const download = vi.fn()
const supabase = {
  storage: { from: () => ({ download }) },
  rpc: record,
  from(name: string) {
    let source = false
    const q = {
      select: () => q,
      eq: (key: string, val: string) => {
        if (key === 'id' && val === prior) source = true
        return q
      },
      in: () => q,
      is: async () => ({ data: tables[name] }),
      upsert: async () => ({}),
      single: async () => ({ data: tables[name] }),
      maybeSingle: async () => ({ data: source ? { id: prior, name: '2024' } : (tables[name] ?? null) }),
    }
    return q
  },
}
async function call(route: unknown, body?: unknown, final = false) {
  const req = new Request('http://local.invalid/' + (final ? '?final=true' : ''), {
    method: body ? 'POST' : 'GET',
    body: body ? JSON.stringify(body) : undefined,
    headers: { 'content-type': 'application/json' },
  })
  const ctx = { user: { id: 'user' }, companyId: 'company', supabase, log: { error: vi.fn() } }
  const params = { params: Promise.resolve({ id: current }) }
  const handler = route as (r: Request, c: typeof ctx, p: typeof params) => Promise<Response>
  return handler(req, ctx, params)
}
async function rejected(res: Response, status: number, reason: RegExp) {
  expect(res.status).toBe(status)
  const { error } = await res.json()
  expect(error.details?.reason ?? error.message).toMatch(reason)
  expect(write).not.toHaveBeenCalled()
  for (const [operation] of record.mock.calls) expect(operation).toBe('record_annual_report_preflight')
  return error
}
it.each([
  ['PDF', pdf],
  ['iXBRL', ixbrl],
] as const)('rejects missing final %s', async (_, route) => {
  const error = await rejected(await call(route, undefined, true), 422, /Färdigställ/)
  expect(error.details.code).toBe('ANNUAL_REPORT_FINAL_VERSION_NOT_FOUND')
})
it('blocks rendering and validation before the close and approved disposition', async () => {
  for (const route of [ixbrl, validate]) {
    await rejected(await call(route), 409, /Slutför bokslutet/)
    tables.year_end_runs = { preview_id: 'closed' }
    await rejected(await call(route), 409, /resultatdisposition/)
    delete tables.year_end_runs
  }
})
it('rejects premature finalization and identifies remaining work', async () => {
  report.signatures = []
  const error = await rejected(await call(finalize, {}), 422, /blockerare/)
  expect(error.details.preflight.blocking_issue_count).toBeGreaterThan(0)
  expect(record).toHaveBeenCalledTimes(1)
})
it('returns actionable conflict on a second finalization', async () => {
  tables.annual_report_projects = { annual_report_locked: true }
  await rejected(await call(finalize, {}), 409, /ny version/i)
})
it('rejects a one öre excess with the available balance', async () => {
  report = validData({ unreclassifiedVat: true })
  report.fiscal_period.id = current
  const error = await rejected(
    await call(move, {
      account_number: '2611',
      amount: 4144.01,
      target_concept: 'OvrigaFordringarKortfristiga',
      target_presentation: 'Fordringar',
      reason: 'Kontrollerat debetsaldo',
    }),
    422,
    /4\s?144/,
  )
  expect(error.details.maximum_amount).toBe(4144)
})
it('rejects the wrong year and malformed model before saving', async () => {
  const body = {
    source_fiscal_period_id: prior,
    source_type: 'manually_verified',
    source_label: 'Test',
    formal_report_snapshot: report.formal_report,
    overview_snapshot: report.forvaltningsberattelse.flerarsoversikt[0],
  }
  const ownYear = await rejected(
    await call(compare, { ...body, source_fiscal_period_id: current }),
    422,
    /föregående räkenskapsår/,
  )
  expect(ownYear.details.code).toBe('COMPARATIVE_PERIOD_MISMATCH')
  await rejected(await call(compare, body), 422, /2024|år/i)
  const error = await rejected(
    await call(compare, { ...body, formal_report_snapshot: {} }),
    422,
    /ofullständigt/,
  )
  expect(error.details.code).toBe('COMPARATIVE_MODEL_INVALID')
})
it('blocks an incomplete iXBRL model with a next action', async () => {
  tables.year_end_runs = { preview_id: 'closed' }
  tables.year_end_profit_dispositions = { status: 'approved' }
  report.formal_report = {} as never
  await rejected(await call(ixbrl), 422, /K2/)
})
it('refuses to substitute live bytes when a locked archive record is missing', async () => {
  tables.annual_report_projects = { status: 'signed', current_version_id: 'final' }
  tables.annual_report_versions = {
    id: 'final',
    version_number: 1,
    status: 'signed',
    pdf_sha256: '0'.repeat(64),
    ixbrl_sha256: '1'.repeat(64),
    pdf_document_id: 'pdf',
    ixbrl_document_id: 'ixbrl',
  }
  for (const route of [pdf, ixbrl])
    await rejected(await call(route, undefined, true), 409, /Kontakta supporten/)
})
it('blocks mismatched periods before rendering', async () => {
  tables.fiscal_periods = { ...report.fiscal_period, period_start: '2024-01-01' }
  await rejected(await call(validate), 409, /räkenskapsåret/)
})

it.each([
  ['pdf', pdf],
  ['ixbrl', ixbrl],
] as const)('serves only the originally signed %s bytes of the current final version', async (kind, route) => {
  // A pre-migration archive has no annual review. A new review of today's
  // ledger would block, but it cannot replace the signed bytes.
  report.review_basis = annualReviewBasis([], [], false)
  expect(ledgerReviewProblems(report).map(problem => problem.code)).toContain('ANNUAL_REGISTERED_CAPITAL')
  const bytes = 'signed ' + kind
  const hash = createHash('sha256').update(bytes).digest('hex')
  const version = {
    status: 'signed',
    id: 'final',
    version_number: 2,
    [kind + '_document_id']: 'doc',
    [kind + '_sha256']: hash,
  }
  tables.annual_report_projects = { status: 'signed', current_version_id: 'final' }
  tables.annual_report_versions = version
  tables.document_attachments = { id: 'doc', file_name: 'report', storage_path: 'file', sha256_hash: hash }
  download.mockResolvedValue({ data: new Blob([bytes]) })
  const exact = await call(route, undefined, true)
  expect(exact.status).toBe(200)
  expect(exact.headers.get('X-Annual-Report-Version')).toBe('2')
  expect(await exact.text()).toBe(bytes)
  download.mockResolvedValue({ data: new Blob(['corrupt']) })
  await rejected(await call(route, undefined, true), 409, /Kontakta supporten/)
  download.mockResolvedValue({ data: new Blob([bytes]) })
  tables.annual_report_versions = { ...version, [kind + '_sha256']: '0'.repeat(64) }
  await rejected(await call(route, undefined, true), 409, /Kontakta supporten/)
  tables.annual_report_versions = { ...version, status: 'superseded' }
  await rejected(await call(route, undefined, true), 409, /Kontakta supporten/)
})
