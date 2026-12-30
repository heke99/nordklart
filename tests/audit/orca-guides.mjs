// CHROMIUM=/usr/bin/chromium node tests/audit/orca-guides.mjs [--orca]
// UI only. Use a private desktop and ORCA_LOG for the speech checks.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {chromium} from 'playwright'
import {build} from 'esbuild'
import {compile} from 'tailwindcss'

const mocks={
  'server-only':'',
  'next/navigation':'export function notFound(){throw Error("Missing fixture")}',
  'next/link':'export default "a"',
  '@/lib/supabase/server':'export function createServiceClient(){throw Error("Unexpected database access")}',
  '@/lib/auth/platform':'export const requirePlatformRole=async()=>({role:window.role})',
  '@/lib/platform/company-detail':`export const getPlatformCompanyDetail=async()=>({
    company:{id:'local',name:'Prov AB',entity_type:'aktiebolag',active_member_count:2,member_count:2},
    commercial:{subscription_id:'current',plan_version_id:'subscription',access_status:'active'},
    grants:[{id:'one',status:'active',grant_type:'complimentary_full_access'}],
    users:[],integrityIssues:[],subscriptions:[],
    planVersions:['subscription','addon'].map(id=>({id,plan:{name:id==='addon'?'Extra':'Bas',product:{product_type:id}},
      version_number:1,price_excl_vat:100,billing_interval:'månad'}))
  })`,
  './actions':`function stop(){throw Error("No writes in keyboard tests")}
    export {stop as addSubscriptionItemFromCardAction,stop as grantCompanyAccessFromCardAction,
      stop as revokeCompanyAccessFromCardAction,stop as setCompanySubscriptionFromCardAction,
      stop as createFiscalYearFromCompanyCardAction}`,
}
const contents=`
import {createRoot} from 'react-dom/client'
import {flushSync} from 'react-dom'
import Guide from './components/onboarding/agent/ReviewCard'
import Company from './app/(dashboard)/platform/companies/[companyId]/page'
const root=createRoot(document.querySelector('main'))
window.show=async role=>{
  window.role=role
  const body=role==='guide'
    ? <Guide companyId="local" companyName="Prov AB" canInterview={false} atomTitles={{}}
       initialFields={{entity_type_label:'Aktiebolag',city:'Kalmar',sni_codes:[],fiscal_period:'Kalenderår',
         vat_period:'Kvartal',f_skatt:'Aktiv',employees:'2'}}
       profile={{display_name:'Sim',avatar_id:'notionists-4',profile_summary:'Syntetisk profil',
        horizontal_atoms:[],vertical_atoms:[],modifier_atoms:[]}}/>
    : await Company({params:Promise.resolve({companyId:'local'}),searchParams:Promise.resolve({})})
  flushSync(()=>root.render(<div key={role}>{body}</div>))
}
`
const bundle=await build({bundle:true,jsx:'automatic',write:false,metafile:true,define:{'process.env.NODE_ENV':'"production"'},
  stdin:{loader:'tsx',resolveDir:process.cwd(),contents},
  plugins:[{name:'fixture',setup(b){
    b.onResolve({filter:/.*/},({path})=>Object.hasOwn(mocks,path)?{path,namespace:'mock'}:undefined)
    b.onLoad({filter:/.*/,namespace:'mock'},({path})=>({contents:mocks[path],resolveDir:process.cwd()}))
  }}]})
const read=file=>readFileSync(file,'utf8')
const tw=await compile(read('node_modules/tailwindcss/index.css'))
const css=tw.build(Object.keys(bundle.metafile.inputs).filter(k=>k.startsWith('components/')||k.startsWith('app/')).map(read).join(' ').split(/[\s'"\x60]+/))
const show=(page,role)=>page.evaluate(role=>window.show(role),role)
const focused=async (locator,name)=>assert.ok(await locator.evaluate(el=>el===document.activeElement),name)

async function guide({page,hear,key,focus}){
  const button=name=>page.getByRole('button',{name,exact:true})
  const field=name=>page.getByRole('textbox',{name,exact:true})
  const name='Vad ska den heta?'
  await hear('Vad ska den heta',()=>show(page,'guide'))
  await focused(field(name),name)
  assert.equal(await button('Välj avatar Anders').getAttribute('aria-pressed'),'true')
  for(const avatar of ['Linn','Erik','Maja','Anders','Karin','Johan','Eva','Per']){
    const label='Välj avatar '+avatar
    await key('Tab',label)
    await focused(button(label),label)
    if(avatar==='Karin')await key('Space',/nedtryckt|pressed/i)
  }
  assert.equal(await button('Välj avatar Karin').getAttribute('aria-pressed'),'true')
  await key('Tab','Nästa')
  await page.keyboard.press('Enter')
  await focus('button','Redigera profil')
  await key('Enter','Profilbeskrivning')
  await focused(field('Profilbeskrivning'),'Profilbeskrivning')
  for(const label of ['Form','Säte','Räkenskapsår','Moms','F-skatt','Anställda']){
    await focus('button','Redigera '+label)
    await key('Enter',label)
    await focused(field(label),label)
  }
  await focus('textbox','Anteckning om företaget')
  await key('Tab','Tillbaka')
  await key('Enter','Vad ska den heta')
  await focused(field(name),name)
  assert.equal(await button('Välj avatar Karin').getAttribute('aria-pressed'),'true')
  console.log('PASS F187')
}

const links=['Felsökningsrapport','Administrera bokslut','Alla bolag']
const controls=[
  'Abonnemangsplan','Abonnemangsstatus','Abonnemangets slut','Intern anteckning om abonnemang','Spara abonnemang',
  'Tillägg','Antal tillägg','Tilläggets slut','Intern anteckning om tillägg','Lägg till',
  'Typ av åtkomst','Åtkomst från','Åtkomst till','Orsak till särskild åtkomst','Bevilja åtkomst',
  'Orsak till återkallande','Återkalla','Räkenskapsårets namn','Räkenskapsårets början','Räkenskapsårets slut','Skapa räkenskapsår'
]
async function company({page,hear,focus},role){
  await show(page,role)
  const admin=role==='platform_admin'
  assert.equal(await page.locator('form').count(),admin?5:0)
  assert.equal(await page.locator('input:not([type=hidden]),select,textarea').count(),admin?16:0)
  const names=admin?[...links,...controls]:links
  const targets=page.locator('main a,main select,main input:not([type=hidden]),main button')
  assert.equal(await targets.count(),names.length)
  await page.waitForTimeout(1000)
  await focus('link',links[0])
  for(const direction of [1,-1]){
    for(let i=direction===1?1:names.length-2;i>=0&&i<names.length;i+=direction){
      const label=names[i]
      const prev=targets.nth(i-direction)
      const next=targets.nth(i)
      await hear(label,async()=>{
        // Chromium has several native stops inside one date/time control.
        for(let j=0;j<10;j++){
          await page.keyboard.press(direction===1?'Tab':'Shift+Tab')
          if(!await prev.evaluate(el=>el===document.activeElement))break
        }
        // Chromium enters a date control backwards on its native picker
        // button. Continue to the day/time segment to hear the field label.
        if(direction<0 && await next.evaluate(el=>['date','datetime-local'].includes(el.type))){
          await page.keyboard.press('Shift+Tab')
        }
        await focused(next,label)
      })
      const control=await next.evaluate(el=>el.labels?.[0]?.firstChild?.textContent?.trim()??el.textContent.trim())
      assert.equal(control,label)
    }
  }
  console.log('PASS F215',role)
}
async function scenario(api){
  if(!process.argv.includes('F215'))await guide(api)
  if(!process.argv.includes('F187'))for(const role of ['platform_admin','platform_support','platform_auditor'])await company(api,role)
}
if(process.argv.includes('--orca')){
  const {runOrca}=await import('./orca.mjs')
  await runOrca({bundle,css,show,scenario})
}else{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium'})
  try{
    const page=await browser.newPage({locale:'sv-SE'})
    page.setDefaultTimeout(5000)
    await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<html lang="sv"><body><main></main></body></html>'}))
    await page.goto('http://localhost/')
    await page.addStyleTag({content:css})
    await page.addScriptTag({content:bundle.outputFiles[0].text})
    await scenario({page,hear:(_,act)=>act(),key:k=>page.keyboard.press(k),
      focus:(role,name)=>page.getByRole(role,{name,exact:true}).focus()})
  }finally{await browser.close()}
}
