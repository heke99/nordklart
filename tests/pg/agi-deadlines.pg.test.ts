import { describe, expect, it } from 'vitest'
import { seedCompany } from '@/tests/pg/fixtures'
import { getPool, withUserContext } from '@/tests/pg/setup'

const row = { due_date: '2099-02-12', title: 'AGI', priority: 'important', status: 'upcoming',
  tax_deadline_type: 'arbetsgivardeklaration', tax_period: '2099-01', reminder_offsets: [1, 0] }

describe('AGI deadlines and receipt tracking', () => {
  it('rolls back a failed refresh, preserves manual and completed rows and confirms only a signed AGI', async () => {
    const { userId, companyId } = await seedCompany()
    await withUserContext(userId, async c => {
      const refresh = (rows: object[]) => c.query('select public.refresh_tax_deadlines($1,array[2099],$2)', [companyId, JSON.stringify(rows)])
      const deadlines = async () => (await c.query('select id,status,is_completed from deadlines where company_id=$1 order by source', [companyId])).rows
      await c.query("insert into deadlines (user_id,company_id,title,due_date,deadline_type,source) values ($1,$2,'test','2099-02-12','tax','user')", [userId, companyId])
      await refresh([row])
      const before = await deadlines()
      expect(before).toHaveLength(2)
      await c.query('savepoint before_failure')
      await expect(refresh([{ ...row, priority: 'invalid', tax_period: '2099-02' }])).rejects.toThrow()
      await c.query('rollback to before_failure')
      await refresh([row])
      expect(await deadlines()).toEqual(before)
      const run = (await c.query("insert into salary_runs(company_id,user_id,period_year,period_month,payment_date) values ($1,$2,2098,12,'2099-01-23') returning id",[companyId,userId])).rows[0].id
      const agi = (await c.query("insert into agi_declarations(company_id,user_id,salary_run_id,period_year,period_month,xml_content,individuppgifter) values ($1,$2,$3,2099,1,'<test/>','[]') returning id",[companyId,userId,run])).rows[0].id
      await c.query("update agi_declarations set status='pending_signature' where id=$1",[agi])
      expect(await deadlines()).toEqual(before)
      await c.query("update agi_declarations set status='submitted',kvittensnummer='receipt',submitted_at=now() where id=$1",[agi])
      await refresh([])
      expect(await deadlines()).toEqual([{ ...before[0], status:'confirmed',is_completed:true },before[1]])
      expect((await c.query('select agi_submitted_at from salary_runs where id=$1',[run])).rows[0].agi_submitted_at).toBeTruthy()
    })
  }, 90000)

  it('preserves the first payment confirmation across two concurrent attempts and retry', async () => {
    const { userId, companyId } = await seedCompany()
    const pool = getPool()
    const agi = (await pool.query("insert into agi_declarations(company_id,user_id,period_year,period_month,xml_content,individuppgifter) values ($1,$2,2099,1,'<test/>','[]') returning id",[companyId,userId])).rows[0].id
    const mark = (stamp:string) => pool.query('update agi_declarations set tax_paid_at=$1 where id=$2 and tax_paid_at is null returning tax_paid_at',[stamp,agi])
    const writes = await Promise.all([mark('2099-02-01'),mark('2099-02-02')])
    expect(writes.flatMap(w => w.rows)).toHaveLength(1)
    expect((await mark('2099-02-03')).rowCount).toBe(0)
    expect((await pool.query("update agi_declarations set tax_paid_at='2099-02-04' where id=$1 returning tax_paid_at",[agi])).rows).toEqual(writes.flatMap(w => w.rows))
  })
})
