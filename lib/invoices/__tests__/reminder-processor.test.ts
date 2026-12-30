import { describe, it, expect, vi, beforeEach } from 'vitest'

const chainCalls: Array<{ method: string; args: unknown[] }> = []
// Per-table fixture rows; when a table has no fixture the chain resolves to [].
const tableFixtures = new Map<string, unknown>()

vi.mock('@supabase/ssr', () => {
  const buildChain = (result: unknown): unknown =>
    new Proxy(
      {},
      {
        get(_t, prop) {
          if (prop === 'then') {
            return (resolve: (v: unknown) => void) =>
              resolve({ data: result, error: null, count: null })
          }
          if (prop === 'single' || prop === 'maybeSingle') {
            return async () => ({
              data: Array.isArray(result) ? (result[0] ?? null) : result,
              error: null,
            })
          }
          return (...args: unknown[]) => {
            chainCalls.push({ method: String(prop), args })
            return buildChain(result)
          }
        },
      },
    )

  return {
    createServerClient: vi.fn(() => ({
      from: vi.fn((table: string) => buildChain(tableFixtures.get(table) ?? [])),
      rpc: vi.fn(() => buildChain([])),
    })),
  }
})

const sendEmailMock = vi.fn().mockResolvedValue({ success: true })
vi.mock('@/lib/email/service', () => ({
  getEmailService: () => ({
    sendEmail: (...args: unknown[]) => sendEmailMock(...args),
  }),
}))

const createReminderFeeEntryMock = vi.fn().mockResolvedValue({ journal_entry_id: 'je-fee' })
vi.mock('@/lib/bookkeeping/reminder-fee-entries', () => ({
  createReminderFeeEntry: (...args: unknown[]) => createReminderFeeEntryMock(...args),
}))

import {
  bookSentReminderFee,
  processOverdueReminders,
  determineReminderLevel,
  calculateDaysOverdue,
} from '../reminder-processor'

describe('determineReminderLevel', () => {
  it('returns null below the level-1 threshold', () => {
    expect(determineReminderLevel(10, [])).toBeNull()
  })

  it('returns 1 at 15 days overdue', () => {
    expect(determineReminderLevel(15, [])).toBe(1)
  })

  it('returns 2 at 30 days when level 1 already sent', () => {
    expect(determineReminderLevel(30, [1])).toBe(2)
  })

  it('returns 3 at 45 days when 1 and 2 already sent', () => {
    expect(determineReminderLevel(45, [1, 2])).toBe(3)
  })

  it('returns null when all levels have been sent', () => {
    expect(determineReminderLevel(60, [1, 2, 3])).toBeNull()
  })
})

describe('calculateDaysOverdue', () => {
  it('returns a positive number for a past due date', () => {
    const tenDaysAgo = new Date()
    tenDaysAgo.setDate(tenDaysAgo.getDate() - 10)
    const days = calculateDaysOverdue(tenDaysAgo.toISOString().split('T')[0])
    expect(days).toBeGreaterThanOrEqual(9)
    expect(days).toBeLessThanOrEqual(10)
  })
})

describe('processOverdueReminders — sandbox guard', () => {
  beforeEach(() => {
    chainCalls.length = 0
    tableFixtures.clear()
    sendEmailMock.mockClear()
  })

  it('never sends reminder emails for sandbox companies', async () => {
    const overdueDate = new Date(Date.now() - 20 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
    tableFixtures.set('invoices', [
      {
        id: 'inv-1',
        company_id: 'company-sandbox',
        user_id: 'user-1',
        invoice_number: 'F-100',
        due_date: overdueDate,
        total: 1000,
        remaining_amount: 1000,
        status: 'sent',
        customer: { id: 'cust-1', name: 'Kund AB', email: 'kund@test.se' },
      },
    ])
    tableFixtures.set('invoice_reminders', [])
    tableFixtures.set('company_settings', [
      { company_id: 'company-sandbox', is_sandbox: true, send_invoice_reminders: true },
    ])

    const result = await processOverdueReminders()

    expect(sendEmailMock).not.toHaveBeenCalled()
    expect(result.sent).toBe(0)
  })

  it('honours the per-company reminder kill switch', async () => {
    const overdueDate = new Date(Date.now() - 20 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
    tableFixtures.set('invoices', [
      {
        id: 'inv-1',
        company_id: 'company-1',
        user_id: 'user-1',
        invoice_number: 'F-100',
        due_date: overdueDate,
        total: 1000,
        remaining_amount: 1000,
        status: 'sent',
        customer: { id: 'cust-1', name: 'Kund AB', email: 'kund@test.se' },
      },
    ])
    tableFixtures.set('invoice_reminders', [])
    tableFixtures.set('company_settings', [
      { company_id: 'company-1', is_sandbox: false, send_invoice_reminders: false },
    ])

    const result = await processOverdueReminders()

    expect(sendEmailMock).not.toHaveBeenCalled()
    expect(result.sent).toBe(0)
  })
})

describe('processOverdueReminders — credit-note filter', () => {
  beforeEach(() => {
    chainCalls.length = 0
    tableFixtures.clear()
  })

  it('excludes credit notes via .is("credited_invoice_id", null)', async () => {
    await processOverdueReminders()

    const isCall = chainCalls.find(
      (c) => c.method === 'is' && c.args[0] === 'credited_invoice_id',
    )

    expect(
      isCall,
      'overdue-invoice query must filter out credit notes — credit notes have a negative total and must never trigger a payment reminder (e.g. KR-F2026002)',
    ).toBeDefined()
    expect(isCall?.args[1]).toBeNull()
  })

  it('combines the credit-note filter with status allowlist and due_date cutoff', async () => {
    await processOverdueReminders()

    const inStatus = chainCalls.find(
      (c) => c.method === 'in' && c.args[0] === 'status',
    )
    const isCreditedNull = chainCalls.find(
      (c) => c.method === 'is' && c.args[0] === 'credited_invoice_id',
    )
    const lteDueDate = chainCalls.find(
      (c) => c.method === 'lte' && c.args[0] === 'due_date',
    )

    expect(inStatus?.args[1]).toEqual(['sent', 'partially_paid', 'overdue'])
    expect(isCreditedNull?.args[1]).toBeNull()
    expect(lteDueDate).toBeDefined()
  })

  it('uses a positive allowlist (sent + partially_paid + overdue) so paid / cancelled / credited can never match', async () => {
    await processOverdueReminders()

    const inStatus = chainCalls.find(
      (c) => c.method === 'in' && c.args[0] === 'status',
    )
    expect(inStatus?.args[1]).toEqual(['sent', 'partially_paid', 'overdue'])

    // Defense in depth: ensure no .eq('status', terminal) somehow snuck in.
    const eqTerminal = chainCalls.find(
      (c) =>
        c.method === 'eq' &&
        c.args[0] === 'status' &&
        ['paid', 'cancelled', 'credited'].includes(
          c.args[1] as string,
        ),
    )
    expect(eqTerminal).toBeUndefined()
  })

  it('includes overdue in the allowlist so level-2 and level-3 reminders re-fire after the first reminder flips status', async () => {
    await processOverdueReminders()
    const inStatus = chainCalls.find(
      (c) => c.method === 'in' && c.args[0] === 'status',
    )
    expect(inStatus?.args[1]).toContain('overdue')
  })
})

describe('bookSentReminderFee', () => {
  it('books the fee and links it to the reminder row', async () => {
    createReminderFeeEntryMock.mockResolvedValueOnce({ journal_entry_id: 'je-fee' })
    const update = vi.fn().mockReturnValue({ eq: () => ({ eq: async () => ({ error: null }) }) })
    const supabase = { from: vi.fn(() => ({ update })) }
    const id = await bookSentReminderFee(supabase as never, {
      invoiceId: 'inv-1', invoiceNumber: 'F-100', companyId: 'c1', userId: 'u1', reminderId: 'rem-1', feeAmount: 60, asOfDate: '2026-09-25',
    })
    expect(id).toBe('je-fee')
    expect(createReminderFeeEntryMock).toHaveBeenCalledWith(supabase, expect.objectContaining({ feeAmount: 60, invoiceId: 'inv-1' }))
    expect(update).toHaveBeenCalledWith({ fee_journal_entry_id: 'je-fee' })
  })

  it('never throws — the reminder has already been sent', async () => {
    createReminderFeeEntryMock.mockRejectedValueOnce(new Error('period locked'))
    const supabase = { from: vi.fn() }
    await expect(bookSentReminderFee(supabase as never, {
      invoiceId: 'inv-1', invoiceNumber: 'F-100', companyId: 'c1', userId: 'u1', reminderId: 'rem-1', feeAmount: 60, asOfDate: '2026-09-25',
    })).resolves.toBeNull()
  })
})

it('F130 never falls back to a lower reminder after a late first send', () => {
  expect(determineReminderLevel(50, [])).toBe(3)
  expect(determineReminderLevel(50, [3])).toBeNull()
  expect(determineReminderLevel(33, [2])).toBeNull()
})
