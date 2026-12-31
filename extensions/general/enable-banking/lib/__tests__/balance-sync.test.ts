import { afterEach, describe, expect, it, vi } from 'vitest'
import { getAccountBalance } from '../api-client'
import { syncAccountTransactions } from '../sync'
import type { StoredAccount } from '../../types'

vi.mock('../jwt', () => ({ getAuthorizationHeader: () => 'test' }))
vi.mock('@/lib/core/documents/document-service', () => ({ uploadDocument: vi.fn() }))
vi.mock('@/lib/transactions/ingest', () => ({ ingestTransactions: vi.fn() }))

const previous = { balance: 502.75, balance_updated_at: '2025-01-01T12:00:00.000Z' }
const balance = (amount: unknown, currency = 'EUR', balance_type = 'closingBooked') =>
  ({ balance_type, balance_amount: { amount, currency } })

async function sync(balances: unknown[], stored: Partial<StoredAccount> = previous) {
  const account: StoredAccount = { uid: 'acc', currency: 'EUR', ...stored }
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ transactions: [] }))
    .mockResolvedValueOnce(Response.json({ balances }))
  vi.stubGlobal('fetch', fetch)
  const ingest = vi.fn().mockResolvedValue({ imported: 0, duplicates: 0, errors: 0 })
  const result = await syncAccountTransactions(
    {} as never, 'company', 'user', 'connection', account, '2025-01-01', '2025-01-31', ingest,
  )
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(fetch.mock.calls[1][0]).toMatch(/\/accounts\/acc\/balances$/)
  expect(result).toMatchObject({ errors: 0, archiveErrors: 0 })
  return account
}

describe('balance refresh during Enable Banking sync', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  it.each([
    { reason: 'empty response', rows: [] },
    { reason: 'empty amount', rows: [balance('')] },
    { reason: 'trailing text', rows: [balance('12.34 EUR')] },
    { reason: 'comma decimal', rows: [balance('12,34')] },
    { reason: 'scientific notation', rows: [balance('1e3')] },
    { reason: 'non-string value', rows: [balance(['12'])] },
    { reason: 'overflow', rows: [balance('9'.repeat(320))] },
    { reason: 'underflow', rows: [balance('0.' + '0'.repeat(330) + '1')] },
    { reason: 'wrong currency', rows: [balance('90', 'SEK')] },
    { reason: 'missing currency', rows: [{ balance_amount: { amount: '90' } }] },
  ])('keeps the previous amount and timestamp for $reason', async ({ rows }) => {
    expect(await sync(rows)).toMatchObject(previous)
  })

  it('leaves a new account without a balance when the bank returns no balance', async () => {
    expect(await sync([], {})).toEqual({ uid: 'acc', currency: 'EUR' })
  })

  it('skips the balance request when the account currency is missing', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    await expect(getAccountBalance('acc', '')).rejects.toThrow('Invalid account currency')
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each(['0.00', '-123.45'])('updates the correct currency for a valid %s', async amount => {
    const account = await sync([
      balance('99', 'SEK'),
      balance('22', 'EUR', 'expected'),
      balance(amount),
    ])
    expect(account.balance).toBe(Number(amount))
    expect(account.balance_updated_at).toBeDefined()
    expect(account.balance_updated_at).not.toBe(previous.balance_updated_at)
  })
})
