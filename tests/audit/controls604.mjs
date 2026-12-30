// CHROMIUM=/usr/bin/chromium node tests/audit/controls604.mjs
// Synthetic browser checks. No external API, mail delivery or ledger.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {globSync,readFileSync} from 'node:fs'
import {chromium} from 'playwright'
import {build} from 'esbuild'
import {compile} from 'tailwindcss'

const mocks = {
  'crypto':'module.exports={}',
  '@/lib/hooks/use-salary-defaults':"export const useSalaryDefaults=()=>({vacation_rule:'sammalon',semestertillagg_rate:0.0043})",
  '@/lib/extensions/_generated/enabled-extensions':"export const ENABLED_EXTENSION_IDS=new Set(['skatteverket'])",
  'next/navigation':`import {useSyncExternalStore} from 'react'
    function subscribe(f){addEventListener('popstate',f);return ()=>removeEventListener('popstate',f)}
    export const useRouter=()=>({push:url=>{history.pushState(null,'',url);dispatchEvent(new PopStateEvent('popstate'))}})
    export const useSearchParams=()=>new URLSearchParams(useSyncExternalStore(subscribe,()=>location.search))`,
  'next-intl':`import sv from '@/messages/sv.json'
    export const useLocale=()=>'sv'
    const cache={}
    export const useTranslations=ns=>cache[ns]??=((key,args)=> (sv[ns]?.[key]??key).replace(/\\{(\\w+)\\}/g,(_,k)=>args?.[k]??k))`,
  'next/link':'export default "a"',
  '@/contexts/CompanyContext':'export const useCompany=()=>({company:{id:"synthetic",entity_type:"aktiebolag"}}),useCompanyOptional=useCompany',
  '@/components/ui/use-toast':'export const useToast=()=>({toast:()=>{}})',
  '@/lib/hooks/use-can-write':'export const useCanWrite=()=>({canWrite:true})',
  '@/components/settings/useSettings':'export const useSettings=()=>({settings:null})',
  '@/components/agent/AgentSparkleButton':'export default ()=>null',
  '@/components/articles/ArticleForm':'export default ()=>null',
  '@/components/bookkeeping/ActivateAccountsDialog':'export const ActivateAccountsDialog=()=>null',
}
for(const name of ['NEDeclarationView','INK2DeclarationView','BankReconciliationView','ReportExportMenu','TrialBalanceChart','VatCompositionChart','IncomeExpenseChart']){
  mocks['@/components/reports/'+name]='export const '+name+'=()=>null'
}
for (const name of ['CorrectionChain','CorrectionEntryDialog','RecordateEntryDialog','JournalEntryAttachments']){
  mocks['@/components/bookkeeping/'+name]='export default ()=>null'
}
mocks['@/components/reports/ReportExportMenu']='import React from "react";export const ReportExportMenu=({items})=>React.createElement("a",{href:items[0]?.href},"Provexport")'
const contents=`
import {createRoot} from 'react-dom/client'
import NewEmployee from './app/(dashboard)/salary/employees/new/page'
import EmployeeTaxCard from './components/salary/EmployeeTaxCard'
import {SupportLink} from './components/ui/support-link'
import {FocusedReport} from './components/reports/FocusedReport'
import Article from './app/(dashboard)/articles/[id]/page'
import Journal from './app/(dashboard)/bookkeeping/[id]/page'
import Suppliers from './app/(dashboard)/supplier-invoices/page'
const root=createRoot(document.querySelector('main'))
window.calls=[]
window.fetch=async (url,options={})=>{
  calls.push([url,options.method || 'GET'])
  if(url.includes('-ledger?period_id=') && window.ledger){
    const y=new URL(url,location.href).searchParams.get('period_id')
    if(y==='2025')await new Promise(resolve=>window.releaseLedger=resolve)
    const name='Provbolag '+y
    const row={invoice_id:'iv',invoice_number:'F-'+y,invoice_date:y+'-01-03',due_date:y+'-02-01',outstanding:1250.25,paid_amount:0,days_overdue:1,currency:'SEK'}
    const entry={customer_id:'customer',supplier_id:'supplier',customer_name:name,supplier_name:name,current:0,days_1_30:1250.25,days_31_60:0,days_61_90:0,days_90_plus:0,total_outstanding:1250.25,invoices:[row]}
    const ledger={entries:[entry],unpaid_count:1,total_current:0,total_overdue:1250.25,total_outstanding:1250.25,unconverted_fx_count:0}
    const reconciliation={as_of_date:y+'-06-30',supplier_ledger_total:1250.25,ar_ledger_total:1250.25,account_1510_balance:1250.25,account_2440_balance:1250.25,difference:0,is_reconciled:true,unconverted_fx_count:0,fx_revaluation_adjustment:0}
    return Response.json({data:{ledger,reconciliation}})
  }
  if(url.includes('-ledger/') && url.includes('/invoices?') && window.ledger){
    return Response.json({data:{lines:[{invoice_id:'iv',supplier_invoice_id:'si',journal_entry_id:'voucher',voucher_number:9,voucher_series:'A',date:'2024-01-03',description:'Verifikat',debit:0,credit:1250.25}],next_cursor:null}})
  }
  if(url==='/api/settings') return Response.json({data:{org_number:'5566778899',entity_type:'aktiebolag'}})
  if(url.startsWith('/api/salary/tax-tables/kommuner')) {
    if(window.offline) return Response.json({error:'offline'},{status:503})
    const year=Number(new URL(url,location.href).searchParams.get('year'))
    return Response.json({data:{year,kommuner:[
      {kommun:'Alingsås',tableNumber:33,totalRate:33.132},
      {kommun:'Boden',tableNumber:34,totalRate:34.232},
    ]}})
  }
  if(url.endsWith('/skatteverket/status') && window.offline) return Response.json({error:'offline'},{status:503})
  if(url.endsWith('/skatteverket/status')) return Response.json({disabled:!!window.disabled,connected:true,scope:'test',expired:false,canRefresh:true,expiresAt:'2030-01-01'})
  if(url.includes('/skatteverket/declaration/')){
    if(options.body) (window.payloads??=[]).push(JSON.parse(options.body))
    if(window.skvReply) return Response.json(window.skvReply.body,{status:window.skvReply.status})
    if(url.includes('/lock?')) return Response.json({error:'Kontrollera aktuellt utkast',can_force:false},{status:409})
    return Response.json({data:{kontrollResultat:{resultat:[]}}})
  }
  if(url.startsWith('/api/reports/vat-declaration?')){
    const rutor=Object.fromEntries(Array.from({length:63},(_,i)=>['ruta'+String(i).padStart(2,'0'),0]))
    Object.assign(rutor,{ruta05:-100,ruta10:-25,ruta35:500,ruta36:600,ruta40:700,ruta50:400,ruta60:100,ruta61:12,ruta62:6,ruta30:-5,ruta49:88})
    return Response.json({data:{rutor,reconciliation:{eu_accounts_to_review:window.eu?['3107']:[]},period:{start:'2023-07-01',end:'2024-06-30'},invoiceCount:0,transactionCount:0,
      breakdown:{transactions:rutor,receipts:rutor,invoices:{...rutor,base25:0,base12:0,base6:0},reverseCharge:rutor}}})
  }
  if(url==='/api/bookkeeping/journal-entries/sample/chain'){
    return Response.json({data:{entry:{id:'sample',voucher_number:1,voucher_series:'A',entry_date:'2025-01-01',status:'posted',source_type:'manual',notes:'Original'},chain:[]}})
  }
  if(url==='/api/bookkeeping/journal-entries/sample/notes'){
    await new Promise(resolve=>window.finishNote=resolve)
    return Response.json({},{status:window.rejectNote?503:200})
  }
  if(url==='/api/support/contact') {
    await new Promise(resolve=>window.sent=resolve)
    return Response.json({ok:true})
  }
  if(url.startsWith('/api/articles/')){
    const id=url.split('/').at(-1)
    if(id==='late') await new Promise(resolve=>window.release=resolve)
    return Response.json({data:{id,active:true,name:'Artikel '+id,article_number:'N'+id,type:'vara',price_excl_vat:100,vat_rate:25}})
  }
  if(url.startsWith('/api/bookkeeping/fiscal-periods')) return Response.json({data:[2024,2025].map(y=>({id:String(y),name:String(y),period_start:window.broken?(y-1)+'-07-01':y+'-01-01',period_end:window.broken?y+'-06-30':y+'-12-31'}))})
  if(url.startsWith('/api/reports/periodisk-sammanstallning?')){
    if(window.slow) await new Promise(resolve=>window.releasePS=resolve)
    if(window.fail) return Response.json({error:'Läsfel'},{status:503})
    const amounts={services:100,goods:0,triangulation:0}
    return Response.json({data:{period:{label:'Provperiod',end:'2025-02-28'},totals:{...amounts,rowCount:1},warnings:[],reconciliation:{matches:true},rows:[{...amounts,country:'FI',vatNumber:'synthetic'}]}})
  }
  if(url.startsWith('/api/supplier-invoices?')) return Response.json({data:['registered','approved','overdue','paid'].map((status,i)=>({
    id:status,status,total:100,remaining_amount:status==='paid'?0:100,currency:'SEK',supplier_invoice_number:'INV-'+i,
    arrival_number:i,invoice_date:'2025-02-19',due_date:'2025-03-19',supplier:{name:'Leverantör '+i}
  }))})
  return Response.json({error:'Läsfel'},{status:503})
}
window.open=url=>window.csv=url
window.show=(view,id)=>root.render(view==='newEmployee'?<NewEmployee/>:view==='taxCard'?<EmployeeTaxCard year={id} personnummer="" onChange={v=>window.tax=v}/>:view==='journal'?<Journal params={Promise.resolve({id})}/>:view==='support'?<SupportLink/>:view==='article'?<Article params={Promise.resolve({id})}/>:view==='invoices'?<Suppliers/>:<FocusedReport key={view} slug={view}/>)
`
const bundle=await build({bundle:true,jsx:'automatic',write:false,metafile:true,define:{'process.env.NODE_ENV':'"production"'},
  stdin:{loader:'tsx',resolveDir:process.cwd(),contents},
  plugins:[{name:'fixture',setup(b){
    b.onResolve({filter:/.*/},({path})=>Object.hasOwn(mocks,path)?{path,namespace:'mock'}:undefined)
    b.onLoad({filter:/.*/,namespace:'mock'},({path})=>({contents:mocks[path],resolveDir:process.cwd()}))
  }}]})
const read=file=>readFileSync(file,'utf8')
const tw=await compile(read('node_modules/tailwindcss/index.css'))
const css=process.env.AUDIT_CSS ? globSync(process.env.AUDIT_CSS).map(read).join('\n') : tw.build(Object.keys(bundle.metafile.inputs).filter(k=>k.startsWith('components/')||k.startsWith('app/')).map(read).join(' ').split(/[\s'"`]+/))
const button=(scope,name)=>scope.getByRole('button',{name,exact:true})
const show=(page,view,id)=>page.evaluate(([view,id])=>window.show(view,id),[view,id])
const settle=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))

async function accessibility(page){
  const require=createRequire(import.meta.url)
  await page.addScriptTag({content:read(require.resolve('axe-core/axe.min.js'))})
  const findings=await page.evaluate(async()=>{
    const result=await window.axe.run(document.querySelector('main'),{
      runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']},
      rules:{'color-contrast':{enabled:Boolean(window.builtCss)}}})
    return result.violations.map(v=>[v.id,v.nodes.slice(0,4).map(n=>n.target)])
  })
  assert.deepEqual(findings,[])
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
}

async function Kommun(page){
  await show(page,'taxCard',2026)
  const field=page.locator('#tax_municipality')
  await field.fill('Alin')
  await page.getByText('Tabell 33').waitFor()
  await field.press('Enter')
  await page.waitForFunction(()=>window.tax?.tax_table_number===33)
  await field.fill('Boden')
  await page.waitForFunction(()=>window.tax.tax_municipality==='Boden')
  assert.equal(await page.evaluate(()=>window.tax.tax_table_number),null,'new name retained previous table')
  assert.equal(await field.evaluate(e=>e.validity.valid),false)
  await field.press('Enter')
  await page.waitForFunction(()=>window.tax.tax_table_number===34)
  assert.equal(await field.evaluate(e=>e.validity.valid),true)
  await button(page,'Ange tabell manuellt').click()
  await page.locator('#tax_table_number').fill('37')
  await page.waitForFunction(()=>window.tax.tax_table_number===37)
  await button(page,'Använd kommunens tabell').click()
  await settle(page)
  assert.equal(await page.evaluate(()=>window.tax.tax_table_number),34)
  await button(page,'Ange tabell manuellt').click()
  await field.fill('Alin')
  assert.equal(await page.locator('#tax_table_number').evaluate(e=>e.validity.valid),false)
  await page.getByText('Tabell 33').waitFor()
  await field.press('Enter')
  await page.waitForFunction(()=>window.tax.tax_table_number===33)
  await show(page,'taxCard',2027)
  await settle(page)
  assert.equal(await page.evaluate(()=>window.tax.tax_table_number),null)
}

async function KommunWebb(page){
  await page.evaluate(()=>window.offline=true)
  await show(page,'newEmployee')
  const retry=button(page,'Försök igen')
  await retry.waitFor()
  await page.evaluate(()=>window.offline=false)
  await retry.press('Enter')
  const field=page.locator('#tax_municipality')
  await page.getByText('Tabell 33').waitFor({timeout:3000})
  assert(await field.evaluate(e=>document.activeElement===e))
  await field.press('ArrowDown')
  assert.equal(await field.getAttribute('aria-activedescendant'),await page.getByRole('option',{name:/Alingsås/}).getAttribute('id'))
  await field.press('ArrowDown')
  const option=page.getByRole('option',{name:/Boden/})
  assert.equal(await field.getAttribute('aria-activedescendant'),await option.getAttribute('id'))
  await accessibility(page)
  await field.press('Escape')
  assert.equal(await field.getAttribute('aria-expanded'),'false')
  await field.press('ArrowDown')
  await field.press('Tab')
  await page.getByRole('listbox').waitFor({state:'hidden'})
  for(let trial=0;trial<5;trial++){
    await field.fill('Bod')
    await page.getByRole('option',{name:/Alingsås/}).waitFor({state:'hidden'})
    await option.tap()
    await page.getByText('34',{exact:true}).waitFor({timeout:5000})
    assert.equal(await field.inputValue(),'Boden')
    assert.equal(await field.getAttribute('aria-expanded'),'false')
  }
}

async function MomsWebb(page){
  await page.evaluate(()=>{window.broken=true;window.offline=true})
  await show(page,'vat-declaration')
  await page.getByRole('combobox',{name:'Periodicitet'}).selectOption('yearly')
  await page.getByRole('combobox',{name:'Räkenskapsår'}).click()
  await page.getByRole('option',{name:/2024-06-30/}).click()
  await button(page,'Hämta').press('Enter')
  const retry=button(page,'Försök igen')
  await retry.waitFor()
  await page.evaluate(()=>{window.calls.length=0;window.offline=false;window.disabled=true})
  await retry.press('Enter')
  await settle(page)
  assert.equal(await button(page,'Validera').count(),0,'disabled provider still offered VAT validation')
  await page.getByText(/integrationen är inte aktiverad|integration är inte aktiverad/).waitFor()
  await page.evaluate(()=>window.disabled=false)
  await retry.press('Enter')
  await page.getByText('Ansluten',{exact:true}).waitFor()
  assert.deepEqual(await page.evaluate(()=>calls.filter(([url])=>url.includes('/skatteverket/'))),Array(2).fill(['/api/extensions/ext/skatteverket/status','GET']))
  await settle(page)
  assert.equal(await page.evaluate(()=>document.activeElement?.textContent?.trim()),'Skicka till Skatteverket','focus after reconnect')
  await button(page,'Validera').press('Enter')
  await page.waitForFunction(()=>window.payloads?.length)
  assert.equal(await page.evaluate(()=>window.payloads[0].fiscalPeriodId),'2024')
  await page.getByText(/Skatteverket har inga tekniska invändningar/).waitFor()
  for(const action of ['Validera','Spara utkast']){
    for(const [status,body,message] of [
      [503,{message:'failure'},'Åtgärden kunde inte genomföras'],
      [200,{},'Ofullständigt svar'],
      [200,{data:{kontrollResultat:{status:'ERROR'}}},'Valideringsfel'],
      [200,{data:{kontrollResultat:{status:'WARNING'}}},'Varning från Skatteverket'],
    ]){
      await page.evaluate(reply=>window.skvReply=reply,{status,body})
      await button(page,action).click()
      await page.getByText(new RegExp(message)).first().waitFor({timeout:3000})
      if(message!=='Varning från Skatteverket') assert(await button(page,'Lås och signera').isDisabled())
      assert.equal(await page.getByText(/inga tekniska invändningar|Utkast sparat i/).count(),0)
    }
  }
  await page.evaluate(()=>window.skvReply={status:200,body:{data:{kvittensnummer:'TESTBEVIS'}}})
  await button(page,'Kontrollera inlämning').click()
  await page.getByText('TESTBEVIS').waitFor()
  for(const action of ['Kontrollera inlämning','Hämta utkast','Hämta beslut']){
    await page.evaluate(()=>window.skvReply={status:503,body:{message:'failure'}})
    await button(page,action).click()
    await page.getByText(/Åtgärden kunde inte genomföras/).waitFor()
    assert.equal(await page.getByText(/TESTBEVIS|Ingen inlämnad|Inget sparat|Inget beslut/).count(),0)
    await page.evaluate(()=>window.skvReply={status:200,body:{data:{}}})
    await button(page,action).click()
    await page.getByText(/Ofullständigt svar/).waitFor()
  }
  await accessibility(page)
}

async function F211(page){
  await show(page,'journal','sample')
  const edit=button(page,'Redigera anteckning'), cancel=button(page,'Avbryt')
  const field=page.getByRole('textbox',{name:'Anteckning'}), save=button(page,'Spara anteckning')
  const focused=async locator=>{await settle(page);assert(await locator.evaluate(e=>document.activeElement===e),String(locator))}
  for(const escape of [true,false]){
    await edit.press('Enter')
    await field.waitFor()
    await focused(field)
    assert.equal(await field.inputValue(),'Original')
    await field.fill('Överge')
    if(escape) await field.press('Escape')
    else await cancel.press('Enter')
    await edit.waitFor()
    await focused(edit)
  }
  await edit.press('Enter')
  await field.fill('Spara detta')
  for(const fail of [true,false]){
    await page.evaluate(fail=>{window.rejectNote=fail;window.finishNote=null},fail)
    await save.press('Enter')
    await page.waitForFunction(()=>window.finishNote)
    await page.keyboard.press('Enter')
    assert(await cancel.isDisabled() && await save.isDisabled())
    assert.equal(await page.evaluate(()=>calls.filter(([,method])=>method==='PATCH').length),fail?1:2)
    await page.evaluate(()=>window.finishNote())
    if(fail){
      await page.waitForFunction(()=>!document.querySelector('textarea').disabled)
      assert.equal(await field.inputValue(),'Spara detta')
      await focused(field)
    }
  }
  await edit.waitFor()
  await focused(edit)
  await page.getByText('Spara detta',{exact:true}).waitFor()
}

async function F162(page){
  await show(page,'support')
  const trigger=button(page,'Kontakta support'), dialog=page.getByRole('dialog'), field=dialog.getByRole('textbox')
  for(const key of ['Escape','Avbryt']){
    await trigger.click()
    await field.waitFor()
    assert.equal(await field.inputValue(),'')
    assert(await field.evaluate(e=>document.activeElement===e))
    await field.fill('osänt meddelande')
    if(key==='Escape') await page.keyboard.press(key)
    else await button(dialog,key).press('Enter')
    await dialog.waitFor({state:'hidden'})
    await settle(page)
    assert(await trigger.evaluate(e=>document.activeElement===e))
  }
  assert.deepEqual(await page.evaluate(()=>calls),[])
  await trigger.click()
  await field.fill('skickas i testet')
  await button(dialog,'Skicka').click()
  await page.waitForFunction(()=>window.sent)
  await page.keyboard.press('Escape')
  await trigger.click()
  await page.evaluate(()=>window.sent())
  await settle(page)
  assert(await field.isEnabled())
  await field.fill('nytt utkast')
  await page.waitForTimeout(2100)
  assert.equal(await field.inputValue(),'nytt utkast')
}

async function F210(page){
  for(const id of ['A','B']){
    await show(page,'article',id)
    await page.getByRole('heading',{name:'Artikel '+id}).waitFor()
    await button(page,'Avaktivera').press('Enter')
    const dialog=page.getByRole('dialog')
    await dialog.waitFor()
    assert((await dialog.innerText()).includes('N'+id+' · Artikel '+id))
    await button(dialog,'Avbryt').press('Enter')
    await dialog.waitFor({state:'hidden'})
    await settle(page)
    assert(await button(page,'Avaktivera').evaluate(e=>e===document.activeElement),'focus not returned to trigger')
  }
  await show(page,'article','late')
  await page.waitForFunction(()=>window.release)
  await show(page,'article','C')
  await page.getByRole('heading',{name:'Artikel C'}).waitFor()
  await page.evaluate(()=>window.release())
  await settle(page)
  await button(page,'Avaktivera').press('Enter')
  assert((await page.getByRole('dialog').innerText()).includes('NC · Artikel C'))
  assert(await page.evaluate(()=>calls.every(([,method])=>method==='GET')))
}

async function F191(page){
  for(const slug of ['income-statement','balance-sheet','resultatrapport','balansrapport']){
    await show(page,slug)
    const year=page.getByRole('combobox',{name:'Räkenskapsår'})
    await year.click()
    await page.getByRole('option',{name:/2024/}).click()
    await settle(page)
    const buttons=page.locator('button[aria-pressed]')
    assert.equal(await buttons.count(),6)
    for(const preset of await buttons.all()){
      await preset.press('Enter')
      assert.equal(await preset.getAttribute('aria-pressed'),'true')
      assert.equal(await page.locator('button[aria-pressed=true]').count(),1)
    }
    for(const [name,value] of [['Från','2024-02-02'],['Till','2024-02-23']]){
      const date=page.getByLabel(name,{exact:true})
      await date.fill(value)
      assert.equal(await date.inputValue(),value)
      assert((await date.ariaSnapshot()).includes(name))
    }
    const end=page.getByLabel('Till',{exact:true})
    await end.fill('2024-01-15')
    const alert=page.getByText('Från-datum får inte ligga efter till-datum.')
    await alert.waitFor()
    for(const input of await page.locator('input[type=date]').all()){
      assert.equal(await input.getAttribute('aria-invalid'),'true')
      assert.equal(await input.getAttribute('aria-describedby'),await alert.getAttribute('id'))
    }
    await end.fill('2024-02-23')
    assert.equal(await alert.count(),0)
    await page.waitForFunction(slug=>calls.some(([url])=>url.includes('/'+slug+'?')&&url.includes('from_date=2024-02-02')&&url.includes('to_date=2024-02-23')),slug)
  }
}

async function LedgerDate(page){
  for(const [slug,action] of [['kundreskontra','Fakturor för Provbolag 2024'],['supplier-ledger','Visa verifikat']]){
    await page.evaluate(()=>{window.broken=true;window.ledger=true;localStorage.clear();window.releaseLedger=null;window.calls=[]})
    await show(page,slug)
    await page.waitForFunction(()=>window.releaseLedger)
    await page.getByRole('combobox',{name:'Räkenskapsår'}).click()
    await page.getByRole('option',{name:/2024-06-30/}).click()
    await button(page,action).waitFor()
    await page.evaluate(()=>window.releaseLedger())
    await settle(page)
    assert.equal(await page.getByText('Provbolag 2025').count(),0)
    await button(page,action).press('Enter')
    await page.locator('a[href="/bookkeeping/voucher"]').waitFor()
    const detail=await page.evaluate(()=>calls.find(([url])=>url.includes('/invoices?'))?.[0])
    assert.match(detail,/as_of_date=2024-06-30/)
    const href=await page.getByRole('link',{name:'Provexport'}).getAttribute('href')
    assert.match(href,/period_id=2024&as_of_date=2024-06-30/)
  }
}

async function F216year(page){
  await page.evaluate(()=>window.broken=true)
  await show(page,'vat-declaration')
  const select=name=>page.getByRole('combobox',{name,exact:true})
  await select('Periodicitet').selectOption('yearly')
  await select('Räkenskapsår').click()
  await page.getByRole('option',{name:/2024-06-30/}).click()
  await settle(page)
  await button(page,'Hämta').click()
  for(const name of ['Momspliktig försäljning','Varuförsäljning till annat EU-land','Varuförsäljning utanför EU','Övrig försäljning av tjänster utomlands','Beskattningsunderlag vid import','Utgående moms 6% import','Utgående moms 25% (omvänd)']){
    await page.getByText(name,{exact:false}).first().waitFor()
  }
  assert.match(await page.getByRole('row').filter({hasText:'Summa utgående'}).innerText(),/88,00/)
  await button(page,'Validera').click()
  await button(page,'Spara utkast').click()
  await button(page,'Lås och signera').click()
  await page.getByText('Kontrollera aktuellt utkast').waitFor()
  assert.equal(await page.getByText(/lås ändå/).count(),0)
  await page.evaluate(()=>window.eu=true)
  await button(page,'Hämta').click()
  await page.getByText(/Konto 3107/).waitFor()
  for(const action of ['Validera','Spara utkast','Lås och signera']){
    assert(await button(page,action).isDisabled())
  }
  const {calls,payloads}=await page.evaluate(()=>({calls,payloads}))
  const body={periodType:'yearly',year:2024,period:1,fiscalPeriodId:'2024'}
  assert.deepEqual(payloads,[body,body])
  for(const path of ['/reports/vat-declaration?','/declaration/lock?']){
    const query=new URL(calls.find(([url])=>url.includes(path))[0],'http://localhost/').searchParams
    assert.equal(query.get('fiscal_period_id'),'2024')
    assert.equal(query.get('year'),'2024')
    if(path.includes('lock'))assert.equal(query.get('redovisningsperiod'),'202406')
  }
}

async function F216(page){
  for(const slug of ['vat-declaration','periodisk-sammanstallning']){
    await show(page,slug)
    const select=name=>page.getByRole('combobox',{name,exact:true})
    for(const type of ['monthly','quarterly','monthly']){
      await select('Periodicitet').press('Home')
      if(type==='quarterly') await select('Periodicitet').press('ArrowDown')
      await settle(page)
      await select('År').press('Home')
      await select('År').press('ArrowDown')
      await select('Period').press('Home')
      await select('Period').press('ArrowDown')
      assert.equal(await select('Period').inputValue(),'2')
      assert.equal(await select('Periodicitet').inputValue(),type)
    }
    if(slug==='vat-declaration'){
      await select('Periodicitet').press('End')
      assert.equal(await select('Periodicitet').inputValue(),'yearly')
      assert.equal(await select('Period').count(),0)
      assert.equal(await select('Räkenskapsår').count(),1)
    }
  }
  const csv=page.getByRole('button',{name:/Ladda ner CSV/}), fetch=button(page,'Hämta')
  await fetch.click()
  await csv.click()
  assert.match(await page.evaluate(()=>window.csv),/period=2$/)
  const period=page.getByRole('combobox',{name:'Period',exact:true})
  await period.selectOption('3')
  assert.equal(await csv.count(),0,'previous CSV action still visible')
  await page.evaluate(()=>window.slow=true)
  await fetch.click()
  await page.waitForFunction(()=>window.releasePS)
  await period.selectOption('4')
  await page.evaluate(()=>window.releasePS())
  await settle(page)
  assert.equal(await csv.count(),0)
  await page.evaluate(()=>{window.slow=false;window.fail=true})
  await fetch.click()
  await page.getByText('Läsfel',{exact:true}).waitFor()
  assert.equal(await csv.count(),0)
}

async function F219(page){
  await show(page,'invoices')
  const tabs=page.getByRole('tab'), rows=page.locator('tbody tr')
  await rows.first().waitFor()
  const check=async i=>{
    const tab=tabs.nth(i)
    await page.waitForFunction(i=>document.querySelectorAll('[role=tab]')[i].ariaSelected==='true',i)
    await settle(page)
    assert.equal(await rows.count(),[4,1,1,2,1][i])
    const geometry=await tab.evaluate(e=>{
      const r=e.getBoundingClientRect(), l=e.parentElement.getBoundingClientRect()
      return {x:r.left,y:r.right,a:l.left,b:l.right,width:innerWidth,scroll:e.parentElement.scrollLeft}
    })
    const {x,y,a,b,width}=geometry
    assert(x>=a-1 && y<=b+1 && x>=0 && y<=width,'clipped tab '+i+' '+JSON.stringify(geometry))
  }
  if(page.viewportSize().width===390){
    const cdp=await page.context().newCDPSession(page)
    const list=page.getByRole('tablist')
    await list.scrollIntoViewIfNeeded()
    const {x,y,width,height}=await list.boundingBox()
    assert.equal(width,358)
    const swipe=(type,fraction)=>cdp.send('Input.dispatchTouchEvent',{
      type,touchPoints:type==='touchEnd'?[]:[{x:x+width*fraction,y:y+height/2}],
    })
    await swipe('touchStart',0.9)
    for(const fraction of [0.75,0.6,0.45,0.3,0.15]) await swipe('touchMove',fraction)
    await swipe('touchEnd',0)
    await page.waitForFunction(()=>document.querySelector('[role=tablist]').scrollLeft>0)
    await tabs.last().tap()
    await check(4)
    await tabs.first().tap()
    await check(0)
    await cdp.detach()
  }
  for(const size of [16,24]){
    await page.evaluate(size=>document.documentElement.style.fontSize=size+'px',size)
    await tabs.first().focus()
    await check(0)
    for(let i=1;i<5;i++){await page.keyboard.press('ArrowRight');await check(i)}
    await page.keyboard.press('Home');await check(0)
    for(let i=0;i<5;i++){await tabs.nth(i).tap();await check(i)}
    await tabs.first().tap();await check(0)
  }
}

if(process.argv.includes('--orca-tax')){
  const {runOrca}=await import('./orca.mjs')
  await runOrca({bundle,css,show,scenario:async({page,hear,key,focus})=>{
    await page.evaluate(()=>window.offline=true)
    await show(page,'newEmployee')
    await focus('button','Försök igen')
    await page.evaluate(()=>window.offline=false)
    await key('Enter','Folkbokföringskommun')
    await page.getByText('Tabell 33').waitFor()
    await key('ArrowDown','Alingsås')
    await key('ArrowDown','Boden')
    await page.keyboard.press('Escape')
    await page.evaluate(()=>{window.broken=true;window.offline=true})
    await show(page,'vat-declaration')
    await page.getByRole('combobox',{name:'Periodicitet'}).selectOption('yearly')
    await page.getByRole('combobox',{name:'Räkenskapsår'}).click()
    await page.getByRole('option',{name:/2024-06-30/}).click()
    await button(page,'Hämta').press('Enter')
    await focus('button','Försök igen')
    await page.evaluate(()=>window.offline=false)
    await hear('Skicka till Skatteverket',()=>page.keyboard.press('Enter'))
    await focus('button','Validera')
  }})
  process.exit(0)
}

if(process.argv.includes('--orca')){
  const {runOrca}=await import('./orca.mjs')
  await runOrca({bundle,css,show,agency:false})
  process.exit(0)
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium'})
try{
  for(const width of [390,1280]){
    for(const test of [Kommun,KommunWebb,MomsWebb,F211,F210,F216,F216year,LedgerDate,F219,F162,F191]){
      if(process.argv.length>2 && !process.argv.includes(test.name)) continue
      const page=await browser.newPage({viewport:{width,height:844},hasTouch:true})
      page.setDefaultTimeout(10000)
      page.on('pageerror',err=>{console.error(err.message);process.exitCode=1})
      await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<main style="padding:16px"></main>'}))
      await page.goto('http://localhost/')
      if(process.env.AUDIT_CSS){
        assert(css.length>10000)
        await page.evaluate(()=>window.builtCss=true)
      }
      await page.addStyleTag({content:css})
      await page.addScriptTag({content:bundle.outputFiles[0].text})
      try{await test(page);console.log('PASS',width,test.name)}
      catch(err){console.error('FAIL',width,test.name,err.message,String(err.stack).split('\n').find(l=>l.includes('controls604')));process.exitCode=1}
      await page.close()
    }
  }
}finally{await browser.close()}
