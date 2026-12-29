// node tests/audit/invoice-states.mjs [F209|F212] [--orca]
// Synthetic data and local components. With --orca use a private desktop
// session and set ORCA_LOG to its debug log, as for controls604.mjs.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { build } from 'esbuild'
import { compile } from 'tailwindcss'

const mocks = {
  'next/navigation': 'export const useRouter=()=>({push:()=>{}}), useSearchParams=()=>new URLSearchParams()',
  'next/link': 'export default "a"',
  'next-intl': `import sv from '@/messages/sv.json'
    import {createTranslator} from 'use-intl/core'
    const cache=new Map()
    export const useLocale=()=>'sv'
    export function useTranslations(namespace){
      if(!cache.has(namespace))cache.set(namespace,createTranslator({namespace,locale:'sv',timeZone:'Europe/Stockholm',messages:sv}))
      return cache.get(namespace)
    }`,
  '@/lib/supabase/client': `const db={auth:{getUser:async()=>({data:{user:null}})},from:()=>db,select:()=>db,eq:()=>db,
    single:async()=>({data:{bankgiro:'123',ore_rounding:false,vat_registered:true}})}
    export const createClient=()=>db`,
  '@/lib/recapt':'export const clearRecaptIdentity=()=>{}',
  '@/lib/api/load-register': "export const loadRegister=async what=>what==='customers'?[window.customer]:[]",
  '@/lib/hooks/use-can-write':'export const useCanWrite=()=>({canWrite:true})',
  '@/contexts/CompanyContext':'export const useCompany=()=>({company:{id:"synthetic"}}),useCompanyOptional=useCompany',
  '@/components/branding/BrandWordmark':'export const BrandWordmark=()=>null',
  '@/components/settings/useSettings':'export const useSettings=()=>({settings:null})',
}
for(const name of ['agent/AgentSparkleButton','customers/CustomerForm','bookkeeping/AccountCombobox','bookkeeping/AccrualPeriodControl']){
  mocks['@/components/'+name]='export default ()=>null'
}
for(const [folder,names] of Object.entries({
  invoices:['BankDetailsSetupDialog','FirstInvoiceLogoPrompt','InvoiceReviewContent'],
  reports:['ReportExportMenu','TrialBalanceChart','VatCompositionChart','SkatteverketPanel','IncomeExpenseChart'],
})){
  for(const name of names)mocks['@/components/'+folder+'/'+name]='export const '+name+'=()=>null'
}
const contents=`
import {createRoot} from 'react-dom/client'
import Editor from '@/components/invoices/InvoiceEditor'
import {Toaster} from '@/components/ui/toaster'
import Register from '@/app/(auth)/register/page'
import {TrialBalanceView} from '@/components/reports/views'
import {BookingTemplatesPanel} from '@/components/settings/BookingTemplatesPanel'
const root=createRoot(document.querySelector('main'))
window.customer={id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',customer_type:'swedish_business',name:'Prov AB'}
const draft={
  id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',customer_id:customer.id,invoice_date:'2026-03-15',due_date:'2026-04-14',
  status:'draft',currency:'SEK',sale_type:'goods',ore_rounding:false,
  items:['Pennor','Papper'].map((description,i)=>({description,quantity:i+1,unit:'st',unit_price:100,vat_rate:25})),
}
window.saveAttempts=[]
window.fetch=async (url,options={})=>{
  if(options.method==='PATCH' && url==='/api/invoices/'+draft.id){
    saveAttempts.push(JSON.parse(options.body))
    if(window.holdRetry)await new Promise(resolve=>window.releaseRetry=resolve)
    return Response.json({error:'Kunde inte spara fakturans rader.'},{status:500})
  }
  if(url.startsWith('/api/reports/trial-balance?'))return Response.json({data:{
    rows:[{account_number:'1930',account_name:'Bank',account_class:1,opening_debit:0,opening_credit:0,
      period_debit:100,period_credit:0,closing_debit:100,closing_credit:0}],
    totalDebit:100,totalCredit:0,isBalanced:false,
  }})
  if(url==='/api/settings/booking-templates')return Response.json({data:Array.from({length:26},(_,i)=>({
    id:'test-'+i,name:'Testmall '+(i+1),is_system:i<24,team_id:i===24?'team':null,company_id:i===25?'company':null,
    category:'other',entity_type:'all',description:'Kontroll av mall '+(i+1),
    lines:[{type:'business',side:'debit',account:'6110',label:'Kontor'},{type:'settlement',side:'credit',account:'1930',label:'Bank'}],
  }))})
  return Response.json({data:[]})
}
window.show=view=>root.render(<>
  {view==='register'?<Register/>:view==='report'?<TrialBalanceView periodId="period" onNavigateToAccount={()=>{}}/>:
    view==='templates'?<BookingTemplatesPanel/>:view==='self'?<Editor key={view}/>:
    <Editor key={view} mode="edit" initial={{...draft,document_type:view}}/>}
  <Toaster/>
</>)
`
const bundle=await build({bundle:true,jsx:'automatic',write:false,metafile:true,
  define:{'process.env.NODE_ENV':'"production"'},
  stdin:{loader:'tsx',resolveDir:process.cwd(),contents},
  plugins:[{name:'fixture',setup(b){
    b.onResolve({filter:/^(@\/|next)/},({path})=>Object.hasOwn(mocks,path)?{path,namespace:'mock'}:undefined)
    b.onLoad({filter:/.*/,namespace:'mock'},({path})=>({contents:mocks[path],resolveDir:process.cwd()}))
  }}],
})
const read=file=>readFileSync(file,'utf8')
const tw=await compile(read('node_modules/tailwindcss/index.css'))
const css=tw.build(Object.keys(bundle.metafile.inputs).filter(k=>k.startsWith('components/')||k.startsWith('app/')).map(read).join(' ').split(/[\s'"`]+/))
const show=(page,view)=>page.evaluate(view=>window.show(view),view)
const button=(page,name)=>page.getByRole('button',{name,exact:true})
const settle=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))

async function F209({page,focus,key,hear,orca}){
  for(const type of ['invoice','proforma','delivery_note','self']){
    console.log('F209',type)
    await show(page,type)
    await settle(page)
    if(type==='self'){
      await page.getByRole('tab',{name:'Självfaktura'}).click()
      await page.getByRole('combobox',{name:'Kund (utställare)'}).click()
      await page.getByRole('option',{name:'Prov AB'}).click()
      await button(page,'Lägg till rad').click()
      await button(page,'Ta bort rad 2').focus()
    }
    await button(page,type==='invoice'?'Åtgärder för rad 2':'Ta bort rad 2').waitFor()
    for(const [role,label] of [['textbox','Beskrivning'],['spinbutton','Antal'],['combobox','Enhet'],['spinbutton','à-pris'],['combobox','Moms']]){
      const name=label+', rad 2'
      const field=page.getByRole(role,{name,exact:true})
      await focus(role,name)
      assert(await field.evaluate(e=>document.activeElement===e),name)
    }
    if(type==='invoice'){
      await focus('button','Flytta rad 1')
      await page.keyboard.press('Enter')
      await button(page,'Flytta rad 1 nedåt').waitFor()
      await key('Tab','Flytta rad 1 nedåt')
      await key('Enter','Rad 1 flyttad till position 2')
      const first=page.getByRole('textbox',{name:'Beskrivning, rad 1'})
      const second=page.getByRole('textbox',{name:'Beskrivning, rad 2'})
      await settle(page)
      assert.equal(await first.inputValue(),'Papper')
      assert.equal(await second.inputValue(),'Pennor')
      assert.equal(await page.getByRole('spinbutton',{name:'Antal, rad 2'}).inputValue(),'1')
      assert(await button(page,'Flytta rad 2').evaluate(el=>el===document.activeElement))
      if(!orca){
        await page.keyboard.press('ArrowDown')
        assert.equal(await second.inputValue(),'Pennor')
        await page.keyboard.press('ArrowUp')
        await settle(page)
        assert.equal(await first.inputValue(),'Pennor')
        await button(page,'Flytta rad 1').click()
        await button(page,'Flytta rad 1 nedåt').click()
        await settle(page)
        assert.equal(await first.inputValue(),'Papper')
      }
      await focus('button','Åtgärder för rad 2')
      await page.keyboard.press('Enter')
      await page.getByRole('menu').waitFor()
      await key('End','Ta bort rad')
      await page.keyboard.press('Escape')
      await page.getByRole('menu').waitFor({state:'hidden'})
      await focus('button','Spara ändringar')
      await hear(/Kunde inte spara ändringarna.*(?:serverfel|fakturans rader|hantera fakturan)/i,()=>page.keyboard.press('Enter'))
      const alert=page.getByRole('alert').filter({hasText:'Kunde inte spara ändringarna'})
      await alert.waitFor()
      assert.equal(await page.locator('[toast-close]').count(),0)
      if(!orca){
        await page.evaluate(()=>window.holdRetry=true)
        await button(page,'Spara ändringar').press('Enter')
        await page.waitForFunction(()=>window.releaseRetry)
        assert.equal(await alert.count(),0)
        await page.evaluate(()=>window.releaseRetry())
        await alert.waitFor()
      }
      await focus('button','Stäng meddelande')
      await page.keyboard.press('Enter')
      await button(page,'Stäng meddelande').waitFor({state:'hidden'})
      assert(await button(page,'Spara ändringar').evaluate(el=>document.activeElement===el))
      assert.equal(await alert.count(),0)
      assert.deepEqual(await page.evaluate(()=>saveAttempts.at(-1).items.map(i=>[i.description,i.quantity])),[['Papper',2],['Pennor',1]])
    }else{
      await focus('button','Ta bort rad 2')
    }
    if(type==='self'){assert.equal(await button(page,'Lägg till textrad').count(),0);continue}
    await focus('button','Lägg till textrad')
    await page.keyboard.press('Enter')
    // Appending can focus the new text input automatically. Move away
    // before checking its name to generate a separate focus event.
    await button(page,'Ta bort rad 3').focus()
    await focus('textbox','Textrad, rad 3')
    await focus('button','Ta bort rad 3')
    await page.keyboard.press('Enter')
    await page.getByRole('textbox',{name:'Textrad, rad 3'}).waitFor({state:'detached'})
  }
}

// Check state, independent of the words Orca uses for the role itself.
const pressed=/(?<!not |inte )(?:\bpressed\b|\bnedtryckt\b)/i
const expanded=/\b(?:expanded|utfälld)\b/i
const collapsed=/\b(?:collapsed|infälld)\b/i
async function F212({page,hear,key,focus,orca}){
  async function toggle(selected,other){
    const a=page.getByRole('button',{name:new RegExp('^'+selected+'(?: |$)')})
    const b=page.getByRole('button',{name:new RegExp('^'+other+'(?: |$)')})
    const check=async expected=>{
      await settle(page)
      assert.equal(await a.getAttribute('aria-pressed'),String(expected))
      assert.equal(await b.getAttribute('aria-pressed'),String(!expected))
    }
    await check(true)
    for(const [label,control,shortcut,expected] of [[other,b,'Enter',false],[selected,a,'Space',true]]){
      await hear(new RegExp(label + '.*(?:not pressed|inte nedtryckt)', 'i'),()=>control.focus())
      await key(shortcut,pressed)
      await check(expected)
      assert(await control.evaluate(e=>document.activeElement===e),label)
    }
  }
  await show(page,'register')
  console.log('F212 register')
  await toggle('Företag','Redovisningsbyrå')
  await toggle('Aktiebolag','Enskild firma')
  await show(page,'report')
  console.log('F212 trial balance')
  await toggle('Förenklad','Detaljerad')
  await page.getByRole('columnheader',{name:'Utgående saldo'}).waitFor()
  await show(page,'templates')
  console.log('F212 templates')
  const templates=page.locator('button[aria-expanded]').filter({hasText:'Testmall'})
  await templates.last().waitFor()
  assert.equal(await templates.count(),26)
  const unnamed=await page.getByRole('button',{name:'',exact:true}).count()
  assert.equal(unnamed,0)
  for(const name of ['Ta bort mallen Testmall 25','Ta bort mallen Testmall 26'])await focus('button',name)
  // Exercise all 26 in Chromium. With Orca sample system, team and company.
  for(const i of orca?[0,24,25]:Array.from({length:26},(_,i)=>i)){
    const control=templates.nth(i)
    assert.equal(await control.getAttribute('aria-expanded'),'false')
    await hear(new RegExp('Testmall '+(i+1)+' .*'+collapsed.source, 'i'),()=>control.focus())
    await key('Enter',expanded)
    const panel=page.locator('#template-test-'+i)
    await panel.waitFor()
    assert.equal(await control.getAttribute('aria-controls'),await panel.getAttribute('id'))
    assert.equal(await control.getAttribute('aria-expanded'),'true')
    await key('Space',collapsed)
    await panel.waitFor({state:'detached'})
    assert.equal(await control.getAttribute('aria-expanded'),'false')
    assert(await control.evaluate(e=>document.activeElement===e))
  }
}

const selected=process.argv.slice(2).filter(s=>s!=='--orca')
const tests=[F209,F212].filter(t=>!selected.length||selected.includes(t.name))
assert.ok(tests.length,'Välj F209 eller F212')
const scenario=async args=>{
  for(const test of tests)await test(args)
}
if(process.argv.includes('--orca')){
  const {runOrca}=await import('./orca.mjs')
  await runOrca({bundle,css,show,scenario:args=>scenario({...args,orca:true})})
}else{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium'})
  try{
    for(const width of [390,1280]){
      const page=await browser.newPage({viewport:{width,height:900},locale:'sv-SE'})
      page.setDefaultTimeout(30000)
      page.on('pageerror',err=>{console.error(err.message);process.exitCode=1})
      await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<html lang="sv"><body><main></main></body></html>'}))
      await page.goto('http://localhost/')
      await page.addStyleTag({content:css})
      await page.addScriptTag({content:bundle.outputFiles[0].text})
      await scenario({page,hear:(_,act)=>act(),key:shortcut=>page.keyboard.press(shortcut),
        focus:(role,name)=>page.getByRole(role,{name,exact:true}).focus()})
      console.log('PASS',width,tests.map(t=>t.name))
      await page.close()
    }
  }finally{await browser.close()}
}
