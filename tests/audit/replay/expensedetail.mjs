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

fake['next/navigation']='export const useRouter=()=>({push:url=>window.history.pushState(null,"",url),back:()=>{}}), useSearchParams=()=>new URLSearchParams(location.search),useParams=()=>({id:"si"})'
fake['@/components/invoices/LinkVoucherPicker']='export default ()=>null'
delete fake['@/components/bookkeeping/AccountCombobox']
const bundle=await build({bundle:true,jsx:'automatic',write:false,define:{'process.env.NODE_ENV':'"production"'},
stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`
import {createRoot} from 'react-dom/client'



import List from './app/(dashboard)/supplier-invoices/page'
import Detail from './app/(dashboard)/supplier-invoices/[id]/page'
import Combo from './components/bookkeeping/AccountCombobox'
const paid={id:'si',supplier_invoice_number:'TestPaid',status:'paid',invoice_date:'2026-03-26',due_date:'2026-03-26',total:1120,subtotal:1048,vat_amount:72,paid_amount:1120,remaining_amount:0,supplier:{name:'Test'},currency:'SEK',paid_with_private_funds:true,payment_journal_entry_id:'original'}
const journal=(id,n,extra)=>({id,voucher_number:n,voucher_series:'A',entry_date:'2026-03-26',created_at:'2026-03-26',description:id,status:'posted',...extra})
window.fetch=async (url,options)=>{
 if(url.includes('/chain'))return Response.json({data:{entry:journal('original',1,{status:'reversed',reversed_by_id:'storno1'}),chain:[journal('storno1',2,{source_type:'storno',reverses_id:'original'}),journal('correction1',3,{source_type:'correction',reversed_by_id:'storno2',status:'reversed'}),journal('storno2',4,{source_type:'storno',reverses_id:'correction1'}),journal('correction2',5,{source_type:'correction'})]}})
 if(url.includes('/supplier-invoices/si'))return Response.json({data:paid})
 if(url.includes('/supplier-invoices?'))return Response.json({data:[paid,{...paid,id:'si2',supplier_invoice_number:'TestUnpaid',status:'registered'}]})
 return Response.json({data:[]})
}
const root=createRoot(document.querySelector('main'))
window.show=(view)=>root.render(view===1?<List/>:view===2?<Detail/>:<div style={{width:310,marginLeft:25}}><Combo value="" accounts={[{account_number:"6072",account_class:6,account_name:"Representation med ett långt kontonamn för att prova mobilvisning med radbrytning"}]} onChange={v=>window.picked=v}/></div>)
window.show(1)
`},plugins:[{name:'mocks',setup(b){b.onResolve({filter:/.*/},({path})=>Object.hasOwn(fake,path)?{path,namespace:'fake'}:undefined);b.onLoad({filter:/.*/,namespace:'fake'},({path})=>({contents:fake[path],resolveDir:process.cwd()}))}}]})
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium'})
try{
const page=await browser.newPage({viewport:{width:390,height:900},hasTouch:true})
page.on('pageerror',err=>console.error(err.message))
await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<main></main>'}))
async function load(){await page.goto('http://127.0.0.1:6777/test?status=paid');await page.addScriptTag({content:bundle.outputFiles[0].text})}

page.setDefaultTimeout(15000)

await load()
await page.getByText('TestPaid').waitFor()
assert.equal(await page.getByText('TestUnpaid').count(),0)
await page.getByText('tab_all').click()
assert.ok(!page.url().includes('paid'))
console.log('PASS paid filter and manual navigation')
await page.evaluate(()=>window.show(2))
await page.getByText('correction2',{exact:true}).waitFor()
assert.equal(await page.locator('a[href="/bookkeeping/correction2"]').getByText('current').count(),1)
assert.ok((await page.innerText('body')).includes('Privat betalt'))
console.log('PASS 2 corrections and private detail')
await page.evaluate(()=>window.show(3))
const css=(await req('postcss')([req('@tailwindcss/postcss')()]).process('@import "tailwindcss" source(none);@source "./components/bookkeeping/AccountCombobox.tsx";',{from:process.cwd()+'/a.css'})).css
await page.addStyleTag({content:css})
await page.fill('input','607')
const account=page.locator('button[data-highlighted]').first()
const box=await account.boundingBox()
assert.ok(box.x+box.width<=390)
await account.tap()
assert.equal(await page.evaluate(()=>window.picked),'6072')
await page.fill('input','607')
await page.press('input','Enter')
assert.equal(await page.inputValue('input'),'6072')
console.log('PASS account dropdown touch+keyboard',box)
}finally{await browser.close()}
