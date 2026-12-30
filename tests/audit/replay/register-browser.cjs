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
import Customer from '@/app/(dashboard)/customers/[id]/page'
import Supplier from '@/components/suppliers/SupplierForm'
createRoot(document.body).render(window.mode==='customer'?<Customer params={Promise.resolve({id:'c'})}/>:<Supplier isLoading={false} onSubmit={async data=>{window.saved=data}}/>)`,resolveDir:process.cwd(),loader:'tsx'}})
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium',headless:true})
try {
await Promise.all(['customer','supplier'].map(async kind=>{
const page=await browser.newPage({viewport:{width:360,height:800}})
page.on('pageerror',err=>console.log(kind,err.message))
page.setDefaultTimeout(45000)
await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<html><body></body></html>'}))
await page.goto('http://localhost:8112/app?sort=name&q=Test')
await page.evaluate(kind=>{
window.mode=kind;window.calls=[]
window.fetch=async (url,options)=>{
 if(options?.method==='PATCH')window.saved=JSON.parse(options.body)
 return Response.json({data:{id:'c',name:'Test',language:'en',customer_type:'swedish_business',default_payment_terms:0,peppol_id:'0007:5566778899',invoices:[]}})
}
},kind)
await page.addScriptTag({content:script.outputFiles[0].text})
if(kind==='customer'){
 await page.getByText('edit',{exact:true}).click()
 assert.equal(await page.locator('#peppol_id').inputValue(),'0007:5566778899')
 await page.locator('#notes').fill('Nytt')
}else{
 await page.locator('#name').fill('Test')
 await page.locator('#payment_terms').fill('0')
}
await page.locator('button[type="submit"]').click()
await page.waitForFunction(()=>window.saved)
const saved=await page.evaluate(()=>JSON.parse(JSON.stringify(window.saved)))
if(kind==='customer')assert.deepEqual(saved,{notes:'Nytt'})
else{
 assert.equal(saved.default_payment_terms,0)
 assert.equal(saved.default_expense_account,undefined)
}
console.log('PASS',kind)
await page.close()
}))
} finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
