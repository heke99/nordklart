import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import fs from 'node:fs'
const req = createRequire(process.cwd()+'/package.json')
const {chromium}=req('playwright')
const {build}=req('esbuild')
const fake={
'next/navigation':'export const useRouter=()=>({push:x=>window.command=x}),usePathname=()=>"/app"',
'@/components/ui/use-toast':'export const toast=()=>{window.notified=true},useToast=()=>({toast})',
'next/link':'export default "a"',
'next-intl':'export const useTranslations=()=>s=>s',
'@/contexts/CompanyContext':'export const useCompany=()=>({company:{id:"A"},workspaceType:"company"})',
'@/components/dashboard/WorkspaceSwitcher':'export default ()=>null',
'@/lib/company/actions':'export const switchCompany=async()=>({error:"Simulerat fel"})',
'@/lib/branding/service':'export const getBranding=()=>({appName:"Nordklart"})',
'@/lib/recapt':'export const clearRecaptIdentity=()=>{}',
}
const read=x=>fs.readFileSync(x,'utf8')
const tx=read('app/(dashboard)/transactions/page.tsx')
const actions=tx.slice(tx.indexOf('<div className="fixed bottom-20'),tx.indexOf('      {/* Dialogs */}',tx.indexOf('<div className="fixed bottom-20'))).trim().slice(0,-2)
const contents=`
import {createRoot} from 'react-dom/client'
import {useState} from 'react'
import {AgencyClientList} from './components/agency/AgencyClientList'
import {NordklartPageShell} from './components/nordklart/NordklartShell'
import {Button} from './components/ui/button'
import {Badge} from './components/ui/badge'
import {X,Trash2,Layers} from 'lucide-react'
import DashboardNav from './components/dashboard/DashboardNav'
import {ReportLibrary} from './components/reports/ReportLibrary'
import {Tabs,TabsList,TabsTrigger} from './components/ui/tabs'
import CommandPalette from './components/common/CommandPalette'
import {BankNameCombobox} from './components/settings/BankNameCombobox'
import DocumentUploadZone from './components/bookkeeping/DocumentUploadZone'
const clients=Array.from({length:100},(_,i)=>({agency_id:"A",company_id:String(i),company_name:i+"Långtkundnamn".repeat(12),bank_status:"not_connected",vat_status:"needs_attention",year_end_status:"not_started"}))
const batchProgress=null,selectedIds={size:111},handleBatchDelete=()=>{},bulkBookEligible=true,setShowBatchSelector=()=>window.book=true
function App(){
 const [report,setReport]=useState(null)
 return <><DashboardNav/><CommandPalette/><div className="p-4 md:ml-64">
 <NordklartPageShell title={clients[0].company_name} actions={<div className="flex flex-wrap gap-2">{["Felsökningsrapport","Administrera bokslut","Alla bolag"].map(x=><Button asChild key={x}><a href="/">{x}</a></Button>)}</div>}>
 <AgencyClientList clients={clients}/>
 <Tabs defaultValue="Alla"><TabsList>{["Alla","Obetalda","Förfallna","Betalda","Krediterade"].map(x=><TabsTrigger value={x} key={x}>{x}</TabsTrigger>)}</TabsList></Tabs>
 {report?<button id="back" onClick={()=>setReport(null)}>{report}</button>:<ReportLibrary onOpen={setReport} entityType="aktiebolag" hasEmployees={true}/>}
 <BankNameCombobox/><DocumentUploadZone files={[]} onFilesChange={()=>{}}/>
 </NordklartPageShell>
 </div>{${actions}}</>
}
createRoot(document.querySelector('main')).render(<App/>)
`
const bundle=await build({bundle:true,jsx:'automatic',write:false,metafile:true,define:{'process.env.NODE_ENV':'"production"'},
stdin:{loader:'tsx',resolveDir:process.cwd(),contents},plugins:[{name:'mocks',setup(b){b.onResolve({filter:/.*/},({path})=>Object.hasOwn(fake,path)?{path,namespace:'fake'}:undefined);b.onLoad({filter:/.*/,namespace:'fake'},({path})=>({contents:fake[path],resolveDir:process.cwd()}))}}]})
const tw=await req('@tailwindcss/node').compile(read('app/globals.css'),{base:process.cwd()+'/app',onDependency:()=>{}})
const css=tw.build([contents,...Object.keys(bundle.metafile.inputs).filter(k=>k.startsWith('components/')).map(read)].join(' ').split(/[\s'"`]+/))
const browser=await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium'})
try{
const page=await browser.newPage()
page.setDefaultTimeout(30000)
page.on('pageerror',err=>console.log('error',err))
await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<main></main>'}))
await page.route('**/agency/clients/switch',async route=>{
 const req=route.request()
 assert.equal(req.method(),'POST')
 await page.evaluate(id=>{window.opened=id},req.postDataJSON().companyId)
 await route.fulfill({status:403,json:{code:'company_denied'}})
})
await page.goto('http://localhost/')
await page.addStyleTag({content:css})
await page.addScriptTag({content:bundle.outputFiles[0].text})
for(const width of [390,1440]){
 await page.setViewportSize({width,height:844})
 const buttons=page.locator('tbody button')
 await buttons.last().waitFor()
 const reachable=await buttons.evaluateAll(btns=>btns.filter(b=>{const r=b.getBoundingClientRect();return r.left>=0 && r.right<=innerWidth && r.width>0 && b.ariaLabel.includes('Långt') && b.closest('table').parentNode.scrollWidth<=b.closest('table').parentNode.clientWidth}).length)
 console.log(width,'reachable',reachable,'scroll',await page.evaluate(()=>document.documentElement.scrollWidth))
 assert.equal(reachable,100)
 for (const i of [0,99]){
   await page.evaluate(()=>{window.notified=false})
   await buttons.nth(i).focus()
   await page.keyboard.press('Enter')
   await page.waitForFunction(x=>window.opened===x && window.notified,String(i))
   await page.waitForFunction(()=>!document.querySelector('tbody button:disabled'))
 }
 for(const text of ['Bokför','Bokför i klump','Avmarkera','Ta bort','Alla bolag','Felsökningsrapport','Administrera bokslut']){
 const btn=page.getByText(text,{exact:true}).last()
 const rect=await btn.boundingBox()
 assert(rect.x>=0&&rect.x+rect.width<=width,JSON.stringify({rect,text}))
 }
 await page.evaluate(()=>window.book=false)
 await page.getByText('Bokför',{exact:true}).last().click()
 assert(await page.evaluate(()=>window.book))
 if(width<768){
 const open=page.getByLabel('Öppna meny')
 for(const mode of ['Escape','click','close']){
 await open.click()
 await page.waitForFunction(()=>document.activeElement?.closest('[role=dialog]')!==null)
 for(let i=0;i<5;i++){await page.keyboard.press('Tab');assert(await page.evaluate(()=>!!document.activeElement.closest('[role=dialog]')))}
 if(mode==='Escape')await page.keyboard.press('Escape')
 else if(mode==='click')await page.mouse.click(width-10,200)
 else await page.locator('[role=dialog]').getByLabel('Stäng meny').click()
 await page.waitForFunction(()=>document.activeElement?.ariaLabel==='Öppna meny')
 }
 }
 const first=page.getByRole('tab').first()
 await first.focus();await page.keyboard.press('End');await page.keyboard.press('Home')
 assert(await first.evaluate(el=>el.getBoundingClientRect().left>=0 && document.activeElement===el))
 const reports=page.locator('button[id^=library-]')
 console.log('reports',await reports.count())
 await reports.first().focus()
 for(let i=0;i<17;i++){
 const b=reports.nth(i)
 if(i)await b.focus()
 assert(await b.evaluate(el=>document.activeElement===el))
 const id=await b.getAttribute('id')
 await page.keyboard.press('Enter')
 await page.locator('#back').waitFor()
 assert.equal(await page.locator('#back').innerText(),id.slice(8))
 await page.locator('#back').focus();await page.keyboard.press('Enter')
 await page.waitForFunction(id=>document.activeElement.id===id,id)
 }
 for(const [text,href] of [['Lägg till kund','/customers?new=1'],['Visa resultaträkning','/reports/income-statement']]){
 await page.keyboard.press('Control+k')
 const field=page.getByRole("dialog").getByRole('combobox')
 await field.fill(text)
 await page.waitForFunction(()=>document.querySelector('[role=dialog] [role=combobox]').getAttribute('aria-activedescendant')===document.querySelector('[role=dialog] [role=option][aria-selected=true]').id)
 await page.keyboard.press('Enter')
 assert.equal(await page.evaluate(()=>window.command),href)
 }
 await page.getByRole('dialog').waitFor({state:'detached'})
 const bank=page.getByLabel('Bankens namn')
 await bank.fill('')
 await page.keyboard.press('Tab')
 await bank.focus()
 assert.equal(await bank.getAttribute('aria-expanded'),'false')
 await page.keyboard.press('ArrowDown')
 await page.keyboard.press('Enter')
 assert.equal(await bank.inputValue(),'Nordea')
 await bank.click()
 await page.keyboard.press('Escape')
 assert.equal(await bank.getAttribute('aria-expanded'),'false')
 await page.keyboard.press('Tab')
 assert.equal(await page.evaluate(()=>document.activeElement.ariaLabel),'Välj filer att ladda upp')
 const chooser=page.waitForEvent('filechooser');await page.getByLabel('Välj filer att ladda upp').press('Enter');await (await chooser).setFiles([])
 console.log('OK',width)
}
}finally{await browser.close()}
