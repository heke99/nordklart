import { expect, it, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import { renderToBuffer } from '@react-pdf/renderer'
import { ArsredovisningPDF } from '../../arsredovisning/arsredovisning-pdf'
import { GET as pdf } from '@/app/api/bookkeeping/fiscal-periods/[id]/arsredovisning/pdf/route'
import { buildK2EquityRollforward } from '../../arsredovisning/equity-rollforward'
import { validData } from '../../arsredovisning/__tests__/annual-fixture'
import { runAnnualReportPreflight } from '../../arsredovisning/preflight'
import { attachAnnualAnnotations } from '../../arsredovisning/note-references'
import { applyVerifiedComparativeSnapshot } from '../../formal-report/k2-model'
import { GET } from '@/app/api/bookkeeping/fiscal-periods/[id]/arsredovisning/ixbrl/route'
import { buildIxbrlInput } from '../build-input'
import { generateK2IxbrlDocument } from '../document/k2-document'
import { runPreflightChecks } from '../validate/rules'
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
const signatures = vi.hoisted(() => vi.fn().mockResolvedValue([]))
vi.mock('../../arsredovisning/signature-service', () => ({ listSignatureRequests: signatures }))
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
  report.framework_assessment!.priorK2 = true
  report.forvaltningsberattelse.flerarsoversikt.unshift({
    ...report.forvaltningsberattelse.flerarsoversikt[0], year: '2024',
  })
  report.resultatrakning = formalIncomeStatementLines(model)
  report.balansrakning = formalBalanceSheetLines(model)
  report.company.prior_legal_name = 'Fo\u0308rra & Co–AB'
  report.forvaltningsberattelse.description = 'Verksamheten har sitt säte i Linköping.'
  report.forvaltningsberattelse.important_events = 'Utfall −250 kr & 3\n12 nya kunder.'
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
  expect(text).toContain('Tidigare företagsnamn: Förra & Co-AB')
  expect(text).toContain('Säte: Linköping')
  expect(text).toContain('Utfall -250 kr & 3 12 nya kunder.')
  const fact = (name: string) => xhtml.match(new RegExp(
    '<ix:nonNumeric contextRef="period0" name="[^"]+:' + name + '">([\\s\\S]*?)</ix:nonNumeric>',
  ))?.[1]
  expect.soft(fact('ForetagetsTidigareNamn')).toBe('Förra &amp; Co-AB')
  expect.soft(fact('ForetagetsSate')).toBe('Linköping')
  // An unescaped string fact consists of the descendant text. A bare br
  // has no text and would merge the two numbers into 312.
  expect.soft(fact('VasentligaHandelserRakenskapsaret')?.replace(/<[^>]+>/g, '').replace(/\s+/g, ' '))
    .toBe('Utfall -250 kr &amp; 3 12 nya kunder.')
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

it.each(['one_time_purchase', 'feature_entitlement'].flatMap(source =>
  [-1700, 1700].map(previous => ({ source, previous }))),
)('Å4 reconciles signed equity transfers and offsetting movements via $source, prior result $previous',
  async ({ source, previous }) => {
    const row = (account_number: string, net: number) => ({
      account_number, account_name: account_number, closing_debit: Math.max(net, 0), closing_credit: Math.max(-net, 0),
    })
    const year = (result: number, retained: number) => ({
      preClosing: [row('3001', -5000), row('6110', 5000 - result)],
      full: [row('1930', 25000 + retained + result), row('2081', -25000), row('2091', -retained), row('2099', -result)],
    })
    const current = -800
    const retained = 5000 + previous - 300
    const model = buildK2FormalReportModel(year(current, retained), year(previous, 5000))
    const events = [
      { event_type: 'prior_year_result_transfer', amount: Math.abs(previous) },
      { event_type: 'shareholder_contribution', amount: 1500 },
      { event_type: 'shareholder_contribution_repayment', amount: 1500 },
      { event_type: 'dividend_decision', amount: 100 },
      { event_type: 'dividend_decision', amount: 200 },
    ]
    const query = { select: () => query, eq: () => query, order: () => ({ data: events, count: events.length }) }
    const equity = await buildK2EquityRollforward({ from: () => query } as never, 'company', '2025', model)
    expect(equity.reconciled).toBe(true)
    const report = validData()
    report.formal_report = model
    report.fiscal_period = periods[0]
    report.prior_period = { ...periods[1], source_type: 'manually_verified' }
    report.framework_assessment!.history = 'second'
    report.framework_assessment!.priorK2 = true
    report.resultatrakning = formalIncomeStatementLines(model)
    report.balansrakning = formalBalanceSheetLines(model)
    report.forvaltningsberattelse.egen_kapital_changes = equity.rows
    report.forvaltningsberattelse.flerarsoversikt = [
      { year: '2024', net_revenue: 5000, result_after_financial: previous, soliditet_pct: 100 },
      { year: '2025', net_revenue: 5000, result_after_financial: current, soliditet_pct: 100 },
    ]
    proposal = { current_year_result: current, free_equity: retained + current, carried_forward: retained + current }
    loadReport.mockResolvedValueOnce(report)
    rpc.mockResolvedValueOnce({ data: [{ allowed: true, access_source: source }] })
    const response = await GET(new Request('http://localhost/annual/ixbrl'), { params: Promise.resolve({ id: '2025' }) })
    expect(response.status).toBe(200)
    const xhtml = await response.text()
    const facts = [...xhtml.matchAll(/(-?)<ix:nonFraction ([^>]+)>([^<]+)<\/ix:nonFraction>/g)]
    function fact(name: string, amount: number, displayed = amount, context = 'period0') {
      const rows = facts.filter(m => m[2].includes(':' + name + '"') && m[2].includes('contextRef="' + context + '"'))
      expect.soft(rows.length, name).toBeGreaterThan(0)
      for (const [, minus, attrs, value] of rows) {
        const abs = Number(value.replaceAll(' ', ''))
        expect.soft(attrs.includes('sign="-"') ? -abs : abs, name).toBe(amount)
        expect.soft(minus ? -abs : abs, name).toBe(displayed)
      }
    }
    fact('AretsResultatEgetKapital', previous, previous, 'balans1')
    fact('AretsResultatEgetKapital', current, current, 'balans0')
    fact('ForandringEgetKapitalBalanseratResultatBalanserasNyRakning', previous)
    fact('ForandringEgetKapitalAretsResultatBalanserasNyRakning', -previous)
    for (const column of ['BalanseratResultat', 'Totalt']) {
      fact('ForandringEgetKapital' + column + 'ErhallnaAktieagartillskott', 1500)
      fact('ForandringEgetKapital' + column + 'AterbetalningAktieagartillskott', 1500, -1500)
      fact('ForandringEgetKapital' + column + 'Utdelning', 300, -300)
    }
    expect(xhtml).not.toContain('Övrig förändring')
  })

it('Å4 does not fill a missing business description with the registered office or repeat a lone name', async () => {
  const report = validData()
  report.fiscal_period = periods[0]
  report.forvaltningsberattelse.description = '   '
  signatures.mockResolvedValueOnce([{ signer_name: 'Anna', role: 'Styrelseledamot', status: 'signed', signed_at: '2026-04-30T10:00:00Z' }])
  proposal = { current_year_result: 19844, free_equity: 25150, carried_forward: 25150 }
  const input = await buildIxbrlInput(db as never, 'company', '2025', { annualReport: report, todayIso: '2026-06-01' })
  const codes = runPreflightChecks(input).errors.map(e => e.code)
  expect.soft(codes).toContain('1051')
  expect.soft(codes).toContain('1201')
  expect(input.underskrifter.signers[0]).toMatchObject({ firstName: 'Anna', lastName: '' })
})

it.each([5000, -5000])('Å4 never identifies an unexplained share capital change of %i as a new issue', async delta => {
  const year = (amount: number) => ({
    full: [
      { account_number: '1930', account_name: 'Bank', closing_debit: amount, closing_credit: 0 },
      { account_number: '2081', account_name: 'Aktiekapital', closing_debit: 0, closing_credit: amount },
    ],
    preClosing: [],
  })
  const model = buildK2FormalReportModel(year(25000 + delta), year(25000))
  const query = { select: () => query, eq: () => query, order: () => ({ data: [], count: 0 }) }
  const equity = await buildK2EquityRollforward({ from: () => query } as never, 'company', '2025', model)
  expect(equity.reconciled).toBe(false)
  const report = validData()
  report.formal_report = model
  report.fiscal_period = periods[0]
  report.prior_period = { ...periods[1], source_type: 'manually_verified' }
  report.framework_assessment!.history = 'second'
  report.framework_assessment!.priorK2 = true
  report.resultatrakning = formalIncomeStatementLines(model)
  report.balansrakning = formalBalanceSheetLines(model)
  report.forvaltningsberattelse.egen_kapital_changes = equity.rows
  proposal = { current_year_result: 0, free_equity: 0, carried_forward: 0 }
  const input = await buildIxbrlInput(db as never, 'company', '2025', { annualReport: report })
  const draft = generateK2IxbrlDocument(input, { isDraft: true }).xhtml
  expect(draft.includes('Nyemission')).toBe(false)
  const row = draft.match(/<tr[^>]*>[\s\S]*?<\/tr>/g)?.find(r => r.includes('Ej klassificerad förändring'))
  expect(row?.match(/<td class="num">-?5 000<\/td>/g)).toEqual(Array(2).fill(`<td class="num">${delta < 0 ? '-' : ''}5 000</td>`))
  expect(runPreflightChecks(input).errors.map(e => e.code)).toContain('K2_SHARE_CAPITAL_MOVEMENT')
})

it.each([true, false, null, undefined])('Å4 declares liquidation only when confirmed on all three draft covers (%s)', async status => {
  const report = validData()
  report.fiscal_period = periods[0]
  if (status === undefined) delete report.company.in_liquidation
  else report.company.in_liquidation = status
  proposal = { current_year_result: 19844, free_equity: 25150, carried_forward: 25150 }
  const read = async (handler: typeof GET, source: string) => {
    rpc.mockResolvedValueOnce({ data: [{ allowed: true, access_source: source }] })
    loadReport.mockResolvedValueOnce(report)
    const result = await handler(new Request('http://localhost/annual'), { params: Promise.resolve({ id: '2025' }) })
    expect(result.status).toBe(200)
    expect(result.headers.get('X-Annual-Report-Status')).toBe('draft')
    return result
  }

  const xhtml = await (await read(GET, 'one_time_purchase')).text()
  const cover = xhtml.slice(xhtml.indexOf('id="ar-page-1"'), xhtml.indexOf('id="ar-page-2"'))
  expect.soft(cover.includes('<p>Bolaget är i likvidation.</p>')).toBe(status === true)
  expect.soft(xhtml.match(/Bolaget är i likvidation\./g) ?? []).toHaveLength(status === true ? 1 : 0)
  expect.soft(xhtml).not.toMatch(/<ix:[^>]*name="[^"]*likvidation/i)
  for (const framework of ['k2', 'k3'] as const) {
    report.accounting_framework = framework
    const input = Buffer.from(await (await read(pdf, 'feature_entitlement')).arrayBuffer())
    const text = execFileSync('/usr/bin/pdftotext', ['-raw', '-f', '1', '-l', '1', '-', '-'], { input, encoding: 'utf8' })
      .replace(/\s+/g, ' ')
    const identity = text.split('Kvarvarande blockerare')[0]
    expect(identity).toContain(report.company.org_number)
    expect.soft(identity.match(/Bolaget är i likvidation\./g) ?? [], framework).toHaveLength(status === true ? 1 : 0)
  }
})

it.each([true, false, null, undefined])('Å4 requires a confirmed no for final K2 PDF and iXBRL (%s)', async status => {
  const report = validData()
  if (status === undefined) delete report.company.in_liquidation
  else report.company.in_liquidation = status
  const firstYear = {
    from(table: string) {
      // This signed report covers the first fiscal year with no comparative period.
      const query = db.from(table)
      return Object.assign(query, { single: () => ({ data: report.fiscal_period }) })
    },
  }
  proposal = { current_year_result: 19844, free_equity: 25150, carried_forward: 25150 }
  signatures.mockResolvedValueOnce(report.signatures.map(s => ({ ...s, signer_name: s.name })))
  const input = await buildIxbrlInput(firstYear as never, 'company', report.fiscal_period.id, {
    annualReport: report, todayIso: '2026-06-01',
  })
  const pdfDocument = () => ArsredovisningPDF({ data: report, isDraft: false })
  const digitalDocument = () => generateK2IxbrlDocument(input, { isDraft: false }).xhtml
  const codes = runPreflightChecks(input, '2026-06-01').errors.map(error => error.code)
  if (status !== false) {
    expect(codes).toEqual([status === true ? 'LIQUIDATION_MANUAL_REVIEW' : 'LIQUIDATION_STATUS_REQUIRED'])
    expect(pdfDocument).toThrow(/likvidation/i)
    expect(digitalDocument).toThrow(/likvidation/i)
    return
  }
  expect(codes).toEqual([])
  const xhtml = digitalDocument()
  const bytes = await renderToBuffer(pdfDocument())
  const text = execFileSync('/usr/bin/pdftotext', ['-raw', '-', '-'], { input: bytes, encoding: 'utf8' })
  for (const output of [text, xhtml]) {
    expect(output).toContain('Fastställelseintyg')
    expect(output).not.toMatch(/likvidation|UTKAST/i)
  }
})

it.each([
  { value: 1000.50, shown: '1 001', difference: -1, total: 2001 },
  { value: 1000.40, shown: '1 000', difference: 1, total: 2001 },
  { value: 1000, shown: '1 000', difference: 0, total: 2000 },
])('Å4 reconciles categories rounded separately within one asset post ($value)', async ({ value, shown, difference, total }) => {
  const { buildAnlaggningstillgangarNote } = await import('../../arsredovisning/anlaggningstillgangar-note')
  const report = validData()
  const balance = (account_number: string, value: number) => ({
    account_number, account_name: account_number, closing_debit: Math.max(value, 0), closing_credit: Math.max(-value, 0),
  })
  const model = buildK2FormalReportModel({
    preClosing: [balance('3001', -21300), balance('6110', 1456)],
    full: [balance('1930', 25150 - 2 * value), balance('1220', value), balance('1250', value),
      balance('2099', -19844), balance('2091', -5306)],
  }, null)
  report.formal_report = model
  report.resultatrakning = formalIncomeStatementLines(model)
  report.balansrakning = formalBalanceSheetLines(model)
  report.noter = [buildAnlaggningstillgangarNote({
    noteNumber: 1, periodStart: '2025-01-01', periodEnd: '2025-12-31',
    assets: ['equipment', 'computer'].map((category, i) => ({
      category, bas_asset_account: i ? '1250' : '1220', acquisition_date: '2025-12-01',
      acquisition_cost: value, salvage_value: 0, useful_life_months: 60,
      disposed_at: null, postedDepreciation: { opening: 0, current: 0 },
    })),
  })!]
  report.noter[0].generated = true
  const source = { from: (table: string) => Object.assign(db.from(table), { single: () => ({ data: report.fiscal_period }) }) }
  proposal = { current_year_result: 19844, free_equity: 25150, carried_forward: 25150 }
  signatures.mockResolvedValueOnce(report.signatures.map(s => ({ ...s, signer_name: s.name })))
  const input = await buildIxbrlInput(source as never, 'company', 'period', { annualReport: report, todayIso: '2026-06-01' })
  const xhtml = generateK2IxbrlDocument(input).xhtml
  const bytes = await renderToBuffer(ArsredovisningPDF({ data: report, isDraft: false }))
  const pdfText = execFileSync('/usr/bin/pdftotext', ['-raw', '-', '-'], { input: bytes, encoding: 'utf8' })
  expect(model.br.InventarierVerktygInstallationer.current).toBe(total)
  for (const raw of [pdfText, xhtml.split('id="not-1"')[1].split('id="ar-page-6"')[0].replace(/<[^>]+>/g, ' ')]) {
    const text = raw.replace(/\s+/g, ' ')
    expect(text.split('Utgående redovisat värde: ' + shown + ' kr')).toHaveLength(3)
    if (!difference) expect(text).not.toContain('Avrundningsdifferens')
    else {
      expect.soft(text).toContain('Avrundningsdifferens: ' + difference + ' kr')
      expect.soft(text).toContain('Summa 2025-12-31: 2 001 kr')
    }
  }
  // The rounded totals remain identical after a one-öre edit.
  const { assetRollforwardBody } = await import('../../arsredovisning/anlaggningstillgangar-note')
  const rows = structuredClone(input.noter[0].asset_rollforward!)
  rows[0].tillkommande = rows[0].ubAnskaffning = rows[0].ubRedovisat = value + 0.01
  input.noter[0] = { ...input.noter[0], asset_rollforward: rows, body: assetRollforwardBody(rows) }
  expect(runPreflightChecks(input).errors.map(issue => issue.code)).toContain('K2_ASSET_BALANCE_MISMATCH')
  expect(() => generateK2IxbrlDocument(input)).toThrow(/före avrundning/)
})

it.each([
  { cost: 1000.50, depreciation: 0, count: 2, printed: 2002, diff: -1, total: 2001 },
  { cost: 1000.40, depreciation: 0, count: 2, printed: 2000, diff: 1, total: 2001 },
  { cost: 1000.50, depreciation: 100.40, count: 1, printed: 901, diff: -1, total: 900 },
  { cost: 1000.40, depreciation: 100.50, count: 1, printed: 899, diff: 1, total: 900 },
  { cost: 1000.50, depreciation: 100.50, count: 1, printed: 900, diff: 0, total: 900 },
])('Å4 reconciles the prior balance date after disposal ($cost, $depreciation, $count)', async ({
  cost, depreciation, count, printed, diff, total,
}) => {
  const { buildAnlaggningstillgangarNote } = await import('../../arsredovisning/anlaggningstillgangar-note')
  const { formatAnnualReportAmount: fmt } = await import('../../arsredovisning/format')
  const report = validData()
  // The shortened current year and its predecessor end in the same calendar year.
  const current = { ...periods[0], name: 'Hösten 2025', period_start: '2025-07-01' }
  const prior = { ...periods[1], name: '2024/25', period_start: '2024-07-01', period_end: '2025-06-30' }
  report.fiscal_period = current
  report.prior_period = { ...prior, source_type: 'manually_verified' }
  report.framework_assessment = { ...report.framework_assessment!, priorK2: true, history: 'second', periodStart: current.period_start }
  report.forvaltningsberattelse.turnover_comment = 'Bolaget har börjat sälja tjänster.'
  report.forvaltningsberattelse.flerarsoversikt[0].year = current.name
  report.forvaltningsberattelse.flerarsoversikt.unshift({
    year: prior.name, net_revenue: 0, result_after_financial: 0, soliditet_pct: 100,
  })
  const balance = (account_number: string, value: number) => ({
    account_number, account_name: account_number, closing_debit: Math.max(value, 0), closing_credit: Math.max(-value, 0),
  })
  const assets = ['equipment', 'computer'].slice(0, count).map((category, i) => ({
    category, bas_asset_account: i ? '1250' : '1220', acquisition_date: '2025-01-01',
    acquisition_cost: cost, salvage_value: 0, useful_life_months: 60,
    disposed_at: '2025-08-01', postedDepreciation: { opening: depreciation, current: 0 },
  }))
  const snapshot = buildK2FormalReportModel({
    preClosing: [],
    full: [balance('1930', 5306 - count * (cost - depreciation)), balance('2091', -5306),
      ...assets.map(asset => balance(asset.bas_asset_account, cost)), balance('1229', -depreciation * count)],
  }, null)
  const model = applyVerifiedComparativeSnapshot(report.formal_report!, snapshot)
  report.formal_report = model
  report.resultatrakning = formalIncomeStatementLines(model)
  report.balansrakning = formalBalanceSheetLines(model)
  report.noter = [buildAnlaggningstillgangarNote({
    noteNumber: 1, periodStart: current.period_start, periodEnd: current.period_end, assets,
  })!]
  report.noter[0].generated = true
  const source = {
    from: (table: string) => table !== 'fiscal_periods' ? db.from(table) : Object.assign(db.from(table), {
      single: () => ({ data: current }), maybeSingle: () => ({ data: prior }), order: () => ({ data: [current, prior] }),
    }),
  }
  proposal = { current_year_result: 19844, free_equity: 25150, carried_forward: 25150 }
  signatures.mockResolvedValueOnce(report.signatures.map(s => ({ ...s, signer_name: s.name })))
  const input = await buildIxbrlInput(source as never, 'company', '2025', { annualReport: report, todayIso: '2026-06-01' })
  const xhtml = generateK2IxbrlDocument(input).xhtml
  const bytes = await renderToBuffer(ArsredovisningPDF({ data: report, isDraft: false }))
  const pdf = execFileSync('/usr/bin/pdftotext', ['-raw', '-', '-'], { input: bytes, encoding: 'utf8' })
  const compact = (value: string) => value.replace(/\s+/g, ' ')
  const tagged = xhtml.match(/<ix:nonFraction contextRef="balans1" name="[^"]+:InventarierVerktygInstallationer"[^>]*>([^<]*)</)?.[1]
  expect(tagged).toBe(compact(fmt(total)))
  expect(model.br.InventarierVerktygInstallationer).toMatchObject({ current: 0, previous: total })
  for (const raw of [pdf.split('Not 1 - Anläggningstillgångar')[1],
    xhtml.split('id="not-1"')[1].split('id="ar-page-6"')[0].replace(/<[^>]+>/g, ' ')]) {
    const text = compact(raw)
    expect(text).toContain('Utgående redovisat värde: 0 kr')
    expect(text).not.toContain('Summa 2025-12-31:')
    if (diff === 0) expect(text).not.toContain('Avrundningsdifferens')
    else {
      expect.soft(text).toContain('Summa avrundade delposter: ' + compact(fmt(printed)) + ' kr')
      expect.soft(text).toContain('Avrundningsdifferens: ' + diff + ' kr')
      expect.soft(text).toContain('Summa 2025-06-30: ' + compact(fmt(total)) + ' kr')
    }
  }
  // The same whole-SEK balance must not conceal a one-öre discrepancy
  // between the verified comparison and the opening register.
  const basis = input.assetBasis!.InventarierVerktygInstallationer
  basis.previous = Math.round(basis.previous! * 100 + 1) / 100
  expect(() => generateK2IxbrlDocument(input)).toThrow(/ingående värde.*före avrundning/)
  expect(generateK2IxbrlDocument(input, { isDraft: true }).xhtml).not.toContain('Summa 2025-06-30:')
  const altered = { ...report, formal_report: { ...model, assetBasis: input.assetBasis } }
  expect(() => ArsredovisningPDF({ data: altered, isDraft: false })).toThrow(/ingående värde.*före avrundning/)
})

it.each([
  { ore: 0, comment: null, blocked: false },
  { ore: 0.01, comment: null, blocked: true },
  { ore: 0.01, comment: '\u200B', blocked: true },
  { ore: 0.01, comment: ' \u200D\u00AD ', blocked: true },
  { ore: 0.01, comment: 'Försäljningen ökade tack vare ett nytt avtal.', blocked: false },
])('Å4 applies the turnover threshold to a whole-krona overview plus $ore with comment "$comment"', async ({ ore, comment, blocked }) => {
  const report = validData()
  const row = (account_number: string, value: number) => ({
    account_number, account_name: account_number, closing_debit: Math.max(value, 0), closing_credit: Math.max(-value, 0),
  })
  // 16 400 * 1.30 = 21 320. With no comment only the model retains the extra öre.
  const model = buildK2FormalReportModel({
    preClosing: [row('3001', -21320 - ore), row('6110', 1476 + ore)],
    full: [row('1930', 25150), row('2099', -19844), row('2091', -5306)],
  }, {
    preClosing: [row('3001', -16400), row('6110', 16400)],
    full: [row('1930', 5306), row('2091', -5306)],
  })
  report.formal_report = model
  report.fiscal_period = periods[0]
  report.prior_period = { ...periods[1], source_type: 'manually_verified' }
  report.framework_assessment!.history = 'second'
  report.framework_assessment!.priorK2 = true
  report.resultatrakning = formalIncomeStatementLines(model)
  report.balansrakning = formalBalanceSheetLines(model)
  report.forvaltningsberattelse.turnover_comment = comment
  report.forvaltningsberattelse.flerarsoversikt = [
    { year: '2024', net_revenue: 16400, result_after_financial: 0, soliditet_pct: 100 },
    { year: '2025', net_revenue: 21320, result_after_financial: 19844, soliditet_pct: 100,
      ...(comment !== null && { net_revenue_before_rounding: 21320 + ore }) },
  ]
  proposal = { current_year_result: 19844, free_equity: 25150, carried_forward: 25150 }
  signatures.mockResolvedValueOnce(report.signatures.map(s => ({ ...s, signer_name: s.name })))
  const input = await buildIxbrlInput(db as never, 'company', '2025', { annualReport: report, todayIso: '2026-06-01' })
  const pdfCheck = runAnnualReportPreflight(report, {
    ledger_locked: true, period_closed: true, closing_entry_id: 'entry',
    final_pdf_requested: true, pdf_ixbrl_match: true, pdf_text_contains_draft: false,
  })
  const expected = blocked ? ['TURNOVER_COMMENT_REQUIRED'] : []
  expect.soft(pdfCheck.issues.filter(p => p.severity === 'blocking').map(p => p.code)).toEqual(expected)
  expect.soft(runPreflightChecks(input, '2026-06-01').errors.map(p => p.code)).toEqual(expected)
  for (const generate of [
    () => ArsredovisningPDF({ data: report, isDraft: false }),
    () => generateK2IxbrlDocument(input, { isDraft: false }),
  ]) {
    if (blocked) expect.soft(generate).toThrow(/nettoomsättningen/)
    else expect.soft(generate).not.toThrow()
  }
})

it.each(['one_time_purchase', 'feature_entitlement'])('Å4 carries the K2 transition disclosure into both documents via %s', async source => {
  const { k2TransitionText } = await import('../../arsredovisning/k2-transition')
  const report = validData()
  const model = applyVerifiedComparativeSnapshot(report.formal_report!, report.formal_report!)
  report.formal_report = model
  report.fiscal_period = periods[0]
  report.prior_period = { ...periods[1], source_type: 'manually_verified' }
  report.framework_assessment = { ...report.framework_assessment!, history: 'second', priorK2: false }
  report.forvaltningsberattelse.flerarsoversikt.unshift({
    ...report.forvaltningsberattelse.flerarsoversikt[0], year: '2024',
  })
  report.resultatrakning = formalIncomeStatementLines(model)
  report.balansrakning = formalBalanceSheetLines(model)
  const disclosure = k2TransitionText(report.framework_assessment, report.framework_version)!
  report.noter = [{ number: 1, title: 'Redovisnings- och värderingsprinciper', body: 'BFNAR 2016:10.\n\n' + disclosure }]
  proposal = { current_year_result: 19844, free_equity: 25150, carried_forward: 25150 }
  const read = async (handler: typeof GET) => {
    rpc.mockResolvedValueOnce({ data: [{ allowed: true, access_source: source }] })
    loadReport.mockResolvedValueOnce(report)
    const result = await handler(new Request('http://localhost/annual'), { params: Promise.resolve({ id: '2025' }) })
    expect(result.status).toBe(200)
    return result
  }
  const input = Buffer.from(await (await read(pdf)).arrayBuffer())
  const text = execFileSync('/usr/bin/pdftotext', ['-raw', '-', '-'], { input, encoding: 'utf8' }).replace(/\s+/g, ' ')
  expect(text).toContain(disclosure)
  const xhtml = await (await read(GET)).text()
  expect(xhtml.match(/:RedovisningsVarderingsprinciper"[^>]*>([\s\S]*?)<\/ix:nonNumeric>/)?.[1]).toContain(disclosure)
  signatures.mockResolvedValueOnce(report.signatures.map(s => ({ ...s, signer_name: s.name })))
  const ix = await buildIxbrlInput(db as never, 'company', '2025', { annualReport: report, todayIso: '2026-06-01' })
  expect(runPreflightChecks(ix, '2026-06-01').errors).toEqual([])
  ix.noter[0].body = 'BFNAR 2016:10.'
  expect(runPreflightChecks(ix, '2026-06-01').errors.map(error => error.code)).toContain('K2_TRANSITION')
  expect(() => generateK2IxbrlDocument(ix, { isDraft: false })).toThrow(/jämförbarhet/)
})

it.each(['one_time_purchase', 'feature_entitlement'])('Å4 tags the same parent disclosure shown in PDF via %s', async source => {
  const report = validData()
  const model = applyVerifiedComparativeSnapshot(report.formal_report!, report.formal_report!)
  report.formal_report = model
  report.fiscal_period = periods[0]
  report.prior_period = { ...periods[1], source_type: 'manually_verified' }
  report.framework_assessment = { ...report.framework_assessment!, history: 'second', priorK2: true, groupRole: 'subsidiary', hasConsolidatingParent: true }
  report.forvaltningsberattelse.flerarsoversikt.unshift({
    ...report.forvaltningsberattelse.flerarsoversikt[0], year: '2024',
  })
  report.resultatrakning = formalIncomeStatementLines(model)
  report.balansrakning = formalBalanceSheetLines(model)
  Object.assign(report.disclosures, {
    parent_company_name: 'Holding AB', parent_company_org_number: '556012-5790', parent_company_city: 'Lund',
  })
  const disclosure = 'Moderföretag: Holding AB. Organisationsnummer: 556012-5790. Säte: Lund.'
  report.noter.push({ number: 2, title: 'Koncernförhållanden', body: disclosure })
  proposal = { current_year_result: 19844, free_equity: 25150, carried_forward: 25150 }
  const read = async (handler: typeof GET) => {
    rpc.mockResolvedValueOnce({ data: [{ allowed: true, access_source: source }] })
    loadReport.mockResolvedValueOnce(report)
    const result = await handler(new Request('http://localhost/annual'), { params: Promise.resolve({ id: '2025' }) })
    expect(result.status).toBe(200)
    return result
  }
  const file = Buffer.from(await (await read(pdf)).arrayBuffer())
  const text = execFileSync('/usr/bin/pdftotext', ['-raw', '-', '-'], { input: file, encoding: 'utf8' }).replace(/\s+/g, ' ')
  expect(text).toContain(disclosure)
  const xhtml = await (await read(GET)).text()
  expect(xhtml.match(/:NotUpplysningModerforetag"[^>]*>([\s\S]*?)<\/ix:nonNumeric>/)?.[1]).toContain(disclosure)
})
