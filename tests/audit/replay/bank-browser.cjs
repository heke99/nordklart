const {build} = require(process.cwd()+'/node_modules/esbuild')
const assert = require('node:assert/strict')
const { chromium } = require('playwright')
;(async()=>{
const script = await build({bundle:true,write:false,jsx:'automatic',platform:'browser',define:{'process.env.NODE_ENV':'"production"'},
plugins:[{name:'mock',setup(build){
build.onResolve({filter:/^(next\/|next-intl|@\/contexts\/CompanyContext|@\/lib\/hooks\/use-can-write|@\/components\/(common|reconciliation|bookkeeping)\/|@\/components\/ui\/(use-toast|account-number|destructive-confirm-dialog))/},args=>args.path.endsWith('JournalEntryList')?undefined:({path:args.path,namespace:'mock'}))
build.onLoad({filter:/.*/,namespace:'mock'},args=>({resolveDir:process.cwd(),contents:`export default ${args.path==='next/link'?'"a"':'()=>null'};export const useRouter=()=>({}), useCompany=()=>({company:{id:'A'}}),useTranslations=()=>k=>k,useCanWrite=()=>({canWrite:true}),useSearchParams=()=>new URLSearchParams(location.search),useToast=()=>({toast:()=>{}}), AccountNumber=()=>null,DestructiveConfirmDialog=()=>null,useDestructiveConfirm=()=>({}),CashAccountSelector=()=>null,MatchVerifikationPicker=()=>null`}))
}}],
stdin:{contents:`import {createRoot} from 'react-dom/client'
import {BankReconciliationView} from '@/components/reports/BankReconciliationView'
import Journal from '@/components/bookkeeping/JournalEntryList'
import {useUnsavedChanges} from '@/lib/hooks/use-unsaved-changes'
function Dirty(){useUnsavedChanges(true,'Lämna?'); return <a href="/elsewhere">Link</a>}
createRoot(document.body).render(window.mode==='bank'?<BankReconciliationView/>:window.mode==='dirty'?<Dirty/>:<Journal/>)`,resolveDir:process.cwd(),loader:'tsx'}})
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium',headless:true})
try {
await Promise.all(['bank','journal','dirty'].map(async kind=>{
const page=await browser.newPage({viewport:{width:360,height:800}})
page.on('pageerror',err=>console.log(kind,err.message))
page.setDefaultTimeout(45000)
await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<html><body></body></html>'}))
await page.goto('http://localhost:8112/app?missingUnderlag=true')
await page.evaluate(kind=>{
window.mode=kind;window.calls=[]
window.fetch=async (url,options)=>{
 window.calls.push(url)
 if(url.endsWith('cash-accounts'))return Response.json({data:[{ledger_account:'1930',currency:'SEK',is_primary:true}]})
 if(kind==='journal'){
 if(window.calls.length===1)return Response.json({data:[{id:'a',exempt:false}]})
 return Response.json({data:[],count:0})
 }
 return new Promise((resolve,reject)=>options.signal.addEventListener('abort',()=>{window.aborted=true;reject(new DOMException('abort','AbortError'))}))
}
},kind)
await page.addScriptTag({content:script.outputFiles[0].text})
if(kind==='bank'){
 await page.waitForFunction(()=>window.calls.length>=5)
 await page.getByLabel('Datum från').fill('2025-01-02')
 await page.getByText('Filtrera',{exact:true}).click()
 await page.waitForFunction(()=>window.aborted&&window.calls.some(url=>url.includes('date_from=2025-01-02')))
 await page.getByText('Hela historiken').click()
 await page.waitForFunction(()=>window.calls.length>=13)
 assert(!(await page.evaluate(()=>window.calls.slice(-4))).some(url=>url.includes('date_from')))
}else if(kind==='journal'){
 await page.getByRole('alert').waitFor()
 await page.getByText('retry').click()
 await page.getByRole('switch').waitFor()
 assert.equal(await page.getByRole('switch').getAttribute('aria-checked'),'true')
 assert((await page.evaluate(()=>window.calls)).every(url=>url.includes('missingUnderlag=true')))
}else{
 await page.getByText('Link').waitFor()
 let calls=0
 page.on('dialog',async dialog=>{calls++; await dialog.dismiss()})
 await page.getByText('Link').click()
 assert.equal(calls,1)
 assert(page.url().includes('/app?'))
}
console.log('PASS',kind)
await page.close()
}))
} finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
