// Run from the repository root. Real controls, local React and synthetic HTTP.
// The in-memory bundle exposes private row components only to this fixture.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {compile} from 'tailwindcss'

// --inventory replays the original role, width and control matrix from ui-reglage.tsv.
const inventory=process.argv.includes('--inventory')?await import('./f23-inventory.mjs'):null
const speech=process.argv.includes('--orca')?await import('./f23-orca.mjs'):null
assert.ok(!(inventory&&speech),'Run --inventory and --orca separately')
const mocks={
  'next/navigation':'const router={push:()=>{}}; const params=new URLSearchParams(); export const useRouter=()=>router, useSearchParams=()=>params',
  'next/link':'export default "a"',
  '@/lib/company/actions':'export const createCompanyFromOnboarding=async()=>{}',
  '@/lib/branding/service':'export const getBranding=()=>({appName:"Nordklart"})',
  '@/components/bookkeeping/AttachmentPreviewSheet':'import {createElement} from "react"; export default ({open,entryId})=>open?createElement("p",null,entryId):null',
  '@/components/suppliers/SupplierInvoiceReviewContent':'export const SupplierInvoiceReviewContent=()=>null',
  'next-intl':`import sv from '@/messages/sv.json'
    import {createTranslator} from 'use-intl/core'
    const cache=new Map()
    export const useLocale=()=>'sv'
    export function useTranslations(namespace){
      if(!cache.has(namespace))cache.set(namespace,createTranslator({namespace,locale:'sv',timeZone:'Europe/Stockholm',messages:sv}))
      return cache.get(namespace)
    }`,
  '@/lib/supabase/client':`const db={from:()=>db,select:()=>db,eq:()=>db,limit:()=>db,
    channel:()=>db,on:()=>db,subscribe:()=>db,removeChannel:()=>{},
    order:()=>db,range:()=>db,abortSignal:async()=>({data:[{id:'sample',invoice_number:'1',customer:window.customer,
      invoice_date:'2026-03-15',currency:'SEK',total:100,status:'draft'}]}),
    auth:{getUser:async()=>({data:{user:{id:"synthetic"}}})},maybeSingle:async()=>({data:{team_id:"team"}}),
    single:async()=>({data:{bankgiro:'123',ore_rounding:false,vat_registered:true}})}
    export const createClient=()=>db`,
  '@/lib/api/load-register':"export const loadRegister=async what=>what==='customers'?[window.customer]:what==='articles'?[{id:'a',article_number:'A1',name:'Papper',price_excl_vat:100,vat_rate:25}]:[]",
  '@/lib/hooks/use-can-write':'export const useCanWrite=()=>({canWrite:true})',
  '@/components/agent/AgentSheetProvider':'export const useAgentSheet=()=>({})',
  '@/contexts/CompanyContext':'export const useCompany=()=>({company:{id:"synthetic"}}),useCompanyOptional=useCompany',
  '@/components/settings/useSettings':'export const useSettings=()=>({settings:null})',
}
for(const name of ['agent/AgentSparkleButton','customers/CustomerForm','bookkeeping/JournalEntryAttachments','bookkeeping/NoDocRequiredToggle','bookkeeping/CorrectionEntryDialog',
  'extensions/general/BookDirectlyDialog','extensions/general/BookingProposalCard','inbox/TransactionMatchPicker',
  'transactions/BankTransactionPicker','bookkeeping/AccrualPeriodControl',
  'onboarding/Step1EntityType','onboarding/Step2CompanyDetails','onboarding/Step3TaxRegistration','onboarding/Step4VatAccounting']){
  mocks['@/components/'+name]='export default ()=>null'
}
for(const [folder,names] of Object.entries({
  invoices:['BankDetailsSetupDialog','FirstInvoiceLogoPrompt','InvoiceReviewContent'],
  reports:['ReportExportMenu','TrialBalanceChart','VatCompositionChart','SkatteverketPanel','IncomeExpenseChart'],
})){
  for(const name of names)mocks['@/components/'+folder+'/'+name]='export const '+name+'=()=>null'
}
if(inventory)inventory.configure(mocks)
if(speech)speech.configure(mocks)
const contents=`
import {createRoot} from 'react-dom/client'
import {useState} from 'react'
import {TagInput} from '@/components/ui/tag-input'
import Pending from '@/app/(dashboard)/pending/page'
import {InboxRow} from '@/components/extensions/general/InvoiceInboxWorkspace'
import {OptionRow} from '@/components/extensions/general/NordklartMigrationWorkspace'
import Journal from '@/components/bookkeeping/JournalEntryList'
import Invoices from '@/app/(dashboard)/invoices/page'
import BankUpload from '@/components/import/BankFileUploadStep'
import DocumentUpload from '@/components/bookkeeping/DocumentUploadZone'
import {FiscalYearSelector} from '@/components/common/FiscalYearSelector'
import CommandPalette from '@/components/common/CommandPalette'
import {CompanyMembersSection} from '@/components/settings/CompanyMembersSection'
import {PeriodLockingSettings} from '@/components/settings/PeriodLockingSettings'
import NewRecurring from '@/app/(dashboard)/invoices/recurring/new/page'
import Company from '@/app/companies/new/page'
import Supplier from '@/app/(dashboard)/supplier-invoices/new/page'
import Recurring from '@/app/(dashboard)/invoices/recurring/page'
import SIEUploadStep from '@/components/import/SIEUploadStep'
import {DataListRow} from '@/components/ui/data-list'
import {PdfPrintSettings} from '@/components/settings/PdfPrintSettings'
import {TaxSettingsForm} from '@/components/settings/TaxSettingsForm'
import {AutomationSettingsContent} from '@/components/settings/sections/AutomationSettingsContent'
import {WebhooksSettingsContent} from '@/components/settings/sections/WebhooksSettingsContent'
import New from '@/app/(dashboard)/invoices/new/page'
import Editor from '@/components/invoices/InvoiceEditor'
import Accounts from '@/components/bookkeeping/ChartOfAccountsManager'
import {ReportLibrary} from '@/components/reports/ReportLibrary'
import {DeadlineCard} from '@/components/deadlines/DeadlineCard'
import {DeadlineFilters} from '@/components/deadlines/DeadlineFilters'
import {INK2DeclarationRow} from '@/components/reports/INK2DeclarationView'
import {NEDeclarationRow} from '@/components/reports/NEDeclarationView'
import {ReportSectionTable,TrialBalanceView,ResultatrapportView,BalansrapportView,JournalRegisterView,ARLedgerView} from '@/components/reports/views'

const root=createRoot(document.querySelector('main'))
window.customer={id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',customer_type:'swedish_business',name:'Prov AB'}
const draft={
  id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',customer_id:customer.id,invoice_date:'2026-03-15',due_date:'2026-04-14',
  status:'draft',currency:'SEK',sale_type:'goods',ore_rounding:false,document_type:'invoice',
  items:['Pennor','Papper'].map((description,i)=>({description,quantity:i+1,unit:'st',unit_price:100,vat_rate:25})),
}
const row={account_number:'1930',account_name:'Kassa',account_class:1,opening_debit:0,opening_credit:0,
  period_debit:100,period_credit:0,closing_debit:100,closing_credit:0,current_period:100,ib:0,period_change:100,ub:100,amount:100}
const group={class:1,class_label:'Tillgångar',rows:[row],subtotal_current:100,subtotal_ib:0,subtotal_ub:100}
const entry={voucher_number:1,voucher_series:'A',date:'2026-01-01',description:'Verifikat',total_debit:100,total_credit:100,
   lines:[{...row,debit:100,credit:0}]}
const ar={customer_name:'Prov AB',customer_id:'c',current:100,total_outstanding:100,days_1_30:0,days_31_60:0,days_61_90:0,days_90_plus:0,invoices:[]}
const ledger={total_current:100,total_outstanding:100,total_overdue:0,entries:[ar]}
window.fetch=async url=>{
  const ok=data=>Response.json({data})
  if(url.startsWith('/api/pending-operations?'))return ok([{id:'proposal',operation_type:'create_customer',
    status:'pending',title:'Kundförslag',risk_level:'low',preview_data:{name:'Testkund'},created_at:'2026-03-01'}])
  if(url.includes('/journal-entries?'))return Response.json({data:[{...entry,id:'journal-example',
    status:'draft',attachment_count:1,exempt:false,entry_date:entry.date,lines:[]}],count:1})
  if(url==='/api/company/members')return ok({canInvite:true,invitations:[],members:[
    {id:'1',user_id:'1',email:'exempel@example.invalid',role:'member',source:'direct',joined_at:'2025-01-01',is_current_user:false}
  ]})
  if(url.startsWith('/api/bookkeeping/fiscal-periods'))return ok([{id:'p',name:'2026',period_start:'2026-01-01',period_end:'2026-12-31'}])
  if(url==='/api/invoices/recurring')return ok([{id:'monthly',name:'Månadshyra',next_run_date:'2026-03-01',status:'active'}])
  if(url==='/api/automation/settings')return ok({min_auto_confidence:.95,min_suggestion_confidence:.7,
    bank_transaction_mode:'suggest',invoice_payment_matching_mode:'auto_safe',
    supplier_invoice_matching_mode:'suggest',bank_import_after_sync_mode:'process_pending'})
  if(url.includes('accounts?active'))return ok([{...row,account_type:'asset',is_system_account:false,is_active:true}])
  if(url.includes('/trial-balance?'))return ok({rows:[row],totalDebit:100,totalCredit:0,isBalanced:false})
  if(url.includes('/journal-register?'))return ok({period:{},entries:[entry],total_debit:100,total_credit:100})
  if(url.includes('/ar-ledger?'))return ok({ledger,reconciliation:null})
  if(url.includes('rapport?'))return ok({prior_period:null,groups:[group],net_result_current:100,beraknat_resultat:100,total_assets_ub:100,total_equity_liabilities_ub:100})
  return ok([])
}
const common={periodId:'p',dateRange:{},onNavigateToAccount:id=>window.opened.push(id)}
const annual={label:'Intäkter',amount:100,accounts:[{accountNumber:'3001',accountName:'Försäljning',amount:100}]}
const deadline={deadline_type:'other',title:'Betala',due_date:'2026-01-01'}
function Extensions(){
  const [checked,check]=useState(false)
  const [enabled,toggle]=useState(false)
  const [tags,setTags]=useState('Prov')
  return <>
    <ul><InboxRow item={{email_subject:'Kontorshyra',created_at:'2026-01-01',source:'email'}}
      isChecked={checked} anyChecked={checked} onToggleChecked={()=>check(v=>!v)} onClick={()=>window.opened.push('opened')}/></ul>
    <OptionRow checked={enabled} onChange={()=>toggle(v=>!v)} label="Flytta kunder"/>
    <OptionRow checked={false} onChange={()=>window.opened.push('disabled')} label="Flytta fakturor" disabled/>
    <label htmlFor="tags">Etiketter</label><TagInput id="tags" value={tags} onChange={setTags}/>
  </>
}
function Panel(){
  const [expanded,setExpanded]=useState(false)
  return <DataListRow expanded={expanded} expandedContent={<button id="hidden">Detalj</button>}
    onClick={()=>setExpanded(!expanded)}><button id="disclosure" aria-expanded={expanded}>Visa</button></DataListRow>
}
window.show=view=>{
  window.opened=[]
  root.render(<div key={view}><button id="start">Start</button>{({
    pending:<Pending/>, extensions:<Extensions/>, journal:<Journal/>, invoices:<Invoices/>,
    document:<DocumentUpload files={[]} onFilesChange={()=>{}}/>,
    bank:<BankUpload isLoading={false} onFileSelect={(file,format)=>window.opened.push([file.name,format??"auto"])}/>,
    busy:<BankUpload isLoading={true} onFileSelect={()=>window.opened.push('busy')}/>,
    commands:<CommandPalette/>, years:<><FiscalYearSelector value={null} onChange={()=>{}}/>
      <FiscalYearSelector value="p" includeAllOption={false} label={null} onChange={()=>{}}/></>,
    schedule:<NewRecurring/>, members:<><CompanyMembersSection/><form><PeriodLockingSettings settings={{}}/></form></>,
    company:<Company/>, supplier:<Supplier/>, recurring:<Recurring/>,
    panel:<Panel/>, sie:<SIEUploadStep isLoading={false} onFileSelect={file=>window.opened.push(file.name)}/>,
    settings:<><PdfPrintSettings settings={{}} onUpdate={()=>{}}/><form><TaxSettingsForm settings={{entity_type:'aktiebolag',vat_registered:true}}/></form>
      <AutomationSettingsContent/><WebhooksSettingsContent/></>,
    library:<ReportLibrary entityType="aktiebolag" hasEmployees onOpen={id=>window.opened.push(id)}/>,
    reports:<><TrialBalanceView {...common}/><ResultatrapportView {...common}/><BalansrapportView {...common}/>
      <ReportSectionTable sections={[{title:'Tillgångar',rows:[row],subtotal:100}]} {...common}/>
      <table><tbody><INK2DeclarationRow {...annual} code="7410"/><NEDeclarationRow {...annual} ruta="R1"/>
        <NEDeclarationRow {...annual} ruta="R2" accounts={[]}/></tbody></table>
      <JournalRegisterView {...common}/><ARLedgerView {...common}/></>,
    accounts:<Accounts/>,
    deadlines:<><DeadlineFilters status="all" type="all"/>{[true,false].map((compact,i)=>
      <DeadlineCard key={i} compact={compact} deadline={deadline} onEdit={()=>window.opened.push(i)}/>)}</>,
    new:<New/>, edit:<Editor mode="edit" initial={draft}/>
  })[view]}<button id="end">Slut</button></div>)
}
${inventory?.extraViews??speech?.extraViews??''}
`
const read=path=>readFileSync(path,'utf8')
const bundle=await build({bundle:true,jsx:'automatic',write:false,metafile:true,
  define:{'process.env.NODE_ENV':'"production"'},
  stdin:{loader:'tsx',resolveDir:process.cwd(),contents},
  plugins:[{name:'fixture',setup(b){
    if(inventory)inventory.resolve(b)
    b.onResolve({filter:/^(@\/|next)/},({path})=>Object.hasOwn(mocks,path)?{path,namespace:'mock'}:undefined)
    b.onLoad({filter:/.*/,namespace:'mock'},({path})=>({contents:mocks[path],resolveDir:process.cwd()}))
    b.onLoad({filter:/(?:reports\/(?:INK2DeclarationView|NEDeclarationView|views\/index)|general\/(?:InvoiceInboxWorkspace|NordklartMigrationWorkspace))\.tsx$/},({path})=>({
      contents:read(path).replace(/\nfunction ((?:INK2DeclarationRow|NEDeclarationRow|ReportSectionTable|InboxRow|OptionRow)\()/g,'\nexport function $1'),loader:'tsx',
    }))
  }}],
})
const tw=await compile(read('node_modules/tailwindcss/index.css'))
const css=tw.build(Object.keys(bundle.metafile.inputs).filter(k=>k.startsWith('components/')||k.startsWith('app/')).map(read).join(' ').split(/[\s'"`]+/))
if(speech)await speech.run(bundle,css)
else await keyboard()

async function keyboard(){
const browser=await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium'})
try{
 for(const width of inventory?[390,1440]:[390,1280]){
  const page=await browser.newPage({viewport:{width,height:900},locale:'sv-SE'})
  page.setDefaultTimeout(60000)
  // Enable Chromium's file chooser interception before the first Enter.
  // Switching interception on and off at keydown can miss native events.
  const choosers=[]
  page.on('filechooser',chooser=>choosers.push(chooser))
  page.on('pageerror',err=>{console.error(err.stack);process.exitCode=1})
  await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<html lang="sv"><body><main></main></body></html>'}))
  await page.goto('http://localhost/')
  await page.addStyleTag({content:css})
  await page.addScriptTag({content:bundle.outputFiles[0].text})
  if(inventory){
    await inventory.measure(page,width)
    await page.close()
    continue
  }
  const press=key=>page.keyboard.press(key)
  const show=async view=>{
    await page.evaluate(view=>window.show(view),view)
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
  }
  const next=async (control,back=false)=>{
    await press(back?'Shift+Tab':'Tab')
    if(!await control.evaluate(e=>document.activeElement===e))assert.fail(await page.evaluate(()=>document.activeElement.outerHTML.slice(0,200)))
  }
  const opened=()=>page.evaluate(()=>window.opened)
  const start=()=>page.locator('#start').focus()
  const hiddenSelects=async view=>{
    const selects=await page.locator('select').evaluateAll(nodes=>nodes.map(el=>({
      hidden:el.getAttribute('aria-hidden'),tab:el.tabIndex,
    })))
    assert.ok(selects.length>0,view)
    for(const entry of selects)assert.deepEqual(entry,{hidden:'true',tab:-1},view)
    console.log(width,view,selects.length,'native selects excluded')
  }
  await show('extensions')
  const tick=page.getByRole('checkbox',{name:'Markera post Kontorshyra'})
  await tick.waitFor()
  await page.mouse.move(width-1,890)
  await start()
  await next(tick)
  await page.waitForFunction(()=>getComputedStyle(document.activeElement.parentElement).opacity==='1')
  await press('Space')
  assert.ok(await tick.isChecked())
  assert.deepEqual(await opened(),[])
  await next(page.getByRole('button',{name:/Kontorshyra/}))
  await press('Enter')
  const move=page.getByRole('switch',{name:'Flytta kunder'})
  await next(move)
  await press('Space')
  assert.equal(await move.getAttribute('aria-checked'),'true')
  assert.ok(await page.getByRole('switch',{name:'Flytta fakturor'}).isDisabled())
  await next(page.getByRole('button',{name:'Ta bort Prov'}))
  await press('Enter')
  await page.waitForFunction(()=>document.activeElement.id==='tags')
  assert.equal(await page.getByRole('button',{name:'Ta bort Prov'}).count(),0)
  await next(page.locator('#end'))
  assert.deepEqual(await opened(),['opened'])
  await show('pending')
  const proposal=page.getByRole('button',{name:'Kundförslag'})
  const select=page.getByRole('checkbox',{name:'Välj operation Kundförslag'})
  await select.waitFor()
  await select.focus()
  await press('Space')
  assert.ok(await select.isChecked())
  assert.equal(await proposal.getAttribute('aria-expanded'),'false')
  await next(proposal)
  await press('Enter')
  assert.equal(await proposal.getAttribute('aria-expanded'),'true')
  await page.getByText('Testkund',{exact:true}).waitFor()
  await next(page.getByRole('button',{name:'Godkänn',exact:true}))
  await next(page.getByRole('button',{name:'Avvisa',exact:true}))
  await press('Shift+Tab')
  await next(proposal,true)
  await press('Space')
  assert.equal(await proposal.getAttribute('aria-expanded'),'false')
  console.log(width,'inbox, migration, tags and pending')
  await show('journal')
  const header=page.locator('[data-journal-header]')
  await header.waitFor()
  assert.equal(await header.locator('button a, button button, button [role=button]').count(),0)
  const trigger=header.locator('button[aria-expanded]')
  const detail=header.locator('a:visible')
  const preview=header.getByRole('button',{name:/Visa bilagor/})
  assert.equal(await detail.getAttribute('href'),'/bookkeeping/journal-example')
  await start()
  await next(page.getByRole('switch'))
  await next(page.getByRole('combobox',{name:'Sortera verifikationer'}))
  await next(page.getByRole('combobox',{name:'Verifikationsserie'}))
  await trigger.focus()
  await press('Enter')
  assert.equal(await trigger.getAttribute('aria-expanded'),'true')
  await press('Space')
  assert.equal(await trigger.getAttribute('aria-expanded'),'false')
  await next(detail)
  await next(preview)
  await press('Enter')
  await page.getByText('journal-example',{exact:true}).waitFor()
  assert.equal(await trigger.getAttribute('aria-expanded'),'false')
  for(const control of [detail,preview])assert.ok(await control.evaluate(el=>{
    const rect=el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2))
  }))
  await header.click()
  assert.equal(await trigger.getAttribute('aria-expanded'),'true')
  console.log(width,'journal')
  await show('invoices')
  await page.locator('a[href="/invoices/sample"]').waitFor()
  assert.equal(await page.locator('a button').count(),0)
  await start()
  for(const path of ['recurring','new'])await next(page.locator('a[href="/invoices/'+path+'"]'))
  await next(page.getByRole('textbox'))
  await next(width<640?page.getByRole('combobox',{name:'Filtrera fakturor'}):page.getByRole('tab',{selected:true}))
  await next(page.locator('a[href="/invoices/sample"]'))
  console.log(width,'invoice list')
  await show('bank')
  await page.locator('#bank-file-input').waitFor()
  await start()
  const bankFormat=page.getByRole('combobox',{name:'Bank/format'})
  await next(bankFormat)
  await next(page.getByLabel('Välj bankfil'))
  const [bankFile]=await Promise.all([page.waitForEvent('filechooser'),press('Enter')])
  await bankFile.setFiles({name:'utdrag.csv',mimeType:'text/csv',buffer:Buffer.from('Datum;Belopp')})
  assert.deepEqual(await opened(),[['utdrag.csv','auto']])
  await next(bankFormat,true)
  await press('Enter')
  await page.getByRole('option',{name:'SEB',exact:true}).waitFor()
  await press('s')
  await press('e')
  await page.waitForFunction(()=>document.activeElement.textContent==='SEB')
  await press('Enter')
  await page.waitForFunction(()=>document.activeElement.id==='bank-file-format')
  assert.deepEqual(await opened(),[['utdrag.csv','auto'],['utdrag.csv','seb']])
  await show('busy')
  await page.locator('#bank-file-input:disabled').waitFor()
  await start()
  await next(page.locator('#end'))
  await show('document')
  const picker=page.getByRole('button',{name:'Välj filer att ladda upp'})
  await picker.waitFor()
  await start()
  await next(picker)
  const [docFile]=await Promise.all([page.waitForEvent('filechooser'),press('Enter')])
  await docFile.setFiles([])
  console.log(width,'bank and document')
  await show('commands')
  await page.waitForFunction(()=>document.querySelector('#start')!==null)
  await start()
  const command=page.getByRole('combobox',{name:'Sök eller skriv vad du vill göra'})
  for(const close of ['Escape','Control+k']){
    await press('Control+k')
    await command.waitFor()
    assert.equal(await command.inputValue(),'')
    await command.fill('rapport')
    const first=await command.getAttribute('aria-activedescendant')
    await press('ArrowDown')
    const active=await command.getAttribute('aria-activedescendant')
    assert.notEqual(active,first)
    assert.equal(await page.locator('[role=option][aria-selected=true]').getAttribute('id'),active)
    await press(close)
    await page.waitForFunction(()=>document.activeElement.id==='start')
  }
  await show('years')
  await page.waitForFunction(()=>document.querySelectorAll('button[role=combobox]:enabled').length===2)
  await start()
  for(let i=0;i<2;i++)await next(page.getByRole('combobox',{name:/Räkenskapsår/}).nth(i))
  await show('members')
  await page.getByRole('button',{name:/exempel@example.invalid/}).waitFor()
  assert.equal(await page.getByRole('combobox',{name:'',exact:true}).count(),0)
  await hiddenSelects('members and locking')
  await show('schedule')
  await page.locator('#interval_months').waitFor()
  assert.equal(await page.getByRole('combobox',{name:'',exact:true}).count(),0)
  await hiddenSelects('recurring')
  await show('sie')
  const file=page.getByLabel('Välj SIE-fil')
  await file.waitFor()
  await start()
  await next(file)
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),press('Enter')])
  assert.deepEqual(choosers,[bankFile,docFile,chooser])
  await chooser.setFiles({name:'bok.se',mimeType:'text/plain',buffer:Buffer.from('#SIETYP 4')})
  assert.deepEqual(await opened(),['bok.se'])
  await show('panel')
  const disclosure=page.locator('#disclosure')
  await disclosure.waitFor()
  await start()
  await next(disclosure)
  await next(page.locator('#end'))
  await next(disclosure,true)
  await press('Space')
  await next(page.locator('#hidden'))
  console.log(width,'SIE and collapsed panel')

  await show('company')
  const back=page.getByRole('link',{name:'Tillbaka'})
  await back.waitFor()
  assert.equal(await back.getAttribute('href'),'/app')
  await start()
  await next(back)
  await show('recurring')
  const recurring=page.getByRole('link',{name:'Månadshyra'})
  await recurring.waitFor()
  assert.equal(await recurring.getAttribute('href'),'/invoices/recurring/monthly')
  await start()
  await next(page.locator('a[href="/invoices/recurring/new"]'))
  await next(recurring)
  for(const name of ['Pausa Månadshyra','Ta bort Månadshyra'])await next(page.getByRole('button',{name}))
  console.log(width,'company and recurring')

  await show('settings')
  await page.locator('#webhook-event').waitFor()
  await page.getByRole('combobox',{name:'Kundfakturamatchning'}).waitFor()
  const switches=page.locator('button[id^="pdf-"]')
  assert.equal(await switches.count(),7)
  const settings=page.getByRole('combobox')
  assert.equal(await settings.count(),8)
  for(const role of ['switch','combobox'])assert.equal(await page.getByRole(role,{name:'',exact:true}).count(),0)
  await start()
  for(let i=0;i<7;i++)await next(switches.nth(i))
  for(let i=0;i<8;i++){
    const control=settings.nth(i)
    for(let n=0;n<40;n++){
      await press('Tab')
      if(await control.evaluate(e=>document.activeElement===e))break
      assert.ok(n<39,'missing setting '+i)
    }
  }
  await hiddenSelects('settings')
  console.log(width,'settings')

  await show('supplier')
  const supplier=page.locator('#bill-supplier')
  await supplier.waitFor()
  await page.getByRole('button',{name:'Lägg till rad',exact:true}).click()
  for(const role of ['combobox','button','textbox','spinbutton']){
    const empty=page.getByRole(role,{name:'',exact:true})
    assert.deepEqual(await empty.evaluateAll(a=>a.map(e=>e.outerHTML.slice(0,170))),[],'supplier '+role)
  }
  for(const [role,name] of [['combobox','Konto'],['textbox','Beskrivning'],['spinbutton','Belopp (exkl.)'],['textbox','Momssats']]){
    for(const n of [1,2])assert.equal(await page.getByRole(role,{name:name+', Rad '+n,exact:true}).count(),1,name)
  }
  await hiddenSelects('supplier')
  await supplier.focus()
  await press('Enter')
  await page.getByRole('option',{name:/Lägg till ny leverantör/}).waitFor()
  await press('Enter')
  const dialog=page.getByRole('dialog')
  await dialog.waitFor()
  for(const role of ['combobox','textbox'])assert.equal(await dialog.getByRole(role,{name:'',exact:true}).count(),0)
  await press('Escape')
  await dialog.waitFor({state:'detached'})
  await page.waitForFunction(()=>document.activeElement.id==='bill-supplier')
  console.log(width,'supplier')

  await show('library')
  const rows=page.locator('[id^=library-]')
  await rows.first().waitFor()
  assert.equal(await rows.count(),17)
  await start()
  for(let i=0;i<17;i++){await next(rows.nth(i));await press('Enter')}
  assert.deepEqual(await opened(),await rows.evaluateAll(items=>items.map(e=>e.id.slice(8))))
  for(let i=15;i>=0;i--)await next(rows.nth(i),true)
  console.log(width,'library')
  await show('reports')
  const actions=page.getByRole('button',{name:'Öppna huvudbok för konto 1930 Kassa'})
  const disclosures=page.locator('tbody button[aria-expanded]')
  await page.getByRole('button',{name:'Fakturor för Prov AB'}).waitFor()
  assert.equal(await actions.count(),4)
  assert.equal(await disclosures.count(),5)
  const expand=async control=>{
    await next(control)
    for(const [key,state] of [['Enter','true'],['Space','false']]){
      await press(key)
      await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))))
      assert.equal(await control.getAttribute('aria-expanded'),state)
      assert.ok(await control.evaluate(e=>e===document.activeElement))
    }
  }
  const detailed=page.getByRole('button',{name:'Detaljerad'})
  for(let i=0;i<2;i++){
    await detailed.focus()
    if(i)await press('Enter')
    await expand(disclosures.first())
    await next(actions.first())
    await press('Enter')
  }
  for(let i=1;i<4;i++){await next(actions.nth(i));await press('Enter')}
  assert.deepEqual(await opened(),Array(5).fill('1930'))
  for(let i=1;i<5;i++)await expand(disclosures.nth(i))
  console.log(width,'reports')
  await show('accounts')
  const search=page.getByRole('textbox').first()
  await search.fill('1930')
  await page.getByRole('switch',{name:'Aktivera konto 1930'}).waitFor()
  await next(page.locator('button[aria-expanded=true]').first())
  for(const label of ['Aktivera','Redigera','Ta bort']){
    await next(page.getByRole(label==='Aktivera'?'switch':'button',{name:label+' konto 1930'}))
  }
  console.log(width,'EKK-03')
  await show('deadlines')
  const edit=page.getByRole('button',{name:'Redigera Betala'})
  await edit.last().waitFor()
  await start()
  for(const name of ['Status','Typ'])await next(page.getByRole('combobox',{name}))
  for(let i=0;i<2;i++){await next(edit.nth(i));await press('Enter')}
  assert.deepEqual(await opened(),[0,1])
  for(const view of ['new','edit']){
    await show(view)
    await page.locator('#invoice-0-description').waitFor()
    if(view==='new'){
      await page.getByRole('combobox',{name:'Kund',exact:true}).click()
      await page.getByRole('option',{name:'Prov AB'}).click()
      await page.getByRole('button',{name:'Lägg till rad',exact:true}).click()
    }
    await page.locator('#invoice-1-description').waitFor()
    for(const role of ['button','textbox','combobox','spinbutton','checkbox']){
      const unnamed=page.getByRole(role,{name:'',exact:true})
      assert.deepEqual(await unnamed.evaluateAll(a=>a.map(e=>e.outerHTML.slice(0,170))),[],view+' '+role)
    }
    await hiddenSelects(view)
    await start()
    const seen=[]
    for(let i=0;i<100;i++){
      await press('Tab')
      const id=await page.evaluate(()=>document.activeElement.id||document.activeElement.ariaLabel||document.activeElement.tagName)
      if(id==='end')break
      if(id!==seen.at(-1))seen.push(id)
      assert.ok(i<99,'Tab did not exit '+view)
    }
    for(const suffix of ['description','quantity','unit','unit_price','vat']){
      assert.ok(seen.includes('invoice-0-'+suffix)&&seen.includes('invoice-1-'+suffix),JSON.stringify(seen))
    }
    for(const name of ['invoice-date','due-date','delivery-date','currency','document-type','your-reference','our-reference']){
      assert.ok(seen.includes('invoice-'+name),JSON.stringify(seen))
    }
    if(view==='new'){
      for(const i of [1,2])assert.ok(seen.includes('Ta bort fakturarad '+i))
      await page.getByRole('button',{name:'Ta bort fakturarad 2'}).press('Enter')
      await page.waitForFunction(()=>document.activeElement.id==='invoice-0-description')
      assert.equal(await page.getByRole('button',{name:'Ta bort fakturarad 2'}).count(),0)
    }
    console.log(width,view,'tab order OK')
  }
  await page.close()
 }
}finally{await browser.close()}
if(inventory)inventory.check()
}
