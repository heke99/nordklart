import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
const req = createRequire(process.cwd()+'/package.json')
const {chromium}=req('playwright')
const {build}=req('esbuild')
const fake={
'next/navigation':'export const useRouter=()=>({push:()=>{}})',
'@/components/ui/use-toast':'export const constToast=()=>{}, useToast=()=>({toast:constToast})',
'@/lib/hooks/use-can-write':'export const useCanWrite=()=>({canWrite:true})',
'@/components/reports/ReportLibrary':'export const ReportLibrary=()=>"LibraryOK"',
'@/components/reports/RecentReportsShelf':'export const RecentReportsShelf=()=>null',
'@/components/reports/useRecentReports':'export const useRecentReports=()=>({recents:[]})',
'@/components/ui/page-header':'export const PageHeader=({action})=>action',
'@/components/ui/empty-state':'export const EmptyState=()=>"EMPTY"',

'next/link':'export default "a"',
'next-intl':'export const useTranslations=()=>s=>s',
'@/contexts/CompanyContext':'export const useCompany=()=>({company:{id:"A"}})',
'@/components/agent/AgentSparkleButton':'export default ()=>null',
'@/components/ui/account-number':'export const AccountNumber=({number})=>number',
'@/components/reports/ReportExportMenu':'export const ReportExportMenu=({items})=>items.map(i=>i.href).join(" ")',
'@/components/settings/useSettings':'export const useSettings=()=>({})',
'@/components/reports/ReportRowExpansion':'export const useReportRowExpansion=()=>({})',
}
for(const name of ['TrialBalanceChart','VatCompositionChart','SkatteverketPanel','IncomeExpenseChart'])fake['@/components/reports/'+name]='export const '+name+'=()=>null'
for(const name of ['JournalEntryAttachments','NoDocRequiredToggle','CorrectionEntryDialog','JournalEntryStatusBadge','AttachmentPreviewSheet'])fake['@/components/bookkeeping/'+name]='export default ()=>null'

fake['next/navigation']='export const useRouter=()=>({push:()=>{},back:()=>{}}), useSearchParams=()=>new URLSearchParams(location.search)'
fake['@/components/ui/use-toast']='export const useToast=()=>({toast:msg=>window.toasts.push(msg)})'
fake['@/lib/hooks/use-unsaved-changes']='export const useUnsavedChanges=()=>{}'
fake['@/components/transactions/BankTransactionPicker']='export default ()=>null'
fake['@/components/bookkeeping/AccountCombobox']='import {createElement as h} from "react";export default ({value,onChange})=>h("input",{className:"acct",value,onChange:e=>onChange(e.target.value)})'
fake['@/components/ui/select']='import {createElement as h} from "react";export const Select=({children,value,onValueChange})=>h("select",{value,onChange:e=>onValueChange(e.target.value)},h("option",{value:""}),children),SelectItem="option",SelectContent=({children})=>children, SelectTrigger=()=>null, SelectValue=()=>null'
const bundle=await build({bundle:true,jsx:'automatic',write:false,define:{'process.env.NODE_ENV':'"production"'},
stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`
import {createRoot} from 'react-dom/client'


import Form from './app/(dashboard)/supplier-invoices/new/page'
window.calls=[];window.toasts=[]
window.fetch=async (url,options)=>{
 if(options?.method==='POST'){window.calls.push(JSON.parse(options.body));return Response.json({data:{arrival_number:3,id:'si'},warnings:[{message:'Testvarning'}]})}
 if(url.includes('fiscal-periods')) return Response.json({data:[{id:'p',period_start:'2026-01-01',period_end:'2026-12-31',name:'År 2026',locked_at:null,is_closed:false}]})
 if(url.includes('/settings')) return Response.json({data:{entity_type:'aktiebolag',accounting_method:'accrual'}})
 if(url==='/api/suppliers') return Response.json({data:[{id:'s',name:'Bolag',supplier_type:'swedish_business',default_payment_terms:30}]})
 return Response.json({data:[]})
}
createRoot(document.querySelector('main')).render(<Form/>)
`},plugins:[{name:'mocks',setup(b){b.onResolve({filter:/.*/},({path})=>Object.hasOwn(fake,path)?{path,namespace:'fake'}:undefined);b.onLoad({filter:/.*/,namespace:'fake'},({path})=>({contents:fake[path],resolveDir:process.cwd()}))}}]})
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium'})
try{
const page=await browser.newPage()
page.on('pageerror',err=>console.error(err.message))
await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<main></main>'}))
async function load(){await page.goto('http://127.0.0.1:6777/test?paid_with_private_funds=true');await page.addScriptTag({content:bundle.outputFiles[0].text})}

page.setDefaultTimeout(14000)
for(const width of [390,1440]){
 await page.setViewportSize({width,height:900})
 await load()

 const submit=page.locator('button[type=submit]').last()
 await page.waitForSelector('#paid_with_private_funds')
 assert.equal(await page.locator('#paid_with_private_funds').getAttribute('aria-checked'),'true')
 assert.ok(await page.locator('#reverse_charge').isDisabled())
 await page.click('#paid_with_private_funds')
 await page.click('#reverse_charge')
 assert.ok(await page.locator('#paid_with_private_funds').isDisabled())
 await page.click('#reverse_charge')
 await page.click('#paid_with_private_funds')
 await page.locator('select').first().selectOption('s')
 await page.fill('input[name=supplier_invoice_number]','X')
 await page.fill('input[name=invoice_date]','2026-03-26')
 await page.getByText('add_row',{exact:true}).click()
 for(let n=0;n<2;n++){
  const index=width===390?n+2:n
  await page.locator('.acct').nth(index).fill('6072')
  await page.locator('[placeholder=description_placeholder]').nth(index).fill('Måltid')
  await page.locator('[step="0.01"]').nth(index).fill('500')
  await page.locator('input[aria-label^="col_vat_rate, "]').nth(index).fill('12')
 }
 assert.ok(await submit.isDisabled())
 await page.fill('#representation_persons','2')
 await page.fill('#representation_participants','A och B')
 await page.fill('#representation_date','2026-03-26')
 await page.fill('#representation_context','Affärsmöte')
 assert.ok((await page.innerText('body')).includes('2893'))
 assert.ok((await page.innerText('body')).includes('verksamhet 72'))
 await page.fill('#representation_persons','4')
 assert.ok(!(await page.innerText('body')).includes('verksamhet 72'))
 await page.fill('#representation_persons','2')
 await submit.click()
 const post=await page.evaluate(()=>window.calls.at(-1))
 assert.equal(post.paid_with_private_funds,true)
 assert.equal(post.due_date,'2026-03-26')
 assert.equal(post.representation_persons,2)
 assert.equal(await page.evaluate(()=>window.toasts.some(t=>t.description?.includes('Testvarning'))),true)
 console.log('PASS',width,JSON.stringify(post.items))
}
}finally{await browser.close()}
