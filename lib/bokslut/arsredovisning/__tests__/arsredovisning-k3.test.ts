/**
 * Integration tests for the K3 årsredovisning end-to-end:
 *   - buildArsredovisningData produces the K3 noter + kassaflöde + equity
 *     statement when accounting_framework is 'k3'
 *   - K2 byte-equivalence: when framework is 'k2' the existing structure is
 *     unchanged (no kassaflodesanalys, no equity_changes_statement, K2 noter)
 *   - The K3 PDF template renders without errors against the resulting data
 *
 * Mocks the three report generators (income statement, balance sheet, trial
 * balance, kassaflöde) so the test can plant deterministic inputs.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createClient } from '@supabase/supabase-js'

vi.mock('@/lib/reports/income-statement', () => ({
  generateIncomeStatement: vi.fn(),
}))
vi.mock('@/lib/reports/balance-sheet', () => ({
  generateBalanceSheet: vi.fn(),
}))
vi.mock('@/lib/reports/trial-balance', () => ({
  generateTrialBalance: vi.fn(),
}))
vi.mock('@/lib/reports/kassaflodesanalys', () => ({
  generateKassaflodesanalys: vi.fn(),
}))
vi.mock('@/lib/bokslut/assets/asset-service', () => ({
  listAssets: vi.fn().mockResolvedValue([]),
}))
vi.mock('@/lib/supabase/fetch-all', () => ({
  fetchAllRows: vi.fn().mockResolvedValue([]),
}))

import { execFileSync } from 'node:child_process'
import { renderToBuffer } from '@react-pdf/renderer'
import { ArsredovisningPDF } from '../arsredovisning-pdf'
import { ArsredovisningK3PDF } from '../arsredovisning-k3-pdf'
import { validK3Data } from './k3-fixture'
import { annualIntegrityProblems } from '../k2-integrity'
import { buildArsredovisningData } from '../build-data'
import { generateIncomeStatement } from '@/lib/reports/income-statement'
import { generateBalanceSheet } from '@/lib/reports/balance-sheet'
import { generateTrialBalance } from '@/lib/reports/trial-balance'
import { generateKassaflodesanalys } from '@/lib/reports/kassaflodesanalys'
import { listAssets } from '@/lib/bokslut/assets/asset-service'
import { fetchAllRows } from '@/lib/supabase/fetch-all'

interface ChainableMock {
  from: ReturnType<typeof vi.fn>
}

function makeSupabase(opts: {
  accountingFramework: 'k2' | 'k3' | null
  liquidation?: boolean | null
  parentFields?: Record<string, unknown>
  savedFramework?: 'k2' | 'k3'
  entityType?: string
  agmDate?: string | null
  unavailable?: string
  annotations?: import('../note-references').AnnualAnnotation[]
}): ChainableMock {
  const from = vi.fn((table: string) => {
    if (table === 'fiscal_periods') {
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              single: () =>
                Promise.resolve({
                  data: {
                    id: 'fp1',
                    name: '2025',
                    period_start: '2025-01-01',
                    period_end: '2025-12-31',
                    previous_period_id: null,
                    closing_entry_id: null,
                  },
                  error: null,
                }),
            }),
          }),
        }),
      }
    }
    if (table === 'company_settings') {
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: () =>
              Promise.resolve({
                data: {
                  company_name: 'Testbolaget AB',
                  org_number: '556677-8899',
                  entity_type: opts.entityType ?? 'aktiebolag',
                },
                error: null,
              }),
          }),
        }),
      }
    }
    if (table === 'companies') {
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: () =>
              Promise.resolve({
                data: {
                  entity_type: opts.entityType ?? 'aktiebolag',
                  accounting_framework: opts.accountingFramework,
                },
                error: null,
              }),
          }),
        }),
      }
    }
    if (table === 'arsredovisning_narratives') {
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: () =>
                Promise.resolve({
                  data: opts.parentFields || opts.agmDate || opts.savedFramework || opts.liquidation !== undefined
                    ? {
                        ...opts.parentFields,
                        in_liquidation: opts.liquidation,
                        report_framework: opts.savedFramework,
                        framework_version: opts.savedFramework ? 'previous' : null,
                        agm_date: opts.agmDate,
                        description: null,
                        important_events: null,
                        resultatdisposition: null,
                      }
                    : null,
                  error: null,
                }),
            }),
          }),
        }),
      }
    }
    if (opts.unavailable === 'signed_consents' && table === 'arsredovisning_signature_requests') {
      return {
        select() { return this }, eq() { return this },
        order: async () => ({ data: [{ bankid_signature_data: { consent_id: 'signed' } }], error: null }),
      }
    }
    if (table === 'signed_consents') {
      return {
        select() { return this }, eq() { return this },
        in: async () => ({data:null, error:new Error('offline')}),
      }
    }
    if (table === 'arsredovisning_signature_requests' || table === 'year_end_annotations') {
      return {
        select() { return this }, eq() { return this }, is() { return this },
        order: async () => ({ data: table === 'year_end_annotations' ? opts.annotations ?? [] : [], error: table === opts.unavailable ? new Error('offline') : null }),
      }
    }
    if (table === 'year_end_equity_events') {
      return {
        select() { return this }, eq() { return this },
        order: async () => ({ data: [], count: 0, error: null }),
      }
    }
    if (table === 'employees') {
      return {
        select: () => ({
          eq: () => ({
            eq: () => Promise.resolve({ count: 0, error: null }),
          }),
        }),
      }
    }
    if (table === 'annual_report_presentation_reclassifications') {
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              is: () => ({
                order: () => Promise.resolve({ data: [], error: null }),
              }),
            }),
          }),
        }),
      }
    }
    return {
      select: () => ({
        eq: () => ({
          eq: () => ({
            single: () => Promise.resolve({ data: null, error: null }),
            maybeSingle: () => Promise.resolve({ data: null, error: null }),
          }),
        }),
      }),
    }
  })
  return { from }
}

const mockedIncomeStatement = vi.mocked(generateIncomeStatement)
const mockedBalanceSheet = vi.mocked(generateBalanceSheet)
const mockedTrialBalance = vi.mocked(generateTrialBalance)
const mockedKassaflode = vi.mocked(generateKassaflodesanalys)
const mockedListAssets = vi.mocked(listAssets)

function plantStandardReports(shareCapital = 50_000, annualResult = 300_000, account2080 = 0) {
  mockedIncomeStatement.mockResolvedValue({
    revenue_sections: [
      {
        title: 'Rörelsens intäkter',
        rows: [{ account_number: '3001', account_name: 'Försäljning 25%', amount: annualResult + 200_000 }],
        subtotal: annualResult + 200_000,
      },
    ],
    total_revenue: annualResult + 200_000,
    expense_sections: [
      {
        title: 'Rörelsens kostnader',
        rows: [{ account_number: '4010', account_name: 'Inköp material', amount: 200_000 }],
        subtotal: 200_000,
      },
    ],
    total_expenses: 200_000,
    financial_sections: [],
    total_financial: 0,
    net_result: annualResult,
    period: { start: '2025-01-01', end: '2025-12-31' },
  })
  mockedBalanceSheet.mockResolvedValue({
    asset_sections: [
      {
        title: 'Omsättningstillgångar',
        rows: [{ account_number: '1930', account_name: 'Bank', amount: 600_000 }],
        subtotal: 600_000,
      },
    ],
    total_assets: 600_000,
    equity_liability_sections: [
      {
        title: 'Eget kapital',
        rows: [
          ...(account2080 ? [{ account_number: '2080', account_name: 'Bundet eget kapital', amount: account2080 }] : []),
          { account_number: '2081', account_name: 'Aktiekapital', amount: shareCapital },
          { account_number: '2099', account_name: 'Årets resultat', amount: annualResult },
          { account_number: '2098', account_name: 'Balanserade vinstmedel', amount: 600_000 - annualResult - shareCapital - account2080 },
        ],
        subtotal: 600_000,
      },
    ],
    total_equity_liabilities: 600_000,
    period: { start: '2025-01-01', end: '2025-12-31' },
  })
  mockedTrialBalance.mockResolvedValue({
    rows: [
      {
        account_number: '2240',
        account_name: 'Uppskjuten skatteskuld',
        account_class: 2,
        opening_debit: 0,
        opening_credit: 50_000,
        period_debit: 0,
        period_credit: 20_600,
        closing_debit: 0,
        closing_credit: 70_600,
      },
      {
        account_number: '8940',
        account_name: 'Uppskjuten skatt',
        account_class: 8,
        opening_debit: 0,
        opening_credit: 0,
        period_debit: 20_600,
        period_credit: 0,
        closing_debit: 20_600,
        closing_credit: 0,
      },
    ],
    totalDebit: 20_600,
    totalCredit: 20_600,
    isBalanced: true,
  })
  mockedKassaflode.mockResolvedValue({
    fiscal_period_id: 'fp1',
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
      skatt_aterbetald: 0,
      justering_realisationsresultat: 0,
      erhallen_ranta: 0,
      betald_ranta: 0,
      erhallen_utdelning: 0,
      total: 300_000,
    },
    investerings: {
      forvarv_anlaggningar: 0,
      avyttring_anlaggningar: 0,
      total: 0,
    },
    finansierings: {
      delta_lan: 0,
      upptagna_lan: 0,
      amorteringar: 0,
      utdelningar: 0,
      nyemission: 0,
      ovriga_finansiering: 0,
      total: 0,
    },
    total_cash_flow: 300_000,
    reconciliation: {
      opening_cash_1xxx: 300_000,
      closing_cash_1xxx: 600_000,
      delta_actual: 300_000,
      delta_calculated: 300_000,
      mismatch_amount: 0,
      is_reconciled: true,
    },
  })
  mockedListAssets.mockResolvedValue([])
}

beforeEach(() => {
  vi.clearAllMocks()
  plantStandardReports()
})

describe('buildArsredovisningData — K3', () => {
  it('uses posted K3 asset movements without inventing a component allocation or rounding lives', async () => {
    const supabase = makeSupabase({ accountingFramework: 'k3' })
    mockedListAssets.mockResolvedValueOnce([{
      id: 'a', name: 'System', category: 'equipment', acquisition_date: '2024-01-01',
      acquisition_cost: 60_000, useful_life_months: 18, disposed_at: null, salvage_value: 0,
      k3_components: [
        { name: 'Del A', cost: 40_000, useful_life_months: 18 },
        { name: 'Del B', cost: 20_000, useful_life_months: 36 },
      ],
    }] as never)
    vi.mocked(fetchAllRows).mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([
      { asset_id: 'a', planned_depreciation: 15000, entry: { id: 'ib', status: 'posted', entry_date: '2024-12-31' } },
      { asset_id: 'a', planned_depreciation: 12500, entry: { id: 'current', status: 'posted', entry_date: '2025-12-31' } },
    ])
    const data = await buildArsredovisningData(supabase as never, 'co1', 'fp1')
    const row = data.noter.find(n => n.title === 'Anläggningstillgångar')!.asset_rollforward![0]
    expect.soft(row).toMatchObject({ ibAck: 15000, aretsAvskrivning: 12500, ubRedovisat: 32500 })
    const body = data.noter.find(n => n.title === 'Materiella anläggningstillgångar')!.body.replace(/\s/g, ' ')
    expect.soft(body).toContain('18 månader')
    expect.soft(body).toContain('bokfört värde 32 500 kr')
    expect.soft(body).toContain('Fördelningen av avskrivningar på komponenter behöver verifieras')
    expect.soft(body).not.toContain('ackumulerad avskrivning 40 000')
  })

  it.each(['k2', 'k3'] as const)('uses the year-end 2081 balance in %s without inventing registered particulars', async (accountingFramework) => {
    const supabase = makeSupabase({ accountingFramework })
    // @ts-expect-error — chainable mock isn't fully typed as SupabaseClient
    const data = await buildArsredovisningData(supabase, 'co1', 'fp1')
    const note = data.noter.find(n => n.title === 'Aktiekapital')
    expect(note?.body.replace(/\s/g, ' ')).toBe('Bokfört aktiekapital på balansdagen uppgår till 50 000 kr.')
    expect(data.warnings.some(w => w.includes('antal aktier och kvotvärde'))).toBe(true)
  })

  it.each(['k2','k3'] as const)('Å3 preserves the saved period choice %s when company settings change', async savedFramework => {
    const supabase = makeSupabase({accountingFramework:savedFramework === 'k2' ? 'k3' : 'k2', savedFramework})
    // @ts-expect-error — chainable mock isn't fully typed as SupabaseClient
    const data = await buildArsredovisningData(supabase, 'co1', 'fp1')
    expect(data).toMatchObject({accounting_framework:savedFramework, framework_version:'previous'})
    expect(Boolean(data.kassaflodesanalys)).toBe(savedFramework === 'k3')
  })

  it('Å3 stops without a framework instead of assuming K2', async () => {
    const supabase = makeSupabase({accountingFramework:null})
    // @ts-expect-error — chainable mock isn't fully typed as SupabaseClient
    await expect(buildArsredovisningData(supabase,'co1','fp1')).rejects.toMatchObject({code:'ANNUAL_FRAMEWORK_REQUIRED'})
  })

  it('records accounting_framework=k3 in the output', async () => {
    const supabase = makeSupabase({ accountingFramework: 'k3' })
    // @ts-expect-error — chainable mock isn't fully typed as SupabaseClient — chainable mock isn't fully typed
    const data = await buildArsredovisningData(supabase, 'co1', 'fp1')
    expect(data.accounting_framework).toBe('k3')
  })

  it('includes a kassaflödesanalys when framework is K3', async () => {
    const supabase = makeSupabase({ accountingFramework: 'k3' })
    // @ts-expect-error — chainable mock isn't fully typed as SupabaseClient
    const data = await buildArsredovisningData(supabase, 'co1', 'fp1')
    expect(data.kassaflodesanalys).toBeDefined()
    expect(data.kassaflodesanalys?.total_cash_flow).toBe(300_000)
    expect(data.kassaflodesanalys?.reconciliation.is_reconciled).toBe(true)
    expect(data.warnings.join(' ')).toMatch(/K3-utkast.*Spara K3-granskningen/)
  })

  it('Å3 explains the K3 draft requirement without treating it as a statutory duty for every small AB', async () => {
    const supabase = makeSupabase({ accountingFramework: 'k3' })
    mockedKassaflode.mockRejectedValueOnce(new Error('Saldon saknas'))
    // @ts-expect-error — chainable mock isn't fully typed as SupabaseClient
    const result = await buildArsredovisningData(supabase, 'co1', 'fp1')
    expect(result.kassaflodesanalys).toBeUndefined()
    expect(result.k3_issues?.join(' ')).toMatch(/2 kap[.] 1 §.*större företag och bostadsrättsföreningar.*mindre aktiebolag/)
  })

  it('includes a separate equity_changes_statement when framework is K3', async () => {
    const supabase = makeSupabase({ accountingFramework: 'k3' })
    // @ts-expect-error — chainable mock isn't fully typed as SupabaseClient
    const data = await buildArsredovisningData(supabase, 'co1', 'fp1')
    expect(data.equity_changes_statement).toBeDefined()
    expect(data.equity_changes_statement!.rows.length).toBeGreaterThan(0)
  })

  it('emits the K3-style redovisningsprinciper note with framework citation', async () => {
    const supabase = makeSupabase({ accountingFramework: 'k3' })
    // @ts-expect-error — chainable mock isn't fully typed as SupabaseClient
    const data = await buildArsredovisningData(supabase, 'co1', 'fp1')
    const principles = data.noter.find((n) => n.title.startsWith('Redovisnings'))
    expect(principles).toBeDefined()
    expect(principles!.body).toContain('BFNAR 2012:1')
  })

  it('emits an "Uppskjutna skatter" note with 2240 movement when balances exist', async () => {
    const supabase = makeSupabase({ accountingFramework: 'k3' })
    // @ts-expect-error — chainable mock isn't fully typed as SupabaseClient
    const data = await buildArsredovisningData(supabase, 'co1', 'fp1')
    const uppskjuten = data.noter.find((n) => n.title === 'Uppskjutna skatter')
    expect(uppskjuten).toBeDefined()
    // Opening 50 000, change +20 600, closing 70 600
    expect(uppskjuten!.body).toMatch(/Ingående saldo.*50/)
    expect(uppskjuten!.body).toMatch(/Utgående saldo.*70/)
  })

  it('emits an Eventualförpliktelser note', async () => {
    const supabase = makeSupabase({ accountingFramework: 'k3' })
    // @ts-expect-error — chainable mock isn't fully typed as SupabaseClient
    const data = await buildArsredovisningData(supabase, 'co1', 'fp1')
    expect(data.noter.find((n) => n.title === 'Eventualförpliktelser')).toBeDefined()
  })

  it('emits Väsentliga händelser efter balansdagen for K3', async () => {
    const supabase = makeSupabase({ accountingFramework: 'k3' })
    // @ts-expect-error — chainable mock isn't fully typed as SupabaseClient
    const data = await buildArsredovisningData(supabase, 'co1', 'fp1')
    expect(
      data.noter.find((n) => n.title === 'Väsentliga händelser efter balansdagen'),
    ).toBeDefined()
  })

  it('DROPS the old "K3 noter need manual augmentation" warning text', async () => {
    const supabase = makeSupabase({ accountingFramework: 'k3' })
    // @ts-expect-error — chainable mock isn't fully typed as SupabaseClient
    const data = await buildArsredovisningData(supabase, 'co1', 'fp1')
    // The warning should no longer say the K3 noter need manual augmentation
    expect(
      data.warnings.find((w) =>
        /finns ännu inte i mallen och behöver kompletteras manuellt/.test(w),
      ),
    ).toBeUndefined()
  })
})

describe('buildArsredovisningData — K2 byte-equivalence', () => {
  it('records accounting_framework=k2', async () => {
    const supabase = makeSupabase({ accountingFramework: 'k2' })
    // @ts-expect-error — chainable mock isn't fully typed as SupabaseClient
    const data = await buildArsredovisningData(supabase, 'co1', 'fp1')
    expect(data.accounting_framework).toBe('k2')
  })

  it('OMITS kassaflödesanalys when framework is K2', async () => {
    const supabase = makeSupabase({ accountingFramework: 'k2' })
    // @ts-expect-error — chainable mock isn't fully typed as SupabaseClient
    const data = await buildArsredovisningData(supabase, 'co1', 'fp1')
    expect(data.kassaflodesanalys).toBeUndefined()
  })

  it('OMITS equity_changes_statement when framework is K2', async () => {
    const supabase = makeSupabase({ accountingFramework: 'k2' })
    // @ts-expect-error — chainable mock isn't fully typed as SupabaseClient
    const data = await buildArsredovisningData(supabase, 'co1', 'fp1')
    expect(data.equity_changes_statement).toBeUndefined()
  })

  it('emits the K2-style redovisningsprinciper note (BFNAR 2016:10)', async () => {
    const supabase = makeSupabase({ accountingFramework: 'k2' })
    // @ts-expect-error — chainable mock isn't fully typed as SupabaseClient
    const data = await buildArsredovisningData(supabase, 'co1', 'fp1')
    const principles = data.noter.find((n) => n.title.startsWith('Redovisnings'))
    expect(principles).toBeDefined()
    expect(principles!.body).toContain('BFNAR 2016:10')
  })

  it('does NOT call generateKassaflodesanalys for K2', async () => {
    const supabase = makeSupabase({ accountingFramework: 'k2' })
    // @ts-expect-error — chainable mock isn't fully typed as SupabaseClient
    await buildArsredovisningData(supabase, 'co1', 'fp1')
    expect(mockedKassaflode).not.toHaveBeenCalled()
  })
})

it('X2 freezes K2 depreciation policies and roll-forward at fiscal year-end', async () => {
  const common = { acquisition_cost: 60_000, salvage_value: 0, useful_life_months: 60 }
  const computer = { ...common, category: 'computer', acquisition_date: '2025-01-01', disposed_at: null }
  const report = async () => {
    const db = makeSupabase({ accountingFramework: 'k2', agmDate: '2026-05-01' })
    const data = await buildArsredovisningData(db as never, 'co1', 'fp1')
    return data.noter.filter(n => n.title === 'Avskrivningar' || n.title === 'Anläggningstillgångar')
  }
  mockedListAssets.mockResolvedValueOnce([computer] as never)
  const before = await report()
  mockedListAssets.mockResolvedValueOnce([
    { ...computer, disposed_at: '2026-02-01' },
    { ...common, category: 'vehicle', acquisition_date: '2026-03-01', disposed_at: null },
  ] as never)
  const after = await report()
  expect(after).toEqual(before)
  expect(after).toHaveLength(2)
  for (const note of after) {
    expect(note.body).toContain('Datorer')
    expect(note.body).not.toContain('Fordon')
  }
  mockedListAssets.mockResolvedValueOnce([{ ...computer, disposed_at: '2025-12-31' }] as never)
  expect((await report())[0].body).toContain('Datorer')
})

it.each(['arsredovisning_signature_requests', 'year_end_annotations'])(
  'Å4 never treats a failed read of %s as an empty list', async unavailable => {
    const db = makeSupabase({accountingFramework:'k3',unavailable})
    await expect(buildArsredovisningData(db as never,'co1','fp1')).rejects.toThrow('offline')
  },
)

it('Å4 distinguishes a failed consent lookup from absent signer verification', async () => {
  const db = makeSupabase({accountingFramework:'k3',unavailable:'signed_consents'})
  await expect(buildArsredovisningData(db as never,'co1','fp1')).rejects.toThrow('kontroll av undertecknare')
})

it.each([true, false, null, undefined])('Å4 preserves the liquidation answer for the chosen report (%s)', async liquidation => {
  const db = makeSupabase({ accountingFramework: 'k3', liquidation })
  const data = await buildArsredovisningData(db as never, 'co1', 'fp1')
  expect(data.company.in_liquidation).toBe(liquidation ?? null)
})

it.each(['k2', 'k3'] as const)('Å4 shows partial parent details in a %s draft and omits them on no', async accountingFramework => {
  for (const hasConsolidatingParent of [undefined, true, false]) {
    const db = makeSupabase({ accountingFramework, parentFields: {
      parent_company_org_number: '556012-5790', parent_company_city: 'Lund',
      framework_assessment: { periodStart: '2025-01-01', periodEnd: '2025-12-31', groupRole: 'subsidiary', hasConsolidatingParent },
    } })
    const data = await buildArsredovisningData(db as never, 'co1', 'fp1')
    const note = data.noter.find(item => item.title === 'Koncernförhållanden')
    expect(note?.body).toBe(hasConsolidatingParent === false ? undefined : 'Organisationsnummer: 556012-5790. Säte: Lund.')
  }
})

it('Å4 links manual K3 account notes in statement order and preserves unrelated annotations', async () => {
  const db = makeSupabase({ accountingFramework: 'k3', liquidation: false, annotations: [
    { target_type: 'account', target_id: '1930', annotation_text: 'Separat bankupplysning.' },
    { target_type: 'journal_entry', target_id: '1930', annotation_text: 'Verifikation med samma nummer.' },
    { target_type: 'account', target_id: '3001', annotation_text: 'Upplysning om försäljningen.' },
    { target_type: 'account', target_id: '1931', annotation_text: 'Okänt konto.' },
  ] })
  const annual = await buildArsredovisningData(db as unknown as Parameters<typeof buildArsredovisningData>[0], 'co1', 'fp1')
  expect(annualIntegrityProblems(annual).map(problem => problem.code)).toEqual(['ANNUAL_NOTE_REFERENCE'])
  const pdf = await renderToBuffer(ArsredovisningK3PDF({ data: annual, isDraft: true }))
  const text = execFileSync('/usr/bin/pdftotext', ['-layout', '-', '-'], { input: pdf, encoding: 'utf8' }).replace(/\s+/g, ' ')
  expect(text).toContain('3001 Försäljning 25% (Not 2)')
  expect(text).toContain('1930 Bank (Not 3)')
  expect(text).toContain('Not 3 - 1930 Separat bankupplysning.')
  expect(text).toContain('Verifikation med samma nummer.')
})

it('Å4 uses the K3 statement balances for net sales, profit after financial items and equity ratio', async () => {
  vi.mocked(fetchAllRows).mockResolvedValueOnce([
    { id: 'fp1', name: '2025', period_start: '2025-01-01', period_end: '2025-12-31' },
  ])
  const section = (account_number: string, title: string, amount: number) => ({
    title, rows: [{ account_number, account_name: title, amount }], subtotal: amount,
  })
  mockedIncomeStatement.mockResolvedValue({
    revenue_sections: [
      section('3001', 'Försäljning', 500000), section('3730', 'Rabatter', -10000),
      section('3800', 'Aktiverat arbete', 30000), section('3990', 'Övriga rörelseintäkter', 60000),
    ],
    total_revenue: 580000,
    expense_sections: [section('4010', 'Inköp', 200000)], total_expenses: 200000,
    financial_sections: [
      section('8310', 'Ränteintäkter', 4000), section('8811', 'Bokslutsdispositioner', -30000),
      section('8910', 'Skatter och årets resultat', -54000),
    ],
    total_financial: -80000, net_result: 300000, period: { start:'2025-01-01', end:'2025-12-31' },
  })
  const db = makeSupabase({ accountingFramework: 'k3' })
  const data = await buildArsredovisningData(db as unknown as Parameters<typeof buildArsredovisningData>[0], 'co1', 'fp1')
  expect(data.forvaltningsberattelse.flerarsoversikt).toMatchObject([
    { year: '2025', net_revenue: 490000, result_after_financial: 384000, soliditet_pct: 100 },
  ])
  expect(mockedIncomeStatement).toHaveBeenCalledTimes(1)
  const pdf = await renderToBuffer(ArsredovisningK3PDF({ data, isDraft: true }))
  const text = execFileSync('/usr/bin/pdftotext', ['-layout', '-', '-'], { input: pdf, encoding: 'utf8' }).replace(/\s+/g, ' ')
  // pdftotext can interleave the diagonal UTKAST watermark with the year.
  expect(text).toContain('490 000 384 000 100,0')
  expect(text).toContain('Resultat efter finansiella poster 384 000')
  expect(text).toContain('Resultat före skatt 354 000')
  expect(text).toContain('Årets resultat 300 000')
})

it('Å4 uses the actual K2 schedule amounts, methods and exact months in the asset notes', async () => {
  const common = { salvage_value: 0, acquisition_date: '2025-01-01', disposed_at: null }
  mockedListAssets.mockResolvedValueOnce([
    { ...common, id: 'a', category: 'computer', depreciation_method: 'linear', acquisition_cost: 60_000, useful_life_months: 60 },
    { ...common, id: 'b', category: 'vehicle', depreciation_method: 'declining_balance_30',
      acquisition_date: '2024-01-01', acquisition_cost: 100_000, useful_life_months: 60 },
    { ...common, id: 'c', category: 'equipment', depreciation_method: 'linear', acquisition_cost: 36_000, useful_life_months: 18 },
  ] as never)
  const { fetchAllRows: load } = await vi.importActual<typeof import('@/lib/supabase/fetch-all')>('@/lib/supabase/fetch-all')
  vi.mocked(fetchAllRows).mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockImplementationOnce(load)
  const schedules = [
    { asset_id: 'a', planned_depreciation: '12000.00', entry: { id: 'entry0', status: 'posted', reversed_by_id: null, entry_date: '2025-12-31' } },
    { asset_id: 'b', planned_depreciation: 30000, entry: [{ id: 'entry1', status: 'posted', reversed_by_id: null, entry_date: '2024-12-31' }] },
    { asset_id: 'b', planned_depreciation: 21000, entry: { id: 'entry2', status: 'posted', reversed_by_id: null, entry_date: '2025-12-31' } },
    { asset_id: 'c', planned_depreciation: 24000, entry: { id: 'entry3', status: 'posted', reversed_by_id: null, entry_date: '2025-12-31' } },
  ]
  const transport = vi.fn(async (_url: string | Request | URL) => Response.json(schedules))
  const local = createClient('http://127.0.0.1', 'synthetic', {
    auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: transport },
  })
  const mock = makeSupabase({ accountingFramework: 'k2' }) as unknown as Parameters<typeof buildArsredovisningData>[0]
  const db = { from: (table: string) => table === 'depreciation_schedules' ? local.from(table) : mock.from(table) }
  const data = await buildArsredovisningData(db as never, 'co1', 'fp1')
  expect(transport).toHaveBeenCalledOnce()
  const filters = new URL(String(transport.mock.calls[0][0])).searchParams
  expect(filters.get('select')).toContain('entry:journal_entries!inner')
  expect(filters.get('company_id')).toBe('eq.co1')
  expect(filters.get('entry.company_id')).toBe('eq.co1')
  expect(filters.get('entry.status')).toBe('in.(posted,reversed)')
  expect(filters.get('entry.or')).toBe('(entry_date.lte.2025-12-31,status.eq.reversed)')
  expect(filters.get('order')).toBe('id.asc')
  expect(data.noter.find(note => note.title === 'Anläggningstillgångar')!.body).not.toContain('-0 kr')
  const policy = data.noter.find(note => note.title === 'Avskrivningar')!.body
  expect.soft(policy).toContain('18 månader')
  expect.soft(policy).toContain('30 %')
  const rows = data.noter.find(note => note.title === 'Anläggningstillgångar')!.asset_rollforward!
  expect.soft(rows.find(row => row.category === 'computer')).toMatchObject({ aretsAvskrivning: 12000, ubRedovisat: 48000 })
  expect.soft(rows.find(row => row.category === 'vehicle')).toMatchObject({ ibAck: 30000, aretsAvskrivning: 21000, ubRedovisat: 49000 })
  expect.soft(rows.find(row => row.category === 'equipment')).toMatchObject({ aretsAvskrivning: 24000, ubRedovisat: 12000 })
})

it('Å4 skiljer ett avstämt K2-nyckeltal från en verifierad K3-kolumn och behåller utkastspärren', async () => {
  const { validData } = await import('./annual-fixture')
  const { finalizeAnnualReport } = await import('../version-service')
  const prior = validData()
  const years = [
    { id: 'fp0', name: '2024', period_start: '2024-01-01', period_end: '2024-12-31' },
    { id: 'fp1', name: '2025', period_start: '2025-01-01', period_end: '2025-12-31', previous_period_id: 'fp0' },
  ]
  const priorOverview = { ...prior.forvaltningsberattelse.flerarsoversikt[0], year: '2024' }
  const snapshots = [{
    id: 'snapshot', source_fiscal_period_id: 'fp0', source_type: 'final_report_snapshot',
    source_label: 'K2 2024', formal_report_snapshot: prior.formal_report, overview_snapshot: [priorOverview],
    verified_by: 'user', verified_at: '2025-04-15',
  }]
  const mock = makeSupabase({ accountingFramework: 'k3' }) as unknown as Parameters<typeof buildArsredovisningData>[0]
  const local = createClient('http://127.0.0.1', 'synthetic', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async input => {
        const { pathname, searchParams } = new URL(String(input))
        if (pathname.endsWith('/annual_report_projects')) {
          return Response.json({ annual_report_locked: false, document_revision: 1 })
        }
        if (pathname.endsWith('/annual_report_comparative_snapshots')) return Response.json(snapshots)
        if (pathname.endsWith('/fiscal_periods')) {
          if (searchParams.get('id') === 'eq.fp0') {
            const columns = searchParams.get('select')?.split(',') ?? []
            return Response.json([Object.fromEntries(Object.entries(years[0]).filter(([key]) => columns.includes(key)))])
          }
          return Response.json({ ...years[1], is_closed: true, ledger_locked: true, closing_entry_id: 'closing' })
        }
        throw new Error('Oväntad tabell')
      },
    },
  })
  const rpc = vi.fn(async () => ({ error: null }))
  const db = {
    from: (table: string) => ['fiscal_periods', 'annual_report_comparative_snapshots', 'annual_report_projects'].includes(table)
      ? local.from(table) : mock.from(table),
    rpc,
  }
  vi.mocked(fetchAllRows).mockResolvedValueOnce(years)
  const data = await buildArsredovisningData(db as never, 'co1', 'fp1')
  expect(data.forvaltningsberattelse.flerarsoversikt[0]).toEqual(priorOverview)
  expect(data.prior_period).toMatchObject({ name: '2024', period_start: '2024-01-01', period_end: '2024-12-31', source_type: null, verified_at: null, verified_by: null })
  expect(data.resultatrakning.every(row => row.prior_amount == null)).toBe(true)
  expect(data.warnings).toContainEqual(expect.stringContaining('K3-utkastet saknar fullständiga jämförelsetal för 2024'))
  expect(mockedIncomeStatement).toHaveBeenCalledOnce()
  expect(mockedBalanceSheet).toHaveBeenCalledOnce()
  vi.mocked(fetchAllRows).mockResolvedValueOnce(years)
  await expect(finalizeAnnualReport(db as never, 'user', 'co1', 'fp1')).rejects.toMatchObject({
    name: 'AnnualReportFinalizationError',
    report: { preflight_status: 'failed', issues: expect.arrayContaining([
      expect.objectContaining({ code: 'K3_COMPARATIVES_MISSING', severity: 'blocking' }),
      expect.objectContaining({ code: 'K3_REVIEW_REQUIRED', severity: 'blocking' }),
    ]) },
  })
  expect(rpc).toHaveBeenCalledOnce()
  expect(rpc).toHaveBeenCalledWith('record_annual_report_preflight', expect.anything())
})

describe('Å3 saved annual decisions after a company default change', () => {
  // Exercise the real read, merge, PostgREST projection and report builder.
  // Simulate persistence and ledger data. No database or network is used.
  async function scenario(year: string, initialFramework: 'k2' | 'k3') {
    const { upsertNarrative } = await import('../narrative-service')
    const settings = { accountingFramework: initialFramework }
    const mock = makeSupabase(settings) as unknown as Parameters<typeof buildArsredovisningData>[0]
    const period = {
      id: 'fp1', name: year, period_start: year + '-01-01', period_end: year + '-12-31',
      is_closed: true, ledger_locked: true, closing_entry_id: 'closed', previous_period_id: null,
    }
    const answers = {
      entity: 'private_ab', history: 'first', groupRole: 'standalone', regulatedMarket: false,
      specialRegulated: false, foreignBranch: false, shareBasedPurchases: false,
      compoundInstruments: false, crypto: 'none', articlesRequireAudit: false,
      registeredAuditorAtYearEnd: false, voluntaryAuditorForYear: false,
      periodStart: period.period_start, periodEnd: period.period_end,
    } as const
    const version = year === '2025' ? 'previous' : 'new'
    const row: Record<string, unknown> = {}
    const writes: Record<string, unknown>[] = []
    const local = createClient('http://127.0.0.1', 'synthetic', {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: async (url, init) => {
        const { pathname, searchParams } = new URL(String(url))
        if (pathname.endsWith('/fiscal_periods')) return Response.json(period)
        if (!pathname.endsWith('/arsredovisning_narratives')) throw new Error('Oväntad tabell')
        const projection = searchParams.get('select')?.split(',')
        expect(projection).toEqual(expect.arrayContaining(['report_framework', 'framework_assessment', 'framework_version']))
        if (init?.method === 'POST') {
          const values = JSON.parse(String(init.body))
          writes.push(values)
          expect(values).toMatchObject({ company_id: 'co1', fiscal_period_id: 'fp1' })
          expect(searchParams.get('on_conflict')).toBe('company_id,fiscal_period_id')
          Object.assign(row, values)
          return Response.json(row)
        }
        expect(searchParams.get('company_id')).toBe('eq.co1')
        expect(searchParams.get('fiscal_period_id')).toBe('eq.fp1')
        return Response.json(Object.keys(row).length ? [row] : [])
      } },
    })
    const db = { from: (table: string) => ['fiscal_periods', 'arsredovisning_narratives'].includes(table)
      ? local.from(table) : mock.from(table) } as typeof mock
    const save = (changes: Parameters<typeof upsertNarrative>[4]) => upsertNarrative(db, 'co1', 'user', 'fp1', changes)
    const read = () => buildArsredovisningData(db, 'co1', 'fp1')
    const blocked = async () => annualIntegrityProblems(await read()).some(p => p.code === 'FRAMEWORK_ASSESSMENT_REQUIRED')
    await save({ report_framework: initialFramework, framework_version: version, framework_assessment: answers })
    settings.accountingFramework = initialFramework === 'k2' ? 'k3' : 'k2'
    return { save, read, blocked, row, answers, version, writes, period, db } as const
  }

  it('builds a reviewed smaller AB from booked K3 values and retains the framework after a change of default', async () => {
    const { db, save, period } = await scenario('2026', 'k3')
    const { k3_review, approved_disposition, disclosures } = validK3Data()
    await save({
      k3_review: { ...k3_review, deferred_tax_disclosure: 'Temporär skillnad vid avskrivning av inventarier.' },
      ...disclosures,
      in_liquidation: false,
      report_registered_office: 'Malmö',
      description: 'Konsultverksamhet.', important_events: 'Inga.', events_after_balance_sheet: 'Inga.',
    })
    const source = { from(table: string) {
      if (table !== 'year_end_profit_dispositions') return db.from(table)
      return {
        select() { return this }, eq() { return this }, in() { return this },
        maybeSingle: async () => ({ data: approved_disposition }),
      }
    } } as typeof db
    vi.mocked(fetchAllRows).mockResolvedValueOnce([period])
    const row = (account_number: string, credit: number) => ({
      account_number, account_name: account_number, account_class: Number(account_number[0]),
      opening_debit: 0, opening_credit: 0, period_debit: Math.max(-credit, 0), period_credit: Math.max(credit, 0),
      closing_debit: Math.max(-credit, 0), closing_credit: Math.max(credit, 0),
    })
    const common = [row('1930', -35000), row('2081', 25000), row('2240', 2060)]
    const totals = { totalDebit: 35000, totalCredit: 35000, isBalanced: true }
    mockedTrialBalance.mockResolvedValueOnce({
      ...totals, rows: [...common, row('2099', 7940)],
    }).mockResolvedValueOnce({
      ...totals, rows: [...common, row('3041', 10000), row('8940', -2060)],
    })
    const report = await buildArsredovisningData(source, 'co1', 'fp1')
    expect(report.k3_issues).toEqual([])
    expect(report.k3_tax).toMatchObject({ expense: 2060, closingProvision: 2060, openingProvision: 0 })
    expect(report.formal_report).toMatchObject({ framework: 'k3', modelVersion: 'k3-arl-ab-v1' })
    expect(report.formal_report!.nodes.every(node => node.framework === 'k3')).toBe(true)
    expect(report.formal_report!.totals.aretsResultat.current).toBe(7940)
    expect(report.formal_report!.br.OvrigaAvsattningar.current).toBe(2060)
    expect(report.balansrakning.total_assets).toBe(35000)
    expect(report.equity_changes_statement?.closing_total).toBe(32940)
    expect(report.noter.find(note => note.title === 'Uppskjutna skatter')?.body).toContain('Temporär skillnad')
    expect(report.noter[0].body).toContain('2026-01-01')
    expect(mockedKassaflode).not.toHaveBeenCalled()
  })

  it.each([0, 1000])('Å4 keeps the 2081 note and proposal consistent with rounding when 2080 is %i', async account2080 => {
    const shareCapital = 50_000.49 - account2080
    plantStandardReports(shareCapital, 300_000.02, account2080)
    const { db } = await scenario('2026', 'k2')
    const proposal = {
      current_year_result: 300_000.02, free_equity: 549_999.51, proposed_dividend: 500.5,
      carried_forward: 549_499.01, narrative_override: 'Eget förslag till disposition.',
    }
    const source = { from(table: string) {
      if (!['year_end_profit_dispositions', 'dividend_proposals'].includes(table)) return db.from(table)
      return {
        select() { return this }, eq() { return this }, neq() { return this }, in() { return this },
        maybeSingle: async () => ({ data: table === 'year_end_profit_dispositions'
          ? proposal : { amount_per_share: 0.5, prudence_assessment: 'Likviditeten är god.' } }),
      }
    } } as typeof db
    const row = (account_number: string, credit: number) => ({
      account_number, account_name: account_number, account_class: Number(account_number[0]),
      opening_debit: 0, opening_credit: 0, period_debit: Math.max(-credit, 0), period_credit: Math.max(credit, 0),
      closing_debit: Math.max(-credit, 0), closing_credit: Math.max(credit, 0),
    })
    const common = [row('1930', -600_000), row('2080', account2080), row('2081', shareCapital), row('2098', 249_999.49)]
    mockedTrialBalance.mockResolvedValueOnce({
      rows: [...common, row('2099', 300_000.02)],
      totalDebit: 600_000, totalCredit: 600_000, isBalanced: true,
    }).mockResolvedValueOnce({
      rows: [...common, row('3001', 300_000.02)],
      totalDebit: 600_000, totalCredit: 600_000, isBalanced: true,
    })
    const data = await buildArsredovisningData(source, 'co1', 'fp1')
    expect(data.formal_report?.br.Aktiekapital.current).toBe(50_001)
    expect(data.forvaltningsberattelse.resultatdisposition).toBe(proposal.narrative_override)
    expect(data.approved_disposition?.carried_forward).toBe(549_499.01)
    const generated = data.generated_disposition_text?.replace(/\s+/g, ' ')
    expect(generated).toContain('balanserat resultat 249 999, årets resultat 300 000, totalt 549 999.')
    expect(generated).toContain('501 kr delas ut till aktieägarna och att 549 498 kr balanseras')
    expect(generated).toContain('Likviditeten är god.')
    expect(generated).not.toContain('kr per aktie')
    const note = data.noter.find(n => n.title === 'Aktiekapital')
    expect(note?.body.replace(/\s+/g, ' ')).toContain(account2080 ? 'uppgår till 49 000 kr.' : 'uppgår till 50 001 kr.')
  })

  it.each(['2025', '2026'])('Å4 reports a K2 transition in the principles note for %s', async year => {
    const { save, read, answers, version } = await scenario(year, 'k2')
    const note = async () => (await read()).noter[0]
    expect((await note()).body).not.toContain('bristande jämförbarhet')
    for (const priorK2 of [true, false]) {
      await save({ report_framework: 'k2', framework_version: version,
        framework_assessment: { ...answers, history: 'second', priorK2 } })
      const { body, title } = await note()
      expect(title).toMatch(/Redovisnings.*principer/)
      expect(body.includes('bristande jämförbarhet')).toBe(!priorK2)
      if (!priorK2) {
        expect(body).toContain(year === '2025' ? 'för första gången' : 'övergått till')
        expect(body).toContain('närmast föregående räkenskapsåret')
        expect(body).not.toMatch(/bilaga|räknats om/)
      }
    }
  })

  it.each(['2025', '2026'])('Å4 prints whole SEK in generated K2 notes for %s without changing disclosures', async year => {
    plantStandardReports(50_000.49)
    const { save, read } = await scenario(year, 'k2')
    const manual = 'Företagsinteckning om 125,55 kr.'
    await save({ long_term_debt_over_five_years: 2345.5, securities_pledged: manual })
    const data = await read()
    expect(data.disclosures?.long_term_debt_over_five_years).toBe(2345.5)
    expect(data.noter.find(n => n.title === 'Ställda säkerheter')?.body).toBe(manual)
    const input = await renderToBuffer(ArsredovisningPDF({ data, isDraft: true }))
    const pdf = execFileSync('/usr/bin/pdftotext', ['-raw', '-', '-'], { input, encoding: 'utf8' })
    for (const text of [data.noter.map(n => n.body).join(' '), pdf]) {
      const printed = text.replace(/\s+/g, ' ')
      expect.soft(printed).toContain('uppgår till 50 000 kr.')
      expect.soft(printed).toContain('förfaller 2 346 kr till betalning')
    }
    await save({ long_term_debt_over_five_years: 0.49 })
    const smallDebt = (await read()).noter.find(n => n.title === 'Långfristiga skulder')
    expect(smallDebt?.body).toContain('förfaller 0 kr')
    await save({ long_term_debt_over_five_years: 0 })
    expect((await read()).noter.find(n => n.title === 'Långfristiga skulder')?.body).toMatch(/^Inga skulder/)
  })

  it.each([
    ['2025', 'k2'], ['2026', 'k2'], ['2025', 'k3'], ['2026', 'k3'],
  ] as const)('reads %s %s after changing the default and editing a disclosure', async (year, framework) => {
    const { save, read, blocked, answers, version, writes } = await scenario(year, framework)
    await save({ securities_pledged: 'Företagsinteckning' })
    for (const key of ['report_framework', 'framework_assessment', 'framework_version']) {
      expect(writes.at(-1)).not.toHaveProperty(key)
    }
    const data = await read()
    expect(data).toMatchObject({
      accounting_framework: framework, framework_version: version, framework_assessment: answers,
      disclosures: { securities_pledged: 'Företagsinteckning' },
    })
    expect(Boolean(data.kassaflodesanalys)).toBe(framework === 'k3')
    if (framework === 'k2') expect(await blocked()).toBe(false)
  })

  it.each([['2025', 0], ['2026', 100]] as const)('Å3/Å4 builds a first year in %s without inventing comparisons', async (year, result) => {
    const { read, save, period, db } = await scenario(year, 'k2')
    await save({ in_liquidation: false, annual_review: { registered_capital_sek: 25000 }, resultatdisposition: 'Hela resultatet balanseras.' })
    vi.mocked(fetchAllRows).mockResolvedValueOnce([period])
    const balance = (account_number: string, net: number) => ({
      account_number, account_name: account_number, account_class: Number(account_number[0]),
      opening_debit: 0, opening_credit: 0, period_debit: Math.max(0, net), period_credit: Math.max(0, -net),
      closing_debit: Math.max(0, net), closing_credit: Math.max(0, -net),
    })
    mockedTrialBalance.mockImplementation(async (_db, _company, _period, opts) => ({
      rows: [balance('1930', 25000 + result), balance('2081', -25000), balance(opts?.excludeYearEndClosing ? '3001' : '2099', -result)],
      totalDebit: 25000 + result, totalCredit: 25000 + result, isBalanced: true,
    }))
    const annualReport = await read()
    expect(annualIntegrityProblems(annualReport)).toEqual([])
    expect(annualReport.prior_period).toBeNull()
    const model = annualReport.formal_report!
    for (const section of [model.rr, model.br, model.totals]) {
      expect(Object.values(section).every(value => value.previous === null)).toBe(true)
    }
    const { buildIxbrlInput } = await import('../../ixbrl/build-input')
    const { digitalIntegrityProblems } = await import('../k2-integrity')
    const source = createClient('http://127.0.0.1', 'synthetic', {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: async (url, init) => {
        const table = new URL(String(url)).pathname.split('/').at(-1)
        if (table === 'fiscal_periods') return Response.json(new Headers(init?.headers).get('accept')?.includes('object') ? period : [period])
        if (table === 'employees') return Response.json([])
        if (table === 'year_end_runs') return Response.json([{preview_id: 'approved'}])
        if (table === 'year_end_profit_dispositions') return Response.json([{
          proposed_dividend: 0, free_equity: result, current_year_result: result, carried_forward: result,
        }])
        throw new Error('Oväntad tabell')
      } },
    })
    const digitalDb = { from: (table: string) => table === 'arsredovisning_signature_requests'
      ? db.from(table) : source.from(table) } as typeof db
    const ix = await buildIxbrlInput(digitalDb, 'co1', period.id, { annualReport })
    expect(digitalIntegrityProblems(ix)).toEqual([])
    expect(ix.medelantalAnstallda.previous).toBeNull()
    expect(ix.previousPeriod).toBeNull()
    expect(ix.isFirstFiscalYear).toBe(true)
    expect.soft(annualReport.warnings.join(' ')).not.toContain('Importera föregående')
    expect(annualReport.forvaltningsberattelse.egen_kapital_changes).toMatchObject([
      { row_kind: 'result', amount: ix.forvaltningsberattelse.egetKapital.aretsResultatRorelse },
      { row_kind: 'closing', amount: 25000 + result },
    ])
  })

  it('Å3 still requests prior equity when the first year is unconfirmed', async () => {
    const { read, row, period } = await scenario('2025', 'k2')
    vi.mocked(fetchAllRows).mockResolvedValueOnce([period])
    row.framework_assessment = null
    const annualReport = await read()
    expect(annualReport.warnings.join(' ')).toContain('Importera föregående')
    expect(annualReport.forvaltningsberattelse.egen_kapital_changes).toMatchObject([{ row_kind: 'closing' }])
  })

  it('keeps an old assessment without a framework open when the company default becomes K2', async () => {
    const { read, row, blocked, answers } = await scenario('2025', 'k3')
    row.report_framework = null
    expect((await read()).framework_assessment).toEqual(answers)
    expect(await blocked()).toBe(true)
  })

  it('does not silently approve K2 on a framework-only change from K3', async () => {
    const { save, blocked, answers, version } = await scenario('2026', 'k3')
    await save({ report_framework: 'k2' })
    expect(await blocked()).toBe(true)
    await save({ report_framework: 'k2', framework_assessment: answers, framework_version: version })
    expect(await blocked()).toBe(false)
  })

  it.each(['2025', '2026'])('leaves old unanswered auditor questions open in %s', async year => {
    const { save, blocked, row, answers, version } = await scenario(year, 'k2')
    delete (row.framework_assessment as Record<string, unknown>).voluntaryAuditorForYear
    await save({ securities_pledged: 'Företagsinteckning' })
    expect(await blocked()).toBe(true)
    await save({ report_framework: 'k2', framework_assessment: answers, framework_version: version })
    expect(await blocked()).toBe(false)
  })
})
