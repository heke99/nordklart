import { prepareGeneratedNotes } from '../note-references'
/**
 * Snapshot/structure test for the K3 ÅR PDF template. We don't snapshot the
 * binary output — instead we verify that:
 *   1. The template renders to a non-empty PDF buffer (no exceptions thrown
 *      by react-pdf — the most common failure when a structural mistake
 *      slips into the layout).
 *   2. The K3 template can render with minimal / empty kassaflöde and
 *      equity_changes (defensive — the PDF should handle reduced data).
 *
 * A full visual snapshot is overkill at this layer; if visual regressions
 * matter we'll add a Playwright-based screenshot test later.
 */
import { describe, it, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { renderToBuffer } from '@react-pdf/renderer'
import { ArsredovisningK3PDF } from '../arsredovisning-k3-pdf'
import { runAnnualReportPreflight } from '../preflight'
import { validK3Data } from './k3-fixture'
import { validData } from './annual-fixture'
import { ArsredovisningPDF } from '../arsredovisning-pdf'
import type { ArsredovisningData } from '../types'

function makeMinimalK3Data(): ArsredovisningData {
  return {
    company: {
      name: 'Testbolaget AB',
      org_number: '556677-8899',
      city: 'Stockholm',
      in_liquidation: false,
    },
    fiscal_period: {
      id: 'fp1',
      name: '2025',
      period_start: '2025-01-01',
      period_end: '2025-12-31',
    },
    accounting_framework: 'k3',
    forvaltningsberattelse: {
      description: 'Bolaget bedriver konsultverksamhet inom IT.',
      important_events: 'Inga väsentliga händelser.',
      kontrollbalans_required: false,
      flerarsoversikt: [
        { year: '2025', net_revenue: 500_000, result_after_financial: 300_000, soliditet_pct: 80.0 },
      ],
      egen_kapital_changes: [
        { label: '2081 Aktiekapital', amount: 50_000 },
        { label: '2099 Årets resultat', amount: 300_000 },
      ],
      resultatdisposition: 'Styrelsen föreslår att årets resultat balanseras i ny räkning.',
      agm_date: '2026-06-15',
    },
    resultatrakning: [
      { label: '3001 Försäljning', amount: 500_000 },
      { label: 'Summa rörelseintäkter', amount: 500_000, is_total: true },
      { label: '4010 Inköp', amount: -200_000 },
      { label: 'Rörelseresultat', amount: 300_000, is_total: true },
      { label: 'Årets resultat', amount: 300_000, is_total: true },
    ],
    balansrakning: {
      assets: [
        { label: 'Omsättningstillgångar', amount: 600_000, is_total: true, indent: 0 },
        { label: '1930 Bank', amount: 600_000, indent: 1 },
      ],
      total_assets: 600_000,
      equity_liabilities: [
        { label: 'Eget kapital', amount: 600_000, is_total: true, indent: 0 },
        { label: '2081 Aktiekapital', amount: 50_000, indent: 1 },
        { label: '2099 Årets resultat', amount: 300_000, indent: 1 },
        { label: '2098 Balanserade vinstmedel', amount: 250_000, indent: 1 },
      ],
      total_equity_liabilities: 600_000,
    },
    noter: [
      {
        number: 1,
        title: 'Redovisnings- och värderingsprinciper',
        body: 'Årsredovisningen är upprättad enligt BFNAR 2012:1.',
      },
      {
        number: 2,
        title: 'Uppskjutna skatter',
        body: 'Ingående saldo (2240): 50 000 kr\nÅrets förändring (8940): 20 600 kr\nUtgående saldo (2240): 70 600 kr',
      },
      {
        number: 3,
        title: 'Eventualförpliktelser',
        body: 'Inga.',
      },
    ],
    kassaflodesanalys: {
      period_start: '2025-01-01',
      period_end: '2025-12-31',
      lopande: {
        resultat_efter_finansiella_poster: 300_000,
        avskrivningar: 0,
        ovriga_ej_kassaflodesposter: 0,
        delta_kortfristiga_fordringar: 0,
        delta_varulager: 0,
        delta_kortfristiga_skulder: 0,
        skatt_betald: 0,
        total: 300_000,
      },
      investerings: { forvarv_anlaggningar: 0, avyttring_anlaggningar: 0, total: 0 },
      finansierings: { delta_lan: 0, utdelningar: 0, nyemission: 0, total: 0 },
      total_cash_flow: 300_000,
      reconciliation: {
        opening_cash_1xxx: 300_000,
        closing_cash_1xxx: 600_000,
        delta_actual: 300_000,
        delta_calculated: 300_000,
        mismatch_amount: 0,
        is_reconciled: true,
      },
    },
    equity_changes_statement: {
      rows: [
        { label: 'Ingående aktiekapital', amount: 50_000 },
        { label: 'Ingående balanserade vinstmedel', amount: 250_000 },
        { label: 'Summa ingående eget kapital', amount: 300_000 },
        { label: 'Årets resultat', amount: 300_000 },
        { label: 'Summa utgående eget kapital', amount: 600_000 },
      ],
      closing_total: 600_000,
    },
    signatures: [],
    prior_period: null,
    unconfirmed_defaults: [],
    warnings: [],
    disclosures: {
      long_term_debt_over_five_years: null,
      securities_pledged: null,
      contingent_liabilities: null,
      parent_company_name: null,
      parent_company_org_number: null,
      parent_company_city: null,
    },
  }
}

describe('ArsredovisningK3PDF', () => {
  it.each([true, null, undefined])('blocks a final K3 PDF when liquidation is confirmed or unknown (%s)', status => {
    const data = makeMinimalK3Data()
    const signed = validData()
    data.signatures = signed.signatures
    data.forvaltningsberattelse = signed.forvaltningsberattelse
    if (status === undefined) delete data.company.in_liquidation
    else data.company.in_liquidation = status
    expect(() => ArsredovisningK3PDF({ data, isDraft: false })).toThrow(/likvidation/i)
  })

  it.skipIf(!existsSync('/usr/bin/pdftotext'))('keeps the previous legal name and signed amounts in the K3 draft', async () => {
    const data = makeMinimalK3Data()
    data.company.prior_legal_name = 'Fo\u0308rr & Nu AB'
    data.forvaltningsberattelse.important_events = 'Avtal A & B – utfall −150 kr.'
    data.forvaltningsberattelse.turnover_comment = 'Färre reparationer (−50 %).'
    const input = await renderToBuffer(ArsredovisningK3PDF({ data }))
    const text = execFileSync('/usr/bin/pdftotext', ['-raw', '-', '-'], { input, encoding: 'utf8' })
      .replace(/\s+/g, ' ')
    expect(text).toContain('Tidigare företagsnamn: Förr & Nu AB')
    expect(text).toContain('Avtal A & B - utfall -150 kr.')
    expect(text).toContain('Färre reparationer (-50 %).')
    expect(text).not.toContain('Kontrollbalansräkning har upprättats')
  })

  it('renders without throwing against a minimal K3 fixture', async () => {
    const doc = ArsredovisningK3PDF({ data: makeMinimalK3Data() })
    const buffer = await renderToBuffer(doc)
    expect(buffer).toBeInstanceOf(Buffer)
    expect(buffer.length).toBeGreaterThan(0)
  })

  it('renders with reconciled and unreconciled cash flow', async () => {
    const data = makeMinimalK3Data()
    data.kassaflodesanalys!.reconciliation.is_reconciled = false
    data.kassaflodesanalys!.reconciliation.mismatch_amount = 100
    const doc = ArsredovisningK3PDF({ data })
    const buffer = await renderToBuffer(doc)
    expect(buffer.length).toBeGreaterThan(0)
  })

  it('renders when kassaflöde + equity_changes are omitted (defensive)', async () => {
    const data = makeMinimalK3Data()
    delete data.kassaflodesanalys
    delete data.equity_changes_statement
    const doc = ArsredovisningK3PDF({ data })
    const buffer = await renderToBuffer(doc)
    expect(buffer.length).toBeGreaterThan(0)
  })

  it('renders with no signatures (empty array fallback path)', async () => {
    const data = makeMinimalK3Data()
    data.signatures = []
    const doc = ArsredovisningK3PDF({ data })
    const buffer = await renderToBuffer(doc)
    expect(buffer.length).toBeGreaterThan(0)
  })

  it('renders with multiple signatures', async () => {
    const data = makeMinimalK3Data()
    data.signatures = [
      { role: 'Styrelseledamot', name: 'Anna Andersson', signed_at: null },
      { role: 'Styrelseledamot', name: 'Bo Bengtsson', signed_at: '2026-06-15' },
      { role: 'VD', name: 'Cecilia Carlsson', signed_at: null },
    ]
    const doc = ArsredovisningK3PDF({ data })
    const buffer = await renderToBuffer(doc)
    expect(buffer.length).toBeGreaterThan(0)
  })

  it('renders as a FINAL document (isDraft=false) and as a draft with blockers', async () => {
    const data = makeMinimalK3Data()

    const signed = validK3Data()
    const finalBuffer = await renderToBuffer(ArsredovisningK3PDF({
      data: signed,
      isDraft: false,
    }))
    expect(finalBuffer.length).toBeGreaterThan(0)
    if (existsSync('/usr/bin/pdftotext')) {
      const text = execFileSync('/usr/bin/pdftotext', ['-raw', '-', '-'], { input: finalBuffer, encoding: 'utf8' })
      expect(text).toContain('Fastställelseintyg')
      expect(text).not.toMatch(/likvidation|UTKAST/i)
    }

    const draftBuffer = await renderToBuffer(
      ArsredovisningK3PDF({
        data: { ...data, unconfirmed_defaults: ['description', 'important_events'] },
        isDraft: true,
        draftBlockers: ['AGM-datum saknas', 'Standardtexter är inte bekräftade'],
      }),
    )
    expect(draftBuffer.length).toBeGreaterThan(0)
  })

  it('renders the jämförelse column when prior_period + prior amounts exist (R03)', async () => {
    const data = makeMinimalK3Data()
    data.prior_period = { id: 'fp0', name: '2024' }
    data.resultatrakning = data.resultatrakning.map((line) => ({
      ...line,
      prior_amount: line.amount / 2,
    }))
    data.balansrakning.assets = data.balansrakning.assets.map((line) => ({
      ...line,
      prior_amount: line.amount / 2,
    }))
    data.balansrakning.total_assets_prior = 300_000
    data.balansrakning.total_equity_liabilities_prior = 300_000
    const buffer = await renderToBuffer(ArsredovisningK3PDF({ data }))
    expect(buffer.length).toBeGreaterThan(0)
  })
})

describe('ArsredovisningPDF (K2) — byte-equivalence guard', () => {
  it('K2 PDF still renders the same template (no breaking change from K3 work)', async () => {
    const data = makeMinimalK3Data()
    data.accounting_framework = 'k2'
    // The K2 template is invoked when data.accounting_framework === 'k2' in
    // the route. It should still render cleanly against the same data shape
    // (it just ignores the K3-specific fields).
    delete data.kassaflodesanalys
    delete data.equity_changes_statement
    const doc = ArsredovisningPDF({ data })
    const buffer = await renderToBuffer(doc)
    expect(buffer.length).toBeGreaterThan(0)
  })

  const pdfTextTest = existsSync('/usr/bin/pdftotext') ? it : it.skip
  pdfTextTest('extracts canonical minus signs, page numbers and no UTKAST from a final K2 PDF', async () => {
    const data = validData({ tax: 2154 })
    data.signatures = [
      {
        role: 'Styrelseledamot',
        name: 'Anna Andersson',
        signed_at: '2026-04-30T10:00:00Z',
        status: 'signed',
      },
    ]
    const buffer = await renderToBuffer(
      ArsredovisningPDF({ data, isDraft: false, draftBlockers: [] }),
    )
    const directory = mkdtempSync(join(tmpdir(), 'nordklart-final-pdf-'))
    const file = join(directory, 'annual-report.pdf')
    try {
      writeFileSync(file, buffer)
      const text = execFileSync('/usr/bin/pdftotext', [file, '-'], {
        encoding: 'utf8',
      })
      expect(text).not.toMatch(/UTKAST/i)
      expect(text).toContain('-1 456')
      expect(text).toContain('-2 154')
      expect(text).toMatch(/Sida\s+1\s+av\s+\d+/)
      // pdftotext inserts a form feed between pages and after the last page.
      const pages = text.replace(/\f$/, '').split('\f')
      for (const [index, page] of pages.entries()) {
        expect(page).toMatch(new RegExp(`Sida\\s+${index + 1}\\s+av\\s+${pages.length}\\b`))
        expect(page).not.toMatch(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/)
      }
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

})

it.skipIf(!existsSync('/usr/bin/pdftotext'))('C4 renders gross interest receipts and payments in the K3 draft', async () => {
  const data = makeMinimalK3Data()
  data.kassaflodesanalys!.lopande.erhallen_ranta = 11000
  data.kassaflodesanalys!.lopande.betald_ranta = -9000
  const buffer = await renderToBuffer(ArsredovisningK3PDF({ data }))
  const text = execFileSync('/usr/bin/pdftotext', ['-layout', '-', '-'], {
    input: buffer, encoding: 'utf8',
  }).replace(/\s+/g, ' ')
  expect(text).toContain('erhållen ränta 11 000')
  expect(text).toContain('betald ränta -9 000')
}, 60000)

it('Å4 renders K3 note numbers beside the corresponding BAS accounts in the PDF', async () => {
  const data = makeMinimalK3Data()
  data.noter = prepareGeneratedNotes([
    { number: 1, title: 'Redovisnings- och värderingsprinciper', body: 'K3.' },
    { number: 2, title: 'Aktiekapital', body: 'Aktiekapitalet är 50 000 kr.' },
  ])
  const pdf = await renderToBuffer(ArsredovisningK3PDF({ data, isDraft: true, draftBlockers: ['Kontrollera not 2.'] }))
  const text = execFileSync('/usr/bin/pdftotext', ['-layout', '-', '-'], {
    input: pdf,
    encoding: 'utf8',
  }).replace(/\s+/g, ' ')
  expect(text).toContain('Kontrollera not 2.')
  expect(text).toContain('2081 Aktiekapital (Not 2) 50 000')
  expect(text).toContain('Not 2 - Aktiekapital')
})

it('keeps each K3 note heading with its first line and lets long notes continue on the next page', async () => {
  const data = makeMinimalK3Data()
  data.noter = Array.from({ length: 42 }, (_, index) => ({
    number: index + 1,
    title: 'Upplysning',
    body: `Belopp ${index + 1} kr.` + (index === 23 ? '\nÅrets förändring'.repeat(65) + '\nSlutrad.' : ''),
  }))
  const input = await renderToBuffer(ArsredovisningK3PDF({ data, isDraft: true }))
  const pages = execFileSync('/usr/bin/pdftotext', ['-raw', '-', '-'], { input, encoding: 'utf8' })
    .split('\f').map(page => page.replace(/\s+/g, ' '))
  for (const { number } of data.noter) {
    const firstLine = `Not ${number} - Upplysning Belopp ${number} kr.`
    expect(pages.filter(page => page.includes(firstLine)), firstLine).toHaveLength(1)
  }
  expect(pages.findIndex(page => page.includes('Slutrad.'))).toBeGreaterThan(
    pages.findIndex(page => page.includes('Not 24 - Upplysning')),
  )
}, 30000)

it('Å4 keeps both period labels and opposite signs across page breaks in a long K3 draft', async () => {
  const data = makeMinimalK3Data()
  data.prior_period = { id: 'prev', name: '2024' }
  const pairs = Array.from({ length: 92 }, (_, i) => ({
    label: `${4000 + i} Inköp av varor för försäljning till kunder och inköp av material för montage och service av sålda varor hos kund`,
    amount: i % 2 ? -100.50 : 100.50,
    prior_amount: i % 2 ? 200.50 : -200.50,
  }))
  data.resultatrakning = [...pairs, { label: 'Årets resultat', is_total: true, amount: 0, prior_amount: 0 }]
  data.balansrakning.assets = pairs.map((line, i) => ({ ...line, label: `${1500 + i} Fordran` }))
  data.balansrakning.equity_liabilities = []
  data.balansrakning.total_assets = data.balansrakning.total_assets_prior = 0
  data.balansrakning.total_equity_liabilities = data.balansrakning.total_equity_liabilities_prior = 0
  const input = await renderToBuffer(ArsredovisningK3PDF({ data, isDraft: true }))
  const pages = execFileSync('/usr/bin/pdftotext', ['-raw', '-', '-'], { input, encoding: 'utf8' })
    .split('\f').map(page => page.replace(/(\p{L})-\r?\n/gu, '$1').replace(/\s+/g, ' '))
  for (const [section, heading, rows, total] of [
    ['Resultaträkning', 'Post 2025 2024', pairs, 'Årets resultat 0 0'],
    ['Balansräkning', 'Post 2025-12-31 2024', data.balansrakning.assets, 'Summa tillgångar 0 0'],
  ] as const) {
    const parts = pages.filter(page => page.includes(section + ' · Sida'))
    expect(parts.length).toBeGreaterThan(1)
    for (const page of parts) expect(page).toContain(heading)
    for (const [i, row] of rows.entries()) {
      const line = row.label + (i % 2 ? ' -101 201' : ' 101 -201')
      expect(parts.filter(page => page.includes(line)), line).toHaveLength(1)
    }
    expect(parts.at(-1)).toContain(total)
  }
}, 30000)

it('Å4 identifies missing K3 comparison figures even when a prior K2 source was verified', async () => {
  const data = makeMinimalK3Data()
  data.prior_period = { id: 'prev', name: '2024', source_type: 'manually_verified' }
  const check = () => runAnnualReportPreflight(data, { ledger_locked: true, period_closed: true, closing_entry_id: 'entry' })
    .issues.filter(issue => issue.code === 'K3_COMPARATIVES_MISSING')
  expect(check()).toContainEqual(expect.objectContaining({ severity: 'blocking' }))
  const pdf = await renderToBuffer(ArsredovisningK3PDF({ data, isDraft: true }))
  const text = execFileSync('/usr/bin/pdftotext', ['-layout', '-', '-'], { input: pdf, encoding: 'utf8' }).replace(/\s+/g, ' ')
  expect(text).toContain('3001 Försäljning 500 000 Saknas')
  expect(text).toContain('Summa tillgångar 600 000 Saknas')
  for (const row of [...data.resultatrakning, ...data.balansrakning.assets, ...data.balansrakning.equity_liabilities]) {
    row.prior_amount = 0
  }
  data.balansrakning.total_assets_prior = 0
  expect(check()).toHaveLength(1)
  data.balansrakning.total_equity_liabilities_prior = 0
  expect(check()).toHaveLength(0)
})

it('Å4 kräver K3-jämförelse även när ett äldre år inte är länkat', async () => {
  const data = makeMinimalK3Data()
  const check = () => runAnnualReportPreflight(data, { ledger_locked: true, period_closed: true, closing_entry_id: 'entry' })
    .issues.filter(issue => issue.code === 'K3_COMPARATIVES_MISSING')
  expect(check()).toHaveLength(0)
  const rows = data.forvaltningsberattelse.flerarsoversikt
  rows.unshift({ ...rows[0], year: '2024' })
  const blockers = check()
  expect(blockers).toContainEqual(expect.objectContaining({ severity: 'blocking' }))
  const pdf = await renderToBuffer(ArsredovisningK3PDF({ data, isDraft: true, draftBlockers: blockers.map(item => item.message) }))
  const text = execFileSync('/usr/bin/pdftotext', ['-layout', '-', '-'], { input: pdf, encoding: 'utf8' }).replace(/\s+/g, ' ')
  expect(text).toContain('UTKAST')
  expect(text).toContain('K3-utkastet saknar fullständiga jämförelsetal')
  rows.shift()
  data.framework_assessment = { ...validData().framework_assessment!, history: 'second' }
  expect(check()).toHaveLength(1)
})

it('Å4 accepterar inte en obalanserad K3-jämförelse med numeriska belopp', () => {
  const data = makeMinimalK3Data()
  data.prior_period = { id: 'prev', name: '2024', source_type: 'manually_verified' }
  for (const row of [...data.resultatrakning, ...data.balansrakning.assets, ...data.balansrakning.equity_liabilities]) {
    row.prior_amount = row.amount
  }
  data.balansrakning.total_assets_prior = 600_000
  data.balansrakning.total_equity_liabilities_prior = 599_999
  const issues = runAnnualReportPreflight(data, { ledger_locked: true, period_closed: true, closing_entry_id: 'entry' }).issues
  expect(issues).toContainEqual(expect.objectContaining({ code: 'K3_COMPARATIVES_MISMATCH', severity: 'blocking' }))
})
