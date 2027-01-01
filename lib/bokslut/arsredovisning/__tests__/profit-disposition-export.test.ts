import { execFileSync } from 'node:child_process'
import { renderToBuffer } from '@react-pdf/renderer'
import { expect, it, vi } from 'vitest'
import { validData } from './annual-fixture'
import { formatProfitDispositionText } from '../build-data'
import { ArsredovisningPDF } from '../arsredovisning-pdf'
import { runAnnualReportPreflight } from '../preflight'
import { buildIxbrlInput } from '../../ixbrl/build-input'
import { generateK2IxbrlDocument } from '../../ixbrl/document/k2-document'
import { runPreflightChecks } from '../../ixbrl/validate/rules'
import { buildK2FormalReportModel, formalBalanceSheetLines, formalIncomeStatementLines } from '../../formal-report/k2-model'

vi.mock('server-only', () => ({}))
vi.mock('../signature-service', () => ({
  listSignatureRequests: async () => [{ signer_name: 'Anna Andersson', role: 'Styrelseledamot', status: 'signed', signed_at: '2026-04-30' }],
}))

const approved = {
  status: 'approved', current_year_result: 19844, free_equity: 25150,
  proposed_dividend: 5000, carried_forward: 20150,
}
const decision = 'Stämman avslog utdelningen och balanserade hela beloppet.'
const state = { period_closed: true, ledger_locked: true, closing_entry_id: 'closed' }

async function fixture(changes: Partial<typeof approved> = {}, text?: string, variant?: 'loss' | 'premium' | 'ore' | 'changed') {
  const data = validData()
  const proposal = { ...approved, ...changes }
  data.approved_disposition = variant === 'changed' ? approved : proposal
  if (variant && variant !== 'changed') {
    const row = (account_number: string, net: number) => ({
      account_number, account_name: account_number, closing_debit: Math.max(0, net), closing_credit: Math.max(0, -net),
    })
    const loss = variant === 'loss'
    const ore = variant === 'ore' ? 0.41 : 0
    const model = buildK2FormalReportModel({
      preClosing: loss ? [row('3001', -1000), row('6110', 2000)] : [row('3001', -21300 - ore), row('6110', 1456)],
      full: loss
        ? [row('1930', 24000), row('2081', -25000), row('2099', 1000)]
        : [row('1930', 25150 + ore), row('2091', -4306), row('2097', -1000), row('2099', -19844 - ore)],
    }, null)
    data.formal_report = model
    data.resultatrakning = formalIncomeStatementLines(model)
    data.balansrakning = formalBalanceSheetLines(model)
    if (loss) {
      data.forvaltningsberattelse.flerarsoversikt = [
        { year: '2025', net_revenue: 1000, result_after_financial: -1000, soliditet_pct: 100 },
      ]
      data.forvaltningsberattelse.egen_kapital_changes = [
        { label: 'Ingående balans', amount: 25000, row_kind: 'opening' },
        { label: 'Årets resultat', amount: -1000, row_kind: 'result' },
        { label: 'Utgående balans', amount: 24000, row_kind: 'closing' },
      ]
    }
  }
  data.forvaltningsberattelse.resultatdisposition = text ?? formatProfitDispositionText({
    currentYearResult: proposal.current_year_result,
    availableFunds: proposal.free_equity,
    dividend: proposal.proposed_dividend,
    carriedForward: proposal.carried_forward,
    ...(variant === 'premium' || variant === 'ore' ? { overkursfond: 1000 } : {}),
    amountPerShare: null,
    boardStatement: 'Likviditeten täcker planerade inköp.',
  })
  data.forvaltningsberattelse.agm_result_disposition_decision = variant === 'loss'
    ? 'Stämman beslutade att balansera förlusten.' : decision
  const db = {
    from(table: string) {
      // Return only the columns the digital export actually requests.
      let selected: string[] = []
      const q = {
        select: (columns: string) => {
          selected = columns.split(',').map(s => s.trim())
          return q
        },
        eq: () => q, in: () => q,
        single: () => ({ data: data.fiscal_period }),
        maybeSingle: () => ({ data: table === 'year_end_profit_dispositions'
          ? Object.fromEntries(Object.entries(proposal).filter(([field]) => selected.includes(field)))
          : { preview_id: 'preview' } }),
        order: () => ({ data: [data.fiscal_period] }), data: [],
      }
      return q
    },
  }
  const ix = await buildIxbrlInput(db as never, 'company', 'period', { annualReport: data, todayIso: '2026-05-25' })
  return { data, ix }
}

async function readPdf(data: ReturnType<typeof validData>) {
  const input = await renderToBuffer(ArsredovisningPDF({ data, isDraft: false }))
  return execFileSync('/usr/bin/pdftotext', ['-raw', '-', '-'], { input, encoding: 'utf8' }).replace(/\s+/g, ' ')
}

it('Å4 reads the approved proposal and a distinct AGM decision back from both final documents', async () => {
  const { data, ix } = await fixture()
  expect(runAnnualReportPreflight(data, state).blocking_issue_count).toBe(0)
  expect(runPreflightChecks(ix).errors).toEqual([])
  const pdf = await readPdf(data)
  const { xhtml } = generateK2IxbrlDocument(ix)
  for (const body of [pdf, xhtml.replace(/\s+/g, ' ')]) {
    expect(body).toContain('5 000 kr delas ut')
    expect(body).toContain('20 150 kr balanseras')
    expect(body).toContain('Likviditeten täcker planerade inköp.')
    expect(body).toContain(decision)
  }
  expect(xhtml).toMatch(/:ForslagDispositionUtdelning"[^>]*>5 000</)
  expect(xhtml).toMatch(/:ForslagDispositionBalanserasINyRakning"[^>]*>20 150</)
})

it('Å4 keeps a blank proposal out of final PDF and iXBRL even with an AGM decision', async () => {
  const { data, ix } = await fixture({}, '   ')
  expect.soft(runAnnualReportPreflight(data, state).blocking_issue_count).toBeGreaterThan(0)
  expect.soft(() => ArsredovisningPDF({ data, isDraft: false })).toThrow(/disposition|förslag/i)
  expect.soft(() => generateK2IxbrlDocument(ix)).toThrow(/disposition|förslag/i)
  expect(() => ArsredovisningPDF({ data, isDraft: true })).not.toThrow()
  expect(() => generateK2IxbrlDocument(ix, { isDraft: true })).not.toThrow()
})

it.each([
  ['outdated equity by one öre', { free_equity: 25150.01, carried_forward: 20150.01 }],
  ['negative dividend', { proposed_dividend: -1, carried_forward: 25151 }],
  ['outdated equity', { free_equity: 26150, carried_forward: 21150 }],
  ['outdated result', { current_year_result: 19839 }],
  ['inconsistent carry-forward', { carried_forward: 20149 }],
  ['dividend above positive equity', { free_equity: 25151, proposed_dividend: 25151, carried_forward: 0 }],
] as const)('Å4 blocks a simulated approved row with %s before publishing new digital amounts', async (_, changes) => {
  const { data, ix } = await fixture(changes)
  expect(runAnnualReportPreflight(data, state).blocking_issue_count).toBeGreaterThan(0)
  expect(() => ArsredovisningPDF({ data, isDraft: false })).toThrow(/disposition|förslag/i)
  expect(() => ArsredovisningPDF({ data, isDraft: true })).not.toThrow()
  expect.soft(runPreflightChecks(ix).ok).toBe(false)
  expect.soft(() => generateK2IxbrlDocument(ix)).toThrow()
  expect(() => generateK2IxbrlDocument(ix, { isDraft: true })).not.toThrow()
})

it('Å4 rejects a one-krona error in the whole-krona digital table', async () => {
  const { ix } = await fixture()
  ix.forvaltningsberattelse.resultatdisposition.balanserasINyRakning -= 1
  expect(runPreflightChecks(ix).ok).toBe(false)
  expect(() => generateK2IxbrlDocument(ix)).toThrow()
})

it('Å4 separates unrestricted share premium on 2097 from retained earnings in both documents', async () => {
  const { data, ix } = await fixture({}, undefined, 'premium')
  expect(ix.forvaltningsberattelse.resultatdisposition).toMatchObject({
    overkursfond: 1000, balanseratResultat: 4306, aretsResultat: 19844, summa: 25150,
  })
  const pdf = await readPdf(data)
  const { xhtml } = generateK2IxbrlDocument(ix)
  expect(xhtml).toMatch(/:Overkursfond"[^>]*>1 000</)
  expect(xhtml).toMatch(/:BalanseratResultat"[^>]*>4 306</)
  expect(pdf).not.toContain('balanserat resultat 5 306')
  expect(pdf).toMatch(/överkursfond 1 000, årets/i)
  expect(pdf).toMatch(/balanserat resultat 4 306, fri/i)
})

it('Å4 carries a loss forward without warning that zero dividend exceeds free equity', async () => {
  const { data, ix } = await fixture({
    current_year_result: -1000, free_equity: -1000, proposed_dividend: 0, carried_forward: -1000,
  }, undefined, 'loss')
  const pdf = await readPdf(data)
  expect(pdf).toContain('-1 000 kr balanseras')
  const { xhtml } = generateK2IxbrlDocument(ix)
  expect(xhtml).not.toContain(':ForslagDispositionUtdelning"')
  expect(xhtml).toMatch(/:ForslagDispositionBalanserasINyRakning"[^>]*sign="-"[^>]*>1 000</)
  expect(ix.warnings).not.toContainEqual(expect.stringMatching(/utdelning.*överstiger/i))
})

it('Å4 compares the approved proposal before rounding monetary facts to whole SEK', async () => {
  const { data, ix } = await fixture({
    current_year_result: 19844.41, free_equity: 25150.41, carried_forward: 20150.41,
  }, undefined, 'ore')
  expect(runAnnualReportPreflight(data, state).blocking_issue_count).toBe(0)
  expect(runPreflightChecks(ix).errors).toEqual([])
  expect(ix.forvaltningsberattelse.resultatdisposition.balanserasINyRakning).toBe(20150)
  expect(data.approved_disposition?.carried_forward).toBe(20150.41)
  for (const text of [await readPdf(data), generateK2IxbrlDocument(ix).xhtml.replace(/\s+/g, ' ')]) {
    expect(text).toContain('årets resultat 19 844, totalt 25 150.')
    expect(text).toContain('20 150 kr balanseras')
  }
})

it('Å4 blocks a different dividend approved between PDF and iXBRL reads', async () => {
  const { ix } = await fixture({ proposed_dividend: 4999.99, carried_forward: 20150.01 }, undefined, 'changed')
  expect(runPreflightChecks(ix).errors.some(error => error.message.includes('Utdelningsförslaget'))).toBe(true)
  expect(() => generateK2IxbrlDocument(ix)).toThrow()
})

it.each([
  ['previous dividend', 4000, 21150, 19844],
  ['withdrawn dividend', 0, 25150, 19844],
  ['previous annual result', 5000, 20150, 19845],
] as const)('Å4 stops a saved generated proposal with a %s in both final documents', async (_, dividend, carriedForward, currentYearResult) => {
  const saved = formatProfitDispositionText({
    currentYearResult, availableFunds: 25150, dividend, carriedForward,
    amountPerShare: null, boardStatement: null,
  })
  const { data, ix } = await fixture({}, saved)
  expect.soft(runAnnualReportPreflight(data, state).blocking_issue_count).toBeGreaterThan(0)
  expect.soft(() => ArsredovisningPDF({ data, isDraft: false })).toThrow(/disposition|förslag/i)
  expect.soft(() => generateK2IxbrlDocument(ix)).toThrow(/disposition|förslag/i)
  expect(() => ArsredovisningPDF({ data, isDraft: true })).not.toThrow()
  expect(() => generateK2IxbrlDocument(ix, { isDraft: true })).not.toThrow()
})

it('Å4 preserves an approved proposal with a per-share amount and a separate board statement', async () => {
  const saved = formatProfitDispositionText({
    currentYearResult: 19844, availableFunds: 25150, dividend: 5000, carriedForward: 20150,
    amountPerShare: 10, boardStatement: 'Likviditeten täcker planerade inköp.',
  })
  const { data, ix } = await fixture({}, saved)
  expect(runAnnualReportPreflight(data, state).blocking_issue_count).toBe(0)
  expect(runPreflightChecks(ix).errors).toEqual([])
})

it('Å4 refuses a generated proposal without its approved row while keeping the draft readable', async () => {
  const { data } = await fixture()
  data.approved_disposition = null
  expect(runAnnualReportPreflight(data, state).blocking_issue_count).toBeGreaterThan(0)
  expect(() => ArsredovisningPDF({ data, isDraft: false })).toThrow(/disposition|förslag/i)
  expect(() => ArsredovisningPDF({ data, isDraft: true })).not.toThrow()
})

it('Å4 rejects a positive dividend lost to presentation rounding', async () => {
  const { data, ix } = await fixture({ proposed_dividend: 0.49, carried_forward: 25149.51 })
  expect(runAnnualReportPreflight(data, state).blocking_issue_count).toBeGreaterThan(0)
  expect(() => ArsredovisningPDF({ data, isDraft: false })).toThrow(/utdelning|disposition/i)
  expect(() => generateK2IxbrlDocument(ix)).toThrow(/utdelning|disposition/i)
})

it('Å4 checks a previously saved per-share amount against the current proposal', async () => {
  const { data } = await fixture()
  const current = data.forvaltningsberattelse.resultatdisposition.replace(' kr delas ut', ' kr (10 kr per aktie) delas ut')
  expect(current).toContain('10 kr per aktie')
  data.generated_disposition_text = current
  data.forvaltningsberattelse.resultatdisposition = current.replace('10 kr per aktie', '15 kr per aktie')
  expect(runAnnualReportPreflight(data, state).blocking_issue_count).toBeGreaterThan(0)
  data.forvaltningsberattelse.resultatdisposition = current
  expect(runAnnualReportPreflight(data, state).blocking_issue_count).toBe(0)
})

it('Å4 makes the displayed dividend and carry sum to free equity in the PDF, iXBRL text and tagged facts', async () => {
  const { data, ix } = await fixture({
    current_year_result: 19844.41, free_equity: 25150.41,
    proposed_dividend: 5000.50, carried_forward: 20149.91,
  }, undefined, 'ore')
  expect(data.approved_disposition?.carried_forward).toBe(20149.91)
  expect(runAnnualReportPreflight(data, state).blocking_issue_count).toBe(0)
  expect(runPreflightChecks(ix).errors).toEqual([])
  const { xhtml } = generateK2IxbrlDocument(ix)
  for (const body of [await readPdf(data), xhtml.replace(/\s+/g, ' ')]) {
    expect(body).toContain('totalt 25 150.')
    expect(body).toContain('5 001 kr delas ut')
    expect(body).toContain('20 149 kr balanseras')
  }
  expect(xhtml).toMatch(/:ForslagDispositionUtdelning"[^>]*>5 001</)
  expect(xhtml).toMatch(/:ForslagDispositionBalanserasINyRakning"[^>]*>20 149</)
})
