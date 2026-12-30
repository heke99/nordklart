import { expect, it, vi } from 'vitest'
import { GET } from '@/app/api/bookkeeping/fiscal-periods/[id]/arsredovisning/ixbrl/route'
import { K2_BR_MAPPINGS, K2_RR_MAPPINGS } from '../k2-mapper'
import {
  buildK2FormalReportModel,
  formalBalanceSheetLines,
  formalIncomeStatementLines,
} from '../../formal-report/k2-model'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/platform/entitlements', () => ({}))
vi.mock('@/lib/api/with-route-context', () => ({
  withRouteContext:
    (
      _operation: string,
      handler: (request: Request, context: unknown, params: unknown) => Promise<Response>,
    ) =>
    (request: Request, params: unknown) =>
      handler(request, { user: { id: 'user' }, companyId: 'company', supabase: db }, params),
}))
vi.mock('@/lib/errors/get-structured-error', () => ({
  errorResponse: (err: unknown) => {
    throw err
  },
}))
vi.mock('../../arsredovisning/version-service', () => ({}))
vi.mock('../../arsredovisning/signature-service', () => ({ listSignatureRequests: async () => [] }))
const { rpc, loadReport } = vi.hoisted(() => ({ rpc: vi.fn(), loadReport: vi.fn() }))
vi.mock('../../arsredovisning/build-data', () => ({ buildArsredovisningData: loadReport }))
vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => ({ rpc }) }))

const periods = ['2025', '2024'].map((year, i) => ({
  id: year,
  name: year,
  period_start: year + '-01-01',
  period_end: year + '-12-31',
  previous_period_id: i === 0 ? '2024' : null,
}))
const db = {
  from(table: string) {
    const q = {
      select: () => q,
      eq: () => q,
      in: () => q,
      order: () => ({ data: periods }),
      single: () => ({ data: periods[0] }),
      maybeSingle: () => ({
        data: table === 'fiscal_periods' ? periods[1] : { preview_id: 'ok', proposed_dividend: 0 },
      }),
      data: [],
    }
    return q
  },
}
// Exercise every concept in both years with distinguishable amounts and
// opposite signs. This presentation fixture is deliberately not a legal filing.
function balance(multiplier: number) {
  const rows = (mappings: typeof K2_RR_MAPPINGS) =>
    mappings.map(({ ranges, balance, concept }, i) => {
      const net = multiplier * (1234 + i) * (balance === 'debit' ? 1 : -1)
      return {
        account_number: ranges[0].start,
        account_name: concept,
        closing_debit: Math.max(net, 0),
        closing_credit: Math.max(-net, 0),
      }
    })
  return { full: rows(K2_BR_MAPPINGS), preClosing: rows(K2_RR_MAPPINGS) }
}
function makeReport(emptyCurrent: boolean) {
  const model = buildK2FormalReportModel(
    emptyCurrent ? { preClosing: [], full: [] } : balance(1),
    balance(-2),
  )
  return {
    fiscal_period: periods[0],
    company: { name: 'Demo AB', org_number: '556677-8899', city: 'Lund' },
    accounting_framework: 'k2',
    formal_report: model,
    prior_period: periods[1],
    resultatrakning: formalIncomeStatementLines(model),
    balansrakning: formalBalanceSheetLines(model),
    forvaltningsberattelse: { description: 'Demo', flerarsoversikt: [], egen_kapital_changes: [] },
    warnings: [],
    noter: [],
  }
}

it.each(
  ['one_time_purchase', 'feature_entitlement'].flatMap((source) =>
    [false, true].map((emptyCurrent) => ({ source, emptyCurrent })),
  ),
)(
  'Å4 reconciles statement amounts via $source, empty current year $emptyCurrent',
  async ({ source, emptyCurrent }) => {
    const report = makeReport(emptyCurrent)
    loadReport.mockResolvedValueOnce(report)
    const model = report.formal_report
    rpc.mockResolvedValueOnce({ data: [{ allowed: true, access_source: source }] })
    const response = await GET(new Request('http://localhost/annual/ixbrl'), {
      params: Promise.resolve({ id: '2025' }),
    })
    expect(rpc).toHaveBeenLastCalledWith('resolve_year_end_period_capability_for_user', {
      p_user_id: 'user',
      p_company_id: 'company',
      p_fiscal_period_id: '2025',
      p_require_write: false,
    })
    expect(response.status).toBe(200)
    expect(response.headers.get('X-Annual-Report-Status')).toBe('draft')
    const text = await response.text()
    const statements = text.slice(text.indexOf('id="ar-page-3"'), text.indexOf('id="ar-page-5"'))
    const facts = [...statements.matchAll(/(-?)<ix:nonFraction ([^>]+)>([^<]+)<\/ix:nonFraction>/g)]
    expect(facts).toHaveLength(2 * model.nodes.filter((node) => node.taxonomyConcept).length)
    expect(facts).toHaveLength(244)
    for (const node of model.nodes) {
      if (!node.taxonomyConcept) continue
      const rows = facts.filter((m) => m[2].includes(':' + node.taxonomyConcept + '"'))
      expect(rows, node.key).toHaveLength(2)
      for (const [index, field] of (['current', 'previous'] as const).entries()) {
        const [, sign, attrs, value] = rows[index]
        const amount = node[field]!
        expect(attrs, node.key).toContain(
          'contextRef="' + (node.reportType === 'income_statement' ? 'period' : 'balans') + index + '"',
        )
        expect(attrs, node.key).toContain('unitRef="SEK"')
        expect(attrs, node.key).toContain('decimals="0"')
        expect(attrs, node.key).toContain('scale="0"')
        expect(attrs.includes('sign="-"'), node.key).toBe(amount < 0)
        expect(Number(value.replaceAll(' ', '')), node.key).toBe(Math.abs(amount))
        expect(sign, node.key).toBe((index ? node.displayPrevious! : node.displayCurrent) < 0 ? '-' : '')
      }
    }
  },
)
