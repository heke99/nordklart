import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { expect, it, vi } from 'vitest'
import { POST as review } from '@/app/api/salary/runs/[id]/review/route'
import { POST as approve } from '@/app/api/salary/runs/[id]/approve/route'
import { PATCH as adjust } from '@/app/api/salary/runs/[id]/employees/[employeeId]/route'
import { GET as preview } from '@/app/api/salary/runs/[id]/preview/route'
import { GET as download } from '@/app/api/salary/runs/[id]/payslips/[employeeId]/pdf/route'
import { createSalaryRunEntries } from '../salary-entries'
import { toBookingEmployee } from '../booking-employee'
import { runSalaryCalculation } from '../run-calculation'

vi.mock('@/lib/api/with-route-context', () => ({withRouteContext: (_key:string,handler:unknown)=>handler}))
vi.mock('@/lib/init',()=>({ensureInitialized:vi.fn()}))
const drafts: unknown[]=[]
vi.mock('@/lib/bookkeeping/engine',()=>({
  findFiscalPeriod:async()=>'period',
  createDraftEntry:async(_db:unknown,_company:unknown,_user:unknown,input:unknown)=>{
    drafts.push(input)
    return {id:String(drafts.length)}
  },
}))
vi.mock('@/lib/events',()=>({eventBus:{emit:vi.fn()}}))
vi.mock('@/lib/auth/require-write',()=>({requireWritePermission:async()=>({ok:true})}))

// In-memory writes preserve the same snapshot between the calculation and each handler.
function fixture(){
  const run={id:'run',company_id:'company',payment_date:'2026-03-25',period_year:2026,period_month:3,status:'draft',input_revision:1,calculated_revision:null}
  const manual=[
    {item_type:'traktamente_taxfree',description:'Traktamente',amount:200},
    {item_type:'net_deduction_union',description:'Fackavgift',amount:500,is_net_deduction:true},
  ]
  const person={
    id:'sre',employee_id:'emp',line_items:manual,employee:{
      id:'emp',first_name:'Kim',last_name:'Prov',personnummer:'199001019802',employment_type:'employee',employment_start:'2025-01-01',
      salary_type:'hourly',hourly_rate:200,employment_degree:100,is_sidoinkomst:true,f_skatt_status:'a_skatt',
      vacation_rule:'none',vacation_days_per_year:25,clearing_number:'5123',bank_account_number:'1234567',
    },
  }
  const tables:Record<string,unknown>={
    salary_runs:run,companies:{name:'Prov AB'},salary_run_employees:person,
    salary_payroll_config:{config_year:2026,avgifter_total:0.3142,reduced_avgift_age:67,avgifter_minimum_annual:1000},
    salary_worked_days:Array.from({length:15},(_,i)=>({employee_id:'emp',work_date:'2026-03-'+String(i+1).padStart(2,'0'),hours:7})),
    employee_benefits:[{id:'car',employee_id:'emp',benefit_type:'car',description:'Bil',monthly_value:100}],
  }
  const db={
    from(table:string){
      let history=false
      if(table==='salary_run_employees') Object.assign(person,{line_count:[{count:person.line_items.length}]})
      const value=tables[table]
      return {
        select(fields=''){history=fields.includes('salary_runs!inner');return this},
        update(patch:object){Object.assign(value as object,patch);return this},
        single:async()=>({data:value}),maybeSingle:async()=>({data:value}),
        eq(){return this},in(){return this},lt(){return this},gte(){return this},lte(){return this},range(){return this},
        order(){return this},not(){return this},is(){return this},or(){return this},
        then(resolve:(value:unknown)=>void){resolve({count:1,data:history?[]:Array.isArray(value)?value:value?[value]:[]})},
      }
    },
    async rpc(name:string,args:{p_employees:{update:object;insert_lines:object[]}[];p_totals:object}){
      expect(name).toBe('persist_salary_run_calculation')
      const row=args.p_employees[0]
      Object.assign(person,row.update,{line_items:[...manual,...row.insert_lines]})
      Object.assign(run,args.p_totals,{calculated_revision:run.input_revision})
      return {data:run}
    },
  }
  const ctx={supabase:db as never,user:{id:'owner'},companyId:'company',salaryRunId:'run',requestId:'test',log:{child:()=>console} as never}
  const call=(handler:unknown,body?:object)=>(handler as (...args:unknown[])=>Promise<Response>)(
    new Request('http://localhost',body?{method:'PATCH',body:JSON.stringify(body),headers:{'content-type':'application/json'}}:{}),
    ctx,{params:Promise.resolve({id:'run',employeeId:'emp'})})
  return {ctx,call,person,run}
}

it('F31 rejects an obsolete payslip after the calendar changes, just like preview',async()=>{
  const {call}=fixture()
  expect((await call(preview)).status).toBe(409)
  expect((await call(download)).status).toBe(409)
})

it('F31 carries 105 hours, benefit, deduction and manual overrides through approval to balanced preview and PDF',async()=>{
  const {ctx,call,person,run}=fixture()
  expect(await runSalaryCalculation(ctx)).toMatchObject({ok:true})
  expect(person).toMatchObject({hours_worked:105,gross_salary:21000,benefit_values:100,net_deductions:500})
  expect((await call(review)).status).toBe(200)
  expect((await call(adjust,{tax_withheld_override:6100.99,reason:'Avstämning'})).status).toBe(400)
  expect((await call(adjust,{tax_withheld_override:6100,avgifter_amount_override:6500,reason:'Avstämning'})).status).toBe(200)
  expect((await call(approve)).status).toBe(200)
  expect(run.status).toBe('approved')
  const response=await call(preview)
  const {data}=await response.json()
  expect(response.status).toBe(200)
  type Line={account_number:string;debit_amount:number;credit_amount:number}
  const entries: {lines:Line[]}[]=[data.salaryEntry,data.avgifterEntry]
  for(const entry of entries)expect(entry.lines.reduce((a,l)=>a+l.debit_amount-l.credit_amount,0)).toBe(0)
  const balances=Object.fromEntries(entries.flatMap(e=>e.lines.map(l=>[l.account_number,l.debit_amount-l.credit_amount])))
  expect(balances).toEqual({'7210':21000,'7321':200,'2710':-6100,'2790':-500,'1930':-14600,'7510':6500,'2731':-6500})
  const accounts={
    select(){return this},eq(){return this},
    in(key:string,list:string[]){
      if(key==='id')return {eq:()=>({data:list.map((id,i)=>({id,...drafts[i] as object}))})}
      return {data:list.map(account_number=>({account_number}))}
    },
  }
  const book=vi.fn(async()=>({data:{status:'booked'}}))
  await createSalaryRunEntries({from:()=>accounts,rpc:book} as never,'company','owner',{
    ...run,voucher_series:'L',employees:[toBookingEmployee(person as never)],
  } as never)
  expect(book).toHaveBeenCalledWith('book_salary_run',expect.objectContaining({p_run_id:'run'}))
  expect(drafts).toHaveLength(2)
  expect(drafts[0]).toMatchObject(data.salaryEntry)
  expect(drafts[1]).toMatchObject(data.avgifterEntry)
  const pdf=await call(download)
  expect(pdf.status).toBe(200)
  if(existsSync('/usr/bin/pdftotext')){
    const text=execFileSync('/usr/bin/pdftotext',['-layout','-','-'],{input:Buffer.from(await pdf.arrayBuffer()),encoding:'utf8'}).replace(/\s/g,'')
    expect(text).toContain('Timlön105200,0021000,00')
    expect(text).toContain('Bruttolön21000,00')
    expect(text).toContain('Nettolöneavdrag−500,00')
    expect(text).toContain('Skattefriaersättningar200,00')
    expect(text).toContain('Nettolön(utbetalas)14600,00')
    expect(text).toContain('Preliminärskatt(manuelljustering)−6100,00')
    expect(text).toContain('Arbetsgivaravgifter(manuelljustering)6500,00')
    expect(text).toContain('Totalarbetsgivarkostnad27700,00')
    expect(text).toContain('JusteradnettolönEfterändratskatteavdrag14600,00')
    expect(text).toContain('JusteradarbetsgivarkostnadEfterändradeavgifter27700,00')
  }
},30000)

it('F33 sends both clocks to the atomic save from the single and batch handlers',async()=>{
  const {POST:save}=await import('@/app/api/salary/employees/[id]/worked-hours/route')
  const {POST:batch}=await import('@/app/api/salary/employees/[id]/worked-hours/batch/route')
  const rpc=vi.fn().mockResolvedValue({data:{id:'saved'}})
  const db={rpc,from(){return {select(){return this},eq(){return this},maybeSingle:async()=>({data:{id:'emp'}})}}}
  const submit=(handler:unknown,body:object)=>(handler as (...args:unknown[])=>Promise<Response>)(
    new Request('http://localhost',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({hours:4,start_time:'18:00',end_time:'22:00',...body})}),
    {supabase:db,companyId:'company',user:{id:'me'}},{params:Promise.resolve({id:'emp'})})
  expect((await submit(save,{work_date:'2026-03-09'})).status).toBe(201)
  expect((await submit(batch,{dates:['2026-03-10','2026-03-11']})).status).toBe(201)
  expect(rpc).toHaveBeenCalledTimes(3)
  for(const [index,date] of ['2026-03-09','2026-03-10','2026-03-11'].entries()){
    expect(rpc).toHaveBeenNthCalledWith(index+1,'save_salary_day',expect.objectContaining({p_date:date,p_hours:4,p_start:'18:00',p_end:'22:00'}))
  }
})

it('F33 keeps secondary employment when changing pay and rejects impossible dates before writing',async()=>{
  const {PATCH:contract}=await import('@/app/api/salary/employees/[id]/route')
  const {PATCH:date}=await import('@/app/api/salary/runs/[id]/route')
  const employee={salary_type:'hourly',is_sidoinkomst:true,f_skatt_status:'a_skatt',personnummer:'199001019802'}
  const run={status:'draft'}
  const db={from(table:string){
    const row=table==='employees'?employee:run
    return {select(){return this},eq(){return this},update(data:object){Object.assign(row,data);return this},
      single:async()=>({data:row}),maybeSingle:async()=>({data:row})}
  }}
  const patch=(handler:unknown,body:unknown)=>(handler as (...args:unknown[])=>Promise<Response>)(
    new Request('http://localhost',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify(body)}),
    {supabase:db,companyId:'company',user:{id:'me'}},{params:Promise.resolve({id:'id'})})
  expect((await patch(contract,{salary_type:'monthly',monthly_salary:21000})).status).toBe(200)
  expect(employee).toMatchObject({salary_type:'monthly',monthly_salary:21000,is_sidoinkomst:true})
  expect((await patch(contract,{is_sidoinkomst:false,tax_municipality:'Alingsås',tax_table_number:32})).status).toBe(200)
  expect((await patch(contract,{tax_municipality:'Boden'})).status).toBe(400)
  expect(employee).toMatchObject({tax_municipality:'Alingsås',tax_table_number:32})
  expect((await patch(contract,{tax_municipality:'Boden',tax_table_number:34})).status).toBe(200)
  expect(employee).toMatchObject({tax_municipality:'Boden',tax_table_number:34})
  for(const body of [null,{payment_date:'2026-09-31'},{voucher_series:'LL'}]){
    expect((await patch(date,body)).status).toBe(400)
    expect(run).toEqual({status:'draft'})
  }
  expect((await patch(date,{payment_date:'2026-09-30',voucher_series:'L'})).status).toBe(200)
  expect(run).toMatchObject({payment_date:'2026-09-30',voucher_series:'L'})
})
