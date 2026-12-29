import { describe, expect, it, vi } from 'vitest'
import { GET } from '@/app/api/bookkeeping/fiscal-periods/[id]/ef-declaration/route'
import { buildEfPreview } from '../enskild-firma/ef-declaration-preview'
import { generateNEDeclaration } from '@/lib/reports/ne-bilaga/ne-engine'
import { efAgentInput, efQueryInput } from '../enskild-firma/ef-input'

vi.mock('@/lib/api/with-route-context', () => ({withRouteContext: (_key: string, handler: unknown) => handler}))
vi.mock('@/lib/year-end/access', () => ({requireYearEndAccess: async () => ({allowed:true})}))
vi.mock('@/lib/tax-declaration/adjustments', () => ({upsertTaxDeclarationProject: vi.fn()}))
vi.mock('@/lib/reports/period-account-nets', () => ({
  fetchPeriodAccountNets: async () => new Map([
    ['3001',-110000],['5010',10000],['1930',100000],['2013',4000],['2018',-4000],['8910',8000],
  ]),
}))

function database(year = 2025) {
  return {
    from(table: string) {
      return {
        select(){return this},eq(){return this},order(){return this},
        range:async()=>({data:[],error:null}),
        single:async()=>({data:table==='fiscal_periods'
          ?{id:'p',name:'EF',period_start:`${year}-01-01`,period_end:`${year}-12-31`,is_closed:true}
          :{entity_type:'enskild_firma',vat_registered:true},error:null}),
      }
    },
  } as never
}
async function declaration(year=2025) {
  return generateNEDeclaration(database(year),'c','p')
}
async function http(query:string) {
  const handler = GET as unknown as (...args:unknown[])=>Promise<Response>
  return handler(new Request('https://example.invalid/ef-declaration?'+query),
    {companyId:'c',user:{id:'u'},log:{child:()=>console},supabase:database()},{params:Promise.resolve({id:'p'})})
}

describe('B6/B7 NE preview',()=>{
  it('uses the same NE rows for the API and MCP, with R34 before R43', async()=>{
    const response=await http('company_id=c&category=full&pfondDesiredAmount=50000')
    expect(response.status).toBe(200)
    const {data}=await response.json()
    expect(data.rutor.R11).toBe(100000)
    expect(data.scenario).toMatchObject({R12:100000,R33:100000,R34:30000,R42:70000,R43:17500,R47:52500,R48:0})
    expect(data.items.map((row:{ne_ruta:string})=>row.ne_ruta)).toEqual(['R34','R43'])
    expect(data.taxAnalysis.blockerCount).toBeGreaterThan(0)
    expect(data.draft).toBe(true)
    const {tools}=await import('@/extensions/general/mcp-server/server')
    const tool=tools.find(t=>t.name==='nordklart_preview_ef_declaration')!
    const agent=await tool.execute({fiscal_period_id:'p',category:'full',pfond_desired_amount:50000},'c','u',database(),undefined as never)
    expect(agent).toMatchObject({scenario:data.scenario,items:data.items,inputWarnings:data.inputWarnings,draft:true})
  },60000)
  it('rejects unknown, fractional, duplicate and invalid inputs',async()=>{
    for(const query of ['category=invalid','pfondDesiredAmount=-1','priorYearSchablonavdrag=1.5','amount=100','kapitalunderlag=1&kapitalunderlag=2']) {
      expect((await http(query)).status).toBe(400)
    }
    expect(()=>efAgentInput({category:'unknown'})).toThrow()
    expect(efQueryInput(new URLSearchParams('category=full&kapitalunderlag=-200'))).toEqual({category:'full',kapitalunderlag:-200})
  })
  it('does not silently elect savings, assume full contributions or reuse the opening balance',async()=>{
    const p=buildEfPreview(await declaration(), {kapitalunderlag:1000000,expansionsfondDesiredChange:50000})
    expect(p.scenario).toMatchObject({R30:0,R34:0,R36:0,R43:null,R47:null})
    expect(p.inputWarnings.join(' ')).toContain('årets slut')
  })
  it('uses year-specific rates and prevents double use of available income',async()=>{
    const input={kapitalunderlag:1000000,positiveAllocationDesired:100000,expansionsfondKapitalunderlag:1000000,expansionsfondDesiredChange:50000}
    expect(buildEfPreview(await declaration(),input).scenario).toMatchObject({R30:79600,R36:20400})
    expect(buildEfPreview(await declaration(2026),input).scenario).toMatchObject({R30:85500,R36:14500})
    expect(buildEfPreview(await declaration(),{...input,adjustmentsBeforeAllocation:-90000}).scenario)
      .toMatchObject({R29:10000,R30:10000,R36:0})
    expect(buildEfPreview(await declaration(2027),input).scenario).toBeNull()
  })
  it('places negative allocation and reversals in R31, R32 and R37 before reconciliation',async()=>{
    const p=buildEfPreview(await declaration(),{
      category:'full',kapitalunderlag:-1000000,savedAllocation:1000,pfondReversal:2000,
      expansionsfondKapitalunderlag:0,expansionsfondExistingBalance:5000,priorYearSchablonavdrag:900,priorYearActualCharged:1000,
    })
    expect(p.scenario).toMatchObject({R31:28600,R32:2000,R33:130600,R37:5000,R42:135500})
    expect(p.items.map(i=>i.ne_ruta)).toEqual(['R31','R37','R43'])
  })
  it('preserves losses after prior-year reconciliation',async()=>{
    const p=buildEfPreview(await declaration(),{category:'full',adjustmentsBeforeAllocation:-110000,priorYearActualCharged:4000})
    expect(p.scenario).toMatchObject({R42:-14000,R43:0,R47:0,R48:14000})
  })
})
