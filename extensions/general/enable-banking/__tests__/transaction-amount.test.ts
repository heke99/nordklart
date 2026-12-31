import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ExtensionContext } from '@/lib/extensions/types'
import { uploadDocument } from '@/lib/core/documents/document-service'
import { enableBankingExtension } from '../index'
import { convertTransaction } from '../lib/api-client'
import { finishSyncRun } from '../lib/sync-run'

vi.mock('../lib/jwt', () => ({ getAuthorizationHeader: () => 'test' }))
vi.mock('@/lib/core/documents/document-service', () => ({ uploadDocument: vi.fn() }))
vi.mock('@/lib/transactions/ingest', () => ({ ingestTransactions: vi.fn() }))
vi.mock('@/lib/auth/rate-limit-durable', () => ({ checkDurableRateLimit: async () => ({ ok: true }) }))
vi.mock('../lib/sync-run', () => ({
  startSyncRun: async () => 'run', finishSyncRun: vi.fn(), updateConnectionSyncStatus: vi.fn(),
}))

const route = enableBankingExtension.apiRoutes!.find(r => r.method === 'POST' && r.path === '/sync')!
const booked = (amount: string) => ({
  booking_date: '2026-03-04', credit_debit_indicator: 'DBIT' as const,
  transaction_amount: { amount, currency: 'SEK' },
})

function context(uids = ['acc']) {
  const metadataFilter = vi.fn().mockReturnThis()
  const update = vi.fn(() => ({ eq: metadataFilter, error: null }))
  const emit = vi.fn()
  const ingest = vi.fn().mockResolvedValue({ imported: 2, duplicates: 0, errors: 0 })
  const supabase = {
    auth: { getUser: async () => ({ data: { user: { id: 'user' } } }) },
    from: () => ({
      update, select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
      in: vi.fn().mockReturnThis(), gte: vi.fn().mockReturnThis(), lte: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(),
      maybeSingle: async () => ({ data: null, error: null }),
      single: async () => ({ data: {
        id: 'connection', status: 'active', accounts_data: uids.map(uid => ({ uid, currency: 'SEK' })),
      } }),
    }),
  }
  const ctx = {
    supabase, companyId: 'company', services: { ingestTransactions: ingest },
    log: { info: vi.fn(), error: vi.fn() }, emit,
  } as unknown as ExtensionContext
  const run = () => route.handler(new Request('http://localhost/sync', {
    method: 'POST', body: JSON.stringify({ connection_id: 'connection' }),
  }), ctx)
  return { update, ingest, run, metadataFilter, emit }
}

describe('Enable Banking transaction amount', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it.each(['23.45 kr', '23,45', '2e3', '', 'NaN', 'Infinity'])('rejects %j', amount => {
    expect(() => convertTransaction(booked(amount), 'SEK')).toThrow(/belopp/)
  })

  it('does not report success or advance the timestamp when every bank request fails', async () => {
    const { run, emit, update, metadataFilter } = context(['acc', 'acc2'])
    vi.stubGlobal('fetch', vi.fn(async () => new Response('unavailable', { status: 403 })))
    const failed = await run()
    expect(failed.status).toBe(502)
    const body = await failed.json()
    expect(body.failed_accounts).toHaveLength(2)
    expect(body.error).toBeTruthy()
    expect(body).not.toHaveProperty('last_synced_at')
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ sync_status: 'error' }))
    expect(update).not.toHaveBeenCalledWith(expect.objectContaining({ last_synced_at: expect.anything() }))
    expect(metadataFilter.mock.calls).toEqual([['id', 'connection'], ['company_id', 'company']])
    expect(emit).toHaveBeenCalledTimes(1)
    expect(emit).toHaveBeenCalledWith(expect.objectContaining({ type: 'bank_sync.failed' }))
    expect(finishSyncRun).toHaveBeenCalledWith(expect.anything(), 'run', expect.objectContaining({
      status: 'failed', accountsSynced: 0,
    }))
  })

  it('keeps the successful account and reports how much was imported on a partial failure', async () => {
    const { run, ingest } = context(['acc', 'acc2'])
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(Response.json({ transactions: [booked('23.45 kr')] }))
      .mockResolvedValueOnce(Response.json({ transactions: [booked('2'), booked('4')] }))
      .mockResolvedValueOnce(Response.json({ balances: [] })))
    const failed = await run()
    expect(failed.status).toBe(502)
    expect(await failed.json()).toMatchObject({
      imported: 2, failed_accounts: [{ account_uid: 'acc' }],
      error: expect.stringMatching(/2 transaktioner/),
    })
    expect(ingest).toHaveBeenCalledTimes(1)
    expect(finishSyncRun).toHaveBeenCalledWith(expect.anything(), 'run', expect.objectContaining({
      status: 'partial', accountsSynced: 1, transactionsImported: 2,
    }))
  })

  it('reports the failed account, archives the original page and retries the whole account', async () => {
    const { update, ingest, run } = context()
    const badPage = { transactions: [booked('10'), booked('123,45')] }
    const fetch = vi.fn().mockResolvedValueOnce(Response.json(badPage))
    vi.stubGlobal('fetch', fetch)

    const failed = await run()
    expect(failed.status).toBe(502)
    expect(await failed.json()).toMatchObject({
      error: expect.stringMatching(/belopp/), imported: 0,
      failed_accounts: [{ account_uid: 'acc', error: expect.stringMatching(/belopp/) }],
    })
    expect(ingest).not.toHaveBeenCalled()
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ sync_status: 'error' }))
    expect(finishSyncRun).toHaveBeenCalledWith(expect.anything(), 'run', expect.objectContaining({
      status: 'failed', accountsSynced: 0,
    }))
    expect(uploadDocument).toHaveBeenCalledTimes(1)
    const file = vi.mocked(uploadDocument).mock.calls[0][3]
    expect(new TextDecoder().decode(file.buffer)).toBe(JSON.stringify(badPage))

    fetch.mockResolvedValueOnce(Response.json({ transactions: [
      booked('10'), { ...booked('bad'), booking_date: undefined }, booked('123.45'),
    ] })).mockResolvedValueOnce(Response.json({ balances: [] }))
    const success = await run()
    expect(success.status).toBe(200)
    expect(await success.json()).toMatchObject({ imported: 2 })
    expect(ingest).toHaveBeenCalledTimes(1)
    expect(ingest.mock.calls[0][3].map((row: { amount: number }) => row.amount)).toEqual([-10, -123.45])
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({
      sync_status: 'success', last_sync_error: null, error_message: null,
    }))
  })
})
