import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import { getPool } from '@/tests/pg/setup'
import { insertAuthUser, insertCompany, insertFiscalPeriod } from '@/tests/pg/fixtures'

const query = (sql: string, values: unknown[] = []) => getPool().query(sql, values)
async function invoice(overdue = false) {
  const user = await insertAuthUser()
  const company = await insertCompany({ createdBy: user })
  const id = randomUUID()
  await query(`insert into invoices(id,user_id,company_id,invoice_date,due_date,invoice_number,status,total,remaining_amount,reminder_fee_agreed)
      values($1,$2,$3,least(current_date-65,date '2026-05-01'),current_date+$4::int,'F1','sent',1250.25,1250.25,true)`,
  [id, user, company, overdue ? -50 : 10])
  return { id, user, company }
}

async function offer(recourse: boolean, expired = false) {
  const { id, user, company } = await invoice()
  const app = randomUUID(), oid = randomUUID()
  await query(`insert into invoice_financing_applications(id,company_id,invoice_id,provider_slug,status,
    requested_amount,provider_reference,recourse) values($1,$2,$3,'sandbox','offer_created',1250.25,'provider',$4)`,
  [app, company, id, recourse])
  await query(`insert into invoice_financing_offers(id,company_id,application_id,offered_amount,fee_percent,
    fee_amount,payout_amount,recourse,valid_until) values($1,$2,$3,1250.25,3,37.51,1212.74,$4,current_date+$5::int)`,
  [oid, company, app, recourse, expired ? -1 : 7])
  const claim = async () => (await query(`select claim_financing_offer($1,$2,$3,$4,'provider',1212.74,37.51,$5) as state`,
    [company, app, oid, user, recourse])).rows[0].state
  const finish = async (result: string, voucher: string | null) => (await query(
    'select resolve_financing_claim($1,$2,$3,$4,$5,$6) as state', [company, app, oid, user, result, voucher])).rows[0].state
  return { id, user, company, app, claim, finish }
}

it.each([true, false])('F128 one reservation and one settlement for recourse %s', async recourse => {
  const { id, user, company, claim, finish } = await offer(recourse)
  expect((await Promise.all([claim(), claim()])).sort()).toEqual(['claimed', 'stale'])
  const period = await insertFiscalPeriod({ userId: user, companyId: company })
  const voucher = randomUUID()
  await query(`with e as (insert into journal_entries(id,user_id,company_id,fiscal_period_id,source_id,voucher_number,
    entry_date,description,source_type,status) values($1,$2,$3,$4,$5,1,'2026-06-01','Payout','manual','posted') returning id)
    insert into journal_entry_lines(journal_entry_id,account_number,debit_amount,credit_amount)
    select id,'1930',1212.74,0 from e union all select id,'6064',37.51,0 from e union all select id,'1510',0,1250.25 from e
    union all select id,'1512',1250.25,0 from e where $6 union all select id,'2330',0,1250.25 from e where $6`,
  [voucher, user, company, period, id, recourse])
  expect(await finish('paid_out', voucher)).toBe('paid_out')
  expect(await finish('paid_out', voucher)).toBe('stale')
  const asOf = async (date: string) => (await query(
    'select * from public.historical_open_items_at($1,$2) where source_id=$3', [company, date, id])).rows
  expect(await asOf('2026-05-31')).toHaveLength(1)
  expect(await asOf('2026-06-01')).toHaveLength(recourse ? 1 : 0)
  const row = (await query('select status,remaining_amount from invoices where id=$1', [id])).rows[0]
  expect(row.status).toBe(recourse ? 'pledged' : 'assigned')
  expect(Number(row.remaining_amount)).toBe(recourse ? 1250.25 : 0)
  await expect(query("update invoices set status='paid' where id=$1", [id])).rejects.toThrow('reconciliation')
  await expect(query(`insert into invoice_payments(company_id,user_id,invoice_id,payment_date,amount)
    values ($1,$2,$3,current_date,1250.25)`, [company, user, id])).rejects.toThrow('reconciliation')
  expect((await query('select * from invoice_financing_settlements where company_id=$1', [company])).rows).toHaveLength(1)
})

it.each(['paid', 'partially_paid', 'credited'])('F129 a %s invoice cannot be reserved', async status => {
  const { id, claim } = await offer(false)
  await query('update invoices set status=$2,remaining_amount=75 where id=$1', [id, status])
  expect(await claim()).toBe('stale')
})

it('F129 a definite refusal releases the receivable', async () => {
  const { id, claim, finish } = await offer(false)
  expect(await claim()).toBe('claimed')
  expect(await finish('rejected', null)).toBe('rejected')
  expect((await query('select status from invoices where id=$1', [id])).rows[0].status).toBe('sent')
})

it('F139 expired offers free the active application slot', async () => {
  const { id, company, claim } = await offer(false, true)
  expect(await claim()).toBe('expired')
  await query(`insert into invoice_financing_applications(company_id,invoice_id,provider_slug,requested_amount)
    values($1,$2,'sandbox',1250.25)`, [company, id])
})

it.each(['disputed', 'marked_paid'])('F130/F133 send once and accept one %s response', async action => {
  const { id, company, user } = await invoice(true)
  const send = (level: number) => query(`insert into invoice_reminders(company_id,invoice_id,user_id,
    reminder_level,email_to,send_status,principal_amount,reminder_fee)
    values($1,$2,$3,$4,'customer@test.invalid','pending',1250.25,60)`, [company, id, user, level])
  const results = await Promise.allSettled([send(3), send(3)])
  expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1)
  const token = (await query("update invoice_reminders set send_status='sent' where invoice_id=$1 returning action_token", [id])).rows[0].action_token
  await expect(send(2)).rejects.toThrow('already claimed')
  const answer = async () => (await query('select answer_invoice_reminder($1,$2) as result', [token, action])).rows[0].result
  expect((await Promise.all([answer(), answer()])).sort()).toEqual(['saved', 'used'])
  expect((await query('select status from invoices where id=$1', [id])).rows[0].status).toBe(action === 'disputed' ? 'disputed' : 'sent')
  expect((await query('select * from invoice_payment_adjustments where invoice_id=$1', [id])).rows).toHaveLength(action === 'disputed' ? 1 : 0)
  expect((await query('select * from invoice_payments where invoice_id=$1', [id])).rows).toHaveLength(0)
})

it('F130 checks the agreement, current principal, failed retries and a single fee across levels', async () => {
  const { id, company, user } = await invoice(true)
  const send = (level: number, fee: number, base = 1250.25) => query(`insert into invoice_reminders(company_id,invoice_id,user_id,
    reminder_level,email_to,send_status,principal_amount,reminder_fee)
    values($1,$2,$3,$4,'customer@test.invalid','pending',$5,$6)`, [company, id, user, level, base, fee])
  await query('update invoices set reminder_fee_agreed=false where id=$1', [id])
  await expect(send(1, 60)).rejects.toThrow('fee not applicable')
  await expect(send(1, 0, 1000)).rejects.toThrow('no longer applicable')
  await query('update invoices set reminder_fee_agreed=true where id=$1', [id])
  await send(1, 60)
  await query("update invoice_reminders set send_status='failed' where invoice_id=$1", [id])
  await send(1, 60)
  await query("update invoice_reminders set send_status='sent' where invoice_id=$1 and send_status='pending'", [id])
  await expect(send(2, 60)).rejects.toThrow('already claimed')
  await send(2, 0)
})
