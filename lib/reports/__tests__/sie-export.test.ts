import { describe, it, expect, vi, beforeEach } from 'vitest'

// ============================================================
// Mock — sequential result queue
// ============================================================

let resultIdx: number
let results: Array<{ data?: unknown; error?: unknown; count?: number | null }>

function makeBuilder() {
  const b: Record<string, unknown> = {}
  let activeOnly = false
  b.eq = vi.fn((column: string, value: unknown) => {
    if (column === 'is_active' && value === true) activeOnly = true
    return b
  })
  for (const m of ['select', 'neq', 'in', 'order', 'range', 'lt', 'lte', 'gte', 'gt', 'limit']) {
    b[m] = vi.fn().mockReturnValue(b)
  }
  b.single = vi.fn().mockImplementation(async () => results[resultIdx++] ?? { data: null, error: null })
  // Prior-period lookup uses .maybeSingle() — no prior period is a legitimate
  // null result, but a QUERY error must fail the export closed (I23).
  b.maybeSingle = vi.fn().mockImplementation(async () => results[resultIdx++] ?? { data: null, error: null })
  b.then = (resolve: (v: unknown) => void) => {
    const page = results[resultIdx++] ?? { data: null, error: null }
    if (!Array.isArray(page.data)) return resolve(page)
    // Model PostgREST metadata for single-page fixtures. Multi-page
    // fixtures explicitly supply the total count and wide voucher count.
    const data = page.data.filter(row => !activeOnly || row.is_active !== false).map((row, i) => ({
      id: `row-${resultIdx}-${i}`,
      ...(row.lines ? { line_count: [{ count: row.lines.length }] } : {}),
      ...row,
    }))
    return resolve({ count: data.length, ...page, data })
  }
  return b
}

function makeClient() {
  const vouchers: Array<{ id: string, voucher_series?: string, voucher_number?: number }> = []
  return {
    from: vi.fn().mockImplementation((table: string) => {
      const query = makeBuilder()
      if (table === 'journal_entries') {
        const queued = query.then
        let projection = ''
        let group = vouchers
        query.select = vi.fn((fields: string) => { projection = fields; return query })
        query.in = vi.fn((key: string, ids: string[]) => {
          if (key === 'id') group = group.filter(v => ids.includes(v.id))
          return query
        })
        query.eq = vi.fn((key: string, value: string) => {
          if (key === 'voucher_series') group = group.filter(v => v.voucher_series === value)
          return query
        })
        query.gte = vi.fn((_: string, n: number) => { group = group.filter(v => v.voucher_number! >= n); return query })
        query.lte = vi.fn((_: string, n: number) => { group = group.filter(v => v.voucher_number! <= n); return query })
        query.then = (resolve: (v: unknown) => void) => {
          if (projection.includes('lines:')) return resolve({ data: group, count: group.length, error: null })
          return (queued as (cb: (v: { data?: typeof vouchers }) => void) => void)(page => {
            if (page.data) vouchers.push(...page.data)
            resolve(page)
          })
        }
      }
      if (table === 'audit_log') query.then = (resolve: (v: unknown) => void) => resolve({ data: [], count: 0 })
      return query
    }),
    // `rpc` drains the same queue so tests can intersperse RPC + table fetches.
    // SIE export calls `compute_prior_opening_balances_snapshot` via getOpeningBalances
    // whenever `opening_balance_entry_id` is null (the multi-year-import path).
    rpc: vi.fn().mockImplementation(() => makeBuilder()),
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any
}

import { generateSIEExport, encodeSieToPc8 } from '../sie-export'
import { editableLine, journalLineInput } from '@/lib/bookkeeping/edit-journal-line'
import { planCorrectionJournal } from '@/lib/bookkeeping/storno-plan'
import { prepareStagedVouchers } from '@/lib/import/sie-staging'
import type { JournalEntry, JournalEntryLine } from '@/types'
import { parseSIEFile } from '@/lib/import/sie-parser'

let supabase: ReturnType<typeof makeClient>

beforeEach(() => {
  vi.clearAllMocks()
  resultIdx = 0
  results = []
  supabase = makeClient()
})

const baseOptions = {
  fiscal_period_id: 'period-1',
  company_name: 'Test AB',
  org_number: '556677-8899',
  program_name: 'ERPBase',
}

describe('generateSIEExport', () => {
  it('throws when fiscal period not found', async () => {
    results = [
      // 0: fiscal_periods.single() → null
      { data: null, error: null },
    ]

    await expect(generateSIEExport(supabase, 'company-1', baseOptions))
      .rejects.toThrow('Fiscal period not found')
  })

  it('generates correct header format', async () => {
    results = [
      // 0: fiscal_periods
      { data: { id: 'period-1', period_start: '2024-01-01', period_end: '2024-12-31' }, error: null },
      // 1: previous fiscal period (#RAR -1) via maybeSingle
      { data: null, error: null },
      // 2: chart_of_accounts (empty)
      { data: [], error: null },
      // 3: journal_entries (empty)
      { data: [], error: null },
      // 4: cost_centers (empty)
      { data: [], error: null },
      // 5: projects (empty)
      { data: [], error: null },
      // 6: compute_prior_opening_balances_snapshot RPC (empty — no IB)
      { data: [], error: null },
    ]

    const output = await generateSIEExport(supabase, 'company-1', baseOptions)
    const lines = output.split('\r\n')

    expect(lines[0]).toBe('#FLAGGA 0')
    expect(lines[1]).toBe('#FORMAT PC8')
    expect(lines[2]).toBe('#SIETYP 4')
    expect(lines[3]).toMatch(/^#PROGRAM "ERPBase" "1\.0"$/)
    expect(lines[4]).toMatch(/^#GEN \d{8}$/)
    expect(lines[5]).toBe('#ORGNR 556677-8899')
    expect(lines[6]).toBe('#FNAMN "Test AB"')
    expect(lines[7]).toBe('#RAR 0 20240101 20241231')
  })

  it('omits #ORGNR when org_number is null', async () => {
    results = [
      { data: { id: 'period-1', period_start: '2024-01-01', period_end: '2024-12-31' }, error: null },
      { data: null, error: null }, // prevPeriod
      { data: [], error: null },
      { data: [], error: null },
      { data: [], error: null },
      { data: [], error: null },
      { data: [], error: null }, // RPC fallback
    ]

    const output = await generateSIEExport(supabase, 'company-1', {
      ...baseOptions,
      org_number: null,
    })

    expect(output).not.toContain('#ORGNR')
  })

  it('fails closed when the prior-period lookup errors (I23)', async () => {
    // "No prior period" is a legitimate null — but a QUERY error must block
    // the export: a file with silently-missing #RAR -1/#UB -1/#RES -1 would
    // look valid but be wrong.
    results = [
      { data: { id: 'period-1', period_start: '2024-01-01', period_end: '2024-12-31' }, error: null },
      { data: null, error: { message: 'connection reset' } }, // prevPeriod query error
    ]

    await expect(generateSIEExport(supabase, 'company-1', baseOptions))
      .rejects.toThrow(/föregående räkenskapsår kunde inte läsas.*connection reset/)
  })

  it('generates #KONTO and #SRU for accounts', async () => {
    results = [
      { data: { id: 'period-1', period_start: '2024-01-01', period_end: '2024-12-31' }, error: null },
      { data: null, error: null }, // prevPeriod
      {
        data: [
          { account_number: '1930', account_name: 'Företagskonto', sru_code: '7301', is_active: true },
          { account_number: '3001', account_name: 'Försäljning', sru_code: null, is_active: true },
        ],
        error: null,
      },
      { data: [], error: null },
      { data: [], error: null },
      { data: [], error: null },
      { data: [], error: null }, // RPC fallback
    ]

    const output = await generateSIEExport(supabase, 'company-1', baseOptions)

    expect(output).toContain('#KONTO 1930 "Företagskonto"')
    // #SRU is derived from the INK2R mapping: 1930 → 7281 (kassa och bank),
    // regardless of the stale 7301 stored on the chart row.
    expect(output).toContain('#SRU 1930 7281')
    expect(output).toContain('#KONTO 3001 "Försäljning"')
    // Nettoomsättning → 7410 even though no code was stored.
    expect(output).toContain('#SRU 3001 7410')
  })

  it('generates #VER and #TRANS for journal entries', async () => {
    results = [
      { data: { id: 'period-1', period_start: '2024-01-01', period_end: '2024-12-31' }, error: null },
      { data: null, error: null }, // prevPeriod
      { data: [], error: null }, // accounts
      {
        data: [
          {
            id: 'e1',
            entry_date: '2024-03-15',
            voucher_number: 1,
            voucher_series: 'A',
            description: 'Sale invoice',
            status: 'posted',
            lines: [
              { account_number: '1510', debit_amount: 1250, credit_amount: 0, line_description: null, cost_center: null, project: null },
              { account_number: '3001', debit_amount: 0, credit_amount: 1000, line_description: 'Revenue', cost_center: null, project: null },
              { account_number: '2611', debit_amount: 0, credit_amount: 250, line_description: null, cost_center: null, project: null },
            ],
          },
        ],
        error: null,
      },
      { data: [], error: null }, // cost_centers
      { data: [], error: null }, // projects
      { data: [], error: null }, // RPC fallback
    ]

    const output = await generateSIEExport(supabase, 'company-1', baseOptions)

    expect(output).toContain('#VER "A" 1 20240315 "Sale invoice"')
    expect(output).toContain('{')
    expect(output).toContain('\t#TRANS 1510 {} 1250.00 20240315')
    expect(output).toContain('\t#TRANS 3001 {} -1000.00 20240315 "Revenue"')
    expect(output).toContain('\t#TRANS 2611 {} -250.00 20240315')
    expect(output).toContain('}')
  })

  it('exports every voucher when journal entries span multiple pagination pages (I21)', async () => {
    // A period with more vouchers than PostgREST's default page must
    // still export every #VER/#TRANS.
    const makeEntry = (n: number) => ({
      id: `e${n}`,
      entry_date: '2024-06-15',
      voucher_number: n,
      voucher_series: 'A',
      description: `V${n}`,
      status: 'posted',
      lines: [
        { account_number: '1930', debit_amount: 1, credit_amount: 0, line_description: null, cost_center: null, project: null },
        { account_number: '3001', debit_amount: 0, credit_amount: 1, line_description: null, cost_center: null, project: null },
      ],
    })
    const page1 = Array.from({ length: 1000 }, (_, i) => makeEntry(i + 1))
    const page2 = [makeEntry(1001)]

    results = [
      { data: { id: 'period-1', period_start: '2024-01-01', period_end: '2024-12-31' }, error: null },
      { data: null, error: null }, // prevPeriod
      { data: [], error: null }, // accounts
      { data: page1, count: 1001, error: null }, // journal_entries page 1 (full → keep going)
      { data: page2, count: 1001, error: null }, // journal_entries page 2 (partial → stop)
      { data: [], error: null }, // cost_centers
      { data: [], error: null }, // projects
      { data: [], error: null }, // RPC fallback
    ]

    const output = await generateSIEExport(supabase, 'company-1', baseOptions)

    expect(output).toContain('#VER "A" 1 20240615 "V1"')
    expect(output).toContain('#VER "A" 1000 20240615 "V1000"')
    expect(output).toContain('#VER "A" 1001 20240615 "V1001"')
    // Balances aggregate across BOTH pages: 1001 × 1 kr.
    expect(output).toContain('#UB 0 1930 1001.00')
    expect(output).toContain('#RES 0 3001 -1001.00')
  })

  it('generates #DIM and #OBJEKT for dimensions', async () => {
    results = [
      { data: { id: 'period-1', period_start: '2024-01-01', period_end: '2024-12-31' }, error: null },
      { data: null, error: null }, // prevPeriod
      { data: [], error: null },
      { data: [], error: null },
      {
        data: [
          { code: 'CC1', name: 'Avdelning 1', is_active: true },
        ],
        error: null,
      },
      {
        data: [
          { code: 'P001', name: 'Projekt Alpha', is_active: true },
        ],
        error: null,
      },
      { data: [], error: null }, // RPC fallback
    ]

    const output = await generateSIEExport(supabase, 'company-1', baseOptions)

    expect(output).toContain('#DIM 1 "Kostnadsställe"')
    expect(output).toContain('#DIM 6 "Projekt"')
    expect(output).toContain('#OBJEKT 1 "CC1" "Avdelning 1"')
    expect(output).toContain('#OBJEKT 6 "P001" "Projekt Alpha"')
  })

  it('declares used inactive accounts and objects including opening and prior-only accounts', async () => {
    results = [
      { data: { id: 'period-1', period_start: '2024-01-01', period_end: '2024-12-31' } },
      { data: { id: 'period-0', period_start: '2023-01-01', period_end: '2023-12-31' } },
      { data: ['1510','1930','2081','3001','3999','5010'].map(account_number => ({
        account_number, account_name: 'Konto ' + account_number, is_active: account_number === '1510',
      })) },
      { data: [{ id: 'voucher', description: 'Hyra', voucher_number: 1, entry_date: '2024-03-01', lines: [
        { account_number: '5010', debit_amount: 10, credit_amount: 0, cost_center: 'CC', project: 'P' },
        { account_number: '1930', debit_amount: 0, credit_amount: 10 },
      ] }] },
      { data: [{ code: 'CC', name: 'Avdelning', is_active: false }, { code: 'P', name: 'Unused', is_active: false }] },
      { data: [{ code: 'CC', name: 'Unused', is_active: false }, { code: 'P', name: 'Projektnamn', is_active: false }] },
      { data: [{ account_number: '1930', debit: 100, credit: 0 }, { account_number: '2081', debit: 0, credit: 100 }] },
      { data: { row_count: 2, movements: { '3001': '-90', '3999': '0' } } },
    ]
    const output = await generateSIEExport(supabase, 'company-1', baseOptions)
    expect(output.match(/^#KONTO .+$/gm)).toEqual(['1510','1930','2081','3001','5010'].map(
      number => `#KONTO ${number} "Konto ${number}"`,
    ))
    expect(output).toContain('#RES -1 3001 -90.00')
    expect(output).toContain('#UB -1 2081 -100.00')
    expect(output).toContain('#IB 0 2081 -100.00')
    expect(output).toContain('#DIM 1 "Kostnadsställe"')
    expect(output).toContain('#DIM 6 "Projekt"')
    expect(output.match(/^#OBJEKT .+$/gm)).toEqual(['#OBJEKT 1 "CC" "Avdelning"', '#OBJEKT 6 "P" "Projektnamn"'])
    expect(output).toContain('#TRANS 5010 {1 "CC" 6 "P"} 10.00')
    expect(parseSIEFile(output).issues.filter(i => i.severity === 'error')).toEqual([])
  })

  it('F17 declares missing voucher, opening and prior-only accounts once, without borrowing descriptions', async () => {
    results = [
      { data: { id: 'period-1', period_start: '2024-01-01', period_end: '2024-12-31' } },
      { data: { id: 'period-0', period_start: '2023-01-01', period_end: '2023-12-31' } },
      { data: [{ account_number: '1930', account_name: 'Eget banknamn', is_active: false }] },
      { data: [{ id: 'v1', description: 'Hyra', voucher_number: 1, entry_date: '2024-03-01', lines: [
        { account_number: '5010', debit_amount: 10, credit_amount: 0, line_description: 'Mars' },
        { account_number: '1930', debit_amount: 0, credit_amount: 10 },
      ] }] },
      { data: [] }, { data: [] },
      { data: [{ account_number: '1930', debit: 100, credit: 0 }, { account_number: '2081', debit: 0, credit: 100 }] },
      { data: { row_count: 3, movements: { '3001': '-90', '5010': '90', '3999': '0' } } },
    ]
    const output = await generateSIEExport(supabase, 'company-1', baseOptions)
    expect(output.match(/^#KONTO .+$/gm)?.sort()).toEqual([
      '#KONTO 1930 "Eget banknamn"', '#KONTO 2081 "Konto 2081"',
      '#KONTO 3001 "Konto 3001"', '#KONTO 5010 "Konto 5010"',
    ])
    expect(output).toContain('#KTYP 2081 S')
    expect(output).toContain('#KTYP 3001 I')
    expect(output).toContain('#KTYP 5010 K')
    expect(output).toMatch(/^#SRU 3001 \d+$/m)
    expect(output).toContain('#IB 0 2081 -100.00')
    expect(output).toContain('#UB -1 2081 -100.00')
    expect(output).toContain('#RES -1 3001 -90.00')
    expect(output).toContain('#TRANS 5010 {} 10.00')
    const parsed = parseSIEFile(output)
    expect(parsed.accounts.map(a => a.name).sort()).toEqual(['Eget banknamn', 'Konto 2081', 'Konto 3001', 'Konto 5010'])
    expect(parsed.issues.filter(issue => issue.message.includes('not in #KONTO'))).toEqual([])
  })

  it.each(['', 'abc', '19 30', '12'])('F17 refuses a fallback for an invalid account code %#', async account_number => {
    results = [
      { data: { id: 'period-1', period_start: '2024-01-01', period_end: '2024-12-31' } },
      { data: null }, { data: [] },
      { data: [{ id: 'v1', description: 'Test', voucher_number: 1, entry_date: '2024-01-01', lines: [
        { account_number, debit_amount: 10, credit_amount: 0 },
        { account_number: '1930', debit_amount: 0, credit_amount: 10 },
      ] }] },
      { data: [] }, { data: [] }, { data: [] },
    ]
    await expect(generateSIEExport(supabase, 'company-1', baseOptions)).rejects.toThrow(/kontonummer/)
  })

  it.each([{ message: 'timeout' }, null])('F17 does not substitute missing accounts on a failed or incomplete chart read %#', async error => {
    results = [
      { data: { id: 'period-1', period_start: '2024-01-01', period_end: '2024-12-31' } },
      { data: null },
      { data: [{ account_number: '1930', account_name: 'Bank' }], count: 2 },
      { data: [], count: 2, error },
    ]
    await expect(generateSIEExport(supabase, 'company-1', baseOptions)).rejects.toThrow(/timeout|Antalet registerposter/)
  })

  it('does not declare inactive objects or accounts used only by an excluded closing', async () => {
    results = [
      { data: { id: 'period-1', period_start: '2024-01-01', period_end: '2024-12-31' } },
      { data: null },
      { data: [{ account_number: '8999', account_name: 'Årets resultat', is_active: false }] },
      { data: [{ id: 'closed', source_type: 'year_end', lines: [
        { account_number: '8999', debit_amount: 10, credit_amount: 0, cost_center: 'CC', project: 'P' },
        { account_number: '2099', debit_amount: 0, credit_amount: 10 },
      ] }] },
      { data: [{ code: 'CC', name: 'Avdelning', is_active: false }] },
      { data: [{ code: 'P', name: 'Projekt', is_active: false }] },
      { data: [] },
    ]
    const output = await generateSIEExport(supabase, 'company-1', { ...baseOptions, exclude_year_end_closing: true })
    expect(output).not.toMatch(/^#(?:KONTO|DIM|OBJEKT|VER) /m)
  })

  it('declares #DIM/#OBJEKT for non-standard dimensions from line.dimensions jsonb (I22)', async () => {
    // Extra dimensions preserved from imports must be re-declared so the
    // round-trip import → export → re-import keeps all dimension metadata.
    // Codes are deduplicated and dimensions sorted numerically.
    results = [
      { data: { id: 'period-1', period_start: '2024-01-01', period_end: '2024-12-31' }, error: null },
      { data: null, error: null }, // prevPeriod
      { data: [], error: null }, // accounts
      {
        data: [
          {
            id: 'e1',
            entry_date: '2024-03-15',
            voucher_number: 1,
            voucher_series: 'A',
            description: 'Extra dims',
            status: 'posted',
            lines: [
              {
                account_number: '5010',
                debit_amount: 500,
                credit_amount: 0,
                line_description: null,
                cost_center: null,
                project: null,
                dimensions: { '10': 'F1', '7': 'ANST1' },
              },
              {
                account_number: '5010',
                debit_amount: 500,
                credit_amount: 0,
                line_description: null,
                cost_center: null,
                project: null,
                // duplicate code F1 on dim 10 — must not duplicate the #OBJEKT
                dimensions: { '10': 'F1' },
              },
              {
                account_number: '1930',
                debit_amount: 0,
                credit_amount: 1000,
                line_description: null,
                cost_center: null,
                project: null,
                dimensions: null,
              },
            ],
          },
        ],
        error: null,
      },
      { data: [], error: null }, // cost_centers
      { data: [], error: null }, // projects
      { data: [], error: null }, // RPC fallback
    ]

    const output = await generateSIEExport(supabase, 'company-1', baseOptions)

    // Numeric sort: 7 before 10 (lexicographic would put "10" first).
    const dim7Idx = output.indexOf('#DIM 7 "Dimension 7"')
    const dim10Idx = output.indexOf('#DIM 10 "Dimension 10"')
    expect(dim7Idx).toBeGreaterThan(-1)
    expect(dim10Idx).toBeGreaterThan(-1)
    expect(dim7Idx).toBeLessThan(dim10Idx)

    expect(output).toContain('#OBJEKT 7 "ANST1" "ANST1"')
    expect(output).toContain('#OBJEKT 10 "F1" "F1"')
    // Dedup: one #OBJEKT per (dimension, code) even when two lines carry it.
    expect(output.match(/#OBJEKT 10 "F1" "F1"/g)).toHaveLength(1)

    // The extra dims also ride on the #TRANS object list (integer-like jsonb
    // keys iterate in ascending numeric order per JS object semantics).
    expect(output).toContain('\t#TRANS 5010 {7 "ANST1" 10 "F1"} 500.00 20240315')
  })

  it('F58 preserves dimensions and signed SEK amounts when copying and correcting before SIE re-import', async () => {
    const source = [
      { account_number:'6110', debit_amount:123.45, credit_amount:0, cost_center:'CC1', project:'P1', tax_code:'I25' },
      { account_number:'1930', debit_amount:0, credit_amount:123.45, cost_center:'CC2', project:'P2', tax_code:null },
    ].map(line => ({ ...line, currency:'EUR', amount_in_currency:10, exchange_rate:12.345 })) as JournalEntryLine[]
    const edit = source.map(editableLine)
    const copy = edit.map(journalLineInput)
    edit[0].account_number = '6210'
    const correction = planCorrectionJournal({ description:'Test',voucher_series:'A' } as JournalEntry,
      edit.map(journalLineInput), 'period-1', '2024-03-16')
    results = [
      { data: { id:'period-1',period_start:'2024-01-01',period_end:'2024-12-31' } },
      { data:null }, { data:[] },
      { data:[copy,correction.lines].map((lines,i) => ({
        id:'entry-'+i, entry_date:'2024-03-1'+(i+5), voucher_number:i+1,
        voucher_series:'A', description:'Test', status:'posted', lines,
      })) },
      { data:['CC1','CC2'].map(code => ({ code, name:code, is_active:true })) },
      { data:['P1','P2'].map(code => ({ code, name:code, is_active:true })) },
      { data:[] },
    ]
    const parsed = parseSIEFile(await generateSIEExport(supabase, 'company-1', baseOptions))
    const result = prepareStagedVouchers(parsed, new Map(['6110','6210','1930'].map(n => [n,n])), 'A',
      { approveOreRounding:false, approveSkippedVouchers:false })
    expect(result.blockingErrors).toEqual([])
    expect(result.staged).toHaveLength(2)
    result.staged.forEach(({ lines },i) => {
      expect(lines).toMatchObject([
        { account_number:i ? '6210':'6110', debit_amount:123.45, credit_amount:0, cost_center:'CC1', project:'P1' },
        { account_number:'1930', debit_amount:0, credit_amount:123.45, cost_center:'CC2', project:'P2' },
      ])
    })
  })

  it('includes dimension objects in #TRANS lines', async () => {
    results = [
      { data: { id: 'period-1', period_start: '2024-01-01', period_end: '2024-12-31' }, error: null },
      { data: null, error: null }, // prevPeriod
      { data: [], error: null },
      {
        data: [
          {
            id: 'e1',
            entry_date: '2024-03-15',
            voucher_number: 1,
            voucher_series: 'A',
            description: 'With dimensions',
            status: 'posted',
            lines: [
              { account_number: '5010', debit_amount: 8000, credit_amount: 0, line_description: null, cost_center: 'CC1', project: 'P001' },
              { account_number: '1930', debit_amount: 0, credit_amount: 8000, line_description: null, cost_center: null, project: null },
            ],
          },
        ],
        error: null,
      },
      { data: [{ code: 'CC1', name: 'Avdelning 1', is_active: true }], error: null },
      { data: [{ code: 'P001', name: 'Projekt Alpha', is_active: true }], error: null },
      { data: [], error: null }, // RPC fallback
    ]

    const output = await generateSIEExport(supabase, 'company-1', baseOptions)

    expect(output).toContain('\t#TRANS 5010 {1 "CC1" 6 "P001"} 8000.00 20240315')
    expect(output).toContain('\t#TRANS 1930 {} -8000.00 20240315')
  })

  it('generates #UB for class 1-2 and #RES for class 3-8', async () => {
    results = [
      { data: { id: 'period-1', period_start: '2024-01-01', period_end: '2024-12-31' }, error: null },
      { data: null, error: null }, // prevPeriod
      { data: [], error: null },
      {
        data: [
          {
            id: 'e1',
            entry_date: '2024-01-15',
            voucher_number: 1,
            voucher_series: 'A',
            description: 'Sale',
            status: 'posted',
            lines: [
              { account_number: '1510', debit_amount: 1250, credit_amount: 0, line_description: null, cost_center: null, project: null },
              { account_number: '3001', debit_amount: 0, credit_amount: 1000, line_description: null, cost_center: null, project: null },
              { account_number: '2611', debit_amount: 0, credit_amount: 250, line_description: null, cost_center: null, project: null },
            ],
          },
        ],
        error: null,
      },
      { data: [], error: null },
      { data: [], error: null },
      { data: [], error: null }, // RPC fallback
    ]

    const output = await generateSIEExport(supabase, 'company-1', baseOptions)

    // Account 1510 (class 1) → #UB, balance = 1250 - 0 = 1250
    expect(output).toContain('#UB 0 1510 1250.00')
    // Account 2611 (class 2) → #UB, balance = 0 - 250 = -250
    expect(output).toContain('#UB 0 2611 -250.00')
    // Account 3001 (class 3) → #RES, balance = 0 - 1000 = -1000
    expect(output).toContain('#RES 0 3001 -1000.00')
  })

  it('escapes quotes in descriptions', async () => {
    results = [
      { data: { id: 'period-1', period_start: '2024-01-01', period_end: '2024-12-31' }, error: null },
      { data: null, error: null }, // prevPeriod
      { data: [], error: null },
      {
        data: [
          {
            id: 'e1',
            entry_date: '2024-01-15',
            voucher_number: 1,
            voucher_series: 'A',
            description: 'Invoice for "consulting"',
            status: 'posted',
            lines: [
              { account_number: '1930', debit_amount: 100, credit_amount: 0, line_description: null, cost_center: null, project: null },
              { account_number: '3001', debit_amount: 0, credit_amount: 100, line_description: null, cost_center: null, project: null },
            ],
          },
        ],
        error: null,
      },
      { data: [], error: null },
      { data: [], error: null },
      { data: [], error: null }, // RPC fallback
    ]

    const output = await generateSIEExport(supabase, 'company-1', baseOptions)

    expect(output).toContain('#VER "A" 1 20240115 "Invoice for \\"consulting\\""')
  })

  it('uses \\r\\n line endings', async () => {
    results = [
      { data: { id: 'period-1', period_start: '2024-01-01', period_end: '2024-12-31' }, error: null },
      { data: null, error: null }, // prevPeriod
      { data: [], error: null },
      { data: [], error: null },
      { data: [], error: null },
      { data: [], error: null },
      { data: [], error: null }, // RPC fallback
    ]

    const output = await generateSIEExport(supabase, 'company-1', baseOptions)

    // Every line should end with \r\n
    expect(output).toContain('\r\n')
    // Should not have bare \n (that isn't preceded by \r)
    const lines = output.split('\r\n')
    for (const line of lines.slice(0, -1)) {
      expect(line).not.toContain('\n')
    }
    // File should end with \r\n
    expect(output.endsWith('\r\n')).toBe(true)
  })

  it('produces no #VER lines when no entries exist', async () => {
    results = [
      { data: { id: 'period-1', period_start: '2024-01-01', period_end: '2024-12-31' }, error: null },
      { data: null, error: null }, // prevPeriod
      { data: [], error: null },
      { data: [], error: null },
      { data: [], error: null },
      { data: [], error: null },
      { data: [], error: null }, // RPC fallback
    ]

    const output = await generateSIEExport(supabase, 'company-1', baseOptions)

    expect(output).not.toContain('#VER')
    expect(output).not.toContain('#TRANS')
  })

  it('produces no #DIM lines when no dimensions exist', async () => {
    results = [
      { data: { id: 'period-1', period_start: '2024-01-01', period_end: '2024-12-31' }, error: null },
      { data: null, error: null }, // prevPeriod
      { data: [], error: null },
      { data: [], error: null },
      { data: [], error: null },
      { data: [], error: null },
      { data: [], error: null }, // RPC fallback
    ]

    const output = await generateSIEExport(supabase, 'company-1', baseOptions)

    expect(output).not.toContain('#DIM')
    expect(output).not.toContain('#OBJEKT')
  })

  it('emits #IB from compute_prior_opening_balances_snapshot RPC fallback when opening_balance_entry_id is null', async () => {
    // Reproduces the user-reported bug: after a multi-year SIE import the
    // continuation-import guard intentionally leaves opening_balance_entry_id
    // NULL, and previously the SIE export silently produced zero #IB records,
    // collapsing #UB to current-period movements only. The fix wires SIE
    // export to getOpeningBalances() so the RPC backs up the missing link.
    results = [
      // period — note: no opening_balance_entry_id, so getOpeningBalances
      // falls through to the RPC path
      { data: { id: 'period-1', period_start: '2024-01-01', period_end: '2024-12-31', opening_balance_entry_id: null }, error: null },
      { data: null, error: null }, // prevPeriod
      { data: [], error: null }, // accounts
      { data: [], error: null }, // journal_entries (no movements this period)
      { data: [], error: null }, // cost_centers
      { data: [], error: null }, // projects
      // RPC fallback returns prior IBs derived from historical journal lines
      {
        data: [
          { account_number: '1930', debit: 50000, credit: 0 },
          { account_number: '2440', debit: 0, credit: 50000 },
        ],
        error: null,
      },
    ]

    const output = await generateSIEExport(supabase, 'company-1', baseOptions)

    expect(output).toContain('#IB 0 1930 50000.00')
    expect(output).toContain('#IB 0 2440 -50000.00')
    // UB = IB + period movements (zero this period), so #UB mirrors #IB
    expect(output).toContain('#UB 0 1930 50000.00')
    expect(output).toContain('#UB 0 2440 -50000.00')
  })

  it('reads #IB from explicit opening_balance_entry_id when set', async () => {
    // When opening_balance_entry_id is set, getOpeningBalances uses the
    // journal_entry_lines path instead of the RPC, so the
    // queue here serves the line rows rather than RPC rows.
    results = [
      { data: { id: 'period-1', period_start: '2024-01-01', period_end: '2024-12-31', opening_balance_entry_id: 'ob-entry-1' }, error: null },
      { data: null, error: null }, // prevPeriod
      { data: [], error: null }, // accounts
      { data: [], error: null }, // journal_entries
      { data: [], error: null }, // cost_centers
      { data: [], error: null }, // projects
      // page 1 — explicit OB entry lines
      {
        data: [
          { account_number: '1930', debit_amount: 12000, credit_amount: 0 },
          { account_number: '2440', debit_amount: 0, credit_amount: 12000 },
        ],
        error: null,
      },
    ]

    const output = await generateSIEExport(supabase, 'company-1', baseOptions)

    expect(output).toContain('#IB 0 1930 12000.00')
    expect(output).toContain('#IB 0 2440 -12000.00')
    expect(output).toContain('#UB 0 1930 12000.00')
    expect(output).toContain('#UB 0 2440 -12000.00')
  })

  it('F72 counts the explicit opening voucher once', async () => {
    // When opening_balance_entry_id is set, getOpeningBalances uses the
    // journal_entry_lines path instead of the RPC, so the
    // queue here serves the line rows rather than RPC rows.
    results = [
      { data: { id: 'period-1', period_start: '2024-01-01', period_end: '2024-12-31', opening_balance_entry_id: 'ob-entry-1' }, error: null },
      { data: null, error: null }, // prevPeriod
      { data: [], error: null }, // accounts
      {
        data: [
          { id: 'ob-entry-1', source_type: 'opening_balance', description: 'Opening voucher', entry_date: '2024-01-01', voucher_number: 1,
            lines: [{ account_number: '1930', debit_amount: 750, credit_amount: 0 }, { account_number: '2440', debit_amount: 0, credit_amount: 750 }] },
          { id: 'closed', source_type: 'year_end', description: 'Old closing', entry_date: '2024-12-31', voucher_number: 3, lines: [] },
          { id: 'undo', source_type: 'storno', reverses_id: 'closed', description: 'Undo closing', entry_date: '2024-12-31', voucher_number: 4, lines: [] },
          { id: 'movement', description: 'Sale', entry_date: '2024-06-01', voucher_number: 2,
            lines: [{ account_number: '1930', debit_amount: 150, credit_amount: 0 }, { account_number: '3001', debit_amount: 0, credit_amount: 150 }] },
        ], error: null,
      },
      { data: [], error: null }, // cost_centers
      { data: [], error: null }, // projects
      // page 1 — explicit OB entry lines
      {
        data: [
          { account_number: '1930', debit_amount: 750, credit_amount: 0 },
          { account_number: '2440', debit_amount: 0, credit_amount: 750 },
        ],
        error: null,
      },
    ]

    const output = await generateSIEExport(supabase, 'company-1', { ...baseOptions, exclude_year_end_closing: true })

    expect(output).not.toContain('Undo closing')
    expect(output).not.toContain('Old closing')
    expect(output).not.toContain('Opening voucher')
    expect(output).toContain('#IB 0 1930 750.00')
    expect(output).toContain('#IB 0 2440 -750.00')
    expect(output).toContain('#UB 0 1930 900.00')
    expect(output).toContain('#UB 0 2440 -750.00')
  })

  it('emits #KTYP derived from the BAS class', async () => {
    results = [
      { data: { id: 'period-1', period_start: '2024-01-01', period_end: '2024-12-31' }, error: null },
      { data: null, error: null }, // prevPeriod
      {
        data: [
          { account_number: '1930', account_name: 'Företagskonto', sru_code: null },
          { account_number: '2440', account_name: 'Leverantörsskulder', sru_code: null },
          { account_number: '3001', account_name: 'Försäljning', sru_code: null },
          { account_number: '8310', account_name: 'Ränteintäkter', sru_code: null },
          { account_number: '8410', account_name: 'Räntekostnader', sru_code: null },
          { account_number: '5010', account_name: 'Lokalhyra', sru_code: null },
        ],
        error: null,
      },
      { data: [], error: null }, // journal_entries
      { data: [], error: null }, // cost_centers
      { data: [], error: null }, // projects
      { data: [], error: null }, // RPC fallback
    ]

    const output = await generateSIEExport(supabase, 'company-1', baseOptions)

    expect(output).toContain('#KTYP 1930 T')
    expect(output).toContain('#KTYP 2440 S')
    expect(output).toContain('#KTYP 3001 I')
    expect(output).toContain('#KTYP 5010 K')
    expect(output).toContain('#KTYP 8310 I')
    expect(output).toContain('#KTYP 8410 K')
  })

  it('emits #UB -1 / #RES -1 when a prior period exists, and the export reparses cleanly', async () => {
    results = [
      { data: { id: 'period-1', period_start: '2024-01-01', period_end: '2024-12-31' }, error: null },
      // prevPeriod exists → #RAR -1 + prior balances
      { data: { id: 'period-0', period_start: '2023-01-01', period_end: '2023-12-31' }, error: null },
      {
        data: [{ account_number: '1930', account_name: 'Företagskonto', sru_code: null }],
        error: null,
      },
      // journal_entries current period — one voucher with non-standard dim 8
      {
        data: [
          {
            id: 'je-1',
            voucher_series: 'A',
            voucher_number: 1,
            entry_date: '2024-02-15',
            description: 'Hyra',
            lines: [
              {
                account_number: '5010',
                debit_amount: 1000,
                credit_amount: 0,
                line_description: null,
                cost_center: '100',
                project: 'P1',
                dimensions: { '1': '100', '6': 'P1', '8': 'E7' },
              },
              {
                account_number: '1930',
                debit_amount: 0,
                credit_amount: 1000,
                line_description: null,
                cost_center: null,
                project: null,
                dimensions: null,
              },
            ],
          },
        ],
        error: null,
      },
      { data: [{ code:'100', name:'Kostnadsställe' }], error: null },
      { data: [{ code:'P1', name:'Projekt' }], error: null },
      // compute_prior_opening_balances_snapshot RPC → IB 0 (= UB -1 by continuity)
      { data: [{ account_number: '1930', debit: 5000, credit: 0 }], error: null },
      { data: { row_count: 2, movements: { '3001': '-8000.00', '4010': '0.22' } }, error: null },
    ]

    const output = await generateSIEExport(supabase, 'company-1', baseOptions)

    expect(supabase.rpc).toHaveBeenLastCalledWith('sie_comparative_result', {
      p_company_id: 'company-1',
      p_fiscal_period_id: 'period-0',
    })
    expect(output).toContain('#RES -1 4010 0.22')
    expect(output).toContain('#RAR -1 20230101 20231231')
    expect(output).toContain('#UB -1 1930 5000.00')
    expect(output).toContain('#RES -1 3001 -8000.00')
    // The extra dimension is declared (I22)…
    expect(output).toContain('#DIM 8 "Dimension 8"')
    expect(output).toContain('#OBJEKT 8 "E7" "E7"')
    // …and the full dimension list (incl. non-standard dim 8) survives export.
    expect(output).toContain('{1 "100" 6 "P1" 8 "E7"}')

    // Roundtrip: the exported file parses without errors and preserves the
    // dimension pairs on the voucher line.
    const reparsed = parseSIEFile(output)
    expect(reparsed.issues.filter((i) => i.severity === 'error')).toEqual([])
    expect(reparsed.vouchers).toHaveLength(1)
    expect(reparsed.vouchers[0].lines[0].objectList).toEqual([
      { dimension: '1', code: '100' },
      { dimension: '6', code: 'P1' },
      { dimension: '8', code: 'E7' },
    ])
    expect(reparsed.header.fiscalYears).toHaveLength(2)
  })

  it.each([
    null,
    { row_count: 2, movements: { 3001: '-1.00' } },
    { row_count: 1, movements: { 3001: 'NaN' } },
    { row_count: 1, movements: { 3001: null } },
    { row_count: 1, movements: { 1930: '1' } },
  ])('refuses incomplete or malformed comparative results %#', async (data) => {
    results = [
      { data: { id: 'period-1', period_start: '2024-01-01', period_end: '2024-12-31' } },
      { data: { id: 'period-0', period_start: '2023-01-01', period_end: '2023-12-31' } },
      ...Array.from({ length: 5 }, () => ({ data: [] })),
      { data },
    ]
    await expect(generateSIEExport(supabase, 'company-1', baseOptions)).rejects.toThrow(/jämförelsesaldo/)
  })

  it('starts comparative results before the opening balance scan finishes', async () => {
    results = [
      { data: { id: 'period-1', period_start: '2024-01-01', period_end: '2024-12-31' } },
      { data: { id: 'period-0', period_start: '2023-01-01', period_end: '2023-12-31' } },
      ...Array.from({ length: 4 }, () => ({ data: [] })),
    ]
    const opening = makeBuilder()
    let finished = false
    let overlapped = false
    opening.then = async (resolve: (page: unknown) => void) => {
      await Promise.resolve()
      finished = true
      resolve({ data: [], error: null })
    }
    supabase.rpc.mockImplementation((name: string) => {
      if (name === 'compute_prior_opening_balances_snapshot') return opening
      expect(name).toBe('sie_comparative_result')
      overlapped = !finished
      return Promise.resolve({ data: { row_count: 1, movements: { 3001: '-1.00' } } })
    })
    const output = await generateSIEExport(supabase, 'company-1', baseOptions)
    expect(output).toContain('#RES -1 3001 -1.00')
    expect(overlapped).toBe(true)
  })

  it('exports 7000 comparative accounts once and 1001 opening balances without truncation', async () => {
    const balances = Array.from({ length: 1000 }, (_, i) => ({ account_number: String(1000+i), debit: 1, credit: 0 }))
    const movements = Object.fromEntries(Array.from({ length: 7000 }, (_, i) => [String(3000+i), '-0.01']))
    results = [
      { data: { id: 'period-1', period_start: '2024-01-01', period_end: '2024-12-31' } },
      { data: { id: 'period-0', period_start: '2023-01-01', period_end: '2023-12-31' } },
      ...Array.from({ length: 4 }, () => ({ data: [] })),
      { data: [...balances, { account_number: '2440', debit: 0, credit: 1000 }] },
      { data: { row_count: 7000, movements } },
    ]
    const output = await generateSIEExport(supabase, 'company-1', baseOptions)
    expect(output.match(/#RES -1 /g)).toHaveLength(7000)
    expect(output.match(/#UB -1 /g)).toHaveLength(1001)
    expect(output).toContain('#RES -1 9999 -0.01')
    expect(output).toContain('#IB 0 2440 -1000.00')
  })

  it('reads past the embedded row limit and the first dimension page', async () => {
    const lines = Array.from({ length: 1000 }, () => ({ account_number: '1930', debit_amount: 1, credit_amount: 0 }))
    results = [
      { data: { id: 'period-1', period_start: '2024-01-01', period_end: '2024-12-31' } },
      { data: null }, { data: [] },
      { data: [{ id: 'voucher', description: 'Wide', voucher_number: 1, entry_date: '2024-02-01', lines, line_count: [{ count: 1001 }] }] },
      { data: lines, count: 1001 }, { data: [{ account_number: '3001', debit_amount: 0, credit_amount: 1000 }], count: 1001 },
      { data: Array.from({ length: 1000 }, (_, i) => ({ code: String(i), name: 'Cost center' })), count: 1001 },
      { data: [{ code: '1000', name: 'Last' }], count: 1001 }, { data: [] }, { data: [] },
    ]
    const output = await generateSIEExport(supabase, 'company-1', baseOptions)
    expect(output.match(/#TRANS /g)).toHaveLength(1001)
    expect(output).toContain('#OBJEKT 1 "1000" "Last"')
    expect(output).toContain('#RES 0 3001 -1000.00')
  })

  it.each([{ message: 'timeout' }, null])('refuses a failed or missing second dimension page %#', async error => {
    results = [
      { data: { id: 'period-1', period_start: '2024-01-01', period_end: '2024-12-31' } },
      { data: null }, { data: [] }, { data: [] },
      { data: Array.from({ length: 1000 }, (_, i) => ({ code: String(i), name: 'Cost center' })), count: 1001 },
      { data: null, error },
    ]
    await expect(generateSIEExport(supabase, 'company-1', baseOptions)).rejects.toThrow(/timeout|Svaret saknar registerdata/)
  })

  it('stops when the opening balance RPC response body is missing', async () => {
    results = [
      { data: { id: 'period-1', period_start: '2024-01-01', period_end: '2024-12-31' } },
      { data: null }, ...Array.from({ length: 4 }, () => ({ data: [] })), { data: null },
    ]
    await expect(generateSIEExport(supabase, 'company-1', baseOptions)).rejects.toThrow(/ingående balans/)
  })

  it('refuses an incomplete voucher instead of exporting unbalanced TRANS rows', async () => {
    results = [
      { data: { id: 'period-1', period_start: '2024-01-01', period_end: '2024-12-31' } },
      { data: null }, { data: [] },
      { data: [{ id: 'voucher', lines: [{ account_number: '1930', debit_amount: 1, credit_amount: 0 }] }] },
    ]
    await expect(generateSIEExport(supabase, 'company-1', baseOptions)).rejects.toThrow(/obalanserad/)
  })

  it('fails closed when the prior-year entries fetch errors (I23)', async () => {
    // A failure to read the prior year's movements must block the export
    // instead of emitting a seemingly-valid file with missing #RES -1.
    results = [
      { data: { id: 'period-1', period_start: '2024-01-01', period_end: '2024-12-31' }, error: null },
      { data: { id: 'period-0', period_start: '2023-01-01', period_end: '2023-12-31' }, error: null }, // prevPeriod
      { data: [], error: null }, // accounts
      { data: [], error: null }, // journal_entries current period
      { data: [], error: null }, // cost_centers
      { data: [], error: null }, // projects
      { data: [], error: null }, // RPC fallback (empty IB)
      { data: null, error: { message: 'statement timeout' } }, // prior-year entries fetch fails
    ]

    await expect(generateSIEExport(supabase, 'company-1', baseOptions))
      .rejects.toThrow(/föregående års verifikationer kunde inte läsas.*statement timeout/)
  })
})

describe('encodeSieToPc8 (I20)', () => {
  it('encodes Swedish characters as real CP437 bytes, byte for byte', () => {
    // The file declares #FORMAT PC8 — the bytes on the wire must BE CP437.
    // Shipping UTF-8 under a PC8 declaration breaks å/ä/ö in every
    // conforming importer.
    const bytes = encodeSieToPc8('åäöÅÄÖ')
    expect(Array.from(bytes)).toEqual([0x86, 0x84, 0x94, 0x8f, 0x8e, 0x99])
  })

  it('passes ASCII through unchanged', () => {
    const content = '#FLAGGA 0\r\n#SIETYP 4'
    const bytes = encodeSieToPc8(content)
    expect(Array.from(bytes)).toEqual(content.split('').map((c) => c.charCodeAt(0)))
  })

  it('encodes a realistic SIE line with mixed ASCII and Swedish characters', () => {
    const bytes = encodeSieToPc8('#KONTO 1930 "Företagskonto"')
    // "F" then ö (CP437 0x94) then "retagskonto"
    const expected = [
      ...'#KONTO 1930 "F'.split('').map((c) => c.charCodeAt(0)),
      0x94,
      ...'retagskonto"'.split('').map((c) => c.charCodeAt(0)),
    ]
    expect(Array.from(bytes)).toEqual(expected)
  })

  it('replaces characters without a CP437 representation with "?"', () => {
    const bytes = encodeSieToPc8('a€b')
    expect(Array.from(bytes)).toEqual([0x61, 0x3f, 0x62])
  })
})
