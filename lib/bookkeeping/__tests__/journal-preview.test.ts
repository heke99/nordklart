import { describe, expect, it, vi } from 'vitest'
import { POST } from '@/app/api/v1/companies/[companyId]/journal-entries/route'
import { editableLine, formTotal, journalLineInput } from '../edit-journal-line'
import { planCorrectionJournal } from '../storno-plan'
import { validateBalance } from '../engine'
import type { JournalEntry, JournalEntryLine } from '@/types'

const mock = vi.hoisted(() => ({ ctx: {} }))
vi.mock('@/lib/api/v1/with-api-v1', () => ({
  withApiV1: (_name: string, handler: (request: Request, ctx: object) => Promise<Response>) =>
    (request: Request) => handler(request, mock.ctx),
}))

const id = '10000000-0000-4000-8000-000000000001'
const lines = [
  { account_number: '1930', debit_amount: 5.005, credit_amount: 0 },
  { account_number: '1930', debit_amount: 5.005, credit_amount: 0 },
  { account_number: '3001', debit_amount: 0, credit_amount: 10.02 },
]

async function preview(overrides: object, locked = false, dryRun = true) {
  const insert = vi.fn()
  const supabase = { from(table: string) {
    const data = table === 'fiscal_periods'
      ? { id, name: '2026', period_start: '2026-01-01', period_end: '2026-12-31', is_closed: locked }
      : table === 'company_settings'
        ? { default_voucher_series_per_source_type: { manual: 'F' } }
        : [{ account_number: '1930', id }, { account_number: '3001', id }]
    const query = {
      insert, select: () => query, eq: () => query, in: () => query, lte: () => query, gte: () => query,
      data, error: null, single: async () => ({ data }), maybeSingle: async () => ({ data }),
    }
    return query
  } }
  mock.ctx = { dryRun, supabase, companyId: id, requestId: 'req_1', log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }
  const res = await POST(new Request('https://example.test/api/v1/companies/' + id + '/journal-entries', {
    method: 'POST', body: JSON.stringify({ fiscal_period_id: id, description: 'Verifikat', entry_date: '2026-01-01', lines, ...overrides }),
  }), { params: Promise.resolve({ companyId: id }) })
  expect(insert).not.toHaveBeenCalled()
  return { status: res.status, body: await res.json() }
}

describe('F44 F61 F198', () => {
  it.each(['2026-01-01', '2026-12-31'])('accepts %s and previews the configured manual series and rounded lines', async entry_date => {
    const { status, body } = await preview({ entry_date })
    expect(status).toBe(200)
    expect(body.data.preview).toMatchObject({ voucher_series: 'F', totals: { debit: 10.02, credit: 10.02 } })
    expect(body.data.preview.lines[0].debit_amount).toBe(5.01)
  })

  it.each([
    [{ entry_date: '2025-12-31' }, 'ENTRY_DATE_OUTSIDE_FISCAL_PERIOD'],
    [{ entry_date: '2027-01-01' }, 'ENTRY_DATE_OUTSIDE_FISCAL_PERIOD'],
    [{ entry_date: '2026-02-29' }, 'VALIDATION_ERROR'],
    [{ voucher_series: 'EE' }, 'VALIDATION_ERROR'],
    [{ lines: [{ ...lines[0], account_number: '9999' }, ...lines.slice(1)] }, 'ACCOUNTS_NOT_IN_CHART'],
    [{ lines: [lines[0], lines[1], { ...lines[2], credit_amount: 10.01 }] }, 'JOURNAL_ENTRY_NOT_BALANCED'],
  ])('rejects invalid input for preview and save (%s)', async (input, code) => {
    for (const dryRun of [true, false]) {
      const result = await preview(input, false, dryRun)
      expect(result.status).toBeGreaterThanOrEqual(400)
      expect(result.status).toBeLessThan(500)
      expect(result.body.error.code).toBe(code)
    }
  })

  it('rejects a closed year', async () => {
    expect((await preview({}, true)).body.error.code).toBe('PERIOD_LOCKED')
  })
})

it('F58 copy and correction keep line-specific FX, tax code and dimensions when changing one account', () => {
  const original = [
    { account_number: '6110', debit_amount: 123.45, credit_amount: 0, tax_code: 'I25', cost_center: '1', project: 'P1' },
    { account_number: '1930', debit_amount: 0, credit_amount: 123.45, tax_code: null, cost_center: '2', project: 'P2' },
  ].map(row => ({ ...row, line_description: 'Test', currency: 'EUR', amount_in_currency: 10, exchange_rate: 12.345 })) as JournalEntryLine[]
  const editable = original.map(editableLine)
  expect(formTotal(editable, 'credit_amount')).toBe(123.45)
  const copy = editable.map(journalLineInput)
  expect(copy[0]).toMatchObject(original[0])
  editable[0].account_number = '6210'
  const correction = planCorrectionJournal({ description: 'Test', voucher_series: 'B' } as JournalEntry,
    editable.map(journalLineInput), id, '2026-01-01')
  expect(correction.lines[0]).toMatchObject({ ...copy[0], account_number: '6210' })
  expect(correction.lines[1]).toEqual(copy[1])
  expect(validateBalance(correction.lines).valid).toBe(true)
})
