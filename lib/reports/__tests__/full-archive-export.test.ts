/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import JSZip from 'jszip'
import { createHash } from 'node:crypto'
import { calculateVatDeclaration } from '../vat-declaration'
import { generateFullArchive, estimateArchiveSize } from '../full-archive-export'
import { createQueuedMockSupabase } from '@/tests/helpers'
import { getAuditLog } from '@/lib/core/audit/audit-service'

vi.mock('../sie-export', () => ({
  generateSIEExport: vi.fn().mockResolvedValue('#FLAGGA 0\n#PROGRAM "ERPBase"'),
}))

vi.mock('../trial-balance', () => ({
  generateTrialBalance: vi.fn().mockResolvedValue({
    rows: [], totalDebit: 0, totalCredit: 0, isBalanced: true,
  }),
}))

vi.mock('../income-statement', () => ({
  generateIncomeStatement: vi.fn().mockResolvedValue({
    sections: [], netResult: 0, period: { start: '2024-01-01', end: '2024-12-31' },
  }),
}))

vi.mock('../balance-sheet', () => ({
  generateBalanceSheet: vi.fn().mockResolvedValue({
    asset_sections: [], equity_liability_sections: [],
    total_assets: 0, total_equity_liabilities: 0,
    period: { start: '2024-01-01', end: '2024-12-31' },
  }),
}))

vi.mock('../general-ledger', () => ({
  generateGeneralLedger: vi.fn().mockResolvedValue({
    accounts: [], period: { start: '2024-01-01', end: '2024-12-31' },
  }),
}))

vi.mock('../journal-register', () => ({
  generateJournalRegister: vi.fn().mockResolvedValue({
    entries: [], total_entries: 0, total_debit: 0, total_credit: 0,
    period: { start: '2024-01-01', end: '2024-12-31' },
  }),
}))

vi.mock('../vat-declaration', () => ({
  calculateVatDeclaration: vi.fn().mockResolvedValue({
    period: { type: 'yearly', year: 2024, period: 1, start: '2024-01-01', end: '2024-12-31' },
    rutor: {
      ruta05: 0, ruta06: 0, ruta07: 0,
      ruta10: 0, ruta11: 0, ruta12: 0,
      ruta39: 0, ruta40: 0, ruta48: 0, ruta49: 0,
    },
    invoiceCount: 0, transactionCount: 0,
    breakdown: {
      invoices: { ruta05: 0, ruta06: 0, ruta07: 0, ruta10: 0, ruta11: 0, ruta12: 0, ruta39: 0, ruta40: 0, base25: 0, base12: 0, base6: 0 },
      transactions: { ruta48: 0 },
      receipts: { ruta48: 0 },
    },
  }),
}))

vi.mock('@/lib/core/audit/audit-service', () => ({
  getAuditLog: vi.fn().mockResolvedValue({ data: [], count: 0 }),
}))

const mockGetAuditLog = vi.mocked(getAuditLog)

const testBlobHash = createHash('sha256').update('test').digest('hex')

const COMPANY_ROW = {
  company_name: 'Test AB',
  org_number: '5566778899',
  moms_period: 'quarterly',
}

const PERIOD_2024 = {
  id: 'period-2024',
  period_start: '2024-01-01',
  period_end: '2024-12-31',
  opening_balance_entry_id: null,
}

const PERIOD_2023 = {
  id: 'period-2023',
  period_start: '2023-01-01',
  period_end: '2023-12-31',
  opening_balance_entry_id: null,
}

describe('generateFullArchive', () => {
  let supabase: ReturnType<typeof createQueuedMockSupabase>['supabase']
  let enqueueMany: ReturnType<typeof createQueuedMockSupabase>['enqueueMany']

  beforeEach(() => {
    vi.clearAllMocks()
    mockGetAuditLog.mockResolvedValue({ data: [], count: 0 })
    const mock = createQueuedMockSupabase()
    supabase = mock.supabase
    // The remaining unseeded registers are empty arrays in a healthy response.
    enqueueMany = rows => mock.enqueueMany([
      ...rows.map(row => ({ count: Array.isArray(row.data) ? row.data.length : null, ...row })),
      ...Array.from({ length: 20 }, () => ({ data: [], count: 0 })),
    ])
  })

  describe('scope: period', () => {
    it('keeps the original declaration and warns about unresolved EU accounts', async () => {
      const declaration = { reconciliation: { eu_accounts_to_review: ['3107', '3109'], rutor_match_gl: false } }
      vi.mocked(calculateVatDeclaration).mockResolvedValueOnce(declaration as any)
      enqueueMany([{ data: COMPANY_ROW }, { data: PERIOD_2024 }, { data: [] }])
      const zip = await JSZip.loadAsync(await generateFullArchive(supabase as any, 'company-1', {
        scope: 'period', period_id: PERIOD_2024.id,
      }))
      expect(JSON.parse(await zip.file('rapporter/momsdeklaration.json')!.async('string'))).toEqual(declaration)
      expect(await zip.file('rapporter/momsdeklaration-kontroll.txt')!.async('string')).toMatch(/3107, 3109.*ruta 38/)
    })

    it('generates a ZIP with expected file structure', async () => {
      enqueueMany([
        { data: COMPANY_ROW }, // company_settings
        { data: PERIOD_2024 }, // fiscal_periods (single)
        { data: [] }, // document_attachments
      ])

      const buffer = await generateFullArchive(supabase as any, 'company-1', {
        scope: 'period',
        period_id: PERIOD_2024.id,
      })

      const zip = await JSZip.loadAsync(buffer)

      expect(zip.file('bokforing.se')).not.toBeNull()
      expect(zip.file('rapporter/saldobalans.json')).not.toBeNull()
      expect(zip.file('rapporter/resultatrakning.json')).not.toBeNull()
      expect(zip.file('rapporter/balansrakning.json')).not.toBeNull()
      expect(zip.file('rapporter/huvudbok.json')).not.toBeNull()
      expect(zip.file('rapporter/grundbok.json')).not.toBeNull()
      expect(zip.file('rapporter/momsdeklaration.json')).not.toBeNull()
      expect(zip.file('rapporter/momsdeklaration-kontroll.txt')).toBeNull()
      expect(zip.file('dokument/manifest.json')).not.toBeNull()
      expect(zip.file('revision/behandlingshistorik.json')).not.toBeNull()
      expect(zip.file('revision/systemdokumentation.json')).not.toBeNull()
    })

    it('handles missing documents gracefully', async () => {
      enqueueMany([
        { data: COMPANY_ROW },
        { data: PERIOD_2024 },
        {
          data: [
            {
              id: 'doc-1',
              file_name: 'receipt.pdf',
              storage_path: 'documents/user-1/receipt.pdf',
              journal_entry_id: 'entry-1',
              journal_entries: {
                voucher_number: 17,
                voucher_series: 'A',
                entry_date: '2024-03-15',
              },
            },
          ],
        },
        { data: [{ id: 'entry-1', fiscal_period_id: PERIOD_2024.id }] },
      ])

      supabase.storage.from = vi.fn().mockReturnValue({
        download: vi.fn().mockResolvedValue({
          data: null,
          error: { message: 'File not found' },
        }),
      })

      const buffer = await generateFullArchive(supabase as any, 'company-1', {
        scope: 'period',
        period_id: PERIOD_2024.id,
      })

      const zip = await JSZip.loadAsync(buffer)
      const manifestFile = zip.file('dokument/manifest.json')
      expect(manifestFile).not.toBeNull()

      const manifest = JSON.parse(await manifestFile!.async('text'))
      expect(manifest).toHaveLength(1)
      expect(manifest[0].status).toBe('error')
      expect(manifest[0].error).toBe('File not found')
      expect(manifest[0].fiscal_period_id).toBe(PERIOD_2024.id)
      // New manifest fields populated even on error (path is computed before download)
      expect(manifest[0].voucher_number).toBe('A17')
      expect(manifest[0].entry_date).toBe('2024-03-15')
      expect(manifest[0].zip_path).toBe('dokument/2024/A17_receipt.pdf')
    })

    it('skips documents when include_documents is false', async () => {
      enqueueMany([
        { data: COMPANY_ROW },
        { data: PERIOD_2024 },
      ])

      const buffer = await generateFullArchive(supabase as any, 'company-1', {
        scope: 'period',
        period_id: PERIOD_2024.id,
        include_documents: false,
      })

      const zip = await JSZip.loadAsync(buffer)

      expect(zip.file('dokument/manifest.json')).toBeNull()
      expect(zip.file('bokforing.se')).not.toBeNull()
      expect(zip.file('revision/behandlingshistorik.json')).not.toBeNull()
    })

    it('throws when fiscal period not found', async () => {
      enqueueMany([
        { data: COMPANY_ROW },
        { data: null },
      ])

      await expect(
        generateFullArchive(supabase as any, 'company-1', {
          scope: 'period',
          period_id: 'nonexistent',
        })
      ).rejects.toThrow('Fiscal period not found')
    })

    it('filters audit trail by period dates', async () => {
      enqueueMany([
        { data: COMPANY_ROW },
        { data: PERIOD_2024 },
        { data: [] },
      ])

      await generateFullArchive(supabase as any, 'company-1', {
        scope: 'period',
        period_id: PERIOD_2024.id,
      })

      expect(mockGetAuditLog).toHaveBeenCalledWith(
        expect.anything(),
        'company-1',
        expect.objectContaining({
          from_date: PERIOD_2024.period_start,
          to_date: `${PERIOD_2024.period_end}T23:59:59.999Z`,
        })
      )
    })
  })

  describe('scope: all', () => {
    it('generates per-period SIE files and report subfolders', async () => {
      enqueueMany([
        { data: COMPANY_ROW },
        { data: [PERIOD_2023, PERIOD_2024] }, // fiscal_periods (list for fetchAllPeriods)
        { data: [] }, // document_attachments
      ])

      const buffer = await generateFullArchive(supabase as any, 'company-1', {
        scope: 'all',
      })

      const zip = await JSZip.loadAsync(buffer)

      expect(zip.file('sie/2023-01-01_2023-12-31.se')).not.toBeNull()
      expect(zip.file('sie/2024-01-01_2024-12-31.se')).not.toBeNull()
      expect(zip.file('rapporter/2023-01-01_2023-12-31/saldobalans.json')).not.toBeNull()
      expect(zip.file('rapporter/2024-01-01_2024-12-31/saldobalans.json')).not.toBeNull()
      expect(zip.file('revision/behandlingshistorik.json')).not.toBeNull()
      expect(zip.file('revision/systemdokumentation.json')).not.toBeNull()
      // No root bokforing.se in all-mode
      expect(zip.file('bokforing.se')).toBeNull()
    })

    it('does not filter audit trail by date in all-mode', async () => {
      enqueueMany([
        { data: COMPANY_ROW },
        { data: [PERIOD_2024] },
        { data: [] },
      ])

      await generateFullArchive(supabase as any, 'company-1', { scope: 'all' })

      const call = mockGetAuditLog.mock.calls[0]
      expect(call[2]).not.toHaveProperty('from_date')
      expect(call[2]).not.toHaveProperty('to_date')
    })

    it('tags each document with its fiscal_period_id across periods', async () => {
      enqueueMany([
        { data: COMPANY_ROW },
        { data: [PERIOD_2023, PERIOD_2024] },
        {
          data: [
            {
              id: 'doc-2023',
              file_name: 'r23.pdf',
              storage_path: 'p/r23.pdf',
              sha256_hash: testBlobHash,
              journal_entry_id: 'e-2023',
              journal_entries: { voucher_number: 7, voucher_series: 'A', entry_date: '2023-06-01' },
            },
            {
              id: 'doc-2024',
              file_name: 'r24.pdf',
              storage_path: 'p/r24.pdf',
              sha256_hash: testBlobHash,
              journal_entry_id: 'e-2024',
              journal_entries: { voucher_number: 12, voucher_series: 'B', entry_date: '2024-08-20' },
            },
          ],
        },
        {
          data: [
            { id: 'e-2023', fiscal_period_id: PERIOD_2023.id },
            { id: 'e-2024', fiscal_period_id: PERIOD_2024.id },
          ],
        },
      ])

      const buffer = await generateFullArchive(supabase as any, 'company-1', {
        scope: 'all',
      })

      const zip = await JSZip.loadAsync(buffer)
      const manifestFile = zip.file('dokument/manifest.json')
      expect(manifestFile).not.toBeNull()

      const manifest = JSON.parse(await manifestFile!.async('text'))
      expect(manifest).toHaveLength(2)
      const byId = Object.fromEntries(
        (
          manifest as Array<{
            document_id: string
            fiscal_period_id: string | null
            voucher_number: string | null
            zip_path: string | null
          }>
        ).map((m) => [m.document_id, m])
      )
      expect(byId['doc-2023'].fiscal_period_id).toBe(PERIOD_2023.id)
      expect(byId['doc-2024'].fiscal_period_id).toBe(PERIOD_2024.id)
      expect(byId['doc-2023'].voucher_number).toBe('A7')
      expect(byId['doc-2024'].voucher_number).toBe('B12')
      expect(byId['doc-2023'].zip_path).toBe('dokument/2023/A7_r23.pdf')
      expect(byId['doc-2024'].zip_path).toBe('dokument/2024/B12_r24.pdf')

      // Files actually written under the new path
      expect(zip.file('dokument/2023/A7_r23.pdf')).not.toBeNull()
      expect(zip.file('dokument/2024/B12_r24.pdf')).not.toBeNull()
    })

    it('routes draft entries and orphans to dokument/_okopplade and disambiguates collisions', async () => {
      enqueueMany([
        { data: COMPANY_ROW },
        { data: [PERIOD_2024] },
        {
          data: [
            // Draft entry — journal_entry_id present but voucher_number is null
            {
              id: 'doc-draft',
              file_name: 'invoice.pdf',
              storage_path: 'p/invoice.pdf',
              sha256_hash: testBlobHash,
              journal_entry_id: 'e-draft',
              journal_entries: { voucher_number: null, voucher_series: 'A', entry_date: null },
            },
            // Two posted docs that collide on the same voucher+filename
            {
              id: 'doc-collide-1234abcd-ee',
              file_name: 'kvitto.pdf',
              storage_path: 'p/kvitto-1.pdf',
              sha256_hash: testBlobHash,
              journal_entry_id: 'e-posted',
              journal_entries: { voucher_number: 5, voucher_series: 'A', entry_date: '2024-05-01' },
            },
            {
              id: 'doc-collide-5678efgh-ff',
              file_name: 'kvitto.pdf',
              storage_path: 'p/kvitto-2.pdf',
              sha256_hash: testBlobHash,
              journal_entry_id: 'e-posted',
              journal_entries: { voucher_number: 5, voucher_series: 'A', entry_date: '2024-05-01' },
            },
          ],
        },
        // entryIdToPeriodId map — draft and posted both resolve to PERIOD_2024
        {
          data: [
            { id: 'e-draft', fiscal_period_id: PERIOD_2024.id },
            { id: 'e-posted', fiscal_period_id: PERIOD_2024.id },
          ],
        },
      ])

      const buffer = await generateFullArchive(supabase as any, 'company-1', {
        scope: 'all',
      })

      const zip = await JSZip.loadAsync(buffer)
      const manifest = JSON.parse(await zip.file('dokument/manifest.json')!.async('text')) as Array<{
        document_id: string
        voucher_number: string | null
        zip_path: string | null
      }>
      const byId = Object.fromEntries(manifest.map((m) => [m.document_id, m]))

      // Draft -> _okopplade, no voucher prefix
      expect(byId['doc-draft'].voucher_number).toBeNull()
      expect(byId['doc-draft'].zip_path).toBe('dokument/_okopplade/invoice.pdf')

      // First posted doc gets the canonical path
      expect(byId['doc-collide-1234abcd-ee'].zip_path).toBe('dokument/2024/A5_kvitto.pdf')
      // Second posted doc gets the id-suffix disambiguation before the extension
      expect(byId['doc-collide-5678efgh-ff'].zip_path).toBe(
        'dokument/2024/A5_kvitto_doc-coll.pdf'
      )

      // Both files exist in the ZIP
      expect(zip.file('dokument/_okopplade/invoice.pdf')).not.toBeNull()
      expect(zip.file('dokument/2024/A5_kvitto.pdf')).not.toBeNull()
      expect(zip.file('dokument/2024/A5_kvitto_doc-coll.pdf')).not.toBeNull()
    })

    it('F68 preserves three attachments whose short UUIDs and names coincide', async () => {
      const docs = ['1', '2', '3'].map(value => ({
        id: 'aabbccdd-' + value, file_name: 'År.pdf', storage_path: value,
        file_size_bytes: 1, sha256_hash: createHash('sha256').update(value).digest('hex'),
        journal_entry_id: 'entry',
        journal_entries: { voucher_number: 1, voucher_series: 'A', entry_date: '2024-01-02' },
      }))
      enqueueMany([{ data: COMPANY_ROW }, { data: [PERIOD_2024] }, { data: docs },
        { data: [{ id: 'entry', fiscal_period_id: PERIOD_2024.id }] }])
      supabase.storage.from = vi.fn().mockReturnValue({
        download: async (path: string) => ({ data: new Blob([path]), error: null }),
      })
      const zip = await JSZip.loadAsync(await generateFullArchive(supabase as any, 'company-1', { scope: 'all' }), { checkCRC32: true })
      const manifest = JSON.parse(await zip.file('dokument/manifest.json')!.async('text'))
      expect(manifest).toHaveLength(3)
      for (const row of manifest) {
        expect(await zip.file(row.zip_path)!.async('text')).toBe(row.storage_path)
      }
    })

    it.each([
      { file_size_bytes: 3, sha256_hash: testBlobHash },
      { file_size_bytes: 4, sha256_hash: '0'.repeat(64) },
    ])('F68 stops a full archive on a changed attachment %o', async metadata => {
      enqueueMany([{ data: COMPANY_ROW }, { data: [PERIOD_2024] },
        { data: [{ id: 'doc', file_name: 'file.txt', storage_path: 'p', journal_entry_id: 'e', ...metadata }] },
        { data: [{ id: 'e', fiscal_period_id: PERIOD_2024.id }] }])
      await expect(generateFullArchive(supabase as any, 'company-1', { scope: 'all' })).rejects.toThrow('Alla dokument')
    })

    it.each([
      'customers', 'suppliers', 'invoices', 'invoice_items', 'invoice_payments', 'supplier_invoices',
      'supplier_invoice_items', 'receipts', 'receipt_line_items', 'transactions', 'mapping_rules',
      'categorization_templates', 'bank_file_imports', 'company_settings',
    ])('F17 reads every page of data/%s.json even under a lower server cap', async table => {
      const mock = createQueuedMockSupabase()
      if (table === 'company_settings') mock.enqueueFor('company_settings', { data: COMPANY_ROW })
      else mock.enqueue({ data: COMPANY_ROW })
      mock.enqueueMany([{ data: [PERIOD_2024], count: 1 },
        ...Array.from({ length: 24 }, () => ({ data: [], count: 0 }))])
      for (const id of ['a', 'b']) mock.enqueueFor(table, { data: [{ id }], count: 2 })
      const zip = await JSZip.loadAsync(await generateFullArchive(mock.supabase as any, 'company-1', { scope: 'all' }))
      expect(JSON.parse(await zip.file('data/' + table + '.json')!.async('text'))).toEqual([{ id: 'a' }, { id: 'b' }])
    })

    it('F17 reads archive audit entries beyond a short first page', async () => {
      enqueueMany([{ data: COMPANY_ROW }, { data: [PERIOD_2024] }])
      mockGetAuditLog.mockResolvedValueOnce({ data: [{ id: 'a' }] as any, count: 2 })
        .mockResolvedValueOnce({ data: [{ id: 'b' }] as any, count: 2 })
      const zip = await JSZip.loadAsync(await generateFullArchive(supabase as any, 'company-1', { scope: 'all' }))
      expect(JSON.parse(await zip.file('revision/behandlingshistorik.json')!.async('text'))).toEqual([{ id: 'a' }, { id: 'b' }])
      expect(mockGetAuditLog.mock.calls[1][2]).toMatchObject({ pageSize: 1, page: 2 })
    })

    it('F17 preserves both fiscal years, account numbers and voucher series with a one-row server cap', async () => {
      const mock = createQueuedMockSupabase()
      mock.enqueueMany([{ data: COMPANY_ROW }, ...Array.from({ length: 24 }, () => ({ data: [], count: 0 }))])
      for (const [index, period] of [PERIOD_2023, PERIOD_2024].entries()) {
        mock.enqueueFor('fiscal_periods', { data: [period], count: 2 })
        mock.enqueueFor('chart_of_accounts', { data: [{ account_number: String(1900 + index) }], count: 2 })
        mock.enqueueFor('voucher_sequences', { data: [{ fiscal_period_id: period.id, voucher_series: 'A', last_number: 1 }], count: 2 })
      }
      const zip = await JSZip.loadAsync(await generateFullArchive(mock.supabase as any, 'company-1', { scope: 'all' }))
      expect(zip.file('sie/2024-01-01_2024-12-31.se')).not.toBeNull()
      const system = JSON.parse(await zip.file('revision/systemdokumentation.json')!.async('text'))
      expect(system.kontoplan.accounts).toHaveLength(2)
      expect(system.verifikationsserier).toHaveLength(2)
    })

    it.each(['complete', 'changed-count', 'duplicate', 'missing-page', 'missing-count'] as const)(
      'F17 verifies bank transaction pages under a 400-row response cap (%s)', async mode => {
        const mock = createQueuedMockSupabase()
        mock.enqueueMany([{ data: COMPANY_ROW }, { data: [PERIOD_2024], count: 1 },
          ...Array.from({ length: 24 }, () => ({ data: [], count: 0 }))])
        const rows = Array.from({ length: 1001 }, (_, index) => ({
          id: String(index).padStart(6, '0'), date: '2024-01-03', amount: index % 2 ? -25 : 50,
        }))
        const offsets: number[] = []
        const db = {
          ...mock.supabase,
          from(table: string) {
            if (table !== 'transactions') return mock.supabase.from(table)
            const sort: string[] = []
            return {
              select(columns: string, options: unknown) {
                expect([columns, options]).toEqual(['*', { count: 'exact' }])
                return this
              },
              eq(key: string, value: string) {
                expect([key, value]).toEqual(['company_id', 'company-1'])
                return this
              },
              order(key: string, options: unknown) {
                expect(options).toEqual({ ascending: true })
                sort.push(key)
                return this
              },
              range(from: number, to: number) {
                expect(sort).toEqual(['date', 'id'])
                offsets.push(from)
                const start = from === 400 && mode === 'duplicate' ? 399 : from
                const data = rows.slice(start, Math.min(start + 400, to + 1))
                if (from !== 400) return { data, count: rows.length }
                return {
                  data: mode === 'missing-page' ? [] : data,
                  count: mode === 'missing-count' ? null : mode === 'changed-count' ? 1002 : rows.length,
                }
              },
            }
          },
        }
        const buffer = generateFullArchive(db as any, 'company-1', { scope: 'all' })
        if (mode !== 'complete') {
          await expect(buffer).rejects.toThrow(/registerpost/i)
          return
        }
        const zip = await JSZip.loadAsync(await buffer, { checkCRC32: true })
        expect(offsets).toEqual([0, 400, 800])
        const exported = JSON.parse(await zip.file('data/transactions.json')!.async('text'))
        expect(exported).toHaveLength(1001)
        expect(exported).toEqual(rows)
        const manifest = JSON.parse(await zip.file('revision/register.json')!.async('text'))
        expect(manifest).toContainEqual(expect.objectContaining({ file: 'transactions.json', rows: 1001 }))
      },
    )

    it('F68 refuses a missing response body on page two of the chart', async () => {
      // A full first page must trigger another query.
      const mock = createQueuedMockSupabase()
      mock.enqueueMany([{ data: COMPANY_ROW }, { data: [PERIOD_2024], count: 1 }, ...Array.from({ length: 20 }, () => ({ data: [], count: 0 }))])
      mock.enqueueFor('chart_of_accounts', { count: 1001, data: Array.from({ length: 1000 }, (_, i) => ({ account_number: String(1000+i) })) })
      mock.enqueueFor('chart_of_accounts', { data: null })
      await expect(generateFullArchive(mock.supabase as any, 'company-1', { scope: 'all' })).rejects.toThrow('saknar registerdata')
    })

    it('F68 aborts when a VAT report cannot be read', async () => {
      vi.mocked(calculateVatDeclaration).mockRejectedValueOnce(new Error('VAT offline'))
      enqueueMany([{ data: COMPANY_ROW }, { data: [PERIOD_2024] }])
      await expect(generateFullArchive(supabase as any, 'company-1', { scope: 'all' })).rejects.toThrow('VAT offline')
    })

    it('throws when no fiscal periods exist', async () => {
      enqueueMany([
        { data: COMPANY_ROW },
        { data: [] },
      ])

      await expect(
        generateFullArchive(supabase as any, 'company-1', { scope: 'all' })
      ).rejects.toThrow('No fiscal periods found')
    })

    it('F68 refuses an unreadable register instead of exporting an error as JSON', async () => {
      enqueueMany([{ data: COMPANY_ROW }, { data: [PERIOD_2024] }, {data:[]}, {data:[]}, {data:[]},
        { error: {message:'Register offline'}, data:null }])
      await expect(generateFullArchive(supabase as any, 'company-1', {scope:'all'})).rejects.toThrow('Register offline')
    })

    it('includes imported SIE source files and master-data dumps in all-mode', async () => {
      const importRow = {
        id: 'import-1',
        filename: 'original.se',
        file_hash: 'abc123',
        file_storage_path: 'company-1/import-1.se',
        org_number: '5560000000',
        company_name: 'Test AB',
        sie_type: 4,
        fiscal_year_start: '2024-01-01',
        fiscal_year_end: '2024-12-31',
        accounts_count: 42,
        transactions_count: 120,
        status: 'completed',
        fiscal_period_id: PERIOD_2024.id,
        imported_at: '2024-11-01T10:00:00Z',
        created_at: '2024-11-01T09:55:00Z',
      }

      enqueueMany([
        { data: COMPANY_ROW }, // fetchCompany
        { data: [PERIOD_2024] }, // fetchAllPeriods
        { data: [] }, // document_attachments
        { data: [importRow] }, // sie_imports
        { data: [{ id: 'map-1', source_account: '9999', target_account: '1510' }] }, // sie_account_mappings
        { data: [{ id: 'cust-1', name: 'Acme AB' }] }, // customers
        { data: [{ id: 'sup-1', name: 'Supplier AB' }] }, // suppliers
        { data: [{ id: 'inv-1', invoice_number: 'F-001' }] }, // invoices
        { data: [{id:'line',invoice_id:'inv-1',aggregate_parent:{company_id:'company-1'}}] }, // invoice_items
        { data: [] }, // invoice_payments
        { data: [] }, // supplier_invoices
        { data: [] }, // supplier_invoice_items
        { data: [] }, // receipts
        { data: [] }, // receipt_line_items
        { data: [], count: 0 }, // transactions
        { data: [] }, // mapping_rules
        { data: [] }, // categorization_templates
        { data: [] }, // bank_file_imports
        { data: [{ id: 'setting-1', ...COMPANY_ROW }] }, // company_settings
      ])

      const buffer = await generateFullArchive(supabase as any, 'company-1', {
        scope: 'all',
      })
      const zip = await JSZip.loadAsync(buffer)

      const originalFile = zip.file('sie/original/import-1_original.se')
      expect(originalFile).not.toBeNull()

      const manifestFile = zip.file('sie/original/manifest.json')
      expect(manifestFile).not.toBeNull()
      const manifest = JSON.parse(await manifestFile!.async('text'))
      expect(manifest[0].import_id).toBe('import-1')
      expect(manifest[0].status).toBe('downloaded')

      const imports = JSON.parse(await zip.file('sie/imports.json')!.async('text'))
      expect(imports[0].filename).toBe('original.se')
      expect(zip.file('sie/account_mappings.json')).not.toBeNull()

      expect(zip.file('data/customers.json')).not.toBeNull()
      expect(zip.file('data/suppliers.json')).not.toBeNull()
      expect(zip.file('data/invoices.json')).not.toBeNull()
      expect(zip.file('data/invoice_items.json')).not.toBeNull()
      expect(zip.file('data/invoice_payments.json')).not.toBeNull()
      expect(zip.file('data/supplier_invoices.json')).not.toBeNull()
      expect(zip.file('data/supplier_invoice_items.json')).not.toBeNull()
      expect(zip.file('data/receipts.json')).not.toBeNull()
      expect(zip.file('data/receipt_line_items.json')).not.toBeNull()
      expect(zip.file('data/transactions.json')).not.toBeNull()
      expect(zip.file('data/mapping_rules.json')).not.toBeNull()
      expect(zip.file('data/categorization_templates.json')).not.toBeNull()
      expect(zip.file('data/bank_file_imports.json')).not.toBeNull()
      expect(zip.file('data/company_settings.json')).not.toBeNull()

      const customers = JSON.parse(await zip.file('data/customers.json')!.async('text'))
      const register = JSON.parse(await zip.file('revision/register.json')!.async('text'))
      expect(register).toHaveLength(14)
      for (const item of register) {
        const content = await zip.file('data/' + item.file)!.async('text')
        expect(Buffer.byteLength(content)).toBe(item.bytes)
        expect(Array.isArray(JSON.parse(content))).toBe(true)
        expect(JSON.parse(content)).toHaveLength(item.rows)
      }
      expect(JSON.parse(await zip.file('data/invoice_items.json')!.async('text'))).toEqual([{id:'line',invoice_id:'inv-1'}])
      expect(customers).toEqual([{ id: 'cust-1', name: 'Acme AB' }])
    })

    it('skips raw SIE blobs when include_documents is false but keeps metadata', async () => {
      enqueueMany([
        { data: COMPANY_ROW },
        { data: [PERIOD_2024] },
        {
          data: [
            {
              id: 'import-1',
              filename: 'x.se',
              file_hash: 'h',
              file_storage_path: 'company-1/import-1.se',
              status: 'completed',
              imported_at: '2024-11-01T10:00:00Z',
              created_at: '2024-11-01T09:55:00Z',
            },
          ],
        }, // sie_imports
        { data: [] }, // sie_account_mappings
      ])

      const buffer = await generateFullArchive(supabase as any, 'company-1', {
        scope: 'all',
        include_documents: false,
      })
      const zip = await JSZip.loadAsync(buffer)

      expect(zip.file('sie/imports.json')).not.toBeNull()
      expect(zip.file('sie/account_mappings.json')).not.toBeNull()
      expect(zip.file('sie/original/import-1_x.se')).toBeNull()
      expect(zip.file('sie/original/manifest.json')).toBeNull()
      expect(zip.file('data/customers.json')).not.toBeNull()
    })
  })
})

describe('estimateArchiveSize', () => {
  let supabase: ReturnType<typeof createQueuedMockSupabase>['supabase']
  let enqueueMany: ReturnType<typeof createQueuedMockSupabase>['enqueueMany']

  beforeEach(() => {
    vi.clearAllMocks()
    const mock = createQueuedMockSupabase()
    supabase = mock.supabase
    enqueueMany = mock.enqueueMany
  })

  it('sums attachments, manifests, vouchers and audit overhead in all-mode', async () => {
    enqueueMany([
      { count: 100000 }, { count: 10 },
      {
        data: [
          { document_count: '2', document_bytes: '3500000' },
        ],
        count: 2,
      },
    ])

    const result = await estimateArchiveSize(supabase as any, 'company-1', 'all')

    expect(result.document_bytes).toBe(3_500_000)
    expect(result.document_count).toBe(2)
    expect(result.total_bytes).toBe(3_500_000 + 8 * 1024 * 1024 + 2 * 1024 + 100000 * 1536 + 10 * 2048)
  })

  it('returns overhead only when no documents in scope', async () => {
    enqueueMany([
      { data: { id:'p-1',period_start:'2025-01-01',period_end:'2025-12-31' } },
      { count: 0 }, { count: 0 },
      { data: [{ document_count: 0, document_bytes: 0 }] },
    ])

    const result = await estimateArchiveSize(supabase as any, 'company-1', 'period', 'p-1')

    expect(result.document_bytes).toBe(0)
    expect(result.document_count).toBe(0)
    expect(result.total_bytes).toBe(8 * 1024 * 1024)
  })
  it('excludes attachments but counts audit data even without vouchers', async () => {
    enqueueMany([{ count: 0 }, { count: 50000 }])
    const result = await estimateArchiveSize(supabase as any, 'company-1', 'all', undefined, false)
    expect(result).toEqual({ total_bytes: 8 * 1024 * 1024 + 50000 * 2048, document_bytes: 0, document_count: 0 })
    expect(supabase.rpc).not.toHaveBeenCalled()
  })

  it('does not silently treat an unavailable count as zero', async () => {
    enqueueMany([{ count: null }, { count: 1 }])
    await expect(estimateArchiveSize(supabase as any, 'company-1', 'all', undefined, false)).rejects.toThrow('storlek')
  })

})
