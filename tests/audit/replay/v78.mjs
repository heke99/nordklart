import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
const req = createRequire(process.cwd()+'/package.json')
const {chromium}=req('playwright')
const {build}=req('esbuild')
const fake={
'next/navigation':'export const useRouter=()=>({}), useSearchParams=()=>new URLSearchParams(location.search)',
'@/components/ui/use-toast':'export const useToast=()=>({toast:()=>{}})',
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
const bundle=await build({bundle:true,jsx:'automatic',write:false,define:{'process.env.NODE_ENV':'"production"'},
stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`
import {createRoot} from 'react-dom/client'
import {useState} from 'react'
import Journal from './components/bookkeeping/JournalEntryList'
import Reports from './app/(dashboard)/reports/page'
let fails=true
window.calls=[]
window.fetch=async (url,options)=>{
 window.calls.push(url)
 if(url.includes('fiscal-periods')){
   if(fails){fails=false;return Response.json({error:'fail'},{status:503})}
   return Response.json({data:[{id:'p',period_start:'2026-01-01',period_end:'2026-12-31',name:'År 2026'}]})
 }
 if(url.includes('journal-entries')){
   const offset=new URL(url,location.href).searchParams.get('offset')
   if(window.failJournal&&offset==='0'){window.failJournal=false;return Response.json({error:'bad'},{status:503})}
   const id=offset==='0'?1:21
   return Response.json({data:[{id:'entry'+id,description:'Verif'+id,entry_date:'2026-03-16',status:'posted',attachment_count:0,exempt:false,voucher_number:id,voucher_series:'A',lines:[]}],count:21})
 }
 return Response.json({data:[]})
}
const root=createRoot(document.querySelector('main'))
window.showLedger=()=>root.render(<Journal periodId="p"/>)
root.render(<Reports/>)
`},plugins:[{name:'mocks',setup(b){b.onResolve({filter:/.*/},({path})=>Object.hasOwn(fake,path)?{path,namespace:'fake'}:undefined);b.onLoad({filter:/.*/,namespace:'fake'},({path})=>({contents:fake[path]}))}}]})
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium'})
try{
const page=await browser.newPage()
page.on('pageerror',err=>console.error(err.message))
await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<main></main>'}))
async function load(){await page.goto('http://127.0.0.1:6777/test');await page.addScriptTag({content:bundle.outputFiles[0].text})}
await load()
await page.getByText('Räkenskapsåren kunde inte hämtas.').waitFor()
assert.ok(!(await page.innerText('body')).includes('EMPTY'))
await page.getByRole('button',{name:'Försök igen'}).click()
await page.getByText('LibraryOK').waitFor()
console.log('PASS V7')
await page.evaluate(()=>window.showLedger())
const button=s=>page.getByRole('button',{name:s,exact:true})
await button('next').click()
await page.locator('a[href="/bookkeeping/entry21"]').first().waitFor({state:'attached'})
await page.evaluate(()=>window.failJournal=true)
await button('previous').click()
await page.getByText('page_failed').waitFor()
assert.equal(await page.locator('a[href="/bookkeeping/entry21"]').count(),0)
await button('retry').click()
await page.locator('a[href="/bookkeeping/entry1"]').first().waitFor({state:'attached'})
console.log('PASS V8')
const from=page.getByPlaceholder('date_from_placeholder'),to=page.getByPlaceholder('date_to_placeholder')
await from.fill('2026-02-31')
await button('filter').click()
await page.getByText('invalid_range').waitFor()
assert.equal(await from.inputValue(),'2026-02-31')
await from.fill('2024-02-29')
await to.fill('2024-02-28')
await button('filter').click()
await page.getByText('invalid_range').waitFor()
await to.fill('')
await button('filter').click()
await page.waitForFunction(()=>window.calls.some(url=>url.includes('date_from=2024-02-29')&&!url.includes('date_to=')))
console.log('PASS F207')
}finally{await browser.close()}
