import type { PoolClient } from 'pg'
import { afterEach, expect, it, vi } from 'vitest'
import { insertAuthUser, insertCompany, insertCompanyMember, insertCompanySettings } from './fixtures'
import { withUserContext } from './setup'
import { GET as apiDetail, PATCH as updateEmployee } from '@/app/api/v1/companies/[companyId]/employees/[id]/route'
import { POST as paid } from '@/app/api/v1/companies/[companyId]/salary-runs/[id]/mark-paid/route'
import { POST as integration } from '@/app/api/v1/companies/[companyId]/employees/route'
import { POST as dashboard } from '@/app/api/salary/employees/route'
import { GET as detail } from '@/app/api/salary/employees/[id]/route'
import { POST as calculate } from '@/app/api/v1/companies/[companyId]/salary-runs/[id]/calculate/route'
import { POST as approve } from '@/app/api/v1/companies/[companyId]/salary-runs/[id]/approve/route'
import { POST as generate } from '@/app/api/v1/companies/[companyId]/salary-runs/[id]/generate-agi/route'
import { GET as exportXml } from '@/app/api/salary/runs/[id]/agi/xml/route'

import { GET as reconcile } from '@/app/api/extensions/skatteverket/agi/kvittenser/cron/route'

const {client,getReceipts}=vi.hoisted(()=>({client:vi.fn(),getReceipts:vi.fn()}))
vi.mock('@supabase/supabase-js',()=>({createClient:client}))
vi.mock('@/lib/api/with-cron-context',()=>({withCronContext:(_name:string,handler:unknown)=>handler}))
vi.mock('@/extensions/general/skatteverket/lib/agi-client',()=>({agiGetKvittenser:getReceipts}))
vi.mock('@/extensions/general/skatteverket/lib/api-client',()=>({SkatteverketAuthError:class extends Error{}}))
afterEach(()=>vi.unstubAllEnvs())
vi.mock('@/lib/api/v1/with-api-v1',()=>({withApiV1:(_name:string,handler:unknown)=>handler}))
vi.mock('@/lib/api/with-route-context',()=>({withRouteContext:(_name:string,handler:unknown)=>handler}))
vi.mock('@/lib/api/v1/registry',()=>({registerEndpoint:vi.fn()}))
vi.mock('@/lib/auth/require-write',()=>({requireWritePermission:async()=>({ok:true})}))
vi.mock('@/lib/platform/entitlement-limits',()=>({
  COMMERCIAL_LIMITS:{payrollEmployees:'employees'},assertCommercialLimit:async()=>({ok:true}),
  assertCurrentUsageWithinCommercialLimit:async()=>({ok:true}),
}))
vi.mock('@/lib/init',()=>({ensureInitialized:vi.fn()}))
vi.mock('@/lib/events',()=>({eventBus:{emit:vi.fn()}}))

// Test adapter for a single employee and period. All writes, including the
// calculation and both generated XML snapshots, use the same local transaction.
function fixture(c:PoolClient,companyId:string,userId:string){
  const read=async(sql:string,params:unknown[]=[])=> (await c.query(sql,params)).rows.map(r=>r.row)
  const tables=['employees','salary_runs','salary_run_employees','agi_declarations','salary_payroll_config']
  const log={info:vi.fn(),error:vi.fn(),warn:vi.fn(),child:()=>log}
  const control={failReceipt:false,clears:0}
  const supabase={
    auth:{admin:{getUserById:async()=>({data:{user:{email:'test@example.test'}}})}},
    async rpc(name:string,args:Record<string,unknown>){
      expect(name).toBe('persist_salary_run_calculation')
      const [data]=await read('SELECT public.persist_salary_run_calculation($1,$2,$3,$4,$5) AS row',
        [companyId,args.p_run_id,JSON.stringify(args.p_employees),args.p_totals,args.p_calculation_params])
      return {data}
    },
    from(table:string){
      let history=false
      let action='select'
      let values:Record<string,unknown>={}
      const fields:Record<string,unknown>={}
      function column(key:string){
        if(!/^[a-z_][a-z_0-9]*$/.test(key))throw Error('Unexpected column')
        return key
      }
      async function rows(){
        if(table==='skatteverket_tokens')return [{user_id:userId}]
        if(table==='extension_data'&&action==='delete'){control.clears++;return []}
        if(table==='companies'||table==='company_settings'||table==='profiles'){
          return [{name:'Prov AB',entity_type:'aktiebolag',org_number:'5560125790',phone:'0701234567',email:'test@example.test',full_name:'Prov',
            salary_vacation_rule:'procentregeln',salary_semestertillagg_rate:0.0043,default_voucher_series_per_source_type:{}}]
        }
        if(history||['shift_premium_rules','salary_absence_days','salary_worked_days','employee_benefits'].includes(table))return []
        if(!tables.includes(table))throw Error(table)
        const keys=Object.keys(values).map(column)
        const params=Object.values(values).map(value=>typeof value==='object'&&value!==null?JSON.stringify(value):value)
        if(action==='insert'){
          const slots=keys.map((_,i)=>'$'+(i+1))
          return read(`INSERT INTO public.${table} AS t (${keys}) VALUES (${slots}) RETURNING to_jsonb(t) AS row`,params)
        }
        if(table==='agi_declarations'&&action==='select')fields.company_id=companyId
        const where=Object.entries(fields).map(([field,value])=>{
          if(value===null)return 't.'+column(field)+' IS NULL'
          params.push(value)
          return 't.'+column(field)+'=$'+params.length
        }).join(' AND ')
        if(!where)throw Error('Expected filtered query to '+table)
        if(action==='update'){
          const sets=keys.map((key,i)=>key+'=$'+(i+1))
          return read(`UPDATE public.${table} AS t SET ${sets} WHERE ${where} RETURNING to_jsonb(t) AS row`,params)
        }
        if(table==='salary_run_employees'){
          return read(`SELECT to_jsonb(t)||jsonb_build_object('employee',to_jsonb(e),'line_items',
            COALESCE((SELECT jsonb_agg(li) FROM public.salary_line_items li WHERE li.salary_run_employee_id=t.id),'[]'::jsonb),
            'line_count',jsonb_build_array(jsonb_build_object('count',
              (SELECT count(*) FROM public.salary_line_items li WHERE li.salary_run_employee_id=t.id)))) AS row
            FROM public.salary_run_employees t JOIN public.employees e ON e.id=t.employee_id WHERE ${where}`,params)
        }
        return read(`SELECT to_jsonb(t) AS row FROM public.${table} AS t WHERE ${where}`,params)
      }
      return {
        select(columns=''){history=columns.includes('salary_runs!inner');return this},
        delete(){action='delete';return this},
        insert(data:Record<string,unknown>){action='insert';values=data;return this},
        update(data:Record<string,unknown>){action='update';values=data;return this},
        eq(key:string,value:unknown){fields[key]=value;return this},is(key:string,value:unknown){fields[key]=value;return this},
        in(){return this},order(){return this},limit(){return this},lte(){return this},gte(){return this},range(){return this},
        or(){return this},lt(){return this},not(){return this},neq(){return this},
        async single(){
          if(control.failReceipt&&table==='agi_declarations'&&action==='update')return {data:null,error:{message:'unavailable'}}
          const result=await rows()
          expect(result.length).toBe(1)
          return {data:result[0]}
        },
        async maybeSingle(){const result=await rows();expect(result.length).toBeLessThanOrEqual(1);return {data:result[0]??null}},
        then(resolve:(value:unknown)=>void,reject:(err:unknown)=>void){rows().then(data=>resolve({data,count:data.length}),reject)},
      }
    },
  }
  return {control,supabase,companyId,userId,user:{id:userId,email:'test@example.test'},requestId:'test',log}
}

const identity='199001019802'
async function exercise(source:unknown){
  const userId=await insertAuthUser()
  const companyId=await insertCompany({createdBy:userId,orgNumber:null})
  await insertCompanyMember({companyId,userId})
  await insertCompanySettings({companyId})
  return withUserContext(userId,async c=>{
    await c.query("SELECT set_config('request.jwt.claim.role','authenticated',true)")
    const ctx=fixture(c,companyId,userId)
    const call=(handler:unknown,id?:string,body?:object)=>(handler as (...args:unknown[])=>Promise<Response>)(
      new Request('http://localhost',{method:handler===updateEmployee?'PATCH':handler===detail||handler===apiDetail||handler===exportXml?'GET':'POST',
        headers:{'content-type':'application/json'},body:body?JSON.stringify(body):undefined}),
      ctx,{params:Promise.resolve({companyId,id})})
    const response=await call(source,undefined,{first_name:'Kim',last_name:'Prov',personnummer:identity,
      employment_start:'2025-01-01',employment_type:'employee',salary_type:'monthly',monthly_salary:21000,
      f_skatt_status:'a_skatt',is_sidoinkomst:true,clearing_number:'5123',bank_account_number:'1234567'})
    expect(response.status).toBe(201)
    const created=(await response.json()).data
    expect(JSON.stringify(created).includes(identity)).toBe(false)
    const stored=(await c.query('SELECT personnummer,identity_reference,specification_number FROM public.employees WHERE id=$1',[created.id])).rows[0]
    expect(Boolean(stored.identity_reference&&stored.personnummer!==identity)).toBe(true)
    const apiCard=await call(apiDetail,created.id)
    expect(apiCard.status).toBe(200)
    expect((await apiCard.json()).data.personnummer===identity).toBe(true)
    const edited=await call(updateEmployee,created.id,{monthly_salary:21500})
    expect(edited.status).toBe(200)
    expect((await edited.text()).includes(identity)).toBe(false)
    expect((await call(updateEmployee,created.id,{is_sidoinkomst:false,tax_municipality:'Alingsås',tax_table_number:32})).status).toBe(200)
    expect((await call(updateEmployee,created.id,{tax_municipality:'Boden'})).status).toBe(400)
    expect((await c.query('SELECT tax_municipality,tax_table_number FROM employees WHERE id=$1',[created.id])).rows[0])
      .toEqual({tax_municipality:'Alingsås',tax_table_number:32})
    expect((await call(updateEmployee,created.id,{tax_municipality:'Boden',tax_table_number:34})).status).toBe(200)
    expect((await call(updateEmployee,created.id,{is_sidoinkomst:true,tax_municipality:'Alingsås'})).status).toBe(200)
    expect((await c.query('SELECT tax_table_number FROM employees WHERE id=$1',[created.id])).rows[0].tax_table_number).toBeNull()
    expect((await call(updateEmployee,created.id,{is_sidoinkomst:false})).status).toBe(400)
    expect((await call(updateEmployee,created.id,{is_sidoinkomst:false,tax_municipality:'Boden',tax_table_number:34})).status).toBe(200)
    expect((await call(updateEmployee,created.id,{is_sidoinkomst:true})).status).toBe(200)
    const card=await call(detail,created.id)
    expect(card.status).toBe(200)
    expect((await card.json()).data.personnummer.endsWith('XXXX')).toBe(true)
    const {rows:[{run}]}=await c.query("SELECT * FROM public.create_salary_run_with_employees($1,$2,2026,6,'2026-06-25')",[companyId,userId])
    const result=await call(calculate,run.id)
    expect(result.status).toBe(200)
    const pay=(await result.json()).data
    expect([pay.status,pay.total_gross,pay.total_tax,pay.total_net]).toEqual(['review',21500,6450,15050])
    expect((await call(approve,run.id)).status).toBe(200)
    expect((await call(paid,run.id)).status).toBe(200)
    const v1=await call(generate,run.id)
    expect(v1.status).toBe(200)
    const data=(await v1.json()).data
    expect([data.employee_count,data.is_correction]).toEqual([1,false])
    const web=await call(exportXml,run.id)
    expect(web.status).toBe(200)
    const xml=await web.text()
    const comparable=(value:string)=>value.replace(/<gem:Skapad>[^<]+/,'<gem:Skapad>')
    expect(comparable(data.xml)===comparable(xml)).toBe(true)
    expect(xml.includes('faltkod="215">'+identity+'<')).toBe(true)
    expect(xml.includes('faltkod="570">'+stored.specification_number+'<')).toBe(true)
    expect(xml.includes('faltkod="011">21500<')&&xml.includes('faltkod="001">6450<')).toBe(true)
    const saved=await c.query(`SELECT a.id,a.status,a.total_tax::float AS tax,r.agi_generated_at IS NOT NULL AS stamped,
      a.xml_content=$2 AS current_xml,r.agi_submitted_at IS NULL AS unfiled FROM public.agi_declarations a
      JOIN public.salary_runs r ON r.id=a.salary_run_id WHERE r.id=$1`,[run.id,xml])
    expect(saved.rows).toEqual([{id:data.agi_declaration_id,status:'generated',tax:6450,stamped:true,current_xml:true,unfiled:true}])
    // Simulate the external hand-off; the cron handler and PostgreSQL receipt
    // trigger still run. No token, customer or authority is contacted.
    await c.query("UPDATE public.agi_declarations SET status='pending_signature' WHERE id=$1",[data.agi_declaration_id])
    const receipt={period:'202606',arbetsgivare:'165560125790',uuidKvittens:'receipt-test',signeradTid:new Date(Date.now()+60000).toISOString()}
    const poll=async(receipts:object[])=>{
      client.mockReturnValue(ctx.supabase)
      getReceipts.mockResolvedValue({ok:true,data:{kvittenser:receipts}})
      const result=await (reconcile as unknown as (...args:unknown[])=>Promise<Response>)(new Request('http://localhost'),{
        log:ctx.log,
        async forEach(_name:string,rows:unknown[],handle:(item:unknown,ctx:unknown)=>Promise<void>){
          let failed=0
          for(const row of rows){
            try{await handle(row,{log:ctx.log})}catch{failed++}
          }
          return {failed}
        },
      })
      return result.json()
    }
    const status=async()=>(await c.query(`SELECT a.status,a.kvittensnummer,
      r.agi_submitted_at=a.submitted_at AS matched,r.agi_submitted_at IS NULL AS unfiled
      FROM public.agi_declarations a JOIN public.salary_runs r ON r.id=a.salary_run_id WHERE r.id=$1`,[run.id])).rows[0]
    expect(await poll([])).toMatchObject({stillPending:1,signed:0})
    for(const invalid of [{...receipt,period:'202605'},{...receipt,arbetsgivare:'165560000001'}]){
      expect(await poll([invalid])).toMatchObject({signed:0})
      expect(await status()).toMatchObject({status:'pending_signature',unfiled:true,kvittensnummer:null})
    }
    const first={...receipt,uuidKvittens:'old',signeradTid:'2020-01-01T10:00:00Z'}
    expect(await poll([first,receipt])).toMatchObject({signed:0,errors:1})
    ctx.control.failReceipt=true
    expect(await poll([receipt])).toMatchObject({signed:0,errors:1})
    ctx.control.failReceipt=false
    expect(ctx.control.clears).toBe(0)
    expect(await status()).toMatchObject({status:'pending_signature',unfiled:true})
    // Simulate the pending flag of a correction without fabricating a
    // submitted original or a real submission.
    await c.query('UPDATE public.agi_declarations SET is_correction=true WHERE id=$1',[data.agi_declaration_id])
    expect(await poll([first])).toMatchObject({signed:0})
    expect(await poll([first,receipt])).toMatchObject({signed:1,errors:0})
    expect(ctx.control.clears).toBe(1)
    expect(await status()).toMatchObject({status:'submitted',kvittensnummer:'receipt-test',matched:true,unfiled:false})
    expect(await poll([receipt])).toMatchObject({processed:0})
    return comparable(xml)
  })
}

it('F84 matches v1 and dashboard employees through stored salary, approval and both AGI exports',async()=>{
  vi.stubEnv('SKATTEVERKET_ENABLED','true')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL','http://localhost')
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY','synthetic')
  const integrationXml=await exercise(integration)
  const webXml=await exercise(dashboard)
  expect(integrationXml===webXml).toBe(true)
},90000)
