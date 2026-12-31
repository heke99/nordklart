import { execFileSync } from 'node:child_process'
import { expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { GET as pdf } from '@/app/api/bookkeeping/fiscal-periods/[id]/arsredovisning/pdf/route'
import { GET as ixbrl } from '@/app/api/bookkeeping/fiscal-periods/[id]/arsredovisning/ixbrl/route'
import { getEffectiveOpeningBalances, parseSIEFile, validateSIEFile } from '@/lib/import/sie-parser'
import { prepareStagedVouchers } from '@/lib/import/sie-staging'
import { generateTrialBalance } from '@/lib/reports/trial-balance'
import { buildK2FormalReportModel, formalBalanceSheetLines, formalIncomeStatementLines } from '../../formal-report/k2-model'
import { K2_BR_MAPPINGS, K2_RR_MAPPINGS } from '../../ixbrl/k2-mapper'
import { attachAnnualAnnotations } from '../note-references'
import { k2EquityRatio } from '../k2-equity-ratio'
import { validData } from './annual-fixture'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/platform/entitlements', () => ({}))
vi.mock('@/lib/api/with-route-context', () => ({
  withRouteContext: (_key: string, handler: (req: Request, ctx: unknown, params: unknown) => Promise<Response>) =>
    (req: Request, params: unknown) => handler(req, { user: { id: 'user' }, companyId: 'company', supabase: db }, params),
}))
vi.mock('@/lib/errors/get-structured-error', () => ({ errorResponse: (err: unknown) => { throw err } }))
vi.mock('../version-service', () => ({}))
vi.mock('../signature-service', () => ({ listSignatureRequests: async () => [] }))
const { rpc, loadReport } = vi.hoisted(() => ({ rpc: vi.fn(), loadReport: vi.fn() }))
vi.mock('../build-data', () => ({ buildArsredovisningData: loadReport }))
vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => ({ rpc }) }))

const periods = ['2025', '2024'].map((year, i) => ({
  id: year, name: year, period_start: year + '-01-01', period_end: year + '-12-31',
  previous_period_id: i ? null : '2024',
}))
let proposal: { current_year_result: number; free_equity: number; carried_forward: number }
const db = {
  from(table: string) {
    const q = {
      select: () => q, eq: () => q, in: () => q,
      order: () => ({ data: periods }), single: () => ({ data: periods[0] }),
      maybeSingle: () => ({ data: table === 'fiscal_periods' ? periods[1] : { preview_id: 'p', proposed_dividend: 0, ...proposal } }),
      data: [],
    }
    return q
  },
}

type Ledger = Map<string, number>
const sum = (lines: Ledger) => [...lines.values()].reduce((a, b) => a + b, 0)
const amounts = (net: number) => ({ debit: Math.max(0, net), credit: Math.max(0, -net) })

// Synthetic stress case, not a filing. Use one account per mapped line and
// opposite signs for two comparative lines. 2099 carries the booked result.
function entries(multiplier: number, ib: Ledger) {
  const values = (map: typeof K2_RR_MAPPINGS) => new Map(map.map(({ ranges, balance }, i) =>
    [ranges[0].start, multiplier * (1234 + i) * (balance === 'debit' ? 1 : -1)] as const))
  const income = values(K2_RR_MAPPINGS)
  const closing = values(K2_BR_MAPPINGS)
  if (multiplier === 2) {
    income.set('5000', -income.get('5000')!)
    closing.set('1690', -closing.get('1690')!)
  }
  closing.set('2099', sum(income))
  closing.set('1900', closing.get('1900')! - sum(closing))
  const movement = new Map(income)
  for (const [account, balance] of closing) movement.set(account, balance - (ib.get(account) ?? 0))
  movement.set('8999', -sum(income))
  expect(sum(movement)).toBe(0)
  return { closing, movement }
}

function importYear(year: string, opening: Ledger, movement: Ledger) {
  const accounts = new Map([...movement.keys()].map(account => [account, account]))
  const parsed = parseSIEFile([
    '#FLAGGA 0', '#PROGRAM "Bokprov" 1', '#FORMAT PC8', '#SIETYP 4', '#FNAMN "Bokprov AB"',
    '#ORGNR 556855-4884', '#RAR 0 ' + year + '0101 ' + year + '1231',
    ...[...accounts.keys()].map(a => '#KONTO ' + a + ' "Konto ' + a + '"'),
    ...[...opening].map(([a, v]) => '#IB 0 ' + a + ' ' + v),
    '#VER A 1 ' + year + '1231 "Bokslut"', '{',
    ...[...movement].map(([a, v]) => '#TRANS ' + a + ' {} ' + v), '}',
  ].join('\n'))
  expect(validateSIEFile(parsed).errors).toEqual([])
  const staged = prepareStagedVouchers(parsed, accounts, 'A', {
    approveOreRounding: false, approveSkippedVouchers: false,
  })
  expect(staged.blockingErrors).toEqual([])
  expect(staged.staged).toHaveLength(1)
  return {
    opening: new Map(getEffectiveOpeningBalances(parsed).balances.map(b => [b.account, b.amount])),
    movement: staged.movementsByAccount,
  }
}

async function trial(year: string, opening: Ledger, movement: Ledger) {
  const store = {
    from: () => {
      const q = {
        select: () => q, eq: () => q, order: () => q, range: () => ({ data: [] }),
        single: () => ({ data: periods.find(p => p.id === year) }),
      }
      return q
    },
    rpc: () => ({ data: [...movement].map(([account_number, v]) => ({ account_number, ...amounts(v) })) }),
  } as unknown as SupabaseClient
  const result = await generateTrialBalance(store, 'company', year, {
    readOpening: async () => ({ obEntryId: 'ib', balances: new Map([...opening].map(([a, v]) => [a, amounts(v)])) }),
  })
  expect(result.isBalanced).toBe(true)
  // 8999 and 2099 are booked in the voucher. No separate closing sweep.
  return { full: result.rows, preClosing: result.rows }
}

const description = 'Vi reparerar båtmotorer i Luleå.'
const note = 'Avtal med Ångan & Söner AB gäller till juni 2027.'

async function pairedYear(source: string, year: string, opening: Ledger, factor: number) {
  const { movement, closing } = entries(factor, opening)
  const ledger = source === 'one_time_purchase' ? importYear(year, opening, movement) : { opening, movement }
  expect(ledger.opening).toEqual(opening)
  expect(ledger.movement).toEqual(movement)
  const pair = await trial(year, ledger.opening, ledger.movement)
  const ub = new Map(pair.full.filter(l => l.account_class <= 2).map(l => [l.account_number, l.closing_debit - l.closing_credit]))
  expect(ub).toEqual(closing)
  return { ub, pair, movement }
}

// Poppler versions differ on spaces inside a wrapped label extracted
// with -raw. Keep every letter, reference and both amounts in order.
function pdfRowEnd(text: string, offset: number, label: string, suffix: string): number {
  const words = label.split(' ')
  for (let i = text.indexOf(words[0], offset); i >= 0; i = text.indexOf(words[0], i + 1)) {
    if (i && text[i - 1] !== ' ') continue
    let pos = i
    for (const word of words) {
      if (text[pos] === ' ') pos++
      if (!text.startsWith(word, pos)) { pos = -1; break }
      pos += word.length
    }
    if (pos >= 0 && text.startsWith(suffix + ' ', pos)) return pos + suffix.length
  }
  return -1
}

it('accepts collapsed label spaces without merging columns, changing a word or losing a note', () => {
  const label = 'Långfristiga fordringar hos intresseföretag och gemensamt styrda företag'
  const extracted = 'Långfristigafordringarhosintresseföretagochgemensamtstyrda företag 1 248 2 496 '
  expect(pdfRowEnd(extracted, 0, label, ' 1 248 2 496')).toBe(extracted.length - 1)
  expect(pdfRowEnd(extracted, 0, label.replace('hos', 'till'), ' 1 248 2 496')).toBe(-1)
  expect(pdfRowEnd(extracted, 0, label, ' 1 2482 496')).toBe(-1)
  expect(pdfRowEnd(extracted, 0, label, ' (Not 1) 1 248 2 496')).toBe(-1)
})

it('Å4 reconciles every PDF row and iXBRL fact over two years from SIE4 and subscription ledgers', async () => {
  const outputs: string[] = []
  for (const source of ['one_time_purchase', 'feature_entitlement']) {
    const prior = await pairedYear(source, '2024', new Map(), 2)
    const current = await pairedYear(source, '2025', prior.ub, 1)
    const model = buildK2FormalReportModel(current.pair, prior.pair)
    const report = validData()
    report.company.name = 'Bokprov AB'
    report.fiscal_period = periods[0]
    report.prior_period = { ...periods[1], source_type: 'manually_verified' }
    report.framework_assessment!.history = 'second'
    report.framework_assessment!.priorK2 = true
    report.formal_report = model
    report.resultatrakning = formalIncomeStatementLines(model)
    report.balansrakning = formalBalanceSheetLines(model)
    report.forvaltningsberattelse.description = description.replace('Luleå', 'Lulea\u030a')
    report.forvaltningsberattelse.kontrollbalans_required = true
    report.forvaltningsberattelse.important_events = 'Avtal A & B – utfall −150 kr.'
    report.forvaltningsberattelse.turnover_comment = 'Färre reparationer (−50 %).'
    const t = model.totals
    for (const [field, year] of [['previous', prior], ['current', current]] as const) {
      const assets = [...year.ub].reduce((total, [account, v]) => account.startsWith('1') ? total + v : total, 0)
      expect(t.tillgangar[field]).toBe(assets)
      expect(t.egetKapitalSkulder[field]).toBe(assets)
      expect(t.aretsResultat[field]).toBe(-year.ub.get('2099')!)
    }
    const opening = t.egetKapital.previous!
    const closing = t.egetKapital.current
    report.forvaltningsberattelse.egen_kapital_changes = [
      { label: 'Ingående balans', amount: opening, row_kind: 'opening' },
      { label: 'Övriga förändringar', amount: closing - opening - t.aretsResultat.current },
      { label: 'Årets resultat', amount: t.aretsResultat.current, row_kind: 'result' },
      { label: 'Utgående balans', amount: closing, row_kind: 'closing' },
    ]
    report.forvaltningsberattelse.flerarsoversikt = (['previous', 'current'] as const).map(field => ({
      year: field === 'previous' ? '2024' : '2025',
      net_revenue: model.rr.Nettoomsattning[field]!,
      result_after_financial: t.resultatEfterFinansiellaPoster[field]!,
      soliditet_pct: k2EquityRatio(t.tillgangar[field]!, t.egetKapital[field]!, t.obeskattadeReserver[field]!),
    }))
    report.noter = attachAnnualAnnotations([], [{ target_type: 'account', target_id: '1900', annotation_text: note }], report, new Set(['1900']))
    const read = async (handler: typeof pdf) => {
      rpc.mockResolvedValueOnce({ data: [{ allowed: true, access_source: source }] })
      const equity = report.formal_report!.totals.frittEgetKapital.current
      proposal = { current_year_result: report.formal_report!.totals.aretsResultat.current, free_equity: equity, carried_forward: equity }
      loadReport.mockResolvedValueOnce(report)
      const res = await handler(new Request('http://localhost/annual'), { params: Promise.resolve({ id: '2025' }) })
      expect(rpc).toHaveBeenLastCalledWith('resolve_year_end_period_capability_for_user', {
        p_user_id: 'user', p_company_id: 'company', p_fiscal_period_id: '2025', p_require_write: false,
      })
      expect(res.status).toBe(200)
      expect(res.headers.get('X-Annual-Report-Status')).toBe('draft')
      return res
    }
    const input = Buffer.from(await (await read(pdf)).arrayBuffer())
    const raw = execFileSync('/usr/bin/pdftotext', ['-raw', '-', '-'], { input, encoding: 'utf8' })
    const balancePages = raw.split('\f').filter(page => page.includes('Balansräkning · Sida'))
    expect(balancePages.length).toBeGreaterThan(1)
    for (const page of balancePages) {
      expect(page.replace(/\s+/g, ' ')).toContain('Post 2025-12-31 2024-12-31')
    }
    const text = raw
      // React-PDF may hyphenate a Swedish word at the column edge.
      .replace(/(\p{L})-\r?\n(?!(?:och|eller)\b)(?=\p{Ll})/gu, '$1')
      .replace(/\s+/g, ' ')
    const xhtml = (await (await read(ixbrl)).text()).replaceAll('&amp;', '&')
    for (const content of [description, note,
      'Kontrollbalansräkning har upprättats under räkenskapsåret enligt ABL 25 kap.',
      'Avtal A & B - utfall -150 kr.', 'Färre reparationer (-50 %).',
    ]) {
      expect(text.split(content)).toHaveLength(2)
      expect(xhtml.split(content)).toHaveLength(2)
    }
    const body = xhtml.slice(xhtml.indexOf('id="ar-page-3"'), xhtml.indexOf('id="ar-page-5"'))
    const facts = [...body.matchAll(/(-?)<ix:nonFraction ([^>]+)>([^<]+)<\/ix:nonFraction>/g)]
    expect(facts).toHaveLength(244)
    expect(text).toContain('Post 2025 2024')
    expect(text).toContain('Post 2025-12-31 2024-12-31')
    const rows = model.nodes.filter(node => node.taxonomyConcept)
    expect(rows).toHaveLength(122)
    let offset = text.indexOf('Post 2025 2024')
    for (const node of rows) {
      const ref = node.taxonomyConcept === 'KassaBankExklRedovisningsmedel' ? ' (Not 1)' : ''
      const expected = [node.displayCurrent, node.displayPrevious!]
      if (node.kind === 'line') {
        const income = node.reportType === 'income_statement'
        const mapping = (income ? K2_RR_MAPPINGS : K2_BR_MAPPINGS).find(m => m.concept === node.taxonomyConcept)!
        const sign = income || mapping.balance === 'credit' ? -1 : 1
        const account = mapping.ranges[0].start
        const ledgerValues = [current, prior].map(y => sign * (income ? y.movement : y.ub).get(account)!)
        expect(expected, account).toEqual(ledgerValues)
      }
      const cells = facts.filter(m => m[2].includes(':' + node.taxonomyConcept + '"'))
      expect(cells, node.label).toHaveLength(2)
      for (const [i, [, , attrs, value]] of cells.entries()) {
        const context = node.reportType === 'income_statement' ? 'period' : 'balans'
        expect(attrs).toContain('contextRef="' + context + i + '"')
        const raw = Number(value.replaceAll(' ', '')) * (attrs.includes('sign="-"') ? -1 : 1)
        expect(raw, node.label).toBe(i ? node.previous : node.current)
      }
      const visible = cells.map(([, sign, , value]) => Number(sign + value.replaceAll(' ', '')))
      expect(visible, node.label).toEqual(expected)
      const pair = expected.map(v => v.toLocaleString('sv-SE').replace(/\s/g, ' ').replace('−', '-')).join(' ')
      const line = node.label + ref + ' ' + pair
      const found = pdfRowEnd(text, offset, node.label, ref + ' ' + pair)
      expect(found, line + ' vs ' + text.slice(offset, offset + 200)).toBeGreaterThanOrEqual(offset)
      offset = found
      expect(text[offset], node.label).toBe(' ')
    }
    outputs.push(text)
  }
  expect(outputs[0]).toBe(outputs[1])
}, 30000)
