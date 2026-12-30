import type { PoolClient } from 'pg'
import { expect, it } from 'vitest'
import { runSalaryCalculation } from '@/lib/salary/run-calculation'
import { buildPayrollInputs } from '@/lib/salary/salary-entries'
import { toBookingEmployee } from '@/lib/salary/booking-employee'
import { insertChartAccounts, seedCompany } from '@/tests/pg/fixtures'
import { getPool, withUserContext } from '@/tests/pg/setup'
import type { CreateJournalEntryInput } from '@/types'

async function payrollLedger(c:PoolClient, {userId,companyId,fiscalPeriodId}:Awaited<ReturnType<typeof seedCompany>>) {
  await c.query("SELECT set_config('request.jwt.claim.role','authenticated',true)")
  const config=(await c.query('SELECT to_jsonb(p) AS row FROM public.salary_payroll_config p WHERE config_year=2026')).rows[0].row
  async function draft(date:string, runId:string|null, lines:CreateJournalEntryInput['lines']) {
    const {rows}=await c.query(`
      INSERT INTO public.journal_entries
        (user_id,company_id,fiscal_period_id,voucher_number,voucher_series,entry_date,description,source_type,source_id,status)
      VALUES ($1,$2,$3,0,'L',$4,'Lön',$5,$6,'draft') RETURNING id`,
    [userId,companyId,fiscalPeriodId,date,runId?'salary_payment':'manual',runId])
    const id=rows[0].id
    await c.query(`
      INSERT INTO public.journal_entry_lines (journal_entry_id,account_number,debit_amount,credit_amount)
      SELECT $1,account_number,debit_amount,credit_amount
      FROM jsonb_to_recordset($2::jsonb) AS lines(account_number text,debit_amount numeric,credit_amount numeric)`,
    [id,JSON.stringify(lines)])
    return id
  }
  async function calculateAndBook(id:string,date:string,calculateOnly=false) {
    const run=async()=>(await c.query('SELECT to_jsonb(r) AS row FROM public.salary_runs r WHERE id=$1',[id])).rows[0].row
    const roster=async()=>(await c.query(`
      SELECT to_jsonb(s) || jsonb_build_object('employee',to_jsonb(e),'line_items',
        (SELECT jsonb_agg(li) FROM public.salary_line_items li WHERE li.salary_run_employee_id=s.id)) AS row
      FROM public.salary_run_employees s JOIN public.employees e ON e.id=s.employee_id
      WHERE s.salary_run_id=$1 ORDER BY e.first_name`,[id])).rows.map(r=>r.row)
    // Adapt Supabase reads to the transaction. No absences, premiums or benefits.
    const tables:Record<string,unknown>={salary_runs:await run(),salary_payroll_config:config,salary_run_employees:await roster()}
    const booked=(await c.query(`
      SELECT to_jsonb(s) || jsonb_build_object('vacation_earned',s.calculation_breakdown->'vacationEarned',
        'payment_date',r.payment_date,'employee',jsonb_build_object('identity_reference',e.identity_reference)) AS row
      FROM public.salary_run_employees s JOIN public.salary_runs r ON r.id=s.salary_run_id
      JOIN public.employees e ON e.id=s.employee_id
      WHERE r.company_id=$1 AND r.status='booked'`,[companyId])).rows.map(r=>r.row)
    const db={
      from(table:string){
        let history=false
        let start='',through='9999',before='9999'
        return {
          select(columns:string){history=columns.includes('salary_runs!inner');return this},
          eq(){return this},in(){return this},
          lt(field:string,value:string){if(field==='salary_run.payment_date')before=value;return this},
          lte(field:string,value:string){if(field==='salary_run.payment_date')through=value;return this},
          gte(field:string,value:string){if(field==='salary_run.payment_date')start=value;return this},
          order(){return this},range(){return this},or(){return this},is(){return this},not(){return this},
          single:async()=>({data:tables[table]}),
          then(resolve:(value:unknown)=>void){
            const data=history ? booked.filter(row=>row.payment_date>=start && row.payment_date<=through && row.payment_date<before) : tables[table]??[]
            resolve({data})
          },
        }
      },
      async rpc(name:string,args:Record<string,unknown>){
        expect(name).toBe('persist_salary_run_calculation')
        return {data:(await c.query('SELECT public.persist_salary_run_calculation($1,$2,$3,$4,$5) AS row',
          [companyId,id,JSON.stringify(args.p_employees),args.p_totals,args.p_calculation_params])).rows[0].row}
      },
    }
    const result=await runSalaryCalculation({companyId,salaryRunId:id,requestId:'test',supabase:db as never,log:{child:()=>console} as never})
    expect(result.ok).toBe(true)
    const employees=await roster()
    if (calculateOnly) return employees
    const journal=buildPayrollInputs({...await run(),employees:employees.map(toBookingEmployee)},fiscalPeriodId)
    await c.query("UPDATE public.salary_runs SET status='review' WHERE id=$1",[id])
    await c.query("UPDATE public.salary_runs SET status='approved',approved_at=now(),approved_by=$2 WHERE id=$1",[id,userId])
    await c.query("UPDATE public.salary_runs SET status='paid' WHERE id=$1",[id])
    await c.query('SELECT public.book_salary_run($1,$2,$3,$4,$5,NULL,$6)',[companyId,id,
      await draft(date,id,journal.salaryInput.lines), await draft(date,id,journal.avgifterInput!.lines),
      await draft(date,id,journal.vacationInput!.lines),userId])
    expect((await run()).status).toBe('booked')
    return employees
  }
  return {draft, calculateAndBook}
}

it('L4 posts twelve runs with opening supplements, June withdrawals and a July raise', async () => {
  const { userId, companyId, fiscalPeriodId } = await seedCompany()
  await insertChartAccounts({ userId, companyId, accountNumbers:
    ['1930','2091','2710','2731','2920','2940','7210','7285','7290','7510','7519'] })
  await getPool().query(`
    INSERT INTO public.employees (company_id,user_id,first_name,last_name,personnummer,personnummer_last4,
      employment_start,monthly_salary,employment_degree,salary_type,vacation_rule,vacation_days_per_year,
      semestertillagg_rate,is_sidoinkomst,f_skatt_status)
    VALUES ($1,$2,'A','Prov','199001019802','9802','2024-01-01',21000,100,'monthly','sammaloneregeln',25,0.0043,true,'a_skatt'),
           ($1,$2,'B','Prov','199001029801','9801','2024-01-01',30000,80,'monthly','sammaloneregeln',30,0.008,true,'a_skatt')`,
  [companyId,userId])

  await withUserContext(userId, async c => {
    const {draft,calculateAndBook}=await payrollLedger(c,{userId,companyId,fiscalPeriodId})
    const opening=await draft('2026-01-01',null,[
      {account_number:'2091',debit_amount:10536.60,credit_amount:0},
      {account_number:'2920',debit_amount:0,credit_amount:8017.50},
      {account_number:'2940',debit_amount:0,credit_amount:2519.10},
    ])
    await c.query('SELECT public.commit_journal_entry($1,$2,NULL,NULL,NULL,NULL)',[companyId,opening])

    for(let month=1;month<=12;month++){
      const date='2026-'+String(month).padStart(2,'0')+'-25'
      if(month===7) await c.query("UPDATE public.employees SET monthly_salary=35000 WHERE company_id=$1 AND first_name='B'",[companyId])
      const id=(await c.query('SELECT * FROM public.create_salary_run_with_employees($1,$2,2026,$3,$4)',
        [companyId,userId,month,date])).rows[0].run.id
      if(month===6) await c.query(`
        INSERT INTO public.salary_line_items(salary_run_employee_id,company_id,item_type,description,quantity,amount,is_vacation_basis)
        SELECT s.id,s.company_id,'vacation','Semestertillägg',e.vacation_days_per_year,
          CASE WHEN e.first_name='A' THEN 2257.50 ELSE 5760 END,false
        FROM public.salary_run_employees s JOIN public.employees e ON e.id=s.employee_id WHERE s.salary_run_id=$1`,[id])
      const employees=await calculateAndBook(id,date)
      expect(employees.map(e=>e.vacation_days_taken)).toEqual(month===6?[25,30]:[0,0])
      expect(employees.map(e=>e.gross_salary)).toEqual(month===6?[23257.5,29760]:[21000,month<7?24000:28000])
      const balances=await c.query(`
        SELECT account_number,sum(credit_amount-debit_amount)::float AS balance
        FROM public.journal_entries j JOIN public.journal_entry_lines l ON l.journal_entry_id=j.id
        WHERE j.company_id=$1 AND j.status='posted' AND account_number IN ('2920','2940')
        GROUP BY account_number ORDER BY account_number`,[companyId])
      // A earns 2257.50/year, B earns 480/month then 560/month at 80% employment.
      const earnedA=Math.round(225750*month/12)
      const earnedB=48000*Math.min(month,6)+56000*Math.max(0,month-6)
      const carry=month<6
      expect(balances.rows[0].balance).toBe(((carry?801750:0)+earnedA+earnedB)/100)
      // Employee-level fees in öre. The July raise changes the provision
      // prospectively. Earlier contributions retain the pre-raise basis.
      const fee=(basis:number)=>Math.round(basis*3142/10000)
      const feeB=fee(earnedB)
      expect(balances.rows[1].balance).toBe(((carry?251910:0)+fee(earnedA)+feeB)/100)
      if(month===12) expect(balances.rows).toEqual([
        {account_number:'2920',balance:8497.50},
        {account_number:'2940',balance:2669.92},
      ])
    }
    await c.query('SET CONSTRAINTS ALL IMMEDIATE')
  })
},90000)

it('L1 posts the youth cap once per payment month, including out-of-order bookings', async () => {
  const company = await seedCompany()
  const {companyId,userId} = company
  await insertChartAccounts({userId,companyId,accountNumbers:['1930','2710','2731','2920','2940','7210','7290','7510','7519']})
  await getPool().query(`
    INSERT INTO public.employees (company_id,user_id,first_name,last_name,personnummer,personnummer_last4,
      employment_start,monthly_salary,employment_degree,salary_type,vacation_rule,is_sidoinkomst,f_skatt_status)
    VALUES ($1,$2,'A','Prov','200401019807','9807','2024-01-01',20000,100,'monthly','sammaloneregeln',true,'a_skatt')`,
  [companyId,userId])
  await withUserContext(userId, async c => {
    const {calculateAndBook} = await payrollLedger(c,company)
    const post = async (periodMonth:number,date:string,salary:number) => {
      await c.query('UPDATE public.employees SET monthly_salary=$1 WHERE company_id=$2 AND monthly_salary IS DISTINCT FROM $1',[salary,companyId])
      const id=(await c.query('SELECT * FROM public.create_salary_run_with_employees($1,$2,2026,$3,$4)',
        [companyId,userId,periodMonth,date])).rows[0].run.id
      const [employee]=await calculateAndBook(id,date)
      return employee
    }
    const early = async (month:number) => {
      const id=(await c.query('SELECT * FROM public.create_salary_run_with_employees($1,$2,2026,$3,$4)',
        [companyId,userId,month,'2026-04-20'])).rows[0].run.id
      await calculateAndBook(id,'2026-04-20',true)
      return id
    }
    const a=await early(1)
    const b=await early(2)
    const review=(id:string)=>c.query("UPDATE public.salary_runs SET status='review' WHERE id=$1",[id])
    await c.query('SAVEPOINT pending')
    await review(a)
    await expect(review(b)).rejects.toThrow(/ungdomsavgiften/)
    await c.query('ROLLBACK TO SAVEPOINT pending')
    expect(await post(4,'2026-04-25',20000)).toMatchObject({avgifter_basis:20000,avgifter_amount:4162})
    await c.query('SAVEPOINT stale')
    await expect(review(b)).rejects.toThrow(/ungdomsavgiften/)
    await c.query('ROLLBACK TO SAVEPOINT stale')
    expect(await post(3,'2026-04-03',10000)).toMatchObject({avgifter_basis:10000,avgifter_amount:2611.50,ytd_gross:10000})
    expect(await post(5,'2026-05-01',10000)).toMatchObject({avgifter_basis:10000,avgifter_amount:2081,ytd_gross:40000})
    const amounts=await c.query(`
      SELECT EXTRACT(MONTH FROM j.entry_date)::int AS month, sum(credit_amount-debit_amount)::float AS amount
      FROM public.journal_entries j JOIN public.journal_entry_lines l ON l.journal_entry_id=j.id
      WHERE j.company_id=$1 AND j.status='posted' AND l.account_number='2731' GROUP BY 1 ORDER BY 1`,[companyId])
    // April: 25,000 × 20.81% = 5,202.50 and 5,000 × 31.42% = 1,571.
    // Keep the employee snapshot in öre but credit 2731 in declared kronor.
    expect(amounts.rows).toEqual([{month:4,amount:6773},{month:5,amount:2081}])
    await c.query('SET CONSTRAINTS ALL IMMEDIATE')
  })
},90000)

it('L1 serializes two concurrent reviews of the same youth allowance', async () => {
  const company = await seedCompany()
  const { companyId, userId } = company
  const pool = getPool()
  const first = await pool.connect()
  const second = await pool.connect()
  const begin = async (client: PoolClient) => {
    await client.query('BEGIN')
    await client.query("SELECT set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claim.role','authenticated',true)", [userId])
    await client.query("SET LOCAL ROLE authenticated")
    await client.query("SET LOCAL lock_timeout='20s'")
  }
  try {
    await begin(first)
    await first.query(`
      INSERT INTO public.employees (company_id,user_id,first_name,last_name,personnummer,personnummer_last4,
        employment_start,monthly_salary,employment_degree,salary_type,vacation_rule,is_sidoinkomst,f_skatt_status)
      VALUES ($1,$2,'A','Prov','200401019807','9807','2024-01-01',20000,100,'monthly','sammaloneregeln',true,'a_skatt')`,
    [companyId,userId])
    const { calculateAndBook } = await payrollLedger(first, company)
    const ids: string[] = []
    for (const month of [3, 4]) {
      const date = '2026-04-25'
      const id = (await first.query('SELECT * FROM public.create_salary_run_with_employees($1,$2,2026,$3,$4)',
        [companyId,userId,month,date])).rows[0].run.id
      await calculateAndBook(id,date,true)
      ids.push(id)
    }
    await first.query('COMMIT')
    await begin(first)
    await begin(second)
    const sql = "UPDATE public.salary_runs SET status='review' WHERE id=$1"
    expect((await first.query(sql,[ids[0]])).rowCount).toBe(1)
    const pid = (await second.query('SELECT pg_backend_pid() AS pid')).rows[0].pid
    const result = second.query(sql,[ids[1]]).then(() => null, error => error)
    let waiting = false
    for (let n=0; n<100 && !waiting; n++) {
      waiting = (await first.query('SELECT pg_backend_pid()=ANY(pg_blocking_pids($1)) AS waiting',[pid])).rows[0].waiting
      if (!waiting) await first.query('SELECT pg_sleep(0.02)')
    }
    expect(waiting).toBe(true)
    await first.query('COMMIT')
    expect(await result).toMatchObject({code:'55000', message:expect.stringContaining('ungdomsavgiften')})
    await second.query('ROLLBACK')
    const rows = await pool.query('SELECT status FROM public.salary_runs WHERE company_id=$1 ORDER BY period_month',[companyId])
    expect(rows.rows).toEqual([{status:'review'},{status:'draft'}])
  } finally {
    // On assertion failure, closing both clients also rolls back open transactions.
    first.release(true)
    second.release(true)
  }
}, 90000)
