import { beforeEach, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { validK3Data } from './k3-fixture'
import { finalizeAnnualReport } from '../version-service'
import { buildArsredovisningData } from '../build-data'

const mocks = vi.hoisted(() => ({
  upload: vi.fn(), remove: vi.fn(), ixbrl: vi.fn(), finalize: vi.fn(),
}))
vi.mock('../build-data', () => ({ buildArsredovisningData: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => ({ rpc: mocks.finalize }) }))
vi.mock('@/lib/bokslut/ixbrl/build-input', () => ({ buildIxbrlInput: mocks.ixbrl }))
vi.mock('@/lib/core/documents/document-service', () => ({
  uploadDocument: mocks.upload, deleteDocument: mocks.remove, computeSHA256: vi.fn(),
}))

const db = {
  from: (table: string) => ({
    upsert: async () => ({ error: null }),
    select() { return this },
    eq() { return this },
    single: async () => ({
      data: table === 'annual_report_projects'
        ? { document_revision: 3, annual_report_locked: false }
        : { is_closed: true, ledger_locked: true, closing_entry_id: 'entry' },
    }),
  }),
  rpc: async () => ({ error: null }),
}
const run = () => finalizeAnnualReport(db as never, 'owner', 'company', 'period')

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(buildArsredovisningData).mockResolvedValue(validK3Data())
  mocks.upload.mockImplementation(async (_db, _actor, _company, file) => ({
    id: 'pdf', sha256_hash: createHash('sha256').update(Buffer.from(file.buffer)).digest('hex'),
  }))
  mocks.remove.mockResolvedValue(undefined)
  mocks.finalize.mockResolvedValue({ data: { version_number: 1, status: 'signed', pdf_document_id: 'pdf', ixbrl_document_id: null } })
})

it('archives one rendered K3 PDF with its own hash and no synthetic K2 comparison', async () => {
  const result = await run()
  expect(mocks.ixbrl).not.toHaveBeenCalled()
  expect(mocks.upload).toHaveBeenCalledTimes(1)
  const file = mocks.upload.mock.calls[0][3]
  expect(file.type).toBe('application/pdf')
  expect(Buffer.from(file.buffer).subarray(0, 5).toString()).toBe('%PDF-')
  expect(result.pdf_sha256).toMatch(/^[a-f0-9]{64}$/)
  expect(result.ixbrl_sha256).toBeNull()
  expect(result.validation_report).not.toHaveProperty('pdf_ixbrl_match')
  expect(mocks.finalize).toHaveBeenCalledWith('finalize_annual_report_version', expect.objectContaining({
    p_pdf_document_id: 'pdf', p_ixbrl_document_id: null, p_ixbrl_sha256: null, p_combined_sha256: result.pdf_sha256,
    p_expected_document_revision: 3, p_formal_report_snapshot: expect.objectContaining({ framework: 'k3' }),
    p_validation_report: expect.objectContaining({ archive_format: 'k3_pdf', blocking_issue_count: 0 }),
    p_core_amounts: expect.objectContaining({ net_revenue: 10000, net_result: 7940, total_assets: 32940 }),
  }))
}, 30000)

it('rejects unconfirmed scope before rendering and cleans up if a review changed during archiving', async () => {
  vi.mocked(buildArsredovisningData).mockResolvedValueOnce({ ...validK3Data(), k3_review: null })
  await expect(run()).rejects.toMatchObject({ report: { preflight_status: 'failed' } })
  expect(mocks.upload).not.toHaveBeenCalled()
  const code = 'ANNUAL_REPORT_DOCUMENT_CHANGED_DURING_FINALIZATION'
  mocks.finalize.mockResolvedValueOnce({ error: { message: code } })
  await expect(run()).rejects.toMatchObject({ code })
  expect(mocks.remove).toHaveBeenCalledWith(db, 'company', 'pdf')
}, 30000)
