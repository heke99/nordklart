import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { insertChartAccounts } from './fixtures'
import { getPool, withServiceRole } from './setup'
import {
  customerPlan, insertBankTransaction, insertCustomerInvoice, insertSupplierInvoice,
  seedSettlementCompany, settleCustomerV2, settleSupplierV2, supplierPlan, type SettlementSeed,
} from './settlement-fixtures'

async function post(s: SettlementSeed, source: string, id: string, lines: [string, number, number][]) {
  return withServiceRole(async (c) => {
    const { rows } = await c.query(`SELECT (public.create_planned_draft_entry(
      $1, $2, $3, ARRAY[$4::text], '2026-04-01', $5, 'TEST')).id`, [s.companyId, s.userId, {
      fiscal_period_id: s.fiscalPeriodId, entry_date: '2026-04-01', source_type: source,
      description: 'Test', source_id: id,
      lines: lines.map(([account_number, debit_amount, credit_amount]) => ({ account_number, debit_amount, credit_amount })),
    }, source, id])
    await c.query('SELECT public.commit_journal_entry($1,$2,NULL,NULL,NULL,NULL)', [s.companyId, rows[0].id])
    return rows[0].id as string
  })
}

async function totals(s: SettlementSeed) {
  const { rows } = await getPool().query(`SELECT account_number, SUM(debit_amount - credit_amount)::int AS n
    FROM journal_entry_lines l JOIN journal_entries e ON e.id=l.journal_entry_id
    WHERE e.company_id=$1 AND e.status IN ('posted','reversed') GROUP BY account_number`, [s.companyId])
  return Object.fromEntries(rows.map((row) => [row.account_number, row.n]))
}

describe('payment corrections', () => {
  it.each([true, false])('classifies bank transactions at partial and final settlement (supplier %s)', async (supplier) => {
    const s = await seedSettlementCompany()
    const invoiceId = await (supplier ? insertSupplierInvoice : insertCustomerInvoice)({ ...s, total: 125 })
    for (const amount of [50, 75]) {
      const bankTransactionId = await insertBankTransaction({ ...s, amount: supplier ? -amount : amount })
      await getPool().query('UPDATE transactions SET is_business=NULL WHERE id=$1', [bankTransactionId])
      const result = await (supplier ? settleSupplierV2 : settleCustomerV2)({
        ...s, invoiceId, amount, expectedRemaining: amount === 50 ? 125 : 75, idempotencyKey: randomUUID(),
        bankTransactionId, plan: (supplier ? supplierPlan : customerPlan)({ ...s, invoiceId, amount }),
      })
      const { rows } = await getPool().query('SELECT * FROM transactions WHERE id=$1', [bankTransactionId])
      expect(rows[0]).toMatchObject({
        journal_entry_id: result.journal_entry_id, is_business: true,
        [supplier ? 'supplier_invoice_id' : 'invoice_id']: invoiceId,
      })
    }
  })

  it('keeps the posted registration and items, including after an aborted cancellation', async () => {
    const s = await seedSettlementCompany()
    await insertChartAccounts({ ...s, accountNumbers: ['6110'] })
    const id = await insertSupplierInvoice({ ...s, total: 200, status: 'registered' })
    const journal = await post(s, 'supplier_invoice_registered', id, [['6110',160,0],['2641',40,0],['2440',0,200]])
    const pool = getPool()
    await pool.query('UPDATE supplier_invoices SET registration_journal_entry_id=$1 WHERE id=$2', [journal, id])
    await pool.query(`INSERT INTO supplier_invoice_items(supplier_invoice_id,description,account_number)
      VALUES ($1,'A','6110'), ($1,'B','6110')`, [id])
    await expect(pool.query('DELETE FROM supplier_invoices WHERE id=$1', [id])).rejects.toThrow('SUPPLIER_INVOICE_BOOKED')
    const cancel = (abort: boolean) => withServiceRole(async (c) => {
      await c.query('SELECT public.cancel_registered_supplier_invoice($1,$2,$3,$4)', [s.companyId, s.userId, id, journal])
      if (abort) throw new Error('abort')
    })
    await expect(cancel(true)).rejects.toThrow('abort')
    expect(await totals(s)).toEqual({ '6110': 160, '2641': 40, '2440': -200 })
    await cancel(false)
    expect(await totals(s)).toEqual({ '6110': 0, '2641': 0, '2440': 0 })
    const { rows } = await pool.query(`SELECT status, remaining_amount::int AS due FROM supplier_invoices i
      JOIN supplier_invoice_items r ON i.id=r.supplier_invoice_id WHERE i.id=$1`, [id])
    expect(rows).toEqual(Array(2).fill({ status: 'reversed', due: 0 }))
    await expect(cancel(false)).rejects.toThrow()
  })

  it('keeps both payments and links across rollback, single, remaining and retry', async () => {
    const s = await seedSettlementCompany()
    const pool = getPool()
    for (const amount of [375,500]) {
      const invoiceId = await insertCustomerInvoice({ ...s, total: amount })
      const revenue = (account: string): [string,number,number][] =>
        [[account,amount,0],['3001',0,amount * 0.8],['2611',0,amount * 0.2]]
      const accrual = await post(s, 'invoice_created', invoiceId, revenue('1510'))
      const cash = await post(s, 'invoice_cash_payment', invoiceId, revenue('1930'))
      await pool.query('UPDATE invoices SET journal_entry_id=$1 WHERE id=$2', [accrual, invoiceId])
      const tx = await insertBankTransaction({ ...s, amount })
      await pool.query(`UPDATE invoices SET payment_journal_entry_id=$1, status='paid', paid_at='2026-04-01', paid_amount=total,
        remaining_amount=0 WHERE id=$2`, [cash, invoiceId])
      await pool.query('UPDATE transactions SET invoice_id=$1, journal_entry_id=$2 WHERE id=$3', [invoiceId, cash, tx])
      const { rows } = await pool.query(`INSERT INTO invoice_payments(user_id, company_id, invoice_id, amount, currency,
        transaction_id, journal_entry_id, payment_date) VALUES ($1,$2,$3,$4,'SEK',$5,$6,'2026-04-01') RETURNING id`,
      [s.userId,s.companyId,invoiceId,amount,tx,cash])
      const repair = (abort: boolean) => withServiceRole(async (c) => {
        await c.query('SELECT public.correct_cash_invoice_payment($1,$2,$3,$4)', [s.companyId,s.userId,rows[0].id,cash])
        if (abort) throw new Error('abort')
      })
      await expect(repair(true)).rejects.toThrow('abort')
      await repair(false)
      await expect(repair(false)).rejects.toThrow()
    }
    const { rows } = await pool.query(`SELECT p.amount::int AS amount FROM invoice_payments p
      JOIN transactions t ON t.id=p.transaction_id AND t.journal_entry_id=p.journal_entry_id AND t.invoice_id=p.invoice_id
      JOIN invoices i ON i.id=p.invoice_id AND i.payment_journal_entry_id=p.journal_entry_id
      JOIN journal_entries j ON j.id=p.journal_entry_id AND j.source_type='invoice_paid' AND j.entry_date=p.payment_date
      WHERE i.company_id=$1 AND i.status='paid' AND i.remaining_amount=0 AND i.paid_amount=p.amount
        AND p.payment_date='2026-04-01' AND t.is_business ORDER BY amount`, [s.companyId])
    expect(rows).toEqual([{ amount:375 },{ amount:500 }])
    expect(await totals(s)).toEqual({ '1930':875, '1510':0, '3001':-700, '2611':-175 })
  })
})
