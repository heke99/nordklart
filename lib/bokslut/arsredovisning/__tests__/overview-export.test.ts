import { execFileSync } from 'node:child_process'
import { renderToBuffer } from '@react-pdf/renderer'
import { expect, it, vi } from 'vitest'
import { validData } from './annual-fixture'
import { ArsredovisningPDF } from '../arsredovisning-pdf'
import { k2EquityRatio } from '../k2-equity-ratio'
import { applyVerifiedComparativeSnapshot, buildK2FormalReportModel, formalBalanceSheetLines, formalIncomeStatementLines } from '../../formal-report/k2-model'
import { buildIxbrlInput } from '../../ixbrl/build-input'
import { generateK2IxbrlDocument } from '../../ixbrl/document/k2-document'
import { runPreflightChecks } from '../../ixbrl/validate/rules'

vi.mock('../build-data', () => ({}))
vi.mock('../signature-service', () => ({
  listSignatureRequests: async () => [{ signer_name: 'Anna Andersson', role: 'Styrelseledamot', status: 'signed', signed_at: '2025-09-10' }],
}))

const periods = [2024, 2023, 2022, 2021].map(y => ({
  id: String(y), name: y + '/' + String(y + 1).slice(-2),
  period_start: y + '-07-01', period_end: y + 1 + '-06-30',
}))
const source = {
  from(table: string) {
    const query = {
      select: () => query, eq: () => query, in: () => query,
      single: () => ({ data: { ...periods[0], previous_period_id: periods[1].id } }),
      maybeSingle: () => ({ data: table === 'fiscal_periods' ? periods[1] : { preview_id: 'p', proposed_dividend: 0, current_year_result: 19844, free_equity: 25150, carried_forward: 25150 } }),
      order: () => ({ data: periods }), data: [],
    }
    return query
  },
}

function fixture() {
  const data = validData()
  const model = applyVerifiedComparativeSnapshot(data.formal_report!, data.formal_report!)
  data.formal_report = model
  data.resultatrakning = formalIncomeStatementLines(model)
  data.balansrakning = formalBalanceSheetLines(model)
  data.fiscal_period = periods[0]
  data.prior_period = { ...periods[1], source_type: 'manually_verified' }
  const size = { employees: 0, balance: 25150, turnover: 21300 }
  data.framework_assessment = {
    ...data.framework_assessment!, priorK2: true, history: 'established', previous: size, penultimate: size,
    periodStart: periods[0].period_start, periodEnd: periods[0].period_end,
  }
  data.signatures[0].signed_at = '2025-09-10'
  const fb = data.forvaltningsberattelse
  Object.assign(fb, { report_date: '2025-09-09', agm_date: '2025-10-10', certificate_signed_at: '2025-10-10',
    turnover_comment: 'Försäljningen startade 2022.' })
  fb.flerarsoversikt = [
    { year: periods[3].name, net_revenue: 0, result_after_financial: -120.50, soliditet_pct: null },
    { year: periods[2].name, net_revenue: 1500.50, result_after_financial: -99.50, soliditet_pct: -6.25 },
    { ...fb.flerarsoversikt[0], year: periods[1].name },
    { ...fb.flerarsoversikt[0], year: periods[0].name },
  ]
  return data
}

const digital = (annualReport: ReturnType<typeof fixture>) =>
  buildIxbrlInput(source as unknown as Parameters<typeof buildIxbrlInput>[0], 'company', '2024', { annualReport })
async function pdfText(data: ReturnType<typeof fixture>, isDraft = false) {
  const pdf = await renderToBuffer(ArsredovisningPDF({ data, isDraft }))
  return execFileSync('/usr/bin/pdftotext', ['-raw', '-', '-'], { input: pdf, encoding: 'utf8' }).replace(/\s+/g, ' ')
}

it('Å4 keeps four non-calendar years, zeros and signed halves in both documents', async () => {
  const data = fixture()
  const text = await pdfText(data)
  const { xhtml } = generateK2IxbrlDocument(await digital(data))
  for (const [i, period] of periods.entries()) {
    const context = xhtml.split('<xbrli:context id="period' + i + '">')[1].split('</xbrli:context>')[0]
    expect(context).toContain('<xbrli:startDate>' + period.period_start + '</xbrli:startDate>')
    expect(context).toContain('<xbrli:endDate>' + period.period_end + '</xbrli:endDate>')
  }
  expect(text).toContain('2021/22 0 -121')
  expect.soft(text).toContain('2022/23 1 501 -100 -6,3')
  expect(xhtml).toMatch(/contextRef="period3" name="[^"]+:Nettoomsattning"[^>]*>0</)
  expect(xhtml).toMatch(/contextRef="period3" name="[^"]+:ResultatEfterFinansiellaPoster"[^>]*sign="-"[^>]*>121</)
  expect.soft(xhtml).toMatch(/contextRef="balans2" name="[^"]+:Soliditet"[^>]*sign="-"[^>]*>6,3</)
  expect(xhtml).not.toMatch(/contextRef="balans3" name="[^"]+:Soliditet"/)
})

it('Å4 identifies the actual comparative ranges and both balance dates for a non-calendar year', async () => {
  const data = fixture()
  const text = await pdfText(data)
  const { xhtml } = generateK2IxbrlDocument(await digital(data))
  expect.soft(text).toContain('Post 2024-07-01 - 2025-06-30 2023-07-01 - 2024-06-30')
  expect.soft(text).toContain('Post 2025-06-30 2024-06-30')
  expect(xhtml).toContain('2023-07-01 – 2024-06-30')
  expect(xhtml).toContain('>2024-06-30</th>')
})

it('Å4 does not retag saved figures when a prior year keeps its id and name but changes its start', async () => {
  const data = fixture()
  data.prior_period = { ...periods[1], source_type: 'manually_verified', period_start: '2023-08-01' }
  const ix = await digital(data)
  expect.soft(runPreflightChecks(ix).errors.map(issue => issue.code)).toContain('K2_COMPARATIVE_PERIOD')
  expect.soft(() => generateK2IxbrlDocument(ix)).toThrow(/jämförelseperiod/i)
  expect.soft(ix.previousPeriod).toBeNull()
  expect(generateK2IxbrlDocument(ix, { isDraft: true }).xhtml).not.toContain('contextRef="period1"')
})

it.each(['2024-06-29', '2024-07-01', '2024-06-31', undefined])(
  'Å4 rejects a missing, invalid or non-adjacent prior end %s in a dated saved report', async end => {
    const data = fixture()
    data.prior_period = { ...periods[1], source_type: 'manually_verified', period_end: end }
    expect(() => ArsredovisningPDF({ data, isDraft: false })).toThrow(/jämförelseperiod/i)
    expect(await pdfText(data, true)).toContain('UTKAST')
  },
)

it('Å4 rechecks a gap between the comparison and current year at digital generation', async () => {
  const ix = await digital(fixture())
  ix.previousPeriod!.end = '2024-06-29'
  ix.forvaltningsberattelse.flerarsPerioder[1].end = '2024-06-29'
  expect(runPreflightChecks(ix).errors.map(issue => issue.code)).toContain('K2_COMPARATIVE_PERIOD')
  expect(() => generateK2IxbrlDocument(ix)).toThrow(/jämförelseperiod/i)
})

it.each([['net_revenue', null], ['result_after_financial', NaN], ['soliditet_pct', undefined], ['data_missing', true]] as const)(
  'Å4 shows an unavailable older year as missing in both drafts without publishing facts for %s', async (key, value) => {
    const data = fixture()
    Object.assign(data.forvaltningsberattelse.flerarsoversikt[1], { [key]: value })
    const ix = await digital(data)
    expect.soft(() => ArsredovisningPDF({ data, isDraft: false })).toThrow(/flerårsöversikten/i)
    expect.soft(() => generateK2IxbrlDocument(ix)).toThrow(/flerårsöversikten/i)
    expect.soft(await pdfText(data, true)).toContain('2022/23 Saknas Saknas Saknas')
    const { xhtml } = generateK2IxbrlDocument(ix, { isDraft: true })
    expect.soft(xhtml).toContain('2022/23')
    expect.soft(xhtml.match(/>Saknas</g)).toHaveLength(3)
    expect.soft(xhtml).not.toMatch(/contextRef="(?:period|balans)2"/)
    expect.soft(xhtml).toMatch(/contextRef="period3" name="[^"]+:Nettoomsattning"[^>]*>0</)
  },
)

it.each(['missing', 'overlap', 'invalid', 'swapped', 'gap-third', 'gap-fourth'])('Å4 blocks a %s third or fourth period context', async mode => {
  const ix = await digital(fixture())
  const ranges = ix.forvaltningsberattelse.flerarsPerioder
  if (mode === 'missing') ranges.pop()
  if (mode === 'overlap') ranges[2].end = ranges[1].start
  if (mode === 'gap-third') ranges[2].end = '2023-06-29'
  if (mode === 'gap-fourth') ranges[3].end = '2022-06-29'
  if (mode === 'invalid') ranges[3].end = '2022-02-29'
  if (mode === 'swapped') [ranges[2], ranges[3]] = [ranges[3], ranges[2]]
  expect(runPreflightChecks(ix).errors.map(issue => issue.code)).toContain('K2_OVERVIEW_PERIOD')
  expect(() => generateK2IxbrlDocument(ix)).toThrow(/flerårsöversikten/i)
})

it('Å4 rounds negative and positive equity-ratio ties symmetrically', () => {
  expect(k2EquityRatio(1600, 100, 0)).toBe(6.3)
  expect(k2EquityRatio(1600, -100, 0)).toBe(-6.3)
  expect(k2EquityRatio(100000, -1, 0)).toBe(0)
})

it('Å4 keeps the verified negative reserve-adjusted ratio in the PDF and the prior iXBRL balance context', async () => {
  const data = fixture()
  const row = (account_number: string, closing_debit: number, closing_credit: number) => ({
    account_number, account_name: account_number, closing_debit, closing_credit,
  })
  const prior = buildK2FormalReportModel({
    full: [row('1930', 200200, 0), row('2081', 0, 25000), row('2091', 65078, 0),
      row('2122', 0, 50350), row('2440', 0, 189928)],
    preClosing: [],
  }, null)
  const model = applyVerifiedComparativeSnapshot(data.formal_report!, prior)
  data.formal_report = model
  data.resultatrakning = formalIncomeStatementLines(model)
  data.balansrakning = formalBalanceSheetLines(model)
  data.forvaltningsberattelse.flerarsoversikt[2] = {
    year: '2023/24', net_revenue: 0, result_after_financial: 0, soliditet_pct: -0.1,
  }
  expect(await pdfText(data)).toContain('2023/24 0 0 -0,1')
  const { xhtml } = generateK2IxbrlDocument(await digital(data))
  expect(xhtml).toMatch(/contextRef="balans1" name="[^"]+:Soliditet"[^>]*sign="-"[^>]*>0,1</)
})

it.each([
  { years: 3, answer: undefined, expected: 'K2_OVERVIEW_HISTORY' },
  { years: 3, answer: 'third', expected: null },
  { years: 3, answer: 'fourth_or_later', expected: 'MULTI_YEAR_DATA_MISSING' },
  { years: 4, answer: 'third', expected: 'K2_OVERVIEW_HISTORY' },
  { years: 4, answer: undefined, expected: null },
  { years: 4, answer: 'fourth_or_later', expected: null },
] as const)('Å4 checks overview history for $years rows and answer $answer in both final files', async ({ years, answer, expected }) => {
  const data = fixture()
  data.framework_assessment!.overviewHistory = answer
  data.forvaltningsberattelse.flerarsoversikt = data.forvaltningsberattelse.flerarsoversikt.slice(-years)
  const db = { from: (table: string) => Object.assign(source.from(table), {
    order: () => ({ data: periods.slice(0, years) }),
  }) }
  const input = await buildIxbrlInput(db as never, 'company', '2024', { annualReport: data })
  expect(runPreflightChecks(input).errors.map(p => p.code)).toEqual(expected ? [expected] : [])
  for (const generate of [
    (isDraft: boolean) => ArsredovisningPDF({ data, isDraft }),
    (isDraft: boolean) => generateK2IxbrlDocument(input, { isDraft }),
  ]) {
    expect(() => generate(true)).not.toThrow()
    if (expected) expect(() => generate(false)).toThrow(/flerårsöversikten/i)
    else expect(() => generate(false)).not.toThrow()
  }
})

it('Å4 checks overview history again when a fourth year appears before digital export', async () => {
  const data = fixture()
  data.framework_assessment!.overviewHistory = 'third'
  data.forvaltningsberattelse.flerarsoversikt.shift()
  const input = await digital(data)
  expect(runPreflightChecks(input).errors.map(p => p.code)).toContain('K2_OVERVIEW_HISTORY')
  expect(() => generateK2IxbrlDocument(input)).toThrow(/flerårsöversikten/i)
  expect(() => generateK2IxbrlDocument(input, { isDraft: true })).not.toThrow()
})

it('Å4 verifies the smallest consolidating parent in the final PDF and iXBRL', async () => {
  const data = fixture()
  Object.assign(data.framework_assessment!, { groupRole: 'subsidiary', hasConsolidatingParent: true })
  Object.assign(data.disclosures, {
    parent_company_name: 'Holding AB', parent_company_org_number: '556012-5790', parent_company_city: 'Lund',
  })
  const body = 'Moderföretag: Holding AB. Organisationsnummer: 556012-5790. Säte: Lund.'
  data.noter.push({ number: data.noter.length + 1, title: 'Koncernförhållanden', body })
  const ix = await digital(data)
  expect(await pdfText(data)).toContain(body)
  expect(generateK2IxbrlDocument(ix).xhtml).toContain(body)
  ix.noter.pop()
  expect(runPreflightChecks(ix).errors.map(issue => issue.code)).toContain('PARENT_DISCLOSURE')
  expect(() => generateK2IxbrlDocument(ix)).toThrow(/moderföretag/i)
})
