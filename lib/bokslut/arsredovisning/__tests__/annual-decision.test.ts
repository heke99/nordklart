import type { ArsredovisningData } from '../types'
import { it, expect, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import { renderToBuffer } from '@react-pdf/renderer'
import { ArsredovisningPDF } from '../arsredovisning-pdf'
import { runAnnualReportPreflight } from '../preflight'
import { compareCoreAmounts, coreAmountsFromAnnualReport, coreAmountsFromIxbrl } from '../core-amounts'
import { buildIxbrlInput } from '../../ixbrl/build-input'
import { generateK2IxbrlDocument } from '../../ixbrl/document/k2-document'
import { runPreflightChecks } from '../../ixbrl/validate/rules'
import {
  buildK2FormalReportModel,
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
  company: { name: 'Exempel AB', org_number: '556677-8899', city: 'Lund' },
  fiscal_period: period,
  accounting_framework: 'k2',
  framework_version: 'previous',
  framework_assessment: {
    periodStart: period.period_start, periodEnd: period.period_end, entity: 'private_ab', history: 'first',
    regulatedMarket: false, specialRegulated: false, groupRole: 'standalone',
    registeredAuditorAtYearEnd: false, articlesRequireAudit: false,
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
      year_end_profit_dispositions: { proposed_dividend: 50 },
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
    expect(generateK2IxbrlDocument(ix).xhtml).not.toContain(
      'Jag intygar att resultaträkningen och balansräkningen har fastställts',
    )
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
