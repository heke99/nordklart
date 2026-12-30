import { beforeEach, it, vi, expect } from 'vitest'
import { POST } from '../route'
import { recordFailedReversal } from '@/lib/api/v1/record-failed-reversal'

const { ingest, complete, fail } = vi.hoisted(() => ({ ingest: vi.fn(), complete: vi.fn(), fail: vi.fn() }))
vi.mock('@/lib/api/v1/with-api-v1', () => ({ withApiV1: (_name: string, handler: unknown) => handler }))
vi.mock('@/lib/api/v1/registry', () => ({ registerEndpoint: vi.fn() }))
vi.mock('@/lib/api/v1/operations', () => ({
  startOperation: async () => ({ id: 'op' }), completeOperation: complete, failOperation: fail,
}))
vi.mock('@/lib/init', () => ({ ensureInitialized: vi.fn() }))
vi.mock('@/lib/events', () => ({ eventBus: {} }))
vi.mock('@/lib/transactions/ingest', () => ({ ingestTransactions: ingest }))
vi.mock('@/lib/import/bank-file/parser', () => ({
  generateFileHash: () => 'hash', generateExternalId: () => 'external-id',
  parseBankFile: () => ({ transactions: [{ amount: 10 }, { amount: 20 }] }),
}))

beforeEach(() => {
  vi.clearAllMocks()
  ingest.mockResolvedValue({ imported: 2, duplicates: 0, errors: 0, transaction_ids: [], auto_matched_invoices: 0 })
})

function setup(...responses: unknown[]) {
  const table = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(),
    insert: vi.fn().mockReturnThis(), update: vi.fn().mockReturnThis(), maybeSingle: () => responses.shift(),
  }
  const run = () => {
    const body = new FormData()
    body.append('file', new File(['CSV'], 'test.csv'))
    return (POST as unknown as (...args: unknown[]) => Promise<Response>)(
      new Request('http://localhost/?format=seb', { method: 'POST', body }),
      { companyId: 'co', userId: 'u', requestId: 'req', supabase: { from: () => table }, log: { error: vi.fn(), warn: vi.fn() } },
    )
  }
  return { table, run }
}
const missing = { data: null }
const saved = { data: { id: 'row' } }

it('retains the first successful row on a partial retry and rejects the completed file', async () => {
  const { table, run } = setup(missing, saved, saved, { data: { id: 'row', status: 'partial', imported_count: 1 } }, saved, saved,
    { data: { id: 'row', status: 'completed', imported_count: 2 } }, missing)
  ingest.mockResolvedValueOnce({ imported: 1, duplicates: 0, errors: 1, transaction_ids: [], auto_matched_invoices: 0 })
    .mockResolvedValueOnce({ imported: 1, duplicates: 1, errors: 0, transaction_ids: [], auto_matched_invoices: 0 })
  expect((await run()).status).toBe(500)
  expect(table.update).toHaveBeenCalledWith(expect.objectContaining({ status: 'partial', failed_rows: 1, imported_count: 1 }))
  expect((await run()).status).toBe(202)
  expect(table.update).toHaveBeenCalledWith(expect.objectContaining({ status: 'completed', imported_rows: 2, imported_count: 2, duplicate_count: 0 }))
  expect(table.update.mock.calls.some(([row]) => 'imported_at' in row)).toBe(false)
  expect((await run()).status).toBe(409)
  expect(table.in).toHaveBeenCalledWith('status', ['partial', 'failed', 'pending'])
  expect(ingest).toHaveBeenCalledTimes(2)
  expect(complete).toHaveBeenCalledTimes(1)
})

it('rejects concurrent duplicate claims before ingest', async () => {
  expect((await setup(missing, { error: { code: '23505' } }).run()).status).toBe(409)
  expect(ingest).not.toHaveBeenCalled()
})

it('does not acknowledge success if the final write returned an error', async () => {
  const { table, run } = setup(missing, saved, { error: { message: 'write failed' } }, saved)
  expect((await run()).status).toBe(500)
  expect(table.update).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'failed', imported_count: 2 }))
  expect(fail).toHaveBeenCalledOnce()
  expect(complete).not.toHaveBeenCalled()
})

it('records the actual failed reversal number with its owner and propagates insert errors', async () => {
  const table = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    single: () => ({ data: { fiscal_period_id: 'period', voucher_series: 'B', voucher_number: 14 } }),
    insert: vi.fn().mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ error: new Error('conflict') }),
  }
  const record = () => recordFailedReversal({ from: () => table } as unknown as Parameters<typeof recordFailedReversal>[0], 'co', 'u', 'je-id')
  await record()
  expect(table.insert).toHaveBeenCalledWith({
    company_id: 'co', user_id: 'u', actor_id: 'u', action: 'INTEGRITY_FAILURE',
    table_name: 'journal_entries', record_id: 'je-id', description: expect.stringContaining('je-id'),
    new_state: {
      reason: 'TX_CATEGORIZE_REVERSAL_FAILED', fiscal_period_id: 'period', voucher_series: 'B', voucher_number: 14,
    },
  }, { count: 'exact' })
  await expect(record()).rejects.toThrow('conflict')
})
