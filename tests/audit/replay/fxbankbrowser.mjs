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
'@/contexts/CompanyContext':'export const useCompany=()=>({company:{id:window.companyId}})',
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
fake['@/components/ui/destructive-confirm-dialog']='export const DestructiveConfirmDialog=()=>null,useDestructiveConfirm=()=>({dialogProps:{},confirm:()=>true})'
const bundle=await build({bundle:true,jsx:'automatic',write:false,define:{'process.env.NODE_ENV':'"production"'},
stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`
import {createRoot} from 'react-dom/client'


import { BankReconciliationView as Form } from './components/reports/BankReconciliationView'
window.calls=[];window.toasts=[];window.state='empty';window.companyId='A'
window.fetch=async (url,options)=>{
 window.calls.push(url)
 if(url==='/api/cash-accounts') {
  if(window.state==='multi') return Response.json({data:[
    {ledger_account:'1930',currency:'SEK',is_primary:true,id:'sek'},
    {ledger_account:'1932',currency:'EUR',is_primary:false,id:'eur'},
  ]})
  if(window.state==='fail') return Response.json({error:'lookup'},{status:503})
  return Response.json({data:window.state==='empty'?[]:[{ledger_account:'1932',currency:'EUR',is_primary:true,id:'abc'}]})
 }
 if(url.includes('/bank/status')) return Response.json({data:{is_reconciled:false,difference:-10,gl_1930_period_movement:10,bank_transaction_total:0,matched_count:0,unmatched_transaction_count:0,unmatched_gl_line_count:1}})
 if(url.includes('/unmatched-entries')) return window.state==='partial'?Response.json({error:'partial'},{status:400}):Response.json({data:[{line_id:'line',journal_entry_id:'voucher',debit_amount:10,credit_amount:0,entry_date:'2025-02-04',voucher_series:'A',voucher_number:1,source_type:'manual'}]})
 return Response.json({data:[]})
}
const root=createRoot(document.querySelector('main'))
window.showCompany=id=>{window.companyId=id;window.calls=[];root.render(<Form/>)}
window.showCompany('A')
`},plugins:[{name:'mocks',setup(b){b.onResolve({filter:/.*/},({path})=>Object.hasOwn(fake,path)?{path,namespace:'fake'}:undefined);b.onLoad({filter:/.*/,namespace:'fake'},({path})=>({contents:fake[path],resolveDir:process.cwd()}))}}]})
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium'})
try{
const page=await browser.newPage()
page.on('pageerror',err=>console.error(err.message))
await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<main></main>'}))
async function load(){await page.goto('http://127.0.0.1:6777/test?paid_with_private_funds=true');await page.addScriptTag({content:bundle.outputFiles[0].text})}

page.setDefaultTimeout(35000)
for(const width of [390,1440]){
 await page.setViewportSize({width,height:900})
 await load()

 await page.getByText('Koppla ett bankkonto',{exact:false}).first().waitFor()
 assert.equal(await page.locator('a').first().getAttribute('href'),'/settings/banking')
 assert.deepEqual(await page.evaluate(()=>window.calls),['/api/cash-accounts'])
 await page.evaluate(()=>window.state='fail')
 await page.getByText('Försök igen').click()
 await page.getByText('Kassakontona kunde inte hämtas.',{exact:false}).first().waitFor()
 await page.evaluate(()=>window.state='partial')
 await page.getByText('Försök igen').click()
 await page.getByText('Kunde inte hämta avstämningsdata',{exact:false}).first().waitFor()
 await page.evaluate(()=>window.state='ok')
 await page.getByText('Försök igen').click()
 await page.locator('a[href="/bookkeeping/voucher"]').waitFor()
 assert.equal(await page.evaluate(()=>window.calls.some(u=>u.includes('1930'))),false)
 assert.equal(await page.evaluate(()=>window.calls.filter(u=>u.includes('/bank/')).every(u=>u.includes('1932'))),true)
 assert.equal(await page.evaluate(()=>window.calls.filter(u=>u==='/api/cash-accounts').length),3)
 await page.evaluate(()=>{
   window.state='multi'
   sessionStorage.setItem('Nordklart:cash-account:B','1932')
   sessionStorage.setItem('Nordklart:cash-account:C','1999')
 })
 async function verifyCompany(id, account, currency) {
   await page.evaluate(id=>window.showCompany(id),id)
   await page.waitForFunction(()=>window.calls.some(u=>u.includes('only_ignored=true')))
   await page.locator('a[href="/bookkeeping/voucher"]').waitFor()
   const calls=await page.evaluate(()=>window.calls)
   assert.equal(calls.filter(u=>u==='/api/cash-accounts').length,1)
   const scoped=calls.filter(u=>!u.includes('only_ignored') && u!=='/api/cash-accounts')
   assert.equal(scoped.length,4)
   assert.ok(scoped.every(u=>u.includes('account_number='+account)))
   assert.ok(scoped.filter(u=>u.includes('/transactions')).every(u=>u.includes('currency='+currency)))
   assert.equal(await page.locator('select').first().inputValue(),account)
 }
 await verifyCompany('B','1932','EUR')
 await verifyCompany('C','1930','SEK')
 await page.locator('select').first().selectOption('1932')
 await page.waitForFunction(()=>window.calls.filter(u=>u.includes('only_ignored=true')).length===2)
 assert.equal(await page.evaluate(()=>sessionStorage.getItem('Nordklart:cash-account:C')),'1932')
 assert.equal(await page.evaluate(()=>window.calls.filter(u=>u==='/api/cash-accounts').length),1)
 await verifyCompany('A','1930','SEK')
 await verifyCompany('C','1932','EUR')
 console.log('PASS',width)
}
}finally{await browser.close()}
