import { describe, expect, it, vi } from 'vitest'
import { GET as report } from '@/app/api/reports/ne-bilaga/route'
import { SKV_NE_FIELDS } from '@/lib/reports/sru/skv-field-codes'
import { GET } from '@/app/api/bookkeeping/fiscal-periods/[id]/ef-declaration/route'
import { buildEfPreview } from '../enskild-firma/ef-declaration-preview'
import { generateNEDeclaration } from '@/lib/reports/ne-bilaga/ne-engine'
import { efAgentInput, efQueryInput } from '../enskild-firma/ef-input'

vi.mock('@/lib/api/with-route-context', () => ({withRouteContext: (_key: string, handler: unknown) => handler}))
vi.mock('@/lib/year-end/access', () => ({requireYearEndAccess: async () => ({allowed:true})}))
vi.mock('@/lib/tax-declaration/adjustments', () => ({upsertTaxDeclarationProject: vi.fn()}))
vi.mock('@/lib/reports/period-account-nets', () => ({
  fetchPeriodAccountNets: async ({profit}:{profit:number}) => new Map([
    ['3001',-profit-10000],['5010',10000],['1930',profit],['2013',4000],['2018',-4000],['8910',8000],
  ]),
}))

function database(year = 2025, profit = 100000) {
  return {
    profit,
    from(table: string) {
      return {
        select(){return this},eq(){return this},order(){return this},
        range:async()=>({data:[],error:null,count:0}),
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
async function http(query:string, year=2025, profit=100000) {
  const handler = GET as unknown as (...args:unknown[])=>Promise<Response>
  return handler(new Request('https://example.invalid/ef-declaration?'+query),
    {companyId:'c',user:{id:'u'},log:{child:()=>console},supabase:database(year,profit)},{params:Promise.resolve({id:'p'})})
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
  it('subtracts R38 and R39 before contributions and adds R44 afterwards',async()=>{
    const response=await http('category=full&pensionDeduction=10000&sicknessBenefit=2000&priorYearSchablonavdrag=5000&priorYearActualCharged=4574')
    const {data}=await response.json()
    expect(data.scenario).toMatchObject({
      R38:10000,R39:2426,R40:5000,R41:4574,R42:88000,R43:22000,R44:2000,R45:0,R46:0,R47:68000,R48:0,
    })
    expect(buildEfPreview(await declaration(),efAgentInput({
      category:'full',pension_deduction:10000,sickness_benefit:2000,
      prior_year_schablonavdrag:5000,prior_year_actual_charged:4574,
    })).scenario).toEqual(data.scenario)
    expect(buildEfPreview(await declaration(),{category:'passive',pensionDeduction:10000}).scenario).toBeNull()
  })
  it('checks one confirmed pension income year for R38 and distinguishes missing from zero', async () => {
    const d = await declaration()
    const values = efAgentInput({category:'full',pension_income_basis:40001,pension_deduction:14000})
    expect(buildEfPreview(d,values).scenario).toMatchObject({R38:14000,R39:3396})
    expect(buildEfPreview(d,{...values,pensionDeduction:14001}).scenario).toBeNull()
    expect(buildEfPreview(d,{...values,pensionIncomeBasis:0}).scenario).toBeNull()
    expect(buildEfPreview(d,{...values,pensionIncomeBasis:undefined}).inputWarnings.join(' ')).toContain('har inte kontrollerats')
    const response = await http('category=full&pensionIncomeBasis=40001&pensionDeduction=14001')
    expect((await response.json()).data.scenario).toBeNull()
  })
  it('respects the R39 exemption and supported year ceiling',async()=>{
    const d=await declaration()
    const inputs=efAgentInput({category:'full',pension_deduction:15000,pension_tax_exempt:5000})
    expect(buildEfPreview(d,inputs).scenario).toMatchObject({R38:15000,R39:2426})
    expect(buildEfPreview(d,{...inputs,pensionTaxExempt:15001}).scenario).toBeNull()
    expect(buildEfPreview(d,{...inputs,pensionDeduction:588001}).scenario).toBeNull()
    expect(buildEfPreview(await declaration(2026),{...inputs,pensionDeduction:588001}).scenario).toMatchObject({R38:588001})
  })
  it('prevents double use of losses in R45 and R46 after sickness benefit',async()=>{
    const d=await declaration()
    const inputs=efAgentInput({category:'full',adjustments_before_allocation:-120000,
      sickness_benefit:2000,loss_used_general:5000,loss_used_capital:3000})
    expect(buildEfPreview(d,inputs).scenario).toMatchObject({R42:-20000,R43:0,R44:2000,R45:5000,R46:3000,R47:0,R48:10000})
    expect(buildEfPreview(d,{...inputs,lossUsedGeneral:15000}).scenario).toMatchObject({R47:0,R48:0})
    expect(buildEfPreview(d,{...inputs,lossUsedGeneral:15001}).scenario).toMatchObject({R47:null,R48:null})
    for(const key of ['pensionDeduction','sicknessBenefit','lossUsedCapital','lossUsedGeneral']){
      expect((await http(key+'=-1')).status).toBe(400)
    }
  })
  it('reconciles all loss consumed in capital even when R46 is missing or zero',async()=>{
    const d = await declaration()
    const inputs = efAgentInput({category:'full',adjustments_before_allocation:-120000,
      sickness_benefit:2000,loss_used_general:5000,loss_used_capital:3000,loss_capital_basis:3000})
    expect(buildEfPreview(d,inputs)).toMatchObject({draft:true,scenario:{R46:3000,R47:0,R48:10000}})
    for (const change of [{lossUsedCapital:undefined},{lossUsedCapital:0},{lossCapitalBasis:0},
      {lossCapitalBasis:2999},{lossCapitalBasis:3001},{lossUsedGeneral:15001}]) {
      expect(buildEfPreview(d,{...inputs,...change}).scenario).toMatchObject({R47:null,R48:null})
    }
    const missing = buildEfPreview(d,{...inputs,lossCapitalBasis:undefined})
    expect(missing.inputWarnings.join(' ')).toContain('Underlag saknas för R46')
    const response = await http('category=full&adjustmentsBeforeAllocation=-120000&lossUsedCapital=2000&lossCapitalBasis=3000')
    expect((await response.json()).data.scenario).toMatchObject({R47:null,R48:null})
    expect((await http('lossCapitalBasis=-1')).status).toBe(400)
  })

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

describe('B7 R32, IL 30 kap. 7 §', () => {
  const history = {2019:10000,2020:0,2021:5000,2022:10000,2023:0,2024:2000}
  const query = Object.entries(history).map(([year,amount]) => `pfondOpening${year}=${amount}`).join('&')

  it('carries oldest balances into R32 before computing the new R34 and R43', async () => {
    const input = efAgentInput({category:'full',pfond_history:history,pfond_reversal:17000,pfond_desired_amount:50000})
    const result = buildEfPreview(await declaration(), input)
    const response = await http(query+'&category=full&pfondReversal=17000&pfondDesiredAmount=50000')
    expect(response.status).toBe(200)
    const {data} = await response.json()
    expect(data.scenario).toEqual(result.scenario)
    expect(result.scenario).toMatchObject({R32:17000,R33:117000,R34:35100,R42:81900,R43:20475,R47:61425})
    expect(result.items.filter(i=>i.ne_ruta==='R32').map(i=>[i.computation.cohort_year,i.amount]))
      .toEqual([[2019,10000],[2021,5000],[2022,2000]])
  })
  it('distinguishes omitted R32 from explicit zero and incomplete history', async () => {
    const d = await declaration()
    expect(buildEfPreview(d,{pfondHistory:history}).scenario?.R32).toBe(10000)
    for (const pfondReversal of [0,9999,27001]) {
      expect(buildEfPreview(d,{pfondHistory:history,pfondReversal}).scenario).toBeNull()
    }
    expect(buildEfPreview(d,{pfondHistory:{2019:10000}}).scenario).toBeNull()
    expect(buildEfPreview(await declaration(2026),{pfondHistory:history}).scenario).toBeNull()
    expect(buildEfPreview(d,{pfondReversal:2000}).inputWarnings.join(' ')).toContain('Fondhistorik saknas')
    expect((await http(query+'&pfondOpening2020=100')).status).toBe(400)
    expect((await http('pfondOpening2023=-1')).status).toBe(400)
    expect(()=>efAgentInput({pfond_history:{2019:0.1}})).toThrow()
  })
})

it('B7 R45 uses the start year plus four years, and requires active business', async () => {
  const d = await declaration()
  const input = efAgentInput({category:'full',adjustments_before_allocation:-250000,loss_start_year:2021,loss_used_general:100000})
  expect(buildEfPreview(d,input).scenario).toMatchObject({R48:50000})
  for (const change of [{category:'passive' as const},{lossStartYear:2020},{lossStartYear:2026},{lossUsedGeneral:100001}]) {
    expect(buildEfPreview(d,{...input,...change}).scenario).toMatchObject({R47:null,R48:null})
  }
  expect(buildEfPreview(d,{...input,lossStartYear:undefined}).inputWarnings.join(' ')).toContain('Femårsgränsen')
  const result = await http('category=full&lossStartYear=2020&adjustmentsBeforeAllocation=-250000&lossUsedGeneral=100000')
  expect((await result.json()).data.scenario.R48).toBeNull()
})

it('reproduces the passive SKV 306 edition 18 example and INK1 10.4', async()=>{
  const ne = await declaration()
  ne.rutor.R11 = -14500
  const p = buildEfPreview(ne,{category:'passive',r22:700,r24:21000,r27:27000,kapitalunderlag:74500,savedAllocation:0})
  expect(p.scenario).toMatchObject({R17:-14500,R21:-14500,R29:-9200,R30:0,R31:0,R42:-9200,R47:0,R48:9200})
  // Alice, SKV 306 edition 18 p. 9. The 5 930 belong in Övriga uppgifter 10, not R30.
  expect(p).toMatchObject({draft:true,allocationBalance:{opening:0,earned:5930,offset:0,used:0,closing:5930}})
  expect(p.inputWarnings.join(' ')).toContain('punkt 10')
  expect(p.inputWarnings.join(' ')).toContain('R48 → 10.4')
})

describe('B7 saved positive interest allocation, IL 33:5–8',()=>{
  it('carries forward the unused amount after applying the adjusted result limit',async()=>{
    const d = await declaration()
    const input={category:'full' as const,kapitalunderlag:100000,savedAllocation:2500,positiveAllocationDesired:20000}
    const limited=buildEfPreview(d,{...input,r24:95000})
    expect(limited).toMatchObject({
      draft:true,scenario:{R29:5000,R30:5000,R31:0,R47:0},
      allocationBalance:{opening:2500,earned:7960,offset:0,used:5000,closing:5460},
    })
    expect(buildEfPreview(d,input)).toMatchObject({scenario:{R30:10460},allocationBalance:{closing:0}})
    expect(buildEfPreview(d,{...input,positiveAllocationDesired:0})).toMatchObject({
      scenario:{R30:0},allocationBalance:{closing:10460},
    })
  })

  it('nets prior savings against mandatory negative interest once, including at the threshold',async()=>{
    const d=await declaration()
    const values={kapitalunderlag:-600000,savedAllocation:20000,positiveAllocationDesired:500}
    expect(buildEfPreview(d,values)).toMatchObject({
      scenario:{R30:500,R31:0},allocationBalance:{opening:20000,earned:0,offset:17760,used:500,closing:1740},
    })
    expect(buildEfPreview(d,{...values,savedAllocation:4000})).toMatchObject({
      scenario:{R30:0,R31:13760},allocationBalance:{offset:4000,used:0,closing:0},
    })
    expect(buildEfPreview(d,{...values,kapitalunderlag:-500000})).toMatchObject({
      scenario:{R30:500,R31:0},allocationBalance:{offset:0,closing:19500},
    })
  })

  it('does not project an unsupported carry-forward or assume a missing capital basis',async()=>{
    const d=await declaration()
    expect(buildEfPreview(d,{savedAllocation:1000})).toMatchObject({draft:true,allocationBalance:null})
    expect(buildEfPreview(d,{kapitalunderlag:0,savedAllocation:1000})).toMatchObject({allocationBalance:{closing:1000}})
    expect(buildEfPreview(d,{kapitalunderlag:74500,fundEvent:'review'})).toMatchObject({allocationBalance:null,scenario:null})
    expect(buildEfPreview(d,{kapitalunderlag:74500,fundEvent:'ceased',expansionsfondExistingBalance:0,
      pfondHistory:{2019:0,2020:0,2021:0,2022:0,2023:0,2024:0}})).toMatchObject({allocationBalance:null,scenario:{R30:0}})
    const next=buildEfPreview(await declaration(2026),{kapitalunderlag:1000})
    expect(next).toMatchObject({draft:true,allocationBalance:{earned:86,closing:86}})
    expect(next.inputWarnings.join(' ')).not.toContain('punkt 10')
  })

  it('does not spend saved allocation before checking the mandatory offset against opening capital', async () => {
    const query = 'category=full&savedAllocation=10000&positiveAllocationDesired=10000'
    const { data } = await (await http(query)).json()
    expect(data.scenario).toBeNull()
    expect(data.inputWarnings.join(' ')).toContain('sparat fördelningsbelopp')
    const d = await declaration()
    const input = efAgentInput({category:'full', saved_allocation:10000, positive_allocation_desired:10000})
    expect(buildEfPreview(d,input).scenario).toBeNull()
    expect(buildEfPreview(d,{...input,kapitalunderlag:0}).scenario).toMatchObject({R30:10000,R31:0,R47:67500})
    expect(buildEfPreview(d,{...input,kapitalunderlag:-1000000}).scenario).toMatchObject({R30:0,R31:19600,R47:89700})
  })

  it('returns the same draft balance over HTTP and MCP without creating a fictitious R30',async()=>{
    const {data}=await (await http('category=full&kapitalunderlag=74500&savedAllocation=0')).json()
    expect(data).toMatchObject({draft:true,allocationBalance:{closing:5930},scenario:{R30:0,R47:75000}})
    expect(data.items.map((row:{ne_ruta:string})=>row.ne_ruta)).toEqual(['R43'])
    const {tools}=await import('@/extensions/general/mcp-server/server')
    const tool=tools.find(t=>t.name==='nordklart_preview_ef_declaration')!
    const agent=await tool.execute({fiscal_period_id:'p',category:'full',kapitalunderlag:74500,saved_allocation:0},'c','u',database(),undefined as never)
    expect(agent).toMatchObject({draft:true,allocationBalance:data.allocationBalance,scenario:data.scenario})
  },60000)
})

it('applies each sign and both subtotals identically through HTTP and agent inputs', async()=>{
  const fields = {r13:1,r14:2,r15:4,r16:8,r18:16,r19:32,r20:-64,r22:128,r23:256,r24:512,r25:1024,r26:2048,r27:4096,r28:8192}
  const {data} = await (await http('category=full&shareSource=lead&'+Object.entries(fields).map(([k,v])=>k+'='+v).join('&'))).json()
  const p = buildEfPreview(await declaration(),efAgentInput({category:'full',shareSource:'lead',...fields}))
  expect(data.scenario).toEqual(p.scenario)
  expect(p.scenario).toMatchObject({R17:99995,R21:99947,R29:96491,R43:24122,R47:72369})
  expect(p.inputWarnings.join(' ')).toContain('R47 → 10.1')
  expect(buildEfPreview(await declaration(2026),{category:'full',r20:50}).inputWarnings.join(' ')).not.toContain('10.1')
  for (const key of Object.keys(fields).filter(key=>key!=='r20')) {
    expect(()=>efAgentInput({[key]:-1})).toThrow()
    expect(efQueryInput(new URLSearchParams(key+'=-1'))).toBeNull()
  }
  for(const query of ['r20=2&r20=3','r24=0.1','r17=1','r21=1','r29=1']) {
    expect((await http(query)).status).toBe(400)
  }
})

it('keeps unspecified rows unknown for legacy net amounts and prevents double counting', async()=>{
  const ne = await declaration()
  const legacy = {category:'full' as const,adjustmentsBeforeAllocation:-400}
  expect(buildEfPreview(ne,legacy).scenario).toMatchObject({R17:null,R21:null,R24:null,R29:99600})
  expect(buildEfPreview(ne,{...legacy,r24:0}).scenario).toBeNull()
  expect(buildEfPreview(ne,{category:'full',r20:400}).scenario?.R21).toBe(100400)
})

describe('B7 source reconciliation and early reversals', () => {
  const history = {2019:10000,2020:0,2021:5000,2022:10000,2023:0,2024:2000}
  const ceased = {
    category:'full' as const, fundEvent:'ceased' as const, pfondHistory:history,
    pfondOpeningTotal:27000, expansionsfondExistingBalance:3000,
  }

  it('distinguishes a missing supporting balance from zero for all manual adjustments', async () => {
    const d = await declaration()
    for (const key of ['r13','r14','r15','r16','r18','r19','r20','r22','r23','r24','r25','r26','r27','r28']) {
      const row = {[key]:key === 'r20' ? -500 : 500, shareSource: 'lead' as const}
      const unverified = buildEfPreview(d,row)
      expect(unverified.inputWarnings.join(' ')).toContain('Underlag saknas för '+key.toUpperCase())
      expect(buildEfPreview(d,{...row,[key+'Basis']:500}).scenario).not.toBeNull()
      for (const limit of [0,499]) {
        const blocked = buildEfPreview(d,{...row,[key+'Basis']:limit})
        expect(blocked.scenario).toBeNull()
        expect(blocked.inputWarnings.join(' ')).toContain(key.toUpperCase()+' överstiger')
      }
    }
    expect(buildEfPreview(d,{r24Basis:2000,adjustmentsBeforeAllocation:-2000}).scenario).toBeNull()
    expect((await http('r24Basis=-1')).status).toBe(400)
    expect((await http('r24Basis=0&r24Basis=1')).status).toBe(400)
    expect((await http('depositType=invalid')).status).toBe(400)
  })

  it('checks individual R28 minimum and rounding only after the account type is known', async () => {
    const d = await declaration()
    for (const [depositType,minimum,step] of [['forest',5000,100],['damage',50000,100],['author',10000,1000]] as const) {
      expect(buildEfPreview(d,{depositType,r28:minimum,r28Basis:minimum}).scenario?.R28).toBe(minimum)
      for (const amount of [minimum-step,minimum+1]) {
        expect(buildEfPreview(d,{depositType,r28:amount}).scenario).toBeNull()
      }
    }
    expect(buildEfPreview(d,{depositType:'review',r28:10000}).scenario).toBeNull()
  })

  it('limits R28 separately by actual deposit, two thirds of adjusted surplus and 30 000 retained', async () => {
    const d = await declaration()
    const input = efAgentInput({category:'full',deposit_type:'author',deposit_surplus:60000,r28:30000,r28_basis:50000})
    expect(buildEfPreview(d,input)).toMatchObject({draft:true,scenario:{R28:30000,R29:70000,R47:52500}})
    for (const change of [{depositSurplus:59999},{depositSurplus:0},{r28Basis:29999},{r28:31000}]) {
      expect(buildEfPreview(d,{...input,...change}).scenario).toBeNull()
    }
    // A surplus of 120 000 leaves 40 000. The 2/3 ceiling binds first.
    const higher = {...input,depositSurplus:120000,r28:80000,r28Basis:90000}
    expect(buildEfPreview(d,higher).scenario?.R29).toBe(20000)
    expect(buildEfPreview(d,{...higher,r28:81000}).scenario).toBeNull()
    expect(buildEfPreview(d,{...higher,depositSurplus:119999}).inputWarnings.join(' ')).toContain('79000 kr')
    expect(buildEfPreview(d,{...input,depositSurplus:undefined}).inputWarnings.join(' ')).toContain('Överskottsgränsen för R28')
    expect(buildEfPreview(d,{adjustmentsBeforeAllocation:0,depositSurplus:0}).scenario).toBeNull()
    expect((await http('depositSurplus=-1')).status).toBe(400)
    expect((await http('depositSurplus=1.5')).status).toBe(400)
  })

  it('prevents a forest deposit from exceeding its own surplus', async () => {
    const d = await declaration()
    for (const depositType of ['forest','damage'] as const) {
      const row = {depositType,r28:50000,r28Basis:60000}
      expect(buildEfPreview(d,{...row,depositSurplus:50000}).scenario?.R29).toBe(50000)
      expect(buildEfPreview(d,{...row,depositSurplus:49999}).scenario).toBeNull()
    }
  })

  it('reconciles an independent opening total and stops on incomplete or conflicting data', async () => {
    const d = await declaration()
    for (const change of [
      {pfondOpeningTotal:26999}, {pfondOpeningTotal:0}, {pfondReversal:26999}, {pfondDesiredAmount:1},
      {pfondHistory:undefined}, {expansionsfondExistingBalance:undefined}, {expansionsfondDesiredChange:-2999},
      {expansionsfondDesiredChange:10}, {fundEvent:'review' as const},
    ]) {
      expect(buildEfPreview(d,{...ceased,...change}).scenario).toBeNull()
    }
    expect(buildEfPreview(d,{pfondOpeningTotal:0}).scenario).toBeNull()
    expect(buildEfPreview(d,{...ceased,pfondReversal:27000,expansionsfondDesiredChange:-3000}).scenario)
      .toMatchObject({R32:27000,R34:0,R37:3000,R42:130000,R47:97500})
  })

  it('includes both reversals in the R30 ceiling only for confirmed cessation and reports them once', async () => {
    const d = await declaration()
    const inputs = {...ceased,r24:95000,r24Basis:95000,kapitalunderlag:1000000,positiveAllocationDesired:50000}
    const result = buildEfPreview(d,inputs)
    expect(result.draft).toBe(true)
    expect(result.scenario).toMatchObject({R29:5000,R30:35000,R32:27000,R33:-3000,R34:0,R36:0,R37:3000,R42:0,R47:0,R48:0})
    expect(result.items.filter(i=>i.ne_ruta==='R32').map(i=>[i.computation.cohort_year,i.computation.was_mandatory]))
      .toEqual([[2019,true],[2021,true],[2022,true],[2024,true]])
    expect(buildEfPreview(d,{...inputs,fundEvent:'ordinary'}).scenario).toMatchObject({R30:5000,R32:10000})
    const params = new URLSearchParams('category=full&fundEvent=ceased&pfondOpeningTotal=27000&expansionsfondExistingBalance=3000&r24=95000&r24Basis=95000&kapitalunderlag=1000000&positiveAllocationDesired=50000')
    for (const [year,amount] of Object.entries(history)) params.set('pfondOpening'+year,String(amount))
    const {data} = await (await http(params.toString())).json()
    expect(data.scenario).toEqual(result.scenario)
    const {tools}=await import('@/extensions/general/mcp-server/server')
    const tool=tools.find(t=>t.name==='nordklart_preview_ef_declaration')!
    const agent=await tool.execute({
      fiscal_period_id:'p',category:'full',fund_event:'ceased',pfond_opening_total:27000,pfond_history:history,
      expansionsfond_existing_balance:3000,r24:95000,r24_basis:95000,kapitalunderlag:1000000,positive_allocation_desired:50000,
    },'c','u',database(),undefined as never)
    expect(agent).toMatchObject({draft:true,scenario:result.scenario})
  },60000)
})

describe('B7 independent R28 and R46 controls', () => {
  it.each([0, 4999])('does not discard a confirmed R28 surplus of %i when account type is missing', async depositSurplus => {
    const d = await declaration()
    const { data } = await (await http('category=full&r28=5000&r28Basis=5000&depositSurplus=' + depositSurplus)).json()
    expect(data.scenario).toBeNull()
    expect(data.inputWarnings.join(' ')).toContain('R28 överstiger')
    const agent = efAgentInput({category:'full',r28:5000,r28_basis:5000,deposit_surplus:depositSurplus})
    expect(buildEfPreview(d,agent).scenario).toBeNull()
    expect(buildEfPreview(d,{...agent,depositType:'forest',depositSurplus:5000}).scenario?.R29).toBe(95000)
  })

  it.each([{}, {category:'passive' as const,lossUsedGeneral:1}])('reports an R46 mismatch even when R43 or R45 needs attention %j', async choices => {
    const result = buildEfPreview(await declaration(), {
      ...choices, r24:120000, lossUsedCapital:0, lossCapitalBasis:20000,
    })
    expect(result.scenario).toMatchObject({ R46:0, R47:null, R48:null })
    expect(result.inputWarnings.join(' ')).toContain('R46 avviker')
  })

  it('only uses the loss remaining after R44 and R45, including a one-krona excess',async () => {
    const d = await declaration()
    const input = { category:'full' as const, r24:120000, sicknessBenefit:5000, lossUsedGeneral:4000, lossStartYear:2025 }
    for (const [used,remaining] of [[10999,1],[11000,0],[11001,null]] as const) {
      const result = buildEfPreview(d, {...input,lossUsedCapital:used,lossCapitalBasis:used})
      expect(result.scenario).toMatchObject({R42:-20000,R43:0,R44:5000,R45:4000,R46:used,R47:remaining === null ? null : 0,R48:remaining})
    }
  })
})

describe('B7 independent NE limits and reconciliation', () => {
  it('checks qualifying author income independently of deposit and adjusted surplus (IL 32:4)', async () => {
    const d = await declaration()
    const base = { category:'full' as const, depositType:'author' as const, r28Basis:35000, r28:30000 }
    for (const authorIncome of [0, 29999]) {
      for (const depositSurplus of [undefined, 60000]) {
        const result = buildEfPreview(d, {...base,authorIncome,depositSurplus})
        expect(result.scenario).toBeNull()
        expect(result.inputWarnings.join(' ')).toContain('R28 överstiger angiven upphovsmannaintäkt')
      }
    }
    const input = {...base, authorIncome:30000, depositSurplus:60000}
    expect(buildEfPreview(d,input).scenario).toMatchObject({R28:30000,R29:70000,R43:17500,R47:52500})
    expect(buildEfPreview(d,{...input,depositSurplus:59999}).scenario).toBeNull()
    expect(buildEfPreview(d,{...input,r28Basis:29999}).scenario).toBeNull()
    expect(buildEfPreview(d,base).inputWarnings.join(' ')).toContain('Intäktsgränsen för R28')
    expect(buildEfPreview(d,{...input,depositType:'forest'}).scenario).toBeNull()
    expect(buildEfPreview(d,{...input,depositType:undefined}).scenario).toBeNull()
    for (const key of ['authorIncome', 'priorAuthorIncome', 'earlierAuthorIncome'] as const) {
      expect(buildEfPreview(d, { [key]: 0, adjustmentsBeforeAllocation: 0 }).scenario).toBeNull()
    }
    expect((await http('authorIncome=-1')).status).toBe(400)
    expect((await http('authorIncome=0&authorIncome=30000')).status).toBe(400)
  })

  it('compares author income with either prior year at the exact 50 percent boundary', async () => {
    const d = await declaration()
    const base = { category:'full' as const, depositType:'author' as const, r28Basis:30000,
      r28:30000, depositSurplus:60000, authorIncome:30000 }
    for (const [priorAuthorIncome, earlierAuthorIncome] of [[20000,60000],[60000,20000],[0,60000]]) {
      expect(buildEfPreview(d,{...base,priorAuthorIncome,earlierAuthorIncome}).scenario?.R28).toBe(30000)
    }
    const fail = {...base,priorAuthorIncome:20001,earlierAuthorIncome:20001}
    expect(buildEfPreview(d,fail).scenario).toBeNull()
    expect(buildEfPreview(d,{...fail,earlierAuthorIncome:undefined}).inputWarnings.join(' ')).toContain('Jämförelseunderlag saknas')
    expect((await http('priorAuthorIncome=-1')).status).toBe(400)
  })

  it('applies the same R28 income limit to HTTP and the MCP tool', async () => {
    const {tools} = await import('@/extensions/general/mcp-server/server')
    const tool = tools.find(t=>t.name==='nordklart_preview_ef_declaration')!
    expect(tool.inputSchema).toMatchObject({properties:{author_income:{type:'integer',minimum:0}}})
    for (const amount of [29999,30000]) {
      const result = await http('category=full&depositType=author&depositSurplus=60000&r28Basis=35000&r28=30000&authorIncome='+amount)
      const {data} = await result.json()
      const args = {fiscal_period_id:'p',category:'full',deposit_type:'author',deposit_surplus:60000,
        r28_basis:35000,r28:30000,author_income:amount}
      const agent = await tool.execute(args,'c','u',database(),undefined as never)
      expect(data.scenario?.R47 ?? null).toBe(amount===30000 ? 52500 : null)
      expect(agent).toMatchObject({draft:true,scenario:data.scenario,inputWarnings:data.inputWarnings})
    }
  },60000)

  it('reconciles R46 before the 70% quota on an andelshus loss (SKV 306 p. 2, IL 42:33)', async () => {
    // 20 000 loss minus R44 1 000. Gains consume 8 000 + 5 000 in that order
    // (IL 45:32, 46:17). The remaining 6 000 is used in full, even though
    // only 4 200 is deductible in capital for the qualifying andelshus.
    const d = await declaration()
    const input = {category:'full' as const,r24:120000,r24Basis:120000,sicknessBenefit:1000,
      lossUsedCapital:19000,lossCapitalBasis:19000}
    const full = buildEfPreview(d,input)
    expect(full.scenario).toMatchObject({R42:-20000,R44:1000,R46:19000,R47:0,R48:0})
    expect(full.inputWarnings.join(' ')).toContain('före kvotering till 70 procent')
    expect(buildEfPreview(d,{...input,lossUsedCapital:17200}).scenario).toMatchObject({R47:null,R48:null})
    expect(buildEfPreview(d,{...input,lossUsedCapital:13000,lossCapitalBasis:13000}).scenario?.R48).toBe(6000)
  })

  it('moves the six-year window forward and applies R32 oldest first at the loss boundary (IL 30:7)', async () => {
    const d = await declaration(2026)
    const input = {category:'full' as const,fundEvent:'ordinary' as const,
      pfondHistory:{2020:10001,2021:0,2022:3,2023:0,2024:0,2025:1},pfondOpeningTotal:10005,
      r24:110001,r24Basis:110001,pfondDesiredAmount:100}
    expect(buildEfPreview(d,{...input,pfondReversal:10000}).scenario).toBeNull()
    expect(buildEfPreview(d,input).scenario).toMatchObject({R29:-10001,R32:10001,R33:0,R34:0,R47:0,R48:0})
    const part = buildEfPreview(d,{...input,pfondReversal:10002})
    expect(part.items.filter(i=>i.ne_ruta==='R32').map(i=>[i.computation.cohort_year,i.amount]))
      .toEqual([[2020,10001],[2022,1]])
    expect(part.scenario).toMatchObject({R33:1,R34:0,R43:0,R47:1})
    expect(buildEfPreview(d,{...input,pfondReversal:10005}).scenario).toMatchObject({R33:4,R34:1,R43:0,R47:3})
    expect(buildEfPreview(d,{...input,pfondReversal:10006}).scenario).toBeNull()
  })
})

describe('B7 original NE discrepancies, tests/audit/ars-bok.probe', () => {
  // Independent answers from SKV 306 edition 18, NE p. 2 and the example on
  // p. 9 (2025). IL 30:6–7, 33:3–5 and 34:4. Use actual R11, no R29 shortcut.
  const positive = {kapitalunderlag:1000000,expansionsfond_desired_change:50000}
  const both = {...positive,category:'full',expansionsfond_kapitalunderlag:1000000}
  const negative = {kapitalunderlag:-1000000,expansionsfond_existing_balance:5000,expansionsfond_desired_change:-5000}
  const inc = 'kapitalunderlag=1000000&expansionsfondDesiredChange=50000'
  const chosen = inc+'&category=full&expansionsfondKapitalunderlag=1000000'
  const dec = 'kapitalunderlag=-1000000&expansionsfondExistingBalance=5000&expansionsfondDesiredChange=-5000'

  it.each([
    {name:'original default', profit:100000, query:'', args:{},
      rows:{R30:0,R34:0,R42:100000,R43:null,R47:null},items:[]},
    {name:'30% before 25%', profit:100000, query:'category=full&pfondDesiredAmount=50000',
      args:{category:'full',pfond_desired_amount:50000},
      rows:{R30:0,R34:30000,R42:70000,R43:17500,R47:52500},items:[['R34',30000],['R43',17500]]},
    {name:'original increase without closing capital', profit:10000,query:inc,args:positive,
      rows:{R30:0,R34:0,R35:10000,R36:0,R43:null,R47:null},items:[]},
    {name:'increase limited by R35', profit:10000,query:chosen,args:both,
      rows:{R30:0,R35:10000,R36:10000,R42:0,R43:0,R47:0},items:[['R36',10000],['R43',0]]},
    {name:'R30 exhausts R29', profit:10000,query:chosen+'&positiveAllocationDesired=85500',
      args:{...both,positive_allocation_desired:85500},
      rows:{R30:10000,R35:0,R36:0,R42:0,R43:0,R47:0},items:[['R30',10000],['R43',0]]},
    {name:'original decrease without closing capital', profit:10000,query:dec,args:negative,
      rows:{R30:0,R31:29600,R33:39600,R37:0,R43:null,R47:null},items:[['R31',29600]]},
    {name:'negative 2.96% and R37', profit:10000,query:dec+'&category=full&expansionsfondKapitalunderlag=0',
      args:{...negative,category:'full',expansionsfond_kapitalunderlag:0},
      rows:{R30:0,R31:29600,R33:39600,R37:5000,R42:44600,R43:11150,R47:33450},
      items:[['R31',29600],['R37',5000],['R43',11150]]},
    {name:'oldest fund goes to R32', profit:10000,
      query:'category=full&pfondOpening2019=5000&pfondOpening2020=0&pfondOpening2021=0&pfondOpening2022=0&pfondOpening2023=0&pfondOpening2024=0',
      args:{category:'full',pfond_history:{2019:5000,2020:0,2021:0,2022:0,2023:0,2024:0}},
      rows:{R29:10000,R32:5000,R33:15000,R43:3750,R47:11250},items:[['R32',5000],['R43',3750]]},
  ])('$name on both HTTP and MCP',async({profit,query,args,rows,items})=>{
    const {tools} = await import('@/extensions/general/mcp-server/server')
    const tool = tools.find(t=>t.name==='nordklart_preview_ef_declaration')!
    const agent = await tool.execute({fiscal_period_id:'p',...args},'c','u',database(2025,profit),undefined as never)
    const response = await http(query,2025,profit)
    expect(response.status).toBe(200)
    const {data} = await response.json()
    const expected = {draft:true,bookedSurplus:profit,scenario:{R29:profit,...rows},
      items:items.map(([ne_ruta,amount])=>({ne_ruta,amount}))}
    for (const result of [data,agent]) {
      expect(result).toMatchObject(expected)
      if (query.startsWith(inc)) expect(result).toMatchObject({allocationBalance:{earned:79600}})
    }
  },60000)

  it.each([[2025,79600,20400],[2026,85500,14500]])('separates the %i rates and remaining R35',async(year,earned,left)=>{
    const {tools}=await import('@/extensions/general/mcp-server/server')
    const tool=tools.find(t=>t.name==='nordklart_preview_ef_declaration')!
    const agent=await tool.execute({fiscal_period_id:'p',...both,positive_allocation_desired:100000},'c','u',database(year),undefined as never)
    const {data}=await (await http(chosen+'&positiveAllocationDesired=100000',year)).json()
    for (const result of [data,agent]) {
      expect(result).toMatchObject({scenario:{R30:earned,R35:left,R36:left,R42:0,R47:0},draft:true})
    }
  },60000)

  it('matches the 2025 SRU row identifiers and leaves final NE export blocked',async()=>{
    for (const [row,code] of Object.entries({R30:'7708',R31:'7607',R32:'7608',R34:'7709',R36:'7710',R37:'7609',R43:'7714'})) {
      expect(SKV_NE_FIELDS.find(field=>field.label.startsWith(row+'.'))?.code).toBe(code)
    }
    const handler = report as unknown as (...args:unknown[])=>Promise<Response>
    const response=await handler(new Request('https://example.invalid/?format=sru&period_id=p&'+chosen),
      {companyId:'c',user:{id:'u'},log:{child:()=>console},supabase:database()})
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({error:'NE_DECLARATION_NOT_READY'})
  })
})
