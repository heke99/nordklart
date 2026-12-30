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
fake['next-intl']='export const useTranslations=()=>Object.assign(s=>s,{rich:s=>s})'
const bundle=await build({bundle:true,jsx:'automatic',write:false,define:{'process.env.NODE_ENV':'"production"'},
stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`
import {createRoot} from 'react-dom/client'


import Municipality from './components/salary/MunicipalityCombobox'
import { SkatteverketConnectPanel as Panel } from './components/settings/SkatteverketConnectPanel'
import Tax from './app/(dashboard)/skattekonto/page'
import {useState} from 'react'
window.state='offline'
const schedule=window.setTimeout.bind(window)
window.setTimeout=(fn,ms,...args)=>schedule(fn,ms===35000?75:ms,...args)
window.fetch=async (url,options)=>{
 if(window.state==='offline') return Response.json({code:'EXTENSION_DISABLED'},{status:503})
 if(url.includes('kommuner') && window.state==='bad') return Response.json({data:{year:2026,kommuner:[{kommun:'Kalmar',tableNumber:99,totalRate:32.7}]}})
 if(url.includes('kommuner') && window.state==='slow') {
   return new Promise((resolve,reject)=>options.signal.addEventListener('abort',()=>{
     window.didTimeout=true
     reject(options.signal.reason)
   }))
 }
 if(url.includes('kommuner')) return Response.json({data:{year:2026,kommuner:[{kommun:'Kalmar',tableNumber:33,totalRate:32.7}]}})
 if(url.includes('/status')) return Response.json({connected:false})
 if(url.includes('/saldo')) return Response.json({data:null})
 if(url.includes('/transaktioner')) return Response.json({data:{booked:[],upcoming:[],overdue:[]}})
 return Response.json({data:[]})
}
function Form(){
 const [name,setName]=useState('')
 return <><section id="salary"><Municipality year={2026} value={name} onChange={setName} onSelect={setName}/></section><section id="settings"><Panel/></section><section id="tax"><Tax/></section></>
}
createRoot(document.querySelector('main')).render(<Form/>)
`},plugins:[{name:'mocks',setup(b){b.onResolve({filter:/.*/},({path})=>Object.hasOwn(fake,path)?{path,namespace:'fake'}:undefined);b.onLoad({filter:/.*/,namespace:'fake'},({path})=>({contents:fake[path],resolveDir:process.cwd()}))}}]})
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium'})
try{
const page=await browser.newPage()
page.on('pageerror',err=>console.error(err.message))
await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<main></main>'}))
async function load(){await page.goto('http://127.0.0.1:6777/test?paid_with_private_funds=true');await page.addScriptTag({content:bundle.outputFiles[0].text})}

page.setDefaultTimeout(23000)
for(const width of [390,1440]){
 await page.setViewportSize({width,height:900})
 await load()

 const box=page.locator('#salary input')
 await page.getByText('Kommunlistan kunde inte hämtas.',{exact:false}).first().waitFor()
 await box.fill('Kal')
 await page.locator('#settings').getByText('inte aktiverad',{exact:false}).first().waitFor()
 await page.locator('#tax').getByText('inte aktiverad',{exact:false}).first().waitFor()
 assert.equal((await page.locator('#tax').innerText()).includes('Inga genomförda'),false)
 for(const problem of ['bad','slow']){
   await page.evaluate(state=>window.state=state,problem)
   await page.locator('#salary').getByText('Försök igen').click()
   await page.locator('#salary').getByText('Kommunlistan kunde inte hämtas.',{exact:false}).waitFor()
   assert.equal(await box.inputValue(),'Kal')
   assert.equal(await page.locator('#salary [role=option]').count(),0)
 }
 assert.equal(await page.evaluate(()=>window.didTimeout),true)
 await page.evaluate(()=>window.state='ok')
 for(const panel of ['#settings','#tax','#salary']) await page.locator(panel).getByText('Försök igen').first().click()
 await page.locator('#settings').getByText('connect_with_bankid',{exact:false}).first().waitFor()
 await page.locator('#tax').getByText('Inga genomförda',{exact:false}).first().waitFor()
 assert.equal(await box.inputValue(),'Kal')
 await box.click()
 await page.getByText('Kalmar',{exact:true}).click()
 assert.equal(await box.inputValue(),'Kalmar')
 console.log('PASS',width)
}
}finally{await browser.close()}
