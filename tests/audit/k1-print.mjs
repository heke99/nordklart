import { execFileSync } from 'node:child_process'
import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
const req = createRequire(process.cwd()+'/package.json')
const {chromium}=req('playwright')
const {build}=req('esbuild')
const bundle=await build({bundle:true,jsx:'automatic',write:false,define:{'process.env.NODE_ENV':'"production"'},
stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`
import {createRoot} from 'react-dom/client'
import {SoleTraderStatement} from './components/bookkeeping/year-end/SoleTraderStatement'
const balance=Object.fromEntries(Array.from({length:16},(_,i)=>['B'+(i+1),0]))
const income=Object.fromEntries(Array.from({length:11},(_,i)=>['R'+(i+1),0]))
window.fetch=async()=>window.reopened?{ok:false,json:async()=>({error:"Året har öppnats igen."})}:({ok:true,json:async()=>({data:{company:{companyName:window.changed?'Ny firma':'Nord',orgNumber:'Test'},year:{id:'p',start:window.matchingYear?'2026-01-01':'2026-02-01',end:'2026-11-30'},balance:{...balance,B9:100.35,B10:100.35},income:{...income,R1:100.35,R11:100.35},assets:100.35,funds:100.35}})})
createRoot(document.body).render(<main><SoleTraderStatement acknowledged companyId="c" periodId="p" periodStart="2026-01-01" periodEnd="2026-11-30"/></main>)`}})
const browser=await chromium.launch({executablePath:'/usr/bin/chromium'})
try{
for(const width of [390,1280]){
 const page=await browser.newPage({viewport:{width,height:960}})
 page.setDefaultTimeout(20000)
 page.on('pageerror',console.error)
 await page.clock.setFixedTime(new Date('2026-12-10T12:00:00Z'))
 await page.setContent('<body></body>')
 await page.addScriptTag({content:bundle.outputFiles[0].text})
 await page.getByText('Förenklat årsbokslut enligt K1',{exact:false}).first().click()
 const inputs=page.locator('input')
 await inputs.nth(0).fill('3000001')
 await inputs.nth(1).check()
 assert.equal(await inputs.count(),2)
 await inputs.nth(0).fill('3000000')
 await inputs.nth(2).fill('Exempel Namn')
 await inputs.nth(3).fill('Tjänster')
 for(const date of ['2026-11-29','2026-12-11']){
   await inputs.nth(4).fill(date)
   assert(await page.getByText('Granska årsbokslutet').isDisabled())
   assert.equal(await page.locator('#k1-print').count(),0)
 }
 await inputs.nth(4).fill('2026-12-01')
 await page.getByText('Granska årsbokslutet').click()
 await page.getByRole('alert').waitFor()
 assert.equal(await page.getByText('Skriv ut för underskrift').count(),0)
 await page.evaluate(()=>{window.matchingYear=true})
 await page.getByText('Granska årsbokslutet').click()
 await page.getByText('Skriv ut för underskrift').waitFor()
 await page.getByText(/avancerad elektronisk underskrift/).waitFor()
 const nativeText=async()=>execFileSync('pdftotext',['-','-'],{input:await page.pdf({format:'A4'}),encoding:'utf8'})
 assert((await nativeText()).includes('UTKAST'))
 await page.evaluate(()=>{window.print=()=>{
   window.printed=true
   window.signingCopy=document.querySelector('#k1-print').outerHTML
 }})
 await page.getByText('Skriv ut för underskrift').click()
 assert.equal(await page.evaluate(()=>window.printed),true)
 assert((await nativeText()).includes('UTKAST'))
 const snapshot=await browser.newPage()
 await snapshot.setContent(await page.evaluate(()=>window.signingCopy))
 const input=await snapshot.pdf({format:'A4'})
 await snapshot.close()
 const printed=execFileSync('pdftotext',['-','-'],{input,encoding:'utf8'})
 assert(!printed.includes('UTKAST'))
 assert.equal(printed.split('\f').filter(p=>p.trim()).length,1)
 for(const text of ['2026-01-01','2026-11-30','100,35','2026-12-01','Exempel Namn','Underskrift','Datum','Bevara det underskrivna','R11']) assert(printed.includes(text),text)
 for (const reason of ['reopened','changed']) {
   await page.evaluate(reason=>{window[reason]=true;window.printed=false},reason)
   await page.getByText('Skriv ut för underskrift').click()
   await page.getByRole('alert').waitFor()
   assert.equal(await page.evaluate(()=>window.printed),false)
   assert.equal(await page.locator('#k1-print').count(),0)
   await page.evaluate(reason=>{window[reason]=false},reason)
   await page.getByText('Granska årsbokslutet').click()
   await page.getByText('Skriv ut för underskrift').waitFor()
 }
 await page.locator('summary').last().click()
 await page.locator('#k1-print').waitFor({state:'detached'})
 await page.locator('summary').last().click()
 await page.locator('#k1-print').waitFor({state:'attached'})
 await inputs.nth(4).fill('2026-12-11')
 assert.equal(await page.locator('#k1-print').count(),0)
 console.log('k1',width,'ok')
 await page.close()
}
}finally{await browser.close()}
