import { runSalaryCalculation } from '@/lib/salary/run-calculation'
import { buildPayrollInputs } from '@/lib/salary/salary-entries'
import { toBookingEmployee } from '@/lib/salary/booking-employee'
import { generateAgiDeclaration } from '@/lib/salary/agi/generate-declaration'
import type { PoolClient } from 'pg'
import { describe, expect, it } from 'vitest'
import { insertAuthUser, insertCompany, insertCompanyMember } from '@/tests/pg/fixtures'
import { getPool, withUserContext } from '@/tests/pg/setup'

/**
 * Covers 20260925120000_salary_run_atomic_writes. Every call runs as the
 * authenticated owner (RLS applies — both functions are SECURITY INVOKER);
 * withUserContext rolls back, so assertions run inside the same transaction.
 */

async function seed() {
  const userId = await insertAuthUser()
  const companyId = await insertCompany({ createdBy: userId, orgNumber: null })
  await insertCompanyMember({ companyId, userId, role: 'owner' })
  const employee = async (first: string, extra: Record<string, unknown> = {}) => {
    const cols = { first_name: first, last_name: 'Test', personnummer: `enc-${Math.random()}`, personnummer_last4: '1234',
      employment_start: '2025-01-01', monthly_salary: 40000, employment_degree: 100, salary_type: 'monthly', ...extra }
    const keys = Object.keys(cols)
    const { rows } = await getPool().query<{ id: string }>(
      `INSERT INTO public.employees (company_id, user_id, ${keys.join(', ')})
       VALUES ($1, $2, ${keys.map((_, i) => `$${i + 3}`).join(', ')}) RETURNING id`,
      [companyId, userId, ...Object.values(cols)],
    )
    return rows[0].id
  }
  return { userId, companyId, employee }
}

const createRun = (c: PoolClient, companyId: string, userId: string, month: number) =>
  c.query(`SELECT * FROM public.create_salary_run_with_employees($1, $2, 2026, $3, $4)`,
    [companyId, userId, month, `2026-${String(month).padStart(2, '0')}-25`])

describe('create_salary_run_with_employees', () => {
  it('creates the run, eligible employees and base lines in one call', async () => {
    const { userId, companyId, employee } = await seed()
    await employee('Anna', { employment_degree: 80 })
    await employee('Ägare', { employment_type: 'company_owner' })
    await employee('Slutat', { employment_end: '2025-12-31' })
    await employee('Börjar', { employment_start: '2026-06-01' })

    await withUserContext(userId, async (c) => {
      const { rows } = await createRun(c, companyId, userId, 3)
      expect(rows[0].employee_count).toBe(2)
      const lines = await c.query(
        `SELECT e.first_name, li.item_type, li.amount::float AS amount, li.account_number
           FROM public.salary_line_items li
           JOIN public.salary_run_employees s ON s.id = li.salary_run_employee_id
           JOIN public.employees e ON e.id = s.employee_id
          WHERE s.salary_run_id = $1 ORDER BY li.account_number`,
        [rows[0].run.id],
      )
      expect(lines.rows).toEqual([
        { first_name: 'Anna', item_type: 'monthly_salary', amount: 32000, account_number: '7210' },
        { first_name: 'Ägare', item_type: 'monthly_salary', amount: 40000, account_number: '7220' },
      ])
    })
  })

  it('a second run for the same period fails as a whole', async () => {
    const { userId, companyId, employee } = await seed()
    await employee('Anna')
    await withUserContext(userId, async (c) => {
      await createRun(c, companyId, userId, 4)
      await c.query('SAVEPOINT dup')
      await expect(createRun(c, companyId, userId, 4)).rejects.toMatchObject({ code: '23505' })
      await c.query('ROLLBACK TO SAVEPOINT dup')
      const { rows } = await c.query(
        `SELECT count(*)::int AS n FROM public.salary_run_employees s JOIN public.salary_runs r ON r.id = s.salary_run_id
          WHERE r.company_id = $1`, [companyId],
      )
      expect(rows[0].n).toBe(1)
    })
  })

  it('refuses a user without write access to the company', async () => {
    const { companyId } = await seed()
    const outsider = await insertAuthUser()
    await expect(withUserContext(outsider, (c) => createRun(c, companyId, outsider, 5)))
      .rejects.toMatchObject({ code: '42501' })
  })
})

describe('persist_salary_run_calculation', () => {
  const payload = (sreId: string, extraLine: Record<string, unknown> = {}) => JSON.stringify([{
    salary_run_employee_id: sreId,
    replace_item_types: ['sick_day2_14', 'semesterersattning'],
    replace_benefit_rows: true,
    insert_lines: [{ item_type: 'sick_day2_14', description: 'Sjuklön', quantity: 2, amount: 2500, account_number: '7281', sort_order: 100, ...extraLine }],
    update: { calculation_breakdown: {steps: []}, gross_salary: 40000, tax_withheld: 9000, net_salary: 31000, avgifter_amount: 12568, sick_days: 2, ytd_gross: 40000 },
  }])

  async function inDraftRun(fn: (c: PoolClient, r: { companyId: string; runId: string; sreId: string; userId: string }) => Promise<void>) {
    const s = await seed()
    await s.employee('Anna')
    await withUserContext(s.userId, async (c) => {
      const { rows } = await createRun(c, s.companyId, s.userId, 6)
      const runId = rows[0].run.id as string
      const sre = await c.query<{ id: string }>(`SELECT id FROM public.salary_run_employees WHERE salary_run_id = $1`, [runId])
      await fn(c, { companyId: s.companyId, runId, sreId: sre.rows[0].id, userId: s.userId })
    })
  }

  const persist = (c: PoolClient, companyId: string, runId: string, employees: string, totals = '{"total_gross": 40000, "total_tax": 9000}') =>
    c.query(`SELECT public.persist_salary_run_calculation($1, $2, $3::jsonb, $4::jsonb || jsonb_build_object('input_revision', (SELECT input_revision FROM public.salary_runs WHERE id=$2)), '{"config_year": 2026}'::jsonb) AS run`,
      [companyId, runId, employees, totals])

  it('replaces derived lines, updates the snapshot and the run totals together (idempotent)', async () => {
    await inDraftRun(async (c, r) => {
      await persist(c, r.companyId, r.runId, payload(r.sreId))
      await persist(c, r.companyId, r.runId, payload(r.sreId))
      const lines = await c.query(`SELECT item_type FROM public.salary_line_items WHERE salary_run_employee_id = $1 ORDER BY item_type`, [r.sreId])
      expect(lines.rows.map((l) => l.item_type)).toEqual(['monthly_salary', 'sick_day2_14'])
      const snap = await c.query(`SELECT gross_salary::float AS g, sick_days::float AS s FROM public.salary_run_employees WHERE id = $1`, [r.sreId])
      expect(snap.rows[0]).toEqual({ g: 40000, s: 2 })
      const run = await c.query(`SELECT total_gross::float AS g, calculation_params FROM public.salary_runs WHERE id = $1`, [r.runId])
      expect(run.rows[0]).toMatchObject({ g: 40000, calculation_params: { config_year: 2026 } })
    })
  })

  it('writes nothing when any part fails', async () => {
    await inDraftRun(async (c, r) => {
      await c.query('SAVEPOINT p')
      await expect(persist(c, r.companyId, r.runId, payload(r.sreId, { description: null }), '{"total_gross": 1}')).rejects.toBeDefined()
      await c.query('ROLLBACK TO SAVEPOINT p')
      const run = await c.query(`SELECT total_gross FROM public.salary_runs WHERE id = $1`, [r.runId])
      expect(Number(run.rows[0].total_gross ?? 0)).toBe(0)
      const lines = await c.query(`SELECT count(*)::int AS n FROM public.salary_line_items WHERE salary_run_employee_id = $1`, [r.sreId])
      expect(lines.rows[0].n).toBe(1)
    })
  })

  it('refuses a run that is no longer a draft', async () => {
    await inDraftRun(async (c, r) => {
      await persist(c, r.companyId, r.runId, payload(r.sreId))
      await c.query(`UPDATE public.salary_runs SET status = 'review' WHERE id = $1`, [r.runId])
      await expect(persist(c, r.companyId, r.runId, '[]')).rejects.toMatchObject({ code: '55000' })
    })
  })

  it('refuses an employee row that is not on the run', async () => {
    await inDraftRun(async (c, r) => {
      await expect(persist(c, r.companyId, r.runId, payload('00000000-0000-4000-8000-000000000000'))).rejects.toMatchObject({ code: '22023' })
    })
  })
  it('rejects stale calculations, invalidates a review on a line edit and zeroes an empty run', async () => {
    await inDraftRun(async (c,r) => {
      await persist(c,r.companyId,r.runId,payload(r.sreId))
      const {rows:[review]} = await c.query("UPDATE public.salary_runs SET status='review' WHERE id=$1 RETURNING input_revision",[r.runId])
      await c.query("UPDATE public.salary_line_items SET amount=800 WHERE salary_run_employee_id=$1 AND item_type='monthly_salary'",[r.sreId])
      const {rows:[run]} = await c.query('SELECT status, calculated_revision FROM public.salary_runs WHERE id=$1',[r.runId])
      expect(run).toEqual({status:'draft',calculated_revision:null})
      await c.query('SAVEPOINT stale')
      await expect(c.query("UPDATE public.salary_runs SET status='review' WHERE id=$1",[r.runId])).rejects.toMatchObject({code:'55000'})
      await c.query('ROLLBACK TO SAVEPOINT stale')
      await expect(c.query("SELECT public.persist_salary_run_calculation($1,$2,$3,$4,'{}')",
        [r.companyId,r.runId,payload(r.sreId),JSON.stringify({input_revision:review.input_revision})])).rejects.toMatchObject({code:'40001'})
      await c.query('ROLLBACK TO SAVEPOINT stale')
      await persist(c,r.companyId,r.runId,payload(r.sreId))
      await c.query('DELETE FROM public.salary_run_employees WHERE id=$1',[r.sreId])
      expect((await c.query('SELECT total_gross::float FROM public.salary_runs WHERE id=$1',[r.runId])).rows[0].total_gross).toBe(0)
    })
  })

  it('keeps hours and absence intact on rejection, including shift times and VAB numbering', async () => {
    await inDraftRun(async (c,r) => {
      const {rows:[sre]} = await c.query('SELECT employee_id FROM public.salary_run_employees WHERE id=$1',[r.sreId])
      const save = async (date:string,hours:number,absence:string|null) => (await c.query(
        'SELECT public.save_salary_day($1,$2,$3,$4,$5,NULL,$6,$7,$8) AS row',
        [r.companyId,sre.employee_id,date,hours,absence,r.sreId,absence?null:'18:00',absence?null:'22:00'],
      )).rows[0].row
      const d='2026-06-08'
      const worked=await save(d,4,null)
      const vab=await save(d,8,'vab')
      expect(worked).toMatchObject({start_time:'18:00:00',end_time:'22:00:00'})
      expect(vab.franvaro_specifikationsnummer).toBe(1)
      await c.query('SAVEPOINT day')
      await expect(save(d,17,null)).rejects.toMatchObject({code:'23514'})
      await c.query('ROLLBACK TO SAVEPOINT day')
      await expect(save(d,21,'vab')).rejects.toMatchObject({code:'23514'})
      await c.query('ROLLBACK TO SAVEPOINT day')
      expect((await c.query('SELECT to_jsonb(d) AS row FROM public.salary_worked_days d WHERE id=$1',[worked.id])).rows[0].row).toEqual(worked)
      expect((await c.query('SELECT to_jsonb(d) AS row FROM public.salary_absence_days d WHERE id=$1',[vab.id])).rows[0].row).toEqual(vab)
      expect(await save(d,4,'vab')).toMatchObject({id:vab.id,franvaro_specifikationsnummer:1})
      const parental=await save('2026-06-09',8,'parental')
      expect(parental.franvaro_specifikationsnummer).toBe(2)
      await c.query('DELETE FROM public.salary_absence_days WHERE id=$1',[parental.id])
      expect((await save('2026-06-09',4,'parental')).franvaro_specifikationsnummer).toBe(3)
    })
  })
  it('F32 keeps VAB and parental identifiers through retries, withdrawal and AGI draft regeneration', async () => {
    await inDraftRun(async (c, r) => {
      const { rows: [{ employee_id }] } = await c.query('SELECT employee_id FROM public.salary_run_employees WHERE id=$1', [r.sreId])
      const save = async (date:string, type:string) => (await c.query(
        'SELECT public.save_salary_day($1,$2,$3,8,$4,NULL,$5,NULL,NULL) AS row',
        [r.companyId, employee_id, date, type, r.sreId],
      )).rows[0].row
      // Only calendar rows and their audit triggers use the real authenticated transaction.
      // Keep the remaining payroll snapshot constant and capture writes locally.
      let draft: Record<string, unknown> | null = null
      async function generate() {
        const { rows } = await c.query(
          "SELECT to_jsonb(d) AS day FROM public.salary_absence_days d WHERE employee_id=$1 AND absence_date BETWEEN '2026-06-01' AND '2026-06-30' ORDER BY absence_date", [employee_id])
        const run = {id:r.runId,period_year:2026,period_month:6,payment_date:'2026-07-25',status:'review'}
        const roster = {employee_id,employee:{personnummer:'199001019802',specification_number:1,f_skatt_status:'a_skatt'},
          gross_salary:30000,tax_withheld:9000,avgifter_basis:30000,avgifter_amount:9426,avgifter_rate:0.3142,line_items:[],line_count:[{count:0}]}
        const db={from(table:string){
          const records=table==='salary_absence_days'?rows.map(row=>row.day):table==='salary_runs'?[run]:[roster]
          return {
            select(){return this},eq(){return this},in(){return this},limit(){return this},
            gte(field:string,value:string){if(field==='absence_date')expect(value).toBe('2026-06-01');return this},
            lte(field:string,value:string){if(field==='absence_date')expect(value).toBe('2026-06-30');return this},
            single:async()=>({data:table==='salary_runs'?run:table==='agi_declarations'?draft:
              {name:'Prov AB',org_number:'5560125790',phone:'0701234567',email:'prov@example.test'}}),
            maybeSingle:async()=>({data:draft}),
            then(resolve:(value:unknown)=>void){resolve({data:records,count:records.length})},
            insert(data:Record<string,unknown>){draft={id:'agi',...data};return this},
            update(data:Record<string,unknown>){if(table==='agi_declarations')draft={id:'agi',...data};return this},
          }
        }}
        const result=await generateAgiDeclaration({supabase:db as never,companyId:r.companyId,userId:r.userId,
          salaryRunId:r.runId,requestId:'test',userEmail:null,log:{child:()=>console} as never})
        if(!result.ok)throw Error(JSON.stringify(result))
        expect(result.isCorrection).toBe(false)
        expect(result.periodMonth).toBe(7)
        return result.xml
      }
      const vab=await save('2026-06-08','vab')
      const fp=await save('2026-06-09','parental')
      expect(await save('2026-06-08','vab')).toMatchObject({id:vab.id,franvaro_specifikationsnummer:1})
      expect(await save('2026-06-09','parental')).toMatchObject({id:fp.id,franvaro_specifikationsnummer:2})
      const first=await generate()
      expect(first.match(/<gem:Franvarouppgift>/g)).toHaveLength(2)
      expect(first).toContain('FranvaroTimmarTFP faltkod="825">8<')
      expect(first).toContain('FranvaroTimmarFP faltkod="827">8<')
      await c.query('DELETE FROM public.salary_absence_days WHERE id=$1',[vab.id])
      const remaining=await generate()
      expect(remaining).not.toContain('FranvaroTimmarTFP')
      expect(remaining).toContain('FranvaroSpecifikationsnummer faltkod="822">2<')
      await c.query('DELETE FROM public.salary_absence_days WHERE id=$1',[fp.id])
      expect(await generate()).not.toContain('Franvarouppgift')
      expect((await save('2026-06-08','vab')).franvaro_specifikationsnummer).toBe(3)
      expect((await save('2026-06-09','parental')).franvaro_specifikationsnummer).toBe(4)
      const restored=await generate()
      expect(restored).toContain('FranvaroSpecifikationsnummer faltkod="822">3<')
      expect(restored).toContain('FranvaroSpecifikationsnummer faltkod="822">4<')
    })
  })
  it.each(['procentregeln','semesterersattning'])('L5/F33 recalculates and requires fresh approval for %s', async rule => {
    const { userId, companyId, employee } = await seed()
    const emp=await employee('Semester',{monthly_salary:21000,personnummer:'199001019802',vacation_rule:rule,
      vacation_days_per_year:25,is_sidoinkomst:true,f_skatt_status:'a_skatt'})
    await withUserContext(userId, async c=>{
      const id=(await createRun(c,companyId,userId,6)).rows[0].run.id
      const direct=rule==='semesterersattning'
      const run=async()=>(await c.query('SELECT to_jsonb(r) AS row FROM public.salary_runs r WHERE id=$1',[id])).rows[0].row
      const roster=async()=>(await c.query(`
        SELECT to_jsonb(s) || jsonb_build_object('employee',to_jsonb(e),'line_items',
          (SELECT jsonb_agg(li) FROM public.salary_line_items li WHERE li.salary_run_employee_id=s.id)) AS row
        FROM public.salary_run_employees s JOIN public.employees e ON e.id=s.employee_id WHERE s.salary_run_id=$1`,[id])).rows[0].row
      const save=async(date:string,hours:number,type='unpaid_leave')=>c.query(
        'SELECT public.save_salary_day($1,$2,$3,$4,$5,NULL,$6,NULL,NULL)',[companyId,emp,date,hours,type,(await roster()).id])
      await c.query("SELECT set_config('request.jwt.claim.role','authenticated',true)")
      const config=(await c.query('SELECT to_jsonb(p) AS row FROM public.salary_payroll_config p WHERE config_year=2026')).rows[0].row
      async function calculate(pay:number,vacation:number){
        expect(await run()).toMatchObject({status:'draft',approved_by:null,approved_at:null,calculated_revision:null})
        const calendar=(await c.query('SELECT to_jsonb(d) AS row FROM public.salary_absence_days d WHERE employee_id=$1',[emp])).rows
        const tables:Record<string,unknown>={salary_runs:await run(),salary_payroll_config:config,
          salary_run_employees:[await roster()],salary_absence_days:calendar.map(d=>d.row)}
        const db={
          from(table:string){
            let history=false
            return {
              select(columns:string){history=columns.includes('salary_runs!inner');return this},
              eq(){return this},in(){return this},lt(){return this},lte(){return this},gte(){return this},
              order(){return this},range(){return this},or(){return this},is(){return this},not(){return this},
              single:async()=>({data:tables[table]}),
              then(resolve:(value:unknown)=>void){resolve({data:history?[]:tables[table]??[]})},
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
        const gross=pay+(direct?vacation:0)
        expect(await run()).toMatchObject({total_gross:gross,total_vacation_accrual:direct?0:vacation})
        const row=await roster()
        expect(row.gross_salary).toBe(gross)
        const extras=row.line_items.filter((line:{item_type:string})=>line.item_type==='semesterersattning')
        expect(extras.map((line:{amount:number})=>line.amount)).toEqual(direct?[vacation]:[])
        const journal=buildPayrollInputs({...await run(),employees:[toBookingEmployee(row)]},'period')
        expect(journal.vacationInput?.lines.find(l=>l.account_number==='2920')?.credit_amount??0).toBe(direct?0:vacation)
        await c.query("UPDATE public.salary_runs SET status='review' WHERE id=$1",[id])
        await c.query("UPDATE public.salary_runs SET status='approved',approved_at=now(),approved_by=$2 WHERE id=$1",[id,userId])
        expect(await run()).toMatchObject({status:'approved',approved_by:userId})
      }
      await save('2026-06-08',4)
      await calculate(20500,2460)
      await save('2026-06-08',8)
      await c.query('SAVEPOINT stale')
      await expect(c.query("UPDATE public.salary_runs SET status='review' WHERE id=$1",[id])).rejects.toMatchObject({code:'55000'})
      await c.query('ROLLBACK TO SAVEPOINT stale')
      await calculate(20000,2400)
      await save('2026-06-09',8)
      await calculate(19000,2280)
      await save('2026-06-10',8,'vab')
      await calculate(18000,2280)
      await c.query("DELETE FROM public.salary_absence_days WHERE employee_id=$1 AND absence_type='unpaid_leave'",[emp])
      await calculate(20000,2520)
    })
  },60000)
})
