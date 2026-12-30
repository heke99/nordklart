const {build} = require(process.cwd()+'/node_modules/esbuild')
const assert = require('node:assert/strict')
const { chromium } = require('playwright')
;(async()=>{
const script = await build({bundle:true,write:false,jsx:'automatic',platform:'browser',define:{'process.env.NODE_ENV':'"production"'},
stdin:{contents:"import {createRoot} from 'react-dom/client';import InvoiceActionPage from '@/app/(public)/invoice-action/[token]/page';createRoot(document.body).render(<InvoiceActionPage params={Promise.resolve({token:'a'.repeat(64)})}/>);",resolveDir:process.cwd(),loader:'tsx'}})
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium',headless:true})
try {
for(const [width,action] of [[360,'marked_paid'],[1280,'disputed']]){
const page=await browser.newPage({viewport:{width,height:800}})
const errors=[]
page.on('pageerror',e=>{errors.push(e.message);console.log(e.message)})
page.setDefaultTimeout(15000)
await page.setContent('<html><body></body></html>')
await page.evaluate(()=>{
 window.fetch=async (url,options)=>{
 const reply=(obj)=>new Response(JSON.stringify(obj),{status:200})
 if(options?.method==='POST'){
   window.last=JSON.parse(options.body).action
   return reply({success:true,message:'Tack'})
 }
 return reply({invoiceNumber:'F1',invoiceDate:'2026-01-01',dueDate:'2026-02-01',currency:'SEK',total:125,paidAmount:50,remainingAmount:75,interestAmount:0.41,reminderFee:60,totalDue:135.41,customerName:'Kund AB',alreadyResponded:!!window.last,previousResponse:window.last})
 }
})
await page.addScriptTag({content:script.outputFiles[0].text})
await page.getByText('Avräknad betalning').waitFor()
const text=(await page.locator('body').innerText()).replace(/\s/g,'')
assert.match(text,/135,41kr/)
assert.doesNotMatch(text,/185,41kr/)
await page.getByText(action==='disputed'?'Kontakta avsändaren':'Jag har betalat').click()
await page.getByText('Tack för ditt svar!').waitFor()
assert.equal(await page.evaluate(()=>window.last),action)
await page.evaluate(()=>document.body.replaceChildren())
await page.addScriptTag({content:script.outputFiles[0].text})
await page.getByText('Tack för ditt svar!').waitFor()
assert.deepEqual(errors,[])
console.log('PASS F131 F133',width,action,'135.41 acknowledged on remount')
await page.close()
}
}finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
