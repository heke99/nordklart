import { beforeEach, expect, it, vi } from 'vitest'
import { generateNEDeclaration } from '../ne-engine'
import { GET } from '@/app/api/reports/ne-bilaga/route'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/api/with-route-context', () => ({
  withRouteContext: (_key: string, handler: (...args: unknown[]) => unknown) =>
    (req: Request) => handler(req, {
      supabase: db, companyId: 'company', user: { id: 'user' }, log: { child: () => ({ error: vi.fn() }) },
    }),
}))
vi.mock('@/lib/year-end/access', () => ({ requireYearEndAccess: () => ({ allowed: true }) }))
vi.mock('@/lib/errors/get-structured-error', () => ({ errorResponseFromCode: () => Response.json({}, { status: 500 }) }))
vi.mock('@/lib/tax-declaration/adjustments', () => ({}))
vi.mock('@/lib/reports/period-account-nets', () => ({ fetchPeriodAccountNets: () => nets }))

const db = {
  from: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
  single: vi.fn(), order: vi.fn().mockReturnThis(), range: vi.fn(),
}
const period = {
  id: 'p', period_start: '2026-01-01', period_end: '2026-11-30',
  is_closed: true, ledger_locked: true, closing_entry_id: 'entry',
}
const settings = { company_name: 'Firma', org_number: '19800101-1231', entity_type: 'enskild_firma', vat_registered: true }
const read = () => GET(new Request('http://localhost/api/reports/ne-bilaga?period_id=p&format=k1'), { params: Promise.resolve({}) })
const nets = new Map<string, number>()

function closingPage(lines: { account_number: string; debit_amount: number; credit_amount: number }[]) {
  return { data: lines.map((row, i) => ({ ...row, id: String(i) })), count: lines.length }
}

beforeEach(() => {
  vi.clearAllMocks()
  db.single.mockReset().mockResolvedValueOnce({ data: settings }).mockResolvedValueOnce({ data: period })
    .mockResolvedValue({ data: period })
  db.range.mockReset().mockResolvedValue({ data: [], count: 0 }).mockResolvedValueOnce(closingPage([
    { account_number: '2010', debit_amount: 0, credit_amount: 80.25 },
    { account_number: '3001', debit_amount: 80.25, credit_amount: 0 },
  ]))
  nets.clear()
  nets.set('1930', 80.25).set('3001', -80.25)
})

it('matches a posted EF closing entry on the last day and preserves öre', async () => {
  db.single.mockResolvedValueOnce({ data: period }).mockResolvedValueOnce({ data: settings })
  const response = await read()
  expect(response.status).toBe(200)
  expect((await response.json()).data).toMatchObject({ assets: 80.25, funds: 80.25, income: { R11: 80.25 } })
  for (const [field, value] of Object.entries({
    company_id: 'company', fiscal_period_id: 'p', id: 'entry', status: 'posted', source_type: 'year_end_closing', entry_date: '2026-11-30',
  })) expect(db.eq).toHaveBeenCalledWith(field === 'id' ? 'journal_entry_id' : 'journal_entries.' + field, value)
})

it('blocks an AB result account even if its credit matches the result', async () => {
  db.range.mockReset().mockResolvedValue({ data: [], count: 0 }).mockResolvedValueOnce(closingPage([{ account_number: '2099', debit_amount: 0, credit_amount: 80.25 }]))
  expect((await read()).status).toBe(422)
})

it('does not silently mix two period snapshots', async () => {
  db.single.mockResolvedValueOnce({ data: { ...period, period_end: '2026-12-31' } }).mockResolvedValueOnce({ data: settings })
  expect((await read()).status).toBe(409)
})

it('reports an actual equity imbalance as a correction, not a read error', async () => {
  nets.set('1930', 80.24)
  db.single.mockResolvedValueOnce({ data: period }).mockResolvedValueOnce({ data: settings })
  const response = await read()
  expect(response.status).toBe(422)
  expect((await response.json()).error).toContain('eget kapital')
})

it('keeps settings read errors separate from unbalanced statements', async () => {
  db.single.mockResolvedValueOnce({ data: period }).mockResolvedValueOnce({ error: new Error('offline') })
  expect((await read()).status).toBe(500)
})

it('does not silently move exempt sales from R2 to R1 on a settings read error', async () => {
  const offline = new Error('company settings unavailable')
  db.single.mockReset()
    .mockResolvedValueOnce({ data: period })
    .mockResolvedValueOnce({ data: null, error: offline })
    .mockResolvedValueOnce({ data: { entity_type: 'enskild_firma' } })
  await expect(generateNEDeclaration(db as never, 'company', 'p')).rejects.toBe(offline)
  expect(db.single).toHaveBeenCalledTimes(2)

  db.single.mockReset()
    .mockResolvedValueOnce({ data: period })
    .mockResolvedValueOnce({ data: { ...settings, vat_registered: false } })
  const retry = await generateNEDeclaration(db as never, 'company', 'p')
  expect(retry.rutor).toMatchObject({ R1: 0, R2: 80, R11: 80 })
})

it('retains a one-öre loss when two account totals nearly cancel', async () => {
  const net = 1000.01 - 1000
  nets.clear()
  nets.set('5010', net).set('2440', -net)
  db.range.mockReset().mockResolvedValue({ data: [], count: 0 }).mockResolvedValueOnce(closingPage([
    { account_number: '2010', debit_amount: 0.01, credit_amount: 0 },
    { account_number: '5010', debit_amount: 0, credit_amount: 0.01 },
  ]))
  db.single.mockResolvedValueOnce({ data: period }).mockResolvedValueOnce({ data: settings })
  const response = await read()
  expect(response.status).toBe(200)
  expect((await response.json()).data).toMatchObject({
    balance: { B10: -0.01, B15: 0.01 }, income: { R6: 0.01, R11: -0.01 },
  })
})

it('truncates the whole-krona NE rows only after removing floating point drift', async () => {
  const net = 1.15 - 0.15
  nets.set('1930', net).set('3001', -net)
  db.range.mockReset().mockResolvedValue({ data: [], count: 0 })
  db.single.mockReset().mockResolvedValueOnce({ data: period }).mockResolvedValueOnce({ data: settings })
  const declaration = await generateNEDeclaration(db as never, 'company', 'p')
  expect(declaration).toMatchObject({ balance: { B9: 1, B10: 1 }, rutor: { R1: 1, R11: 1 } })
})

it.each([{ ledger_locked: false }, { closing_entry_id: 'changed' }])(
  'blocks a changed closing state even if the date range still matches %o', async change => {
    db.single.mockResolvedValueOnce({ data: { ...period, ...change } }).mockResolvedValueOnce({ data: settings })
    expect((await read()).status).toBe(409)
  },
)

it.each([{ ledger_locked: false }, { is_closed: false }, { closing_entry_id: 'reclosed' }, { period_end: '2026-12-31' }])(
  'checks the period again after account reads before releasing the signing copy %o', async change => {
    db.single.mockResolvedValueOnce({ data: period }).mockResolvedValueOnce({ data: settings })
      .mockResolvedValueOnce({ data: { ...period, ...change } })
    expect((await read()).status).toBe(409)
  },
)

it('does not release figures if the final lock check fails', async () => {
  db.single.mockResolvedValueOnce({ data: period }).mockResolvedValueOnce({ data: settings })
    .mockResolvedValueOnce({ error: new Error('offline') })
  expect((await read()).status).toBe(500)
})

it('rejects a balanced voucher that offsets the wrong income account even when 2010 matches', async () => {
  db.single.mockResolvedValueOnce({ data: period }).mockResolvedValueOnce({ data: settings })
    .mockResolvedValueOnce({ data: period })
  db.range.mockReset().mockResolvedValue({ data: [], count: 0 }).mockResolvedValueOnce(closingPage([
    { account_number: '2010', debit_amount: 0, credit_amount: 80.25 },
    { account_number: '3004', debit_amount: 80.25, credit_amount: 0 },
  ]))
  expect((await read()).status).toBe(422)
})

it('allows a genuine zero result without a synthetic equity line', async () => {
  nets.clear()
  nets.set('3001', -80.25).set('5010', 80.25)
  db.single.mockResolvedValueOnce({ data: period }).mockResolvedValueOnce({ data: settings })
    .mockResolvedValueOnce({ data: period })
  db.range.mockReset().mockResolvedValue({ data: [], count: 0 }).mockResolvedValueOnce(closingPage([
    { account_number: '3001', debit_amount: 80.25, credit_amount: 0 },
    { account_number: '5010', debit_amount: 0, credit_amount: 80.25 },
  ]))
  const response = await read()
  expect(response.status).toBe(200)
  expect((await response.json()).data.income.R11).toBe(0)
})

it('B7 keeps actual öre in NE account details while truncating each combined form row only once', async () => {
  nets.clear()
  nets.set('1930', 0.99).set('3001', -0.75).set('3002', -0.50).set('5010', 0.26)
  db.range.mockReset().mockResolvedValue({ data: [], count: 0 })
  db.single.mockReset().mockResolvedValueOnce({ data: period }).mockResolvedValueOnce({ data: settings })
  const ne = await generateNEDeclaration(db as never, 'company', 'p')
  expect(ne.rutor).toMatchObject({R1:1, R6:0, R11:1})
  expect(ne.breakdown.R1.accounts.map(account => account.amount)).toEqual([0.75,0.50])
  expect(ne.breakdown.R6.accounts[0].amount).toBe(0.26)
  expect(ne.warnings.join(' ')).toContain('0,99 kr')
})

it('B7 distinguishes a one-öre expense from a year without movements', async () => {
  nets.clear()
  nets.set('5010', 0.01).set('2440', -0.01)
  db.range.mockReset().mockResolvedValue({ data: [], count: 0 })
  db.single.mockReset().mockResolvedValueOnce({ data: period }).mockResolvedValueOnce({ data: settings })
  const ne = await generateNEDeclaration(db as never, 'company', 'p')
  expect(ne.rutor.R11).toBe(0)
  expect(ne.warnings.join(' ')).not.toContain('Inga bokförda')
  expect(ne.warnings.join(' ')).toContain('0,01 kr')
})

it('B8 does not approve an apparently balanced first page when a later row uses 2099', async () => {
  db.single.mockResolvedValueOnce({ data: period }).mockResolvedValueOnce({ data: settings })
  db.range.mockReset().mockResolvedValueOnce({ count: 4, data: [
    { id: 'a', account_number: '2010', debit_amount: 0, credit_amount: 80.25 },
    { id: 'b', account_number: '3001', debit_amount: 80.25, credit_amount: 0 },
  ] }).mockResolvedValueOnce({ count: 4, data: [
    { id: 'c', account_number: '2099', debit_amount: 1, credit_amount: 0 },
    { id: 'd', account_number: '2010', debit_amount: 0, credit_amount: 1 },
  ] })
  expect((await read()).status).toBe(422)
  expect(db.range).toHaveBeenNthCalledWith(2, 2, 1001)
})

it('B7 resolves a chart name beyond a short first page', async () => {
  db.single.mockReset().mockResolvedValueOnce({ data: period }).mockResolvedValueOnce({ data: settings })
  db.range.mockReset().mockResolvedValueOnce({ count: 2, data: [{ account_number: '1930', account_name: 'Bank' }] })
    .mockResolvedValueOnce({ count: 2, data: [{ account_number: '3001', account_name: 'Testintäkt' }] })
  const statement = await generateNEDeclaration(db as never, 'company', 'p')
  expect(statement.breakdown.R1.accounts[0].accountName).toBe('Testintäkt')
})
