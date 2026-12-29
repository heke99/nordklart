import { expect, it, vi } from 'vitest'
import { DELETE } from '@/app/api/import/sie/[id]/route'
import { POST } from '@/app/api/import/sie/create-accounts/route'
import { saveMappings } from '../sie-import'
import { checkSieCarryForward } from '../sie-continuity'
import { hasAllowedSIEFileExtension } from '../sie-limits'

vi.mock('@/lib/api/with-route-context', () => ({ withRouteContext: (_key: string, handler: unknown) => handler }))
vi.mock('@/lib/import/access', () => ({ isSieFiscalPeriodAllowed: () => true }))

function call(route: unknown, table: unknown, body = {}) {
  const request = new Request('http://localhost', { method: 'POST', body: JSON.stringify(body) })
  return (route as (...args: unknown[]) => Promise<Response>)(request, {
    user: { id: 'u' }, companyId: 'co', log: { error: vi.fn(), warn: vi.fn() }, supabase: { from: () => table },
  }, { params: Promise.resolve({ id: 'file' }) })
}

it('accepts SI, SE and SIE including uppercase', () => {
  for (const suffix of ['si', 'SE', 'SIE']) expect(hasAllowedSIEFileExtension('file.' + suffix)).toBe(true)
  expect(hasAllowedSIEFileExtension('file.sie.txt')).toBe(false)
})

it('requires a verified count, user and company when saving mappings', async () => {
  const upsert = vi.fn().mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 })
  const db = { from: () => ({ upsert }) } as unknown as Parameters<typeof saveMappings>[0]
  const write = () => saveMappings(db, 'co', [{
    sourceAccount: '1930', targetAccount: '1930', sourceName: 'Bank', targetName: 'Bank',
    confidence: 1, matchType: 'exact', isOverride: false,
  }], 'u')
  expect(await write()).toBe(1)
  expect(upsert.mock.calls[0][0][0]).toMatchObject({ company_id: 'co', user_id: 'u' })
  await expect(write()).rejects.toThrow(/verifieras/)
})

it('uses BAS debit/credit and rejects incomplete account numbers', async () => {
  const upsert = vi.fn(() => ({ select: () => ({ data: [{}, {}] }) }))
  const accounts = [{ number: '8310', name: 'Ränteintäkt' }, { number: '8410', name: 'Räntekostnad' }]
  expect((await call(POST, { upsert }, { accounts: [{ number: '83', name: 'Ränta' }] })).status).toBe(400)
  expect(upsert).not.toHaveBeenCalled()
  expect((await call(POST, { upsert }, { accounts, confirmCustomAccounts: true })).status).toBe(200)
  expect(upsert).toHaveBeenCalledWith([
    expect.objectContaining({ account_type: 'revenue', normal_balance: 'credit' }),
    expect.objectContaining({ account_type: 'expense', normal_balance: 'debit' }),
  ], expect.anything())
})

it('returns a history conflict when a failed import has references', async () => {
  const table = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    maybeSingle: () => ({ data: { status: 'failed', transactions_count: 0 } }),
    delete: vi.fn().mockReturnThis(), is: () => ({ error: { code: '23503' } }),
  }
  expect((await call(DELETE, table)).status).toBe(409)
  expect(table.eq).toHaveBeenCalledWith('status', 'failed')
})

it('blocks unclosed balances only when a following year exists', async () => {
  const table = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), gt: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValueOnce({ data: null }).mockResolvedValueOnce({ data: { id: 'next' } }),
  }
  const check = () => checkSieCarryForward({ from: () => table } as unknown as Parameters<typeof checkSieCarryForward>[0],
    'co', { stats: { fiscalYearEnd: '2024-12-31' }, closingBalances: [{ yearIndex: 0, amount: 100 }] } as Parameters<typeof checkSieCarryForward>[2])
  expect(await check()).toBeNull()
  expect(await check()).toMatch(/SIE_CONTINUITY/)
})
