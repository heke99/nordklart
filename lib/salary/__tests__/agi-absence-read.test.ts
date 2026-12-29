import { describe,it,expect,vi } from 'vitest'
import { generateAgiDeclaration } from '../agi/generate-declaration'

describe('L8 AGI absence verification',()=>{
  it.each([
    {error:{message:'unavailable'},data:null,count:null},
    {error:null,data:[],count:1001},
    {error:null,data:[{franvaro_specifikationsnummer:null,hours:8}],count:1},
  ])('stops before writing XML when absence data is incomplete',async (response)=>{
    const writes=vi.fn()
    const db={
      from(table:string) {
        const q={
          limit(){return this},maybeSingle:async()=>({data:null}),select(){return this},eq(){return this},in(){return this},gte(){return this},lte(){return this},insert:writes,update:writes,
          single:async()=>({data:table==='salary_runs'?{id:'run',status:'review',payment_date:'2026-02-25',period_year:2026,period_month:2}:{name:'EF'}}),
          then(resolve:(value:unknown)=>void){resolve(table==='salary_absence_days'?response:{data:[{id:'run',employee_id:'emp',line_items:[],line_count:[{count:0}]}],count:1})},
        }
        return q
      },
    }
    const result=await generateAgiDeclaration({supabase:db as never,companyId:'c',userId:'u',salaryRunId:'run',requestId:'r',userEmail:null,log:{child:()=>console} as never})
    expect(result).toMatchObject({ok:false,details:{reason:expect.stringMatching(/absence/)}})
    expect(writes).not.toHaveBeenCalled()
  })
})
