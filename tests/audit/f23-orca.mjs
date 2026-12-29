// Run from the private Orca desktop with node tests/audit/f23.mjs --orca
import assert from 'node:assert/strict'
import {runOrca} from './orca.mjs'

export function configure(mocks){
  mocks['next/navigation']+=';export const usePathname=()=>"/salary"'
  mocks['@/lib/company/actions']+=';export const switchCompany=async()=>{throw Error("unexpected switch")}'
  mocks['@/lib/recapt']='export const clearRecaptIdentity=()=>{}'
  mocks['@/lib/workspace/actions']='export const switchWorkspaceContext=async()=>{throw Error("unexpected switch")}'
  mocks['@/contexts/CompanyContext']=`const company={id:"synthetic",name:"Prov AB",entity_type:"aktiebolag"}
    export const useCompany=()=>({company,companies:[{company,role:"owner"}],role:"owner",workspaceType:"company"}),useCompanyOptional=useCompany`
}

export const extraViews=`
import DashboardNav from '@/components/dashboard/DashboardNav'
import Salary from '@/app/(dashboard)/salary/page'
const localFetch=window.fetch
window.fetch=(url,options)=>{
  if(options?.method&&options.method!=='GET')throw Error('Unexpected write')
  if(url==='/api/salary/runs')return Promise.resolve(Response.json({data:[{
    id:'run',period_year:2026,period_month:2,payment_date:'2026-02-25',status:'approved',total_gross:12000,total_net:9000,total_avgifter:3700
  }]}))
  return localFetch(url)
}
function LibraryTest(){
  const [slug,open]=useState(null)
  return <>
    <button id="before-reports">Före rapportlistan</button>
    {slug?<button autoFocus id="return-report" onClick={()=>open(null)}>Tillbaka till rapporter</button>:
      <ReportLibrary onOpen={id=>{window.visited=id;open(id)}} entityType="aktiebolag" hasEmployees/>}
  </>
}
window.orcaView=kind=>root.render(kind==='menu'?<><DashboardNav/><Salary/></>:<LibraryTest/>)
`

async function mobile({page,key,focus,hear}){
  await page.setViewportSize({width:390,height:844})
  await page.evaluate(()=>window.orcaView('menu'))
  const launcher=page.getByRole('button',{name:'Öppna meny'})
  const dialog=page.getByRole('dialog',{name:'Huvudmeny'})
  const close=dialog.getByRole('button',{name:'Stäng meny'})
  const logo=dialog.locator('a[href="/app"]').first()
  await launcher.waitFor()
  await focus('button','Öppna meny')
  for(const mode of ['Escape','close','outside']){
    await key('Enter','Stäng meny')
    assert.ok(await close.evaluate(e=>document.activeElement===e))
    if(mode==='Escape'){
      // Cross both boundaries. Radix must loop rather than reach the Salary page.
      await key('Shift+Tab','Nordklart')
      assert.ok(await logo.evaluate(e=>document.activeElement===e))
      await key('Shift+Tab','Logga ut')
      assert.ok(await dialog.getByRole('button',{name:'Logga ut'}).evaluate(e=>e===document.activeElement))
      await key('Tab','Nordklart')
      assert.ok(await logo.evaluate(e=>document.activeElement===e))
      await key('Escape','Öppna meny')
    }else if(mode==='close'){
      await key('Tab','Prov AB')
      await key('Shift+Tab','Stäng meny')
      await key('Enter','Öppna meny')
    }else await hear('Öppna meny',()=>page.mouse.click(375,240))
    assert.ok(await launcher.evaluate(e=>document.activeElement===e))
    assert.equal(await dialog.count(),0)
  }
  await focus('link','Öppna lönekörning 2026-02, Godkänd')
  console.log('PASS NAV-MOB-001–007 and payroll link')
}

async function library({page,key,focus}){
  await page.setViewportSize({width:1440,height:844})
  await page.evaluate(()=>window.orcaView('reports'))
  const rows=page.locator('button[id^="library-"]')
  await rows.first().waitFor()
  const labels=await rows.evaluateAll(items=>items.map(e=>({label:e.querySelector('span span').textContent.trim(),id:e.id})))
  assert.equal(new Set(labels.map(item=>item.label)).size,17)
  await focus('button','Före rapportlistan')
  for(const [index,{label,id}] of labels.entries()){
    await key('Tab',label)
    assert.equal(await page.evaluate(()=>document.activeElement.id),id)
    if(index===0||index===labels.length-1){
      await key('Enter','Tillbaka till rapporter')
      assert.equal(await page.evaluate(()=>window.visited),id.slice(8))
      await key('Enter',label)
      assert.equal(await page.evaluate(()=>document.activeElement.id),id)
    }
  }
  console.log('PASS EKR-01–02')
}

export async function run(bundle,css){
  await runOrca({bundle,css,scenario:async api=>{
    if(!process.argv.includes('--reports-only'))await mobile(api)
    if(!process.argv.includes('--menu-only'))await library(api)
  }})
}
