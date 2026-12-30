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
 if(url==='/api/suppliers') return Response.json({data:[{id:'other',company_id:'A',name:'Bolag',supplier_type:'swedish_business',default_payment_terms:10},{id:'s',company_id:'A',name:'Bolag',supplier_type:'swedish_business',default_payment_terms:30}]})
 return Response.json({data:[]})
}
createRoot(document.querySelector('main')).render(<Form/>)
`},plugins:[{name:'mocks',setup(b){b.onResolve({filter:/.*/},({path})=>Object.hasOwn(fake,path)?{path,namespace:'fake'}:undefined);b.onLoad({filter:/.*/,namespace:'fake'},({path})=>({contents:fake[path],resolveDir:process.cwd()}))}}]})
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium'})
try{
const page=await browser.newPage()
page.on('pageerror',err=>console.error(err.message))
await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<main></main>'}))

page.setDefaultTimeout(14000)

for (const width of [390,1440]){
 await page.setViewportSize({width,height:900})
 for (const id of ['s','missing']) {
  await page.goto('http://127.0.0.1:6777/test?supplier_id='+id)
  await page.addScriptTag({content:bundle.outputFiles[0].text})
  if(id==='missing') await page.getByText('requested_supplier_missing').waitFor()
  else await page.waitForFunction(()=>document.querySelector('select')?.value==='s')
  assert.equal(await page.locator('select').first().inputValue(),id==='s'?'s':'')
  console.log('PASS F204',width,id)
 }
}
}finally{await browser.close()}
