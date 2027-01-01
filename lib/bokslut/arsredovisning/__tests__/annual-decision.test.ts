import { prepareGeneratedNotes, labelWithNotes, attachAnnualAnnotations } from '../note-references'
import { assetRollforwardBody } from '../anlaggningstillgangar-note'
import type { ArsredovisningData } from '../types'
import { it, expect, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import { renderToBuffer } from '@react-pdf/renderer'
import { ArsredovisningPDF } from '../arsredovisning-pdf'
import { runAnnualReportPreflight } from '../preflight'
import { compareCoreAmounts, coreAmountsFromAnnualReport, coreAmountsFromIxbrl } from '../core-amounts'
import { buildIxbrlInput } from '../../ixbrl/build-input'
import { archivedGenerationDate, generateK2IxbrlDocument } from '../../ixbrl/document/k2-document'
import { runPreflightChecks } from '../../ixbrl/validate/rules'
import {
  buildK2FormalReportModel,
  expectedK2PdfStatements,
  formalIncomeStatementLines,
  formalBalanceSheetLines,
} from '../../formal-report/k2-model'

vi.mock('../build-data', () => ({ buildArsredovisningData: async () => data }))
vi.mock('../signature-service', () => ({
  listSignatureRequests: async () => data.signatures.map((s) => ({ ...s, signer_name: s.name })),
}))
const bank = { account_number: '1930', account_name: 'Bank', closing_debit: 25100, closing_credit: 0 }
const shares = {
  account_number: '2081',
  account_name: 'Aktiekapital',
  closing_debit: 0,
  closing_credit: 25000,
}
const line = (n: string) => ({
  account_number: n,
  account_name: 'Resultat',
  closing_debit: 0,
  closing_credit: 100,
})
const model = buildK2FormalReportModel(
  { preClosing: [bank, shares, line('3001')], full: [bank, shares, line('2099')] },
  null,
)
const period = {
  id: 'p',
  name: '2025',
  period_start: '2025-01-01',
  period_end: '2025-12-31',
  previous_period_id: null,
}
const decision = 'Stämman avslog förslaget och balanserade hela vinsten.'
const fb = {
  description: 'Bolaget säljer varor.',
  important_events: 'Inga.',
  kontrollbalans_required: false,
  flerarsoversikt: [{ year: '2025', net_revenue: 100, result_after_financial: 100, soliditet_pct: 100 }],
  egen_kapital_changes: [
    { label: 'Ingående balans', amount: 25000, row_kind: 'opening' },
    { label: 'Utgående balans', amount: 25100, row_kind: 'closing' },
  ],
  resultatdisposition: 'Utdelning 50 kr, återstående 50 kr balanseras.',
  report_date: '2026-04-29',
  agm_date: '2026-05-20',
  agm_accounts_adopted: true,
  agm_result_disposition_decision: decision,
  certificate_signer_name: 'Anna Test',
  certificate_signer_role: 'Styrelseledamot',
  certificate_signed_at: '2026-05-20',
}
const data = {
  company: { in_liquidation: false, name: 'Exempel AB', org_number: '556677-8899', city: 'Lund' },
  fiscal_period: period,
  accounting_framework: 'k2',
  framework_version: 'previous',
  framework_assessment: {
    periodStart: period.period_start, periodEnd: period.period_end, entity: 'private_ab', history: 'first',
    regulatedMarket: false, specialRegulated: false, groupRole: 'standalone',
    registeredAuditorAtYearEnd: false, voluntaryAuditorForYear: false, articlesRequireAudit: false,
  },
  formal_report: model,
  forvaltningsberattelse: fb,
  resultatrakning: formalIncomeStatementLines(model),
  balansrakning: formalBalanceSheetLines(model),
  noter: [{ number: 1, title: 'Redovisningsprinciper', body: 'Årsredovisning enligt K2.' }],
  signatures: [
    { role: 'Styrelseledamot', name: 'Anna Test', status: 'signed', signed_at: '2026-04-30T10:00:00Z' },
    { role: 'Styrelseledamot', name: 'Bo Test', status: 'signed', signed_at: '2026-05-02T10:00:00Z' },
  ],
  prior_period: null,
  unconfirmed_defaults: [],
  warnings: [],
  disclosures: {},
} as unknown as ArsredovisningData
const db = {
  from: (table: string) => {
    const rows: Record<string, unknown> = {
      fiscal_periods: period,
      year_end_runs: { preview_id: 'ok' },
      year_end_profit_dispositions: { proposed_dividend: 50, current_year_result: 100, free_equity: 100, carried_forward: 50 },
      employees: [],
    }
    const builder: Record<string, unknown> = {
      select: () => builder,
      eq: () => builder,
      in: () => builder,
      order: () => ({ data: [period] }),
      single: () => ({ data: rows[table] }),
      maybeSingle: () => ({ data: rows[table] }),
      data: rows[table],
    }
    return builder
  },
}
const state = {
  ledger_locked: true,
  period_closed: true,
  closing_entry_id: 'entry',
  pdf_ixbrl_match: true,
  final_pdf_requested: true,
  pdf_text_contains_draft: false,
}
const todayIso = '2026-05-24'
const input = () =>
  buildIxbrlInput(db as unknown as Parameters<typeof buildIxbrlInput>[0], 'c', 'p', { todayIso })
it('D1 AGM rejection matches between PDF and iXBRL', async () => {
  const ix = await input()
  const check = runAnnualReportPreflight(data, state)
  expect(check.issues.filter((i) => i.severity === 'blocking')).toEqual([])
  expect(runPreflightChecks(ix, todayIso).errors).toEqual([])
  expect(compareCoreAmounts(coreAmountsFromAnnualReport(data), coreAmountsFromIxbrl(ix)).match).toBe(true)
  const { xhtml } = generateK2IxbrlDocument(ix, { isDraft: false })
  const pdf = await renderToBuffer(ArsredovisningPDF({ data, isDraft: false, draftBlockers: [] }))
  const text = execFileSync('/usr/bin/pdftotext', ['-nopgbrk', '-', '-'], {
    input: pdf,
    encoding: 'utf8',
  }).replace(/\s+/g, ' ')
  expect(text).toContain(decision)
  expect(xhtml).toContain(decision)
  expect(xhtml).toContain('IntygandeOriginalInnehall')
  const draft = generateK2IxbrlDocument(ix, { isDraft: true }).xhtml
  expect(draft).toContain(decision)
  expect(draft).not.toContain('Jag intygar')
  expect(draft).not.toContain('Elektroniskt underskriven av')
  expect(xhtml).not.toContain('Årsstämman beslöt att godkänna styrelsens förslag')
  expect(xhtml).not.toContain('UTKAST')
})
it('D4 keeps the report date distinct from both signatures', async () => {
  const ix = await input()
  expect(ix.underskrifter.dateringsdatum).toBe('2026-04-29')
  const result = runPreflightChecks(ix, todayIso)
  expect(result.ok).toBe(true)
  ix.underskrifter.dateringsdatum = '2026-05-02'
  expect(runPreflightChecks(ix, todayIso).errors.map((w) => w.code)).toContain('1232')
})
it('a certificate dated before the AGM fails the local preflight', () => {
  const variant = { ...data, forvaltningsberattelse: { ...data.forvaltningsberattelse, certificate_signed_at: '2026-04-01' } }
  expect(runAnnualReportPreflight(variant, state).blocking_issue_count).toBeGreaterThan(0)
})
it('an unadopted report fails annual preflight and standalone iXBRL', async () => {
  const before = data.forvaltningsberattelse
  try {
    data.forvaltningsberattelse = {
      ...data.forvaltningsberattelse,
      agm_accounts_adopted: false,
      agm_result_disposition_decision: null,
    }
    expect(runAnnualReportPreflight(data, state).blocking_issue_count).toBeGreaterThan(0)
    const ix = await input()
    expect(runPreflightChecks(ix, todayIso).ok).toBe(false)
    expect(generateK2IxbrlDocument(ix, { isDraft: true }).xhtml).not.toContain('Jag intygar')
    expect(() => generateK2IxbrlDocument(ix)).toThrow(/Fastställelse/)
  } finally {
    data.forvaltningsberattelse = before
  }
})
it('K3 rejected by iXBRL builder', async () => {
  data.accounting_framework = 'k3'
  try {
    await expect(input()).rejects.toThrow(/Digital inlämning stöds ännu inte för K3/)
  } finally {
    data.accounting_framework = 'k2'
  }
})

it('F140 rejects a future signature and omits the invalid day in the draft PDF', async () => {
  const variant = { ...data, signatures: [{ ...data.signatures[0], signed_at: '2099-01-10T12:00:00Z' }] }
  expect(runAnnualReportPreflight(variant, state).issues.map(i => i.code)).toContain('SIGNATURE_DATE_INVALID')
  const pdf = await renderToBuffer(ArsredovisningPDF({ data: variant, isDraft: true, draftBlockers: [] }))
  const text = execFileSync('/usr/bin/pdftotext', ['-nopgbrk', '-', '-'], {
    input: pdf, encoding: 'utf8',
  }).replace(/\s+/g, ' ')
  expect(text).not.toContain('2099-01-10')
  expect(text).toContain('ogiltig underskriftsdag')
})

it.each([0, 0.4])('Å4 links generated notes to the same statement rows and amounts in PDF and iXBRL (fraction %s)', async fraction => {
  const account = (number: string, value: number) => ({
    ...line(number), closing_credit: Math.max(0, -value), closing_debit: Math.max(0, value),
  })
  const balance = [account('1930', 32100 - fraction), account('1220', 3200 + fraction), account('1229', -200), shares, account('2350', -10000)]
  const report = buildK2FormalReportModel({
    preClosing: [...balance, account('3001', -1800), account('7010', 1500), account('7832', 200)],
    full: [...balance, line('2099')],
  }, null)
  const assets = [{
    category: 'equipment', account: '1220', ibAnskaffning: 0, tillkommande: fraction ? 3200.7 : 3200, avgaende: fraction ? 0.3 : 0,
    ubAnskaffning: 3200 + fraction, ibAck: 0, aretsAvskrivning: 200, avgaendeAck: 0, ubAck: 200, ubRedovisat: 3000 + fraction,
  }]
  const notes = prepareGeneratedNotes([
    { number: 1, title: 'Redovisnings- och värderingsprinciper', body: 'K2.' },
    { number: 2, title: 'Aktiekapital', body: 'Aktiekapitalet är 25 000 kr.' },
    { number: 3, title: 'Avskrivningar', body: 'Linjär avskrivning.' },
    { number: 4, title: 'Anläggningstillgångar', asset_rollforward: assets, body: assetRollforwardBody(assets) },
    { number: 5, title: 'Medelantal anställda', staff_average: 1, body: 'Medelantalet anställda är 1.' },
    { number: 6, title: 'Långfristiga skulder', body: 'Efter fem år förfaller 4 000 kr.' },
  ])
  const annualReport: ArsredovisningData = {
    ...data, formal_report: report, resultatrakning: formalIncomeStatementLines(report),
    balansrakning: formalBalanceSheetLines(report), noter: notes,
    forvaltningsberattelse: { ...data.forvaltningsberattelse, flerarsoversikt: [
      { ...fb.flerarsoversikt[0], net_revenue: 1800, soliditet_pct: 71.5 },
    ] },
  }
  const ix = await buildIxbrlInput(db as unknown as Parameters<typeof buildIxbrlInput>[0], 'c', 'p', { todayIso, annualReport })
  expect(ix.medelantalAnstallda.current).toBe(1)
  expect(() => generateK2IxbrlDocument({ ...ix, medelantalAnstallda: { current: 0, previous: null } })).toThrow(/personalnoten/)
  const { xhtml } = generateK2IxbrlDocument(ix, { isDraft: false })
  const pdf = await renderToBuffer(ArsredovisningPDF({ data: annualReport, isDraft: false, draftBlockers: [] }))
  const text = execFileSync('/usr/bin/pdftotext', ['-layout', '-nopgbrk', '-', '-'], { input: pdf, encoding: 'utf8' })
  const rows = xhtml.match(/<tr[^>]*>[\s\S]*?<\/tr>/g) ?? []
  const compact = (value: string) => value.replace(/\s/g, '')
  const expected = [
    [3, 'Personalkostnader', 'Personalkostnader', -1500],
    [2, 'Avskrivningar och nedskrivningar', 'AvskrivningarNedskrivningarMateriellaImmateriellaAnlaggningstillgangar', -200],
    [4, 'Inventarier, verktyg och installationer', 'InventarierVerktygInstallationer', 3000],
    [5, 'Aktiekapital', 'Aktiekapital', 25000],
    [6, 'Summa långfristiga skulder', 'LangfristigaSkulder', 10000],
  ] as const
  const lines = text.split('\n').map(l => l.trim())
  expect(text.match(/\(Not \d+\)/g)).toHaveLength(expected.length)
  expect(rows.filter(row => row.includes('#not-'))).toHaveLength(expected.length)
  for (const [number, label, concept, amount] of expected) {
    const node = report.nodes.find(n => n.taxonomyConcept === concept)!
    expect(node.displayCurrent).toBe(amount)
    const index = lines.findIndex(l => l.startsWith(label))
    expect(index).toBeGreaterThan(-1)
    // The full label may wrap onto the next line, but the amount must stay on the first.
    expect(compact(lines[index]).endsWith(String(amount))).toBe(true)
    expect(lines.slice(index, index + 2).join(' ')).toContain('(Not ' + number + ')')
    const row = rows.find(row => row.includes('href="#not-' + number + '"'))!
    expect(row).toContain(':' + concept + '"')
    expect(row).toContain('unitRef="SEK"')
    expect(compact(row.replace(/<[^>]*>/g, ''))).toMatch(new RegExp('Not' + number + '\\)' + amount + '$'))
    const title = notes[number - 1].title
    expect(text).toContain('Not ' + number + ' - ' + title)
    expect(xhtml).toContain('id="not-' + number + '">Not ' + number + ' ' + title)
  }
  for (const fragment of ['Medelantalet anställda är 1.', 'Efter fem år förfaller 4 000 kr.', 'Aktiekapitalet är 25 000 kr.']) {
    expect(text).toContain(fragment)
    expect(xhtml).toContain(fragment)
  }
  for (const output of [text, xhtml]) {
    const body = output.replace(/\s+/g, ' ')
    expect(body).toContain('Utgående redovisat värde: 3 000 kr')
    expect(body).not.toContain('3 000,40 kr')
    if (fraction) expect(body).toContain('Avrundningsdifferens: -1 kr')
    else expect(body).not.toContain('Avrundningsdifferens:')
  }
})

it('Å4 renumbers generated references and keeps manually named disclosures separate', () => {
  const notes = prepareGeneratedNotes([
    { number: 1, title: 'Redovisnings- och värderingsprinciper', body: 'K2.' },
    { number: 6, title: 'Aktiekapital', body: '25 000 kr.' },
  ])
  notes.push({ number: 3, title: 'Aktiekapital', body: 'Separat manuell upplysning.' })
  expect(labelWithNotes({ ...data, noter: notes }, 'Aktiekapital')).toBe('Aktiekapital (Not 2)')
  const k3 = { ...data, accounting_framework: 'k3' as const, formal_report: undefined, noter: notes }
  expect(labelWithNotes(k3, '2081 Aktiekapital')).toBe('2081 Aktiekapital (Not 2)')
  expect(labelWithNotes(k3, '2082 Ej registrerat aktiekapital')).toBe('2082 Ej registrerat aktiekapital')
})

it('Å4 keeps K2 account and section annotations consistent in PDF and iXBRL', async () => {
  const notes = attachAnnualAnnotations(data.noter, [
    { target_type: 'account', target_id: '1930', annotation_text: 'Betalkonto.' },
    { target_type: 'annual_report_section', target_id: 'Nettoomsättning', annotation_text: 'Tjänsteintäkter.' },
    { target_type: 'account', target_id: '1930', annotation_text: 'Spärrat saldo.' },
    { target_type: 'year_end', target_id: 'Medelantal anställda', annotation_text: 'Manuell tilläggsuppgift.' },
    { target_type: 'year_end', target_id: 'Redovisningsprinciper', annotation_text: 'Övrig kommentar.' },
  ], data, new Set(['1930']))
  const annualReport = { ...data, noter: notes }
  const ix = await buildIxbrlInput(db as unknown as Parameters<typeof buildIxbrlInput>[0], 'c', 'p', { todayIso, annualReport })
  const { xhtml } = generateK2IxbrlDocument(ix)
  const pdf = await renderToBuffer(ArsredovisningPDF({ data: annualReport, isDraft: false, draftBlockers: [] }))
  const text = execFileSync('/usr/bin/pdftotext', ['-layout', '-', '-'], { input: pdf, encoding: 'utf8' }).replace(/\s+/g, ' ')
  expect(text).toContain('Nettoomsättning (Not 2)')
  expect(text).toContain('Kassa och bank exklusive redovisningsmedel (Not 3, 4)')
  expect(xhtml).toContain('Nettoomsättning (<a href="#not-2">Not 2</a>)')
  expect(xhtml).toContain('Kassa och bank (<a href="#not-3">Not 3</a>, <a href="#not-4">Not 4</a>)')
  expect(xhtml.match(/:RedovisningsVarderingsprinciper"/g)).toHaveLength(1)
  for (const note of notes.slice(1)) {
    expect(text).toContain(note.body)
    expect(xhtml).toContain(note.body)
  }
})

it('Å4 blocks a missing K2 account even when a different account shares its BAS range', async () => {
  const notes = attachAnnualAnnotations(data.noter, [
    { target_type: 'account', target_id: '1931', annotation_text: 'Oklart konto.' },
  ], data, new Set(['1930']))
  const annualReport = { ...data, noter: notes }
  expect(runAnnualReportPreflight(annualReport, state).issues.map(i => i.code)).toContain('ANNUAL_NOTE_REFERENCE')
  const ix = await buildIxbrlInput(db as unknown as Parameters<typeof buildIxbrlInput>[0], 'c', 'p', { todayIso, annualReport })
  expect(() => generateK2IxbrlDocument(ix)).toThrow(/saknar entydig koppling/)
})

it('Å4 detects an omitted statement row instead of publishing an orphaned iXBRL reference', async () => {
  const ix = await input()
  ix.noter.push({
    number: 2, title: 'Övrig upplysning', body: 'Upplysning om avsättningar.',
    annotation: { concept: 'Avsattningar' },
  })
  expect(() => generateK2IxbrlDocument(ix)).toThrow(/Not 2 saknar hänvisning/)
  expect(generateK2IxbrlDocument(ix, { isDraft: true }).warnings.join(' ')).toContain('Not 2 saknar hänvisning')
})

it.each([
  ['2025-08-31', '2027-02-28', null],
  ['2025-08-31', '2027-03-01', '1046'],
  ['2025-02-29', '2025-12-31', 'ACC-PERIOD'],
  ['2026-01-01', '2025-12-31', 'ACC-PERIOD'],
] as const)('iXBRL period %s – %s', async (start, end, problem) => {
  const ix = await input()
  const check = runPreflightChecks({ ...ix, period: { ...ix.period, start, end } }, '2027-04-01')
  expect(check.errors.map(e => e.code).filter(code => ['1046','ACC-PERIOD'].includes(code))).toEqual(problem ? [problem] : [])
})

it.each([
  { certificate_signer_name: null },
  { certificate_signer_role: null },
  { certificate_signed_at: '2026-04-31', agm_date: '2026-04-30' },
  { certificate_signed_at: '2026-05-25' },
])('F140 does not fill in missing certificate details or accept invalid dates (%j)', async (changes) => {
  const annualReport = {
    ...data,
    forvaltningsberattelse: { ...data.forvaltningsberattelse, ...changes },
  }
  const ix = await buildIxbrlInput(db as unknown as Parameters<typeof buildIxbrlInput>[0], 'c', 'p', { todayIso, annualReport })
  expect(runPreflightChecks(ix, todayIso).errors.map(issue => issue.code)).toContain(
    'certificate_signed_at' in changes ? 'ACC-CERT' : '1169',
  )
  if ('certificate_signer_name' in changes) expect(ix.faststallelseintyg.signerFirstName).toBe('')
  if ('certificate_signer_role' in changes) expect(ix.faststallelseintyg.signerRole).toBe('')
})

it('D2 preserves a prior generation day when comparing a later export to the signed archive', async () => {
  const ix = await input()
  const original = generateK2IxbrlDocument(ix).xhtml
  const later = { ...ix, faststallelseintyg: { ...ix.faststallelseintyg, genereratDatum: '2026-06-05' } }
  expect(generateK2IxbrlDocument(later).xhtml).not.toBe(original)
  const day = archivedGenerationDate(original)
  expect(day).toBe(todayIso)
  later.faststallelseintyg.genereratDatum = day!
  expect(generateK2IxbrlDocument(later).xhtml).toBe(original)
})

it('Å4 keeps offsetting closing appropriations and their note references even when the subtotal is zero', async () => {
  const report = buildK2FormalReportModel({
    preClosing: [bank, shares, line('3001'), line('8820'), { ...line('8830'), closing_debit: 100, closing_credit: 0 }],
    full: [bank, shares, line('2099')],
  }, null)
  const statements = {
    ...data, formal_report: report, resultatrakning: formalIncomeStatementLines(report),
    balansrakning: formalBalanceSheetLines(report),
  }
  const noter = attachAnnualAnnotations(data.noter, [
    { target_type: 'account', target_id: '8820', annotation_text: 'Erhållet bidrag.' },
    { target_type: 'account', target_id: '8830', annotation_text: 'Lämnat bidrag.' },
  ], statements, new Set(['8820', '8830']))
  const annualReport = { ...statements, noter }
  const ix = await buildIxbrlInput(db as unknown as Parameters<typeof buildIxbrlInput>[0], 'c', 'p', { todayIso, annualReport })
  expect(ix.totals.bokslutsdispositioner.current).toBe(0)
  const pdf = await renderToBuffer(ArsredovisningPDF({ data: annualReport, isDraft: false, draftBlockers: [] }))
  const text = execFileSync('/usr/bin/pdftotext', ['-layout', '-', '-'], { input: pdf, encoding: 'utf8' }).replace(/\s+/g, ' ')
  expect(text).toContain('Erhållna koncernbidrag (Not 2) 100')
  expect(text).toContain('Lämnade koncernbidrag (Not 3) -100')
  const { xhtml } = generateK2IxbrlDocument(ix)
  expect(xhtml).toContain('Erhållna koncernbidrag (<a href="#not-2">Not 2</a>)')
  expect(xhtml).toContain('Lämnade koncernbidrag (<a href="#not-3">Not 3</a>)')
  expect(xhtml).toContain('Summa bokslutsdispositioner')
})

it('Å4 retains offsetting comparative rows in an otherwise empty balance group', async () => {
  const ix = await input()
  ix.previousPeriod = { start: '2024-01-01', end: '2024-12-31' }
  ix.isFirstFiscalYear = false
  ix.br = {
    ...ix.br,
    Periodiseringsfonder: { current: 0, previous: 100 },
    OvrigaObeskattadeReserver: { current: 0, previous: -100 },
  }
  ix.totals = { ...ix.totals, obeskattadeReserver: { current: 0, previous: 0 } }
  const { xhtml } = generateK2IxbrlDocument(ix, { isDraft: true })
  expect(xhtml).toContain('Periodiseringsfonder')
  expect(xhtml).toContain('Övriga obeskattade reserver')
  expect(xhtml).toContain('Summa obeskattade reserver')
  expect(xhtml).not.toContain('Summa bokslutsdispositioner')
})


it.each(['rr', 'br', 'totals'] as const)('Å3/Å4 rejects isolated %s comparisons in a first-year report', async section => {
  const report = structuredClone(model)
  if (section === 'rr') report.rr.Nettoomsattning.previous = 100
  if (section === 'br') report.br.Aktiekapital.previous = 25000
  if (section === 'totals') report.totals.egetKapital.previous = 0
  const annualReport = {
    ...data, formal_report: report,
    ...expectedK2PdfStatements(report),
  }
  expect.soft(runAnnualReportPreflight(annualReport, state).issues)
    .toContainEqual(expect.objectContaining({ code: 'K2_COMPARATIVE_HISTORY', severity: 'blocking' }))
  expect.soft(() => ArsredovisningPDF({ data: annualReport, isDraft: false })).toThrow(/första räkenskapsår/)
  const ix = { ...await input(), rr: report.rr, br: report.br, totals: report.totals }
  expect.soft(runPreflightChecks(ix, todayIso).errors.map(issue => issue.code)).toContain('K2_COMPARATIVE_PERIOD')
  expect.soft(() => generateK2IxbrlDocument(ix)).toThrow(/jämförelseperiod/i)
  expect(generateK2IxbrlDocument(ix, { isDraft: true }).xhtml).toContain('UTKAST')
})

it('Å4 rejects a first-year staff comparison with no previous period', async () => {
  const ix = await input()
  ix.medelantalAnstallda.previous = 2
  expect(() => generateK2IxbrlDocument(ix)).toThrow(/jämförelseperiod/i)
})

it.each(['second', 'established'] as const)('Å3/Å4 does not treat an unlinked %s year as a first year', async history => {
  const prior = { employees: 1, balance: 25000, turnover: 100 }
  const annualReport = {
    ...data,
    framework_assessment: {
      ...data.framework_assessment!, history, previous: prior,
      penultimate: history === 'established' ? prior : null,
    },
  }
  const checks = runAnnualReportPreflight(annualReport, state).issues
  expect(checks.map(i => i.code)).not.toContain('FRAMEWORK_ASSESSMENT_REQUIRED')
  expect(checks).toContainEqual(expect.objectContaining({ code: 'K2_COMPARATIVE_HISTORY', severity: 'blocking' }))
  expect(() => ArsredovisningPDF({ data: annualReport, isDraft: false })).toThrow(/föregående räkenskapsår/)
  const ix = await buildIxbrlInput(db as unknown as Parameters<typeof buildIxbrlInput>[0], 'c', 'p', { todayIso, annualReport })
  expect(ix.isFirstFiscalYear).toBe(false)
  expect(runPreflightChecks(ix, todayIso).errors.map(issue => issue.code))
    .toEqual(expect.arrayContaining(['3006', '3007', 'K2_COMPARATIVE_HISTORY']))
  expect(() => generateK2IxbrlDocument(ix)).toThrow(/föregående räkenskapsår/)
})

it.each(['unsigned', 'missing', 'futureAGM', 'lateSigner', 'invalidCertificate', 'missingDecision'] as const)(
  'F140 renders no certificate claims in draft and rejects the final iXBRL for %s', async reason => {
    const ix = await input()
    if (reason === 'unsigned') ix.underskrifter.signers[0].signedDate = null
    if (reason === 'missing') ix.underskrifter.signers = []
    if (reason === 'futureAGM') {
      ix.faststallelseintyg.arsstammaDatum = '2099-01-01'
      ix.faststallelseintyg.certificateDate = '2099-01-01'
    }
    if (reason === 'lateSigner') ix.underskrifter.signers[1].signedDate = '2026-05-21'
    if (reason === 'invalidCertificate') ix.faststallelseintyg.certificateDate = '2026-04-31'
    if (reason === 'missingDecision') ix.faststallelseintyg.dispositionDecision = '  '
    expect(runPreflightChecks(ix, todayIso).ok).toBe(false)
    const { xhtml } = generateK2IxbrlDocument(ix, { isDraft: true })
    expect(xhtml).toContain('UTKAST')
    expect(xhtml.includes('Jag intygar')).toBe(false)
    expect(xhtml.includes('Elektroniskt underskriven av')).toBe(false)
    expect(xhtml.includes('IntygandeOriginalInnehall')).toBe(false)
    expect(xhtml.includes('2099-01-01')).toBe(false)
    expect(() => generateK2IxbrlDocument(ix, { isDraft: false })).toThrow()
  },
)

it.each([true, false])('Å4 separates later events from current-year events, with note %s', async withNote => {
  const later = 'Ny filial öppnades i februari.'
  const turnover = 'Omsättningen ökade genom export.'
  const annualReport = {
    ...data,
    forvaltningsberattelse: { ...data.forvaltningsberattelse, events_after_balance_sheet: later, turnover_comment: turnover },
    noter: withNote ? [...data.noter, { number: 2, title: 'Väsentliga händelser efter balansdagen', body: later }] : data.noter,
  }
  const ix = await buildIxbrlInput(db as unknown as Parameters<typeof buildIxbrlInput>[0], 'c', 'p', { todayIso, annualReport })
  const { xhtml } = generateK2IxbrlDocument(ix)
  const pdf = await renderToBuffer(ArsredovisningPDF({ data: annualReport, isDraft: false, draftBlockers: [] }))
  const text = execFileSync('/usr/bin/pdftotext', ['-layout', '-', '-'], { input: pdf, encoding: 'utf8' }).replace(/\s+/g, ' ')
  expect(ix.forvaltningsberattelse.vasentligaHandelser).not.toContain(later)
  for (const rendered of [text, xhtml]) {
    expect(rendered.split(later)).toHaveLength(2)
    expect(rendered.split(turnover)).toHaveLength(2)
    expect(rendered).toContain(fb.important_events)
  }
})

it('Å4 preserves opposite half-kronor in both statements and both years without changing share capital', async () => {
  const offsetYear = (value: number) => {
    const debit = (account: string) => ({ ...line(account), closing_debit: value, closing_credit: 0 })
    const credit = (account: string) => ({ ...line(account), closing_credit: value })
    return {
      preClosing: [bank, shares, line('3001'), credit('8810'), debit('8850')],
      full: [bank, shares, line('2099'), debit('2110'), credit('2150')],
    }
  }
  const report = buildK2FormalReportModel(offsetYear(100.50), offsetYear(200.50))
  const annualReport = {
    ...data, formal_report: report, resultatrakning: formalIncomeStatementLines(report),
    balansrakning: formalBalanceSheetLines(report),
    prior_period: { id: 'prior', name: '2024', source_type: 'manually_verified' as const },
    framework_assessment: { ...data.framework_assessment!, priorK2: true, history: 'second' as const },
    forvaltningsberattelse: {
      ...data.forvaltningsberattelse,
      flerarsoversikt: [{ ...fb.flerarsoversikt[0], year: '2024' }, ...fb.flerarsoversikt],
    },
  }
  const ix = await input()
  Object.assign(ix, {
    rr: report.rr, br: report.br, totals: report.totals,
    previousPeriod: { start: '2024-01-01', end: '2024-12-31' }, isFirstFiscalYear: false,
  })
  const { xhtml } = generateK2IxbrlDocument(ix, { isDraft: true })
  const statements = xhtml.slice(xhtml.indexOf('id="ar-page-3"'), xhtml.indexOf('id="ar-page-5"'))
  const facts = [...statements.matchAll(/(-?)<ix:nonFraction ([^>]+)>([^<]+)<\/ix:nonFraction>/g)]
  const pdf = await renderToBuffer(ArsredovisningPDF({ data: annualReport, isDraft: false }))
  const text = execFileSync('/usr/bin/pdftotext', ['-layout', '-', '-'], { input: pdf, encoding: 'utf8' }).replace(/\s+/g, ' ')
  for (const [concept, current, previous] of [
    ['ForandringPeriodiseringsfond', 101, 201], ['ForandringOveravskrivningar', -101, -201],
    ['Bokslutsdispositioner', 0, 0], ['Periodiseringsfonder', -101, -201],
    ['AckumuleradeOveravskrivningar', 101, 201], ['ObeskattadeReserver', 0, 0],
    ['Aktiekapital', 25000, 25000], ['AretsResultat', 100, 100],
    ['Tillgangar', 25100, 25100], ['EgetKapitalSkulder', 25100, 25100],
  ] as const) {
    const node = report.nodes.find(n => n.taxonomyConcept === concept)!
    const values = facts.filter(match => match[2].includes(':' + concept + '"'))
    expect.soft(values.map(([, sign, , value]) => Number(sign + value.replaceAll(' ', ''))), concept)
      .toEqual([current, previous])
    expect.soft(values.map(([, , attrs]) => attrs.includes('sign="-"')), concept)
      .toEqual([current < 0, previous < 0])
    const amounts = [current, previous].map(v => v.toLocaleString('en-US').replaceAll(',', ' ')).join(' ')
    expect.soft(text.includes(node.label + ' ' + amounts), node.label + ' ' + amounts).toBe(true)
  }
})

it('Å4 blocks a hidden öre in final PDF and iXBRL even when all printed totals agree', async () => {
  const report = buildK2FormalReportModel({
    preClosing: [bank, shares, line('3001')],
    full: [bank, shares, { ...line('2099'), closing_credit: 100.01 }],
  }, null)
  const annualReport = {
    ...data, formal_report: report, resultatrakning: formalIncomeStatementLines(report),
    balansrakning: formalBalanceSheetLines(report),
  }
  expect(annualReport.balansrakning.total_assets).toBe(25100)
  expect(annualReport.balansrakning.total_equity_liabilities).toBe(25100)
  expect(() => ArsredovisningPDF({ data: annualReport, isDraft: false })).toThrow(/0,01 kr/)
  const ix = await buildIxbrlInput(db as unknown as Parameters<typeof buildIxbrlInput>[0], 'c', 'p', { todayIso, annualReport })
  expect(runPreflightChecks(ix, todayIso).errors.map(issue => issue.code))
    .toEqual(expect.arrayContaining(['K2_YEAR_RESULT_MISMATCH', 'K2_BALANCE_DIFFERENCE']))
  expect(() => generateK2IxbrlDocument(ix)).toThrow(/0,01 kr/)
})

it('Å4 keeps a free note named Anläggningstillgångar separate from the asset register in both final documents', async () => {
  const body = 'Verksamheten hyr hela maskinparken av Eken & Björken AB.'
  const notes = attachAnnualAnnotations(data.noter, [
    { target_type: 'year_end', target_id: 'Anläggningstillgångar', annotation_text: body },
  ], data, new Set())
  const annualReport = { ...data, noter: notes }
  expect(runAnnualReportPreflight(annualReport, state).issues.filter(issue => issue.severity === 'blocking')).toEqual([])
  const ix = await buildIxbrlInput(db as unknown as Parameters<typeof buildIxbrlInput>[0], 'c', 'p', { todayIso, annualReport })
  const { xhtml } = generateK2IxbrlDocument(ix)
  const pdf = await renderToBuffer(ArsredovisningPDF({ data: annualReport, isDraft: false }))
  const text = execFileSync('/usr/bin/pdftotext', ['-layout', '-', '-'], { input: pdf, encoding: 'utf8' }).replace(/\s+/g, ' ')
  for (const rendered of [text, xhtml.replaceAll('&amp;', '&')]) {
    expect(rendered.split(body)).toHaveLength(2)
  }
  expect(xhtml).not.toContain('href="#not-2"')
})

const previous = { id: 'prior', name: '2024', period_start: '2024-01-01', period_end: '2024-12-31' }

async function netZeroComparison(mode: 'ok' | 'missing' | 'switched' | 'wrong-end' | 'ambiguous' | 'renamed' | 'padded' = 'ok') {
  const prior = {
    preClosing: [line('8820'), { ...line('8830'), closing_debit: 100, closing_credit: 0 }],
    full: [{ ...bank, closing_debit: 25000 }, shares],
  }
  const report = buildK2FormalReportModel(
    { preClosing: [line('3001')], full: [bank, shares, line('2099')] }, prior,
  )
  const annualReport: ArsredovisningData = {
    ...data, formal_report: report, resultatrakning: formalIncomeStatementLines(report),
    balansrakning: formalBalanceSheetLines(report),
    prior_period: { id: previous.id, name: previous.name, source_type: 'manually_verified' },
    framework_assessment: { ...data.framework_assessment!, priorK2: true, history: 'second' },
    forvaltningsberattelse: {
      ...data.forvaltningsberattelse,
      turnover_comment: 'Försäljningen startade under året.',
      flerarsoversikt: [
        { year: previous.name, net_revenue: 0, result_after_financial: 0, soliditet_pct: 100 },
        ...fb.flerarsoversikt,
      ],
    },
  }
  const linked = {
    ...previous, id: mode === 'switched' ? 'other' : previous.id,
    period_end: mode === 'wrong-end' ? '2024-12-30' : previous.period_end,
  }
  const source = {
    from(table: string) {
      const query = db.from(table)
      if (table === 'fiscal_periods') {
        query.single = () => ({ data: { ...period, previous_period_id: mode === 'missing' ? null : linked.id } })
        query.maybeSingle = () => ({ data: linked })
        const years = mode === 'renamed' ? [period, { ...previous, name: 'Ändrat namn' }]
          : mode === 'padded' ? [period, { ...previous, name: ' 2024 ', id: 'other' }, previous]
          : mode === 'ambiguous' ? [period, { ...previous, id: 'other' }, previous]
          : [period, previous]
        query.order = () => ({ data: years })
      }
      return query
    },
  }
  const ix = await buildIxbrlInput(source as unknown as Parameters<typeof buildIxbrlInput>[0], 'c', 'p', { todayIso, annualReport })
  return { ix, annualReport }
}

it('Å4 retains prior zero-net contributions in both final documents', async () => {
  const { ix, annualReport } = await netZeroComparison()
  const pdf = await renderToBuffer(ArsredovisningPDF({ data: annualReport, isDraft: false }))
  const text = execFileSync('/usr/bin/pdftotext', ['-layout', '-', '-'], { input: pdf, encoding: 'utf8' }).replace(/\s+/g, ' ')
  expect(text).toContain('Erhållna koncernbidrag 0 100')
  expect(text).toContain('Lämnade koncernbidrag 0 -100')
  const { xhtml } = generateK2IxbrlDocument(ix)
  const rows = xhtml.split('<tr').filter(row => row.includes('koncernbidrag'))
  expect(rows).toHaveLength(2)
  expect(rows[0]).toMatch(/contextRef="period1"[^>]*>100</)
  expect(rows[1]).toMatch(/-<ix:nonFraction [^>]*contextRef="period1"[^>]*>100</)
})

it.each(['missing', 'switched', 'wrong-end', 'ambiguous', 'renamed', 'padded'] as const)('Å4 rejects a zero-net comparison with a %s period link', async mode => {
  const { ix } = await netZeroComparison(mode)
  expect(runPreflightChecks(ix, todayIso).errors.map(issue => issue.code)).toContain('K2_COMPARATIVE_PERIOD')
  expect(() => generateK2IxbrlDocument(ix)).toThrow(/jämförelseperiod/i)
  expect(generateK2IxbrlDocument(ix, { isDraft: true }).xhtml).toContain('UTKAST')
})

it('Å4 distinguishes two fiscal years ending in the same year in the iXBRL staff note', async () => {
  const { ix } = await netZeroComparison()
  ix.period = { start: '2025-07-01', end: '2025-12-31' }
  ix.previousPeriod = { start: '2024-07-01', end: '2025-06-30' }
  ix.forvaltningsberattelse.flerarsPerioder = [ix.period, ix.previousPeriod]
  ix.forvaltningsberattelse.flerarsoversikt[0].year = '2025 andra halvåret'
  ix.forvaltningsberattelse.flerarsoversikt[1].year = '2024/25'
  ix.noter.push({ number: 2, title: 'Medelantal anställda', body: 'Medelantalet anställda är 1.', staff_average: 1 })
  ix.medelantalAnstallda = { current: 1, previous: 2 }
  const { xhtml } = generateK2IxbrlDocument(ix)
  const staff = xhtml.split('id="not-2"')[1].split('</table>')[0]
  expect(staff).toMatch(/contextRef="period0"[^>]*>1</)
  expect(staff).toMatch(/contextRef="period1"[^>]*>2</)
  expect(staff).toContain('2025-07-01 – 2025-12-31')
  expect(staff).toContain('2024-07-01 – 2025-06-30')
})

it('Å4 checks zero-net comparison contexts again at the time of generation', async () => {
  const { ix } = await netZeroComparison()
  ix.previousPeriod = null
  expect(() => generateK2IxbrlDocument(ix)).toThrow(/jämförelseperiod/i)
})

it('Å4 distinguishes a zero-net balance sheet from one with no posted balances', async () => {
  const ix = await input()
  const flags = (full: typeof bank[]) => {
    const report = buildK2FormalReportModel({ preClosing: [], full }, null)
    return runPreflightChecks({ ...ix, br: report.br, totals: report.totals }, todayIso).warnings.map(i => i.code)
  }
  expect(flags([])).toContain('1064')
  expect(flags([shares, { ...bank, account_number: '2091', closing_debit: 25000 }])).not.toContain('1064')
})

it.each(['Summa bokslutsdispositioner', 'Summa avsättningar'])('Å4 keeps a verified zero subtotal note in both final documents for %s', async title => {
  const noter = attachAnnualAnnotations(data.noter, [
    { target_type: 'annual_report_section', target_id: title, annotation_text: 'Inga förändringar under året.' },
  ], data, new Set())
  const annualReport = { ...data, noter }
  const ix = await buildIxbrlInput(db as unknown as Parameters<typeof buildIxbrlInput>[0], 'c', 'p', { todayIso, annualReport })
  expect(() => ArsredovisningPDF({ data: annualReport, isDraft: false })).not.toThrow()
  const { xhtml } = generateK2IxbrlDocument(ix)
  expect(xhtml).toContain(title + ' (<a href="#not-2">Not 2</a>)')
})

it.each([['', '2025'], ['2024', '  '], ['2024-25', '2024–25'], ['2025', ' 2025 ']])(
  'Å4 rejects blank or visually duplicate period labels %j and %j', async (priorName, currentName) => {
    const { ix, annualReport } = await netZeroComparison()
    annualReport.prior_period!.name = priorName
    annualReport.fiscal_period = { ...annualReport.fiscal_period, name: currentName }
    annualReport.forvaltningsberattelse.flerarsoversikt = annualReport.forvaltningsberattelse.flerarsoversikt.map(
      (row, index) => ({ ...row, year: index ? currentName : priorName }),
    )
    ix.forvaltningsberattelse.flerarsoversikt.forEach((row, i) => { row.year = i ? priorName : currentName })
    expect.soft(() => ArsredovisningPDF({ data: annualReport, isDraft: false })).toThrow(/periodnamn/)
    expect.soft(() => generateK2IxbrlDocument(ix)).toThrow(/periodnamn/)
  },
)

it('Å4 preserves company text when an older staff note has no structured average', async () => {
  const body = 'Verksamheten har drivits av delägarna utan anställd personal.'
  const annualReport = { ...data, noter: [...data.noter, { number: 2, title: 'Medelantal anställda', body }] }
  const ix = await buildIxbrlInput(db as unknown as Parameters<typeof buildIxbrlInput>[0], 'c', 'p', { todayIso, annualReport })
  const pdf = await renderToBuffer(ArsredovisningPDF({ data: annualReport, isDraft: false }))
  const text = execFileSync('/usr/bin/pdftotext', ['-raw', '-', '-'], { input: pdf, encoding: 'utf8' }).replace(/\s+/g, ' ')
  expect(text).toContain(body)
  const { xhtml } = generateK2IxbrlDocument(ix)
  expect(xhtml.split(body)).toHaveLength(2)
  expect(xhtml).toContain(':MedelantaletAnstallda"')
})

it.each(['documented', 'missing', 'transfer'] as const)('Å3/Å4 checks a first-year 2093 balance with %s events for both final documents', async mode => {
  const { buildK2EquityRollforward } = await import('../equity-rollforward')
  const bankWithContribution = { ...bank, closing_debit: 26100 }
  const balances = [bankWithContribution, shares, { ...line('2093'), closing_credit: 1000 }]
  const report = buildK2FormalReportModel(
    { preClosing: [...balances, line('3001')], full: [...balances, line('2099')] }, null,
  )
  const events = mode === 'documented' ? [
    { event_type: 'shareholder_contribution', amount: 1500 },
    { event_type: 'shareholder_contribution_repayment', amount: 500 },
  ] : mode === 'transfer' ? [{ event_type: 'prior_year_result_transfer', amount: 1000 }] : []
  const query = { select: () => query, eq: () => query, order: () => ({ data: events, count: events.length }) }
  const equity = await buildK2EquityRollforward({ from: () => query } as never, 'c', 'p', report, { firstYear: true })
  const annualReport = {
    ...data, formal_report: report, ...expectedK2PdfStatements(report),
    forvaltningsberattelse: { ...data.forvaltningsberattelse, egen_kapital_changes: equity.rows },
    warnings: equity.warnings,
  }
  const source = { from(table: string) {
    const builder = db.from(table)
    if (table === 'year_end_profit_dispositions') builder.maybeSingle = () => ({
      data: { proposed_dividend: 50, current_year_result: 100, free_equity: 1100, carried_forward: 1050 },
    })
    return builder
  } }
  const ix = await buildIxbrlInput(source as never, 'c', 'p', { todayIso, annualReport })
  const checks = runAnnualReportPreflight(annualReport, state)
  const digital = runPreflightChecks(ix, todayIso)
  if (mode === 'documented') {
    expect(checks.blocking_issue_count).toBe(0)
    expect(digital.errors).toEqual([])
    expect(() => ArsredovisningPDF({ data: annualReport, isDraft: false })).not.toThrow()
    const { xhtml } = generateK2IxbrlDocument(ix)
    expect(xhtml).toContain('ForandringEgetKapitalTotaltErhallnaAktieagartillskott')
    expect(xhtml).toContain('ForandringEgetKapitalTotaltAterbetalningAktieagartillskott')
    expect(xhtml).not.toContain('Nyemission')
  } else {
    expect(checks.issues.filter(issue => issue.code === 'EQUITY_ROLLFORWARD_UNEXPLAINED')).toHaveLength(1)
    expect(ix.forvaltningsberattelse.egetKapital.erhallnaAktieagartillskott).toBe(0)
    expect.soft(digital.errors.map(issue => issue.code)).toContain('EQUITY_ROLLFORWARD_UNEXPLAINED')
    expect.soft(() => ArsredovisningPDF({ data: annualReport, isDraft: false })).toThrow(/ej klassificerad/i)
    expect.soft(() => generateK2IxbrlDocument(ix)).toThrow(/ej klassificerad/i)
  }
})

it.each(['Revisor', 'Ekonomichef', 'Tidigare VD'])('rejects a certificate signed as %s in all final outputs', async (role) => {
  const report = { ...data, forvaltningsberattelse: { ...data.forvaltningsberattelse, certificate_signer_role: role } }
  const ix = await input()
  ix.faststallelseintyg.signerRole = role
  expect(runAnnualReportPreflight(report, state).issues).toContainEqual(expect.objectContaining({
    code: 'CERTIFICATE_SIGNER_ROLE_INVALID', severity: 'blocking',
  }))
  expect(() => ArsredovisningPDF({ data: report, isDraft: false })).toThrow(/styrelseledamot/i)
  expect(runPreflightChecks(ix, todayIso).errors.map(e => e.code)).toContain('ACC-CERT-ROLE')
  expect(() => generateK2IxbrlDocument(ix)).toThrow(/styrelseledamot/i)
})

it('requires a board member even if the CEO has signed the report', async () => {
  const report = { ...data, signatures: [{ ...data.signatures[0], role: 'VD' }] }
  const ix = await input()
  ix.underskrifter.signers = [{ ...ix.underskrifter.signers[0], role: 'VD' }]
  ix.underskrifter.harVd = true
  expect(runAnnualReportPreflight(report, state).issues.map(i => i.code)).toContain('SIGNER_ROLES_INVALID')
  expect(() => ArsredovisningPDF({ data: report, isDraft: false })).toThrow(/styrelseledamot/i)
  expect(runPreflightChecks(ix, todayIso).errors.map(e => e.code)).toContain('ACC-SIGNER-ROLES')
  expect(() => generateK2IxbrlDocument(ix)).toThrow(/styrelseledamot/i)
})

it('accepts a single signer serving on both the board and as CEO and a separate certificate signer', async () => {
  const report = { ...data, signatures: [{ ...data.signatures[0], role: 'Styrelseledamot och VD' }],
    forvaltningsberattelse: { ...data.forvaltningsberattelse, certificate_signer_role: 'VD', certificate_signer_name: 'Bo Test' } }
  const ix = await input()
  ix.underskrifter.signers = [{ ...ix.underskrifter.signers[0], role: 'Styrelseledamot och VD' }]
  ix.underskrifter.harVd = true
  ix.faststallelseintyg.signerRole = 'VD'
  expect(runAnnualReportPreflight(report, state).blocking_issue_count).toBe(0)
  expect(runPreflightChecks(ix, todayIso).errors).toEqual([])
  expect(generateK2IxbrlDocument(ix).xhtml).toContain('FinansiellRapportStyrelsenVerkstallandeDirektorenAvgerArsredovisningMember')
  ix.underskrifter.harVd = false
  expect(runPreflightChecks(ix, todayIso).errors.map(e => e.code)).toContain('ACC-SIGNER-ROLES')
})
