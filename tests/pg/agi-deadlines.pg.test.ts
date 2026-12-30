import { describe, expect, it } from 'vitest'
import { agiDates } from '@/lib/tax/agi-dates'
import { seedCompany } from '@/tests/pg/fixtures'
import { getPool, withUserContext } from '@/tests/pg/setup'

const row = { due_date: '2099-02-12', title: 'AGI', priority: 'important', status: 'upcoming',
  tax_deadline_type: 'arbetsgivardeklaration', tax_period: '2099-01', reminder_offsets: [1, 0] }

describe('AGI deadlines and receipt tracking', () => {
  it('creates an open historical filing deadline and restores a missing one upon a late receipt', async () => {
    const { userId, companyId } = await seedCompany()
    await withUserContext(userId, async c => {
      const read = async () => (await c.query(`
        select tax_period, due_date::text, status, is_completed, completed_at
        from deadlines where company_id=$1 and source='system' and tax_deadline_type='arbetsgivardeklaration'
      `, [companyId])).rows
      await c.query(`insert into deadlines (company_id,user_id,title,due_date,deadline_type,source,tax_deadline_type,tax_period)
        values ($1,$2,'Manuell','2020-04-15','tax','user','arbetsgivardeklaration','2020-03')`, [companyId, userId])
      const run = (await c.query(`insert into salary_runs(company_id,user_id,period_year,period_month,payment_date)
        values ($1,$2,2020,2,'2020-03-25') returning id`, [companyId, userId])).rows[0].id
      const agi = (await c.query(`insert into agi_declarations(company_id,user_id,salary_run_id,period_year,period_month,xml_content,individuppgifter)
        values ($1,$2,$3,2020,3,'<test/>','[]') returning id`, [companyId, userId, run])).rows[0].id
      // 12 April 2020 was Easter Sunday. The first banking day was Tuesday.
      const opened = { tax_period: '2020-03', due_date: '2020-04-14', status: 'overdue', is_completed: false, completed_at: null }
      expect(await read()).toEqual([opened])
      await c.query("update agi_declarations set status='pending_signature' where id=$1", [agi])
      expect(await read()).toEqual([opened])
      // Simulate an older declaration whose calendar row is missing at signature time.
      await c.query("delete from deadlines where company_id=$1 and source='system'", [companyId])
      const submittedAt = new Date('2020-04-20T08:00:00Z')
      const sign = () => c.query(`update agi_declarations set status='submitted', kvittensnummer='receipt',
        submitted_at=$2 where id=$1`, [agi, submittedAt])
      await sign()
      await sign()
      await c.query("select public.refresh_tax_deadlines($1,array[2020],'[]')", [companyId])
      expect(await read()).toEqual([{ ...opened, status: 'confirmed', is_completed: true, completed_at: submittedAt }])
      expect((await c.query("select is_completed from deadlines where company_id=$1 and source='user'", [companyId])).rows)
        .toEqual([{ is_completed: false }])
    })
  }, 90000)

  it.each([false, true])('matches the application filing calendar for missing deadlines, large employer %s', async large => {
    const { userId, companyId } = await seedCompany()
    const pool = getPool()
    await pool.query('update company_settings set vat_base_over_40m=$2 where company_id=$1', [companyId, large])
    await pool.query(`
      with runs as (
        insert into salary_runs(company_id,user_id,period_year,period_month,payment_date)
        select $1,$2,y,m,make_date(y,m,23) from generate_series(2020,2026) y cross join generate_series(1,12) m
        returning id, period_year, period_month
      )
      insert into agi_declarations(company_id,user_id,salary_run_id,period_year,period_month,xml_content,individuppgifter)
      select $1,$2,id,period_year,period_month,'<test/>','[]' from runs
    `, [companyId, userId])
    const { rows } = await pool.query(`select tax_period, due_date::text from deadlines where company_id=$1
      and source='system' and tax_deadline_type='arbetsgivardeklaration' order by tax_period`, [companyId])
    expect(rows).toHaveLength(84)
    for (const [i, record] of rows.entries()) {
      const year = 2020 + Math.floor(i / 12)
      const month = i % 12 + 1
      expect(record).toEqual({ tax_period: `${year}-${String(month).padStart(2, '0')}`, due_date: agiDates(year, month, large).filingDeadline })
    }
  }, 90000)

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
      await c.query("update salary_runs set status='corrected' where id=$1",[run])
      const correction = (await c.query("insert into salary_runs(company_id,user_id,period_year,period_month,payment_date,is_correction,corrects_run_id) values ($1,$2,2098,12,'2099-01-23',true,$3) returning id",[companyId,userId,run])).rows[0].id
      const changed = await c.query("update agi_declarations set salary_run_id=$2,xml_content='<new/>',is_correction=true where id=$1 returning status,kvittensnummer,prior_versions",[agi,correction])
      expect(changed.rows[0]).toMatchObject({status:'generated',kvittensnummer:null,prior_versions:[{kvittensnummer:'receipt',xml_content:'<test/>'}]})
      await c.query("update agi_declarations set status='pending_signature' where id=$1",[agi])
      await c.query('savepoint stale')
      await expect(c.query("update agi_declarations set status='submitted',kvittensnummer='receipt',submitted_at=now() where id=$1",[agi])).rejects.toThrow('Receipt does not match')
      await c.query('rollback to stale')
      await c.query("update agi_declarations set status='submitted',kvittensnummer='new',submitted_at=now() where id=$1",[agi])
      expect((await c.query('select agi_submitted_at from salary_runs where id=$1',[correction])).rows[0].agi_submitted_at).toBeTruthy()
    })
  }, 90000)

  it('refreshes two years of deadlines without duplicate inserts or rows', async () => {
    const { companyId } = await seedCompany()
    const pool = getPool()
    const batch = [2098,2099].flatMap(year => Array.from({length:12},(_,i) => ({
      ...row, due_date: `${year}-${String(i+1).padStart(2,'0')}-12`,
      tax_period: i ? `${year}-${String(i).padStart(2,'0')}` : `${year-1}-12`,
    })))
    const refresh = () => pool.query('select public.refresh_tax_deadlines($1,array[2098,2099],$2) as result', [companyId, JSON.stringify(batch)])
    expect((await refresh()).rows[0].result).toEqual({created:24,deleted:0})
    batch[0].due_date = '2098-01-26'
    expect((await refresh()).rows[0].result).toEqual({created:0,deleted:0})
    expect((await pool.query("select due_date::text from deadlines where company_id=$1 and tax_period='2097-12'",[companyId])).rows).toEqual([{due_date:'2098-01-26'}])
  })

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
