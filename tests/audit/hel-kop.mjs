// Återger beteendet vid granskningen. Kör från en arbetskopia med dev-beroenden.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { chromium } from 'playwright'
const { build } = createRequire(process.cwd() + '/package.json')('esbuild')

const fake = {
  'next/navigation': `const q=new URLSearchParams(location.search), router={replace:x=>window.replaced=x}
    export const useRouter=()=>router, useSearchParams=()=>q, redirect=()=>{throw Error('redirect')}`,
  'next/link': 'export default "a"',
  '@/components/agent/AgentSparkleButton': 'export default ()=>null',
  '@/components/ui/use-toast': 'export const useToast=()=>({toast:()=>{}})',
  '@/lib/company/context': 'export const getActiveCompanyId=async()=>"demo"',
  '@/lib/platform/entitlements': 'export const NORDKLART_FEATURES={}, checkFeatureAccess=async()=>({allowed:window.opts.subscription})',
  '@/lib/supabase/server': `export const createClient=async()=>({
    auth:{getUser:async()=>({data:{user:{id:"owner"}}})},
    from(table){
      const ret = table==='one_time_purchases' ? {count:window.opts.subscription?0:1} :
        {count:null,data:null,error:{message:'simulated database failure'}}
      const docs=[{project_id:'project',deliverable_type:'pdf_report',status:'generated'},
        {project_id:'project',deliverable_type:'sie_export',status:'archived'}]
      if(window.opts.packageTest && table==='year_end_projects') Object.assign(ret,{
        data:[{id:'project',status:'in_progress',source:'sie_import',readiness_score:50,export_package_status:'failed'}],error:null
      })
      const q = {then:resolve=>resolve(ret)}
      for(const m of ['select','eq','order','limit','in','or']) q[m]=()=>q
      if(window.opts.packageTest && table==='year_end_deliverables') q.in=(column,values)=>{
        Object.assign(ret,{count:docs.filter(row=>values.includes(row[column])).length,error:null})
        return q
      }
      return q
    }
  })`,
}
const bundle = await build({
  bundle:true, minify:true, jsx:'automatic', write:false, define:{'process.env.NODE_ENV':'"production"'},
  stdin:{loader:'tsx', resolveDir:process.cwd(), contents:`
    import {createRoot} from 'react-dom/client'
    import Wizard from './app/(dashboard)/bookkeeping/year-end/page'
    import Overview from './app/(dashboard)/year-end/page'
    import {BillingActions} from './components/billing/BillingActions'
    const root=createRoot(document.getElementById('host'))
    const {view,periods}=window.opts
    if(view==='overview') Overview().then(ui=>root.render(ui))
    else if(view==='billing') root.render(<BillingActions companyId="company" plans={[{id:'p',name:'Bokslut',productType:'one_time',productCode:'year_end',planCode:'year_end_one_time',billingInterval:'one_time',price:2495,currency:'SEK',stripeReady:true}]} fiscalPeriods={periods.map(p=>({id:p.id,name:p.name,periodStart:p.period_start,periodEnd:p.period_end}))} hasActiveBaseSubscription={false} hasBaseCommercialAccess={false} hasStripeCustomer={true} changeRequests={[]} />)
    else root.render(<Wizard/>)
  `},
  plugins:[{name:'synthetic',setup(b){
    b.onResolve({filter:/.*/},({path})=> {
      if(Object.hasOwn(fake,path))return {path,namespace:'fake'}
      if(/^@\/components\/bookkeeping\/year-end\/(AccrualsStep|DispositionsStep|ClosingEntryCard|InventoryCountCard|PreviewStep|ExecuteStep)$/.test(path)){
        fake[path]='export const '+path.split('/').pop()+'=()=>null; export default ()=>null'
        return {path,namespace:'fake'}
      }
    })
    b.onLoad({filter:/.*/,namespace:'fake'},({path})=>({contents:fake[path]}))
  }}],
})
const year = (y,closed=false)=>({id:String(y),name:'År '+y,period_start:y+'-01-01',period_end:y+'-12-31',is_closed:closed})
const browser = await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium'})
try {
  const page = await browser.newPage({ timezoneId: 'Europe/Stockholm' })
  page.setDefaultTimeout(12000)
  page.on('pageerror',e=>console.error(e.message))
  await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<div id="host"></div>'}))
  async function load(opts){
    await page.goto('http://127.0.0.1:6178/bookkeeping/year-end'+(opts.period?'?period='+opts.period:''))
    await page.evaluate(o=>{
      window.opts=o
      window.calls=[]
      let failed=false
      window.fetch=async (path,options)=>{
        window.calls.push(path)
        if(path==='/api/billing/checkout'){
          window.checkout=JSON.parse(options.body)
          return Response.json({error:'Teststopp'},{status:409})
        }
        if(path==='/api/bookkeeping/fiscal-periods'){
          if(o.retry&&!failed){failed=true;return Response.json({error:'Testfel'},{status:500})}
          return Response.json({periods:o.periods,canCreateFiscalYear:!!o.subscription})
        }
        const period=o.periods.find(p=>path.includes('/'+p.id+'/'))
        if(path.endsWith('/bokslut-readiness'))return Response.json({data:{period,ready:true,controls:[],warnings:[],blockers:[],reminders:[]}})
        if(!path.endsWith('/year-end/runs'))throw Error(path)
        return Response.json({data:[],committedResult:o.completed&&period.is_closed?{
          closingEntry:{id:'cl',fiscal_period_id:period.id,voucher_series:'A',voucher_number:9},
          openingBalanceEntry:{id:'op',voucher_series:'A',voucher_number:1},
          runId:'prov-'+period.id,nextPeriod:{name:'Nästa år'},rulesetVersion:'1',
          continuity:{checked_accounts:1,discrepancies:[]}
        }:null})
      }
    },opts)
    await page.addScriptTag({content:bundle.outputFiles[0].text})
  }
  const visible = s=>page.getByText(s,{exact:true}).first().waitFor()
  const url = ()=>page.evaluate(()=>window.replaced)
  await load({view:'overview',packageTest:true})
  await visible('Kontrollstatus: 50% · Exportpaket: Fel')
  const packageCard=await page.getByText('Exportpaket',{exact:true}).first().locator('..').innerText()
  assert.match(packageCard,/2\s+Redo att lämnas vidare/)
  console.log('E7 | ett felande exportpaket och två leveransrader gav två redo')
  await load({view:'billing',periods:[year(2099),year(2024)]})
  await page.getByRole('button',{name:'Köp bokslut'}).click()
  assert.equal(await page.evaluate(()=>window.checkout.fiscalPeriodId),'2099')
  await load({periods:[year(2099)]})
  await visible('Du saknar rätt att skapa år eller så är engångsköpet inte aktivt.')
  await load({periods:[year(2099),year(2024)],period:'2099'})
  await visible('År 2024')
  assert.equal(await url(),'/bookkeeping/year-end?period=2024')
  console.log('E1 | checkout 2099, ingen valbar period, direktlänk 2099 ersatt av 2024')
  for(const subscription of [true,false]){
    const periods=[year(2024),year(2023,true)]
    await load({periods,subscription,completed:true})
    await visible('prov-2023')
    assert.equal(await url(),'/bookkeeping/year-end?period=2023')
    assert.equal(await page.getByRole('combobox').count(),0)
    await load({periods,subscription,completed:true,period:'2024'})
    await visible('År 2024')
    assert.equal(await page.getByRole('combobox').count(),1)
    console.log('E2 | abonnemang',subscription,'| stängt år saknar väljare, direktlänk till öppet år fungerar')
    await load({view:'overview',subscription})
    await visible('Inga bokslutsprojekt ännu. Starta med SIE-import eller befintlig bokföring.')
    for(const label of ['Avvikelser','Exportpaket']){
      const card=await page.getByText(label,{exact:true}).first().locator('..').innerText()
      assert.match(card,/\b0\b/)
    }
    console.log('E3 | abonnemang',subscription,'| tre läsfel gav tom lista och två nollor')
  }
  await load({periods:[year(2023,true)],completed:true})
  await visible('prov-2023')
  const runs=()=>page.evaluate(()=>window.calls.filter(x=>x.endsWith('/runs')).length)
  const before=await runs()
  await page.waitForTimeout(4300)
  const after=await runs()
  assert.ok(after-before>=2)
  console.log('E5 | extra hämtningar av slutförd körning under 4,3 sekunder',after-before)
  await load({periods:[year(2023,true)]})
  await page.waitForFunction(()=>window.calls.filter(x=>x.endsWith('/runs')).length>=2)
  await visible('Steg 1/6: Kontroll')
  assert.equal(await page.getByRole('button').count(),0)
  assert.equal(await page.getByText('Bokslutet är klart').count(),0)
  console.log('E6 | stängt år utan läsbart resultat, steg ett saknar knappar')
  await load({periods:[year(2024)],retry:true})
  const retry=page.getByRole('button',{name:'Försök igen'})
  await retry.click()
  await visible('År 2024')
  assert.ok(await retry.isVisible())
  console.log('E4 | efter lyckat omförsök finns fortfarande felkort och knapp')
  // E1 on the last calendar day of a regular and a shifted fiscal year.
  for(const [end,early,late] of [
    ['2026-12-31','00:30:00+01:00','01:05:00+01:00'],
    ['2026-06-30','01:30:00+02:00','02:05:00+02:00']
  ]){
    const period={...year(2026),period_start:end==='2026-06-30'?'2025-07-01':'2026-01-01',period_end:end}
    await page.clock.setFixedTime(new Date(end+'T'+early))
    await load({periods:[period],period:'2026'})
    assert.equal(await page.evaluate(()=>new Date().getDate()),Number(end.slice(-2)))
    await visible('Du saknar rätt att skapa år eller så är engångsköpet inte aktivt.')
    await load({periods:[period,year(2024)],subscription:true,period:'2026'})
    await visible('År 2024')
    assert.equal(await url(),'/bookkeeping/year-end?period=2024')
    await page.clock.setFixedTime(new Date(end+'T'+late))
    await load({periods:[period],period:'2026'})
    await visible('År 2026')
    console.log('E1 | Europe/Stockholm',end,'dolt eller ersatt',early,'synligt',late)
  }
} finally { await browser.close() }
