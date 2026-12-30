import { expect, it, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import { GET as pdf } from '@/app/api/bookkeeping/fiscal-periods/[id]/arsredovisning/pdf/route'
import { validData } from '../../arsredovisning/__tests__/annual-fixture'
import { attachAnnualAnnotations } from '../../arsredovisning/note-references'
import { applyVerifiedComparativeSnapshot } from '../../formal-report/k2-model'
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
let proposal: { current_year_result: number; free_equity: number; carried_forward: number }
const db = {
  from(table: string) {
    const q = {
      select: () => q,
      eq: () => q,
      in: () => q,
      order: () => ({ data: periods }),
      single: () => ({ data: periods[0] }),
      maybeSingle: () => ({
        data: table === 'fiscal_periods' ? periods[1] : { preview_id: 'ok', proposed_dividend: 0, ...proposal },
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
    const equity = report.formal_report!.totals.frittEgetKapital.current
    proposal = { current_year_result: report.formal_report!.totals.aretsResultat.current, free_equity: equity, carried_forward: equity }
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

it.each(['one_time_purchase', 'feature_entitlement'])('Å4 keeps company disclosures on zero subtotals in PDF and iXBRL via %s', async source => {
  const report = validData()
  const model = applyVerifiedComparativeSnapshot(report.formal_report!, report.formal_report!)
  report.formal_report = model
  report.fiscal_period = periods[0]
  report.prior_period = { ...periods[1], source_type: 'manually_verified' }
  report.framework_assessment!.history = 'second'
  report.forvaltningsberattelse.flerarsoversikt.unshift({
    ...report.forvaltningsberattelse.flerarsoversikt[0], year: '2024',
  })
  report.resultatrakning = formalIncomeStatementLines(model)
  report.balansrakning = formalBalanceSheetLines(model)
  const titles = ['Summa bokslutsdispositioner', 'Summa avsättningar']
  report.noter = attachAnnualAnnotations([], titles.map((target_id, i) => ({
    target_type: 'annual_report_section', target_id, annotation_text: 'Avtal ' + (i + 1) + ' med Ek & Bok AB 2024–2025.',
  })), report, new Set())
  expect(report.noter.map(n => n.annotation?.concept)).toEqual(['Bokslutsdispositioner', 'Avsattningar'])
  const read = async (handler: typeof GET) => {
    rpc.mockResolvedValueOnce({ data: [{ allowed: true, access_source: source }] })
    const equity = report.formal_report!.totals.frittEgetKapital.current
    proposal = { current_year_result: report.formal_report!.totals.aretsResultat.current, free_equity: equity, carried_forward: equity }
    loadReport.mockResolvedValueOnce(report)
    const result = await handler(new Request('http://localhost/annual'), { params: Promise.resolve({ id: '2025' }) })
    expect(result.status).toBe(200)
    expect(result.headers.get('X-Annual-Report-Status')).toBe('draft')
    return result
  }
  const bytes = Buffer.from(await (await read(pdf)).arrayBuffer())
  const text = execFileSync('/usr/bin/pdftotext', ['-raw', '-', '-'], { input: bytes, encoding: 'utf8' }).replace(/\s+/g, ' ')
  const xhtml = await (await read(GET)).text()
  for (const [index, title] of titles.entries()) {
    const n = index + 1
    expect(text).toContain(title + ' (Not ' + n + ') 0 0')
    const row = xhtml.match(/<tr[^>]*>[\s\S]*?<\/tr>/g)?.find(r => r.includes('href="#not-' + n + '"'))
    expect.soft(row, title).toContain(title)
    expect.soft(row?.match(/>0<\/ix:nonFraction>/g) ?? [], title).toHaveLength(2)
    const body = 'Avtal ' + n + ' med Ek & Bok AB 2024-2025.'
    expect(text.split(body)).toHaveLength(2)
    expect.soft(xhtml.replaceAll('&amp;', '&').split(body)).toHaveLength(2)
  }
})
