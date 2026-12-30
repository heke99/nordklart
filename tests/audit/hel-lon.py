"""Kör i projektroten. Återanvänd projektets saldotest och klientdubblar."""
from pathlib import Path
from tempfile import NamedTemporaryFile
import subprocess

folder = Path("lib/salary/__tests__")
fixture = (folder/"run-calculation.test.ts").read_text().split("describe('runSalaryCalculation'")[0]
fixture = fixture.replace('fromCalls.push(table)', """
    if(table==='salary_run_employees' && fromCalls.includes(table)) table='prior'
    fromCalls.push(table)""").replace(
    'resolve({ data: rangeFrom', "tables[table]==='fail' ? resolve({data:null,error:{message:'simulerat'}}) : resolve({ data: rangeFrom")
book = (folder/"salary-entries.test.ts").read_text().split("describe('salary entry'")[0]
fixture += book[book.index("const created:"):]
cases = r"""
import {generateAgiDeclaration} from '../agi/generate-declaration'
import {toBookingEmployee} from '../booking-employee'
import {CreateSalaryRunSchema, CreateSalaryLineItemSchema} from '@/lib/api/schemas'
vi.mock('../personnummer', async (orig)=>({...await orig(), decryptPersonnummer:()=> '199001011234'}))

const id='22222222-2222-4222-8222-222222222222'
function deduction(item_type:string,amount:number){
  return CreateSalaryLineItemSchema.parse({salary_run_employee_id:id,item_type,amount,
    description:'Prov',is_net_deduction:true,is_taxable:false,is_avgift_basis:false,is_vacation_basis:false})
}
async function calc({pay=21000,person={},prior=[],lines=[],benefit=0,absence=[],run=RUN}:any={}){
  const sre=employee(id,{monthly_salary:pay,...person})
  sre.line_items[0].amount=pay*sre.employee.employment_degree/100
  sre.line_items.push(...lines)
  const {client,rpc}=makeSupabase({salary_runs:run,salary_run_employees:[sre],prior,
    salary_absence_days:absence,employee_benefits:benefit?[{employee_id:id,id:'b1',benefit_type:'car',description:'Bil',monthly_value:benefit}]:[]
  },{data:run,error:null})
  const res=await runSalaryCalculation({supabase:client,companyId:COMPANY,salaryRunId:RUN.id,log,requestId:'r'})
  expect(res.ok).toBe(true)
  const {p_employees:[{insert_lines,update}],p_totals}=rpc.mock.calls[0][1]
  const row={...sre,...update,line_items:[...sre.line_items,...insert_lines],employee:{...sre.employee,specification_number:1}}
  return {row,run:{...run,...p_totals,status:'booked',voucher_series:'L',employees:[toBookingEmployee(row)]}}
}
async function drafts(c:any){
  created.length=0
  await createSalaryRunEntries(supabaseWithAllAccounts(),COMPANY,'u1',c.run)
  return created
}
async function agi(c:any,fail=false,vab=false){
  const inserted:any[]=[]
  const tables:any={salary_absence_days:vab?[{employee_id:id,absence_type:'vab',absence_date:'2026-03-10',hours:8,franvaro_specifikationsnummer:12}]:[],salary_runs:c.run,salary_run_employees:[c.row],companies:{name:'Test AB',org_number:'556123-4567'},
    company_settings:{phone:'0701234567',email:'test@example.com'},profiles:{full_name:'Test'},agi_declarations:{id:'agi'}}
  const from=(t:string)=>{
    const q:any={}
    for(const k of ['select','eq','in','gte','lte','update']) q[k]=()=>q
    q.insert=(v:any)=>{inserted.push(v);return q}
    q.single=async()=>({data:tables[t]})
    q.maybeSingle=async()=>({data:null})
    q.then=(cb:any)=>cb(t==='salary_absence_days' && fail ? {data:null,error:{message:'simulerat'}} : {data:tables[t]||[]})
    return q
  }
  const res=await generateAgiDeclaration({supabase:{from} as never,companyId:COMPANY,salaryRunId:RUN.id,userId:'u1',
    userEmail:'test@example.com',requestId:'r',log})
  expect(res.ok).toBe(true)
  return inserted[0]
}

it('L1 AGI',async()=>{
  const run={...RUN,...CreateSalaryRunSchema.parse({period_year:2025,period_month:12,payment_date:'2026-01-23'})}
  const c=await calc({run})
  const a=await agi(c)
  expect(c.row.tax_table_year).toBe(2026)
  expect((await drafts(c))[0].entry_date).toBe('2026-01-23')
  expect(a).toMatchObject({period_year:2025,period_month:12})
  expect(a.xml_content).toContain('>202512<')
})
it('L2 förmåner',async()=>{
  const c=await calc({pay:1000,benefit:5000})
  expect(c.row).toMatchObject({tax_withheld:1800,net_salary:-800})
  expect(balance((await drafts(c))[0])).toBe(-800)
  const d=await calc()
  d.run.employees[0].employee_id='33333333-3333-4333-8333-333333333333'
  c.run.employees.push(...d.run.employees)
  for(const key of ['total_gross','total_net','total_tax','total_avgifter']) c.run[key]+=d.run[key]
  const [salary]=await drafts(c)
  expect(balance(salary)).toBe(0)
  expect(salary.lines.find(l=>l.account_number==='1930')!.credit_amount).toBe(13900)
  expect(c.run.employees.filter(e=>e.net_salary>0).reduce((a,e)=>a+e.net_salary,0)).toBe(14700)
})
it('L3 motsatta tecken',async()=>{
  const c=await calc({lines:[deduction('net_deduction_union',-300),deduction('net_deduction_advance',1000)]})
  expect(c.row).toMatchObject({net_deductions:700,net_salary:14000})
  expect(balance((await drafts(c))[0])).toBe(-600)
  const d=await calc({lines:[deduction('net_deduction_union',300),deduction('net_deduction_advance',1000)]})
  expect(d.row.net_salary).toBe(13400)
  expect(balance((await drafts(d))[0])).toBe(0)
})
it('L4 sammalöneregeln',async()=>{
  const c=await calc({person:{vacation_rule:'sammaloneregeln',semestertillagg_rate:0.0043}})
  expect(c.row.vacation_accrual).toBe(107.5)
  const credit=(await drafts(c))[2].lines.find(l=>l.account_number==='2920')!.credit_amount
  expect(credit*12).toBe(1290)
  expect(21000*.0043*25-credit*12).toBeCloseTo(967.50)
})
it('L5 tjänstledighet',async()=>{
  const absence=[{employee_id:id,absence_type:'unpaid_leave',absence_date:'2026-03-10',hours:8}]
  const c=await calc({person:{vacation_rule:'procentregeln'},absence})
  expect(c.row).toMatchObject({gross_salary:20000,vacation_accrual:2520})
  const d=await calc({person:{vacation_rule:'semesterersattning'},absence})
  expect(d.row.gross_salary).toBe(22520)
})
it('L6 föregående manuell skattejustering', async()=>{
  const original=await calc()
  const prior={...original.row,tax_withheld_override:6100}
  const c=await calc({prior:[prior]})
  expect(c.row).toMatchObject({ytd_gross:42000,ytd_tax:12600,ytd_net:29400})
  expect(toBookingEmployee(prior)).toMatchObject({tax_withheld:6100,net_salary:14900})
})
it('L7 läsfel historik',async()=>{
  const c=await calc({prior:'fail'})
  expect(c.row).toMatchObject({ytd_gross:21000,ytd_tax:6300,ytd_net:14700})
})
it('L8 läsfel AGI-frånvaro',async()=>{
  const c=await calc()
  c.row.vab_days=1
  expect((await agi(c,false,true)).xml_content).toContain('Franvarouppgift')
  const a=await agi(c,true,true)
  expect(a.xml_content).not.toContain('Franvarouppgift')
})
it('L9 negativ bonus',async()=>{
  const bonus=CreateSalaryLineItemSchema.parse({salary_run_employee_id:id,item_type:'bonus',amount:-1000,description:'Rättad bonus'})
  const person={vacation_rule:'procentregeln'}
  const c=await calc({person,lines:[bonus]})
  expect(c.row).toMatchObject({gross_salary:21000,vacation_accrual:2400})
  const d=await calc({person,lines:[{...bonus,amount:1000}]})
  expect(d.row).toMatchObject({gross_salary:22000,vacation_accrual:2640})
})
"""
with NamedTemporaryFile(mode="w",dir=folder,suffix=".test.ts",prefix="hel-lon-") as f:
    f.write(fixture+cases)
    f.flush()
    subprocess.run(["node_modules/.bin/vitest","run","--project","unit","--maxWorkers=1",f.name],check=True)
