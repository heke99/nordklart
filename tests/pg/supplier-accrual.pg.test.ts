import { it, expect, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { CreateJournalEntryInput, SupplierInvoiceItem } from '@/types'
import { createQueuedMockSupabase, makeSupplierInvoice } from '@/tests/helpers'
import { createSupplierInvoicePrivatelyPaidEntry, createSupplierInvoiceRegistrationEntry } from '@/lib/bookkeeping/supplier-invoice-entries'
import { computeInstallments } from '@/lib/bookkeeping/accruals/compute'
import { postDueInstallments } from '@/lib/bookkeeping/accruals/service'
import { findFiscalPeriod } from '@/lib/bookkeeping/engine'
import { seedSettlementCompany, insertSupplierInvoice } from './settlement-fixtures'
import { insertChartAccounts } from './fixtures'
import { getPool, withServiceRole } from './setup'

// Use the actual line builders and PostgreSQL posting functions. Simulate
// PostgREST for settings, due-row lookup and compare-and-set acknowledgments.
vi.mock('@/lib/bookkeeping/engine', () => ({
  findFiscalPeriod: vi.fn(),
  createJournalEntry: async (_db: unknown, company: string, user: string, plan: CreateJournalEntryInput) =>
    withServiceRole(async client => {
      const { rows } = await client.query(
        `SELECT (public.create_planned_draft_entry($1,$2,$3,ARRAY[$4::text],$5,$6,'TEST')).id`,
        [company, user, plan, plan.source_type, plan.entry_date, plan.source_id],
      )
      await client.query("SELECT public.commit_journal_entry($1,$2,'user_accept',null,'user',null)", [company, rows[0].id])
      return rows[0]
    }),
}))

it.each([true, false])('F104 posts 240 to 1790, then three releases of 80, private = %s', async privatePaid => {
  const s = await seedSettlementCompany()
  await insertChartAccounts({ ...s, accountNumbers: ['1790','6110','2893'] })
  const id = await insertSupplierInvoice({ ...s, total: 300 })
  const invoice = makeSupplierInvoice({
    id, invoice_date: '2026-03-26', total: 300, subtotal: 240, vat_amount: 60, paid_with_private_funds: privatePaid,
  })
  const { rows: [{ item }] } = await getPool().query<{ item: SupplierInvoiceItem }>(
    `INSERT INTO supplier_invoice_items(supplier_invoice_id, description, unit_price, quantity, line_total,
       account_number, vat_rate, vat_amount, accrual_period_start, accrual_period_end, accrual_balance_account)
     VALUES ($1,'Avtal',240,1,240,'6110',0.25,60,'2026-04-01','2026-06-30','1790') RETURNING to_jsonb(supplier_invoice_items) AS item`, [id])
  const { supabase, enqueue } = createQueuedMockSupabase()
  const db = supabase as unknown as SupabaseClient
  vi.mocked(findFiscalPeriod).mockResolvedValue(s.fiscalPeriodId)
  enqueue({ data: { vat_deduction_percent: 100 } })
  if (privatePaid) await createSupplierInvoicePrivatelyPaidEntry(db, s.companyId, s.userId, invoice, [item], 'aktiebolag')
  else await createSupplierInvoiceRegistrationEntry(db, s.companyId, s.userId, invoice, [item], 'swedish_business')

  const balances = async () => {
    const { rows } = await getPool().query(
      `SELECT account_number, sum(debit_amount-credit_amount)::float as amount
       FROM journal_entries e JOIN journal_entry_lines l ON l.journal_entry_id=e.id
       WHERE e.company_id=$1 AND e.status='posted' GROUP BY account_number`, [s.companyId])
    return Object.fromEntries(rows.map(row => [row.account_number, row.amount]))
  }
  const fixed = { '2641': 60, [privatePaid ? '2893' : '2440']: -300 }
  expect(await balances()).toEqual({ ...fixed, '1790': 240 })
  const schedule = {
    id: item.id, user_id: s.userId, status: 'active', direction: 'expense', posting_floor_date: '2026-03-26',
    balance_account: item.accrual_balance_account, target_account: item.account_number,
  }
  const installments = computeInstallments(Number(item.line_total), '2026-04-01', '2026-06-30')
  expect(installments.map(row => row.amount)).toEqual([80,80,80])
  enqueue({ data: installments.map(row => ({ ...row, schedule })) })
  enqueue({ data: {} })
  for (const row of installments) enqueue({ data: [row] })
  enqueue({ count: 0 })
  enqueue({ data: null })
  expect(await postDueInstallments(db, s.companyId, { today: '2026-06-30' })).toMatchObject({ posted: 3, failed: 0 })
  expect(await balances()).toEqual({ ...fixed, '1790': 0, '6110': 240 })
}, 30000)
