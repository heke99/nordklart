import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
const req = createRequire(process.cwd()+'/package.json')
const {chromium}=req('playwright')
const {build}=req('esbuild')
const fake={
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
const bundle=await build({bundle:true,jsx:'automatic',write:false,define:{'process.env.NODE_ENV':'"production"'},
stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`
import {createRoot} from 'react-dom/client'
import {useState} from 'react'
import {IncomeStatementView,BalanceSheetView,ResultatrapportView,BalansrapportView,GeneralLedgerView} from './components/reports/views'
import {ReportDateRange} from './components/common/ReportDateRange'
const root=createRoot(document.querySelector('main'))
window.calls=[]
window.fetch=(url,options)=>new Promise(resolve=>window.calls.push({url,resolve,options}))
window.draw=(id,from)=>{const View=[IncomeStatementView,BalanceSheetView,ResultatrapportView,BalansrapportView,GeneralLedgerView][id];root.render(<View periodId="p" initialAccountFilter="3001" dateRange={{fromDate:from,toDate:'2026-04-06'}}/>)}
function Dates(){const [range,set]=useState({}); return <ReportDateRange periodStart="2026-01-01" periodEnd="2026-12-31" value={range} onChange={set}/>}
window.showDates=()=>root.render(<Dates/>)
window.reply=(i,n)=>window.calls[i].resolve(Response.json(n?{data:{
  net_result:n,total_revenue:n,total_expenses:0,revenue_sections:[],expense_sections:[],financial_sections:[],
  total_assets:n,total_equity_liabilities:n,asset_sections:[],equity_liability_sections:[],
  prior_period:null,groups:[{class:1,rows:[],subtotal_current:n,subtotal_ib:0,subtotal_ub:n}],net_result_current:n,
  total_assets_ub:n,total_equity_liabilities_ub:n,beraknat_resultat:n,is_balanced:true,
  period:{start:'2026-01-01',end:'2026-12-31'},accounts:[{account_number:'3001',account_name:'Test',opening_balance:0,closing_balance:n,total_debit:0,total_credit:n,lines:[]}]
}}:{error:'Bad date'},{status:n?200:400}))
`},plugins:[{name:'mocks',setup(b){b.onResolve({filter:/.*/},({path})=>Object.hasOwn(fake,path)?{path,namespace:'fake'}:undefined);b.onLoad({filter:/.*/,namespace:'fake'},({path})=>({contents:fake[path]}))}}]})
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium'})
try{
const page=await browser.newPage()
page.on('pageerror',err=>console.error(err.message))
await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<main></main>'}))
async function load(){await page.goto('http://127.0.0.1:6777/test');await page.addScriptTag({content:bundle.outputFiles[0].text})}
for(const width of [390,1440]){
await load()
await page.setViewportSize({width,height:900})
let count=0
for(let id=0;id<4;id++){
  for(const date of ['2026-01-01','2026-04-09','2026-04-04']){
    await page.evaluate(([id,date])=>window.draw(id,date),[id,date])
    await page.waitForFunction(n=>window.calls.length===n,++count)
  }
  await page.evaluate(i=>window.reply(i,300),count-1)
  await page.waitForFunction(()=>document.body.innerText.includes('300,00')&&document.body.innerText.includes('from_date=2026-04-04'))
  await page.evaluate(i=>{window.reply(i-3,9700);window.reply(i-2,0)},count)
  await page.waitForTimeout(100)
  assert.ok(await page.evaluate(i=>window.calls[i-3].options.signal.aborted&&window.calls[i-2].options.signal.aborted,count))
  assert.ok((await page.innerText('body')).includes('300,00'))
}
await page.evaluate(()=>window.draw(4))
await page.waitForFunction(n=>window.calls.length===n,++count)
await page.evaluate(i=>window.reply(i,300),count-1)
await page.waitForFunction(()=>document.body.innerText.includes('xlsx?period_id=p&account_from=3001&account_to=3001'))
await page.getByPlaceholder('t.ex. 1510').fill('1930')
assert.ok((await page.innerText('body')).includes('account_from=3001&account_to=3001'))
await page.evaluate(()=>window.showDates())
await page.getByRole('button',{name:'date_range_preset_custom'}).click()
await page.getByLabel('date_range_from').fill('2026-10-09')
await page.getByLabel('date_range_to').fill('2026-10-23')
await load()
await page.evaluate(()=>window.showDates())
await page.waitForFunction(()=>document.querySelector('input')?.value==='2026-10-09')
assert.equal(await page.getByLabel('date_range_to').inputValue(),'2026-10-23')
console.log('PASS',width,'4 report races, ledger filter, persisted custom dates')
}
}finally{await browser.close()}
