import {context,origin,launch,sql,clean} from '../ui/lab.mjs'
import {out,read} from '../inventory.mjs'
import {writeFileSync,mkdirSync} from 'node:fs'
if(!sql('show data_directory').endsWith('/pghel14')||origin!=='http://127.0.0.1:3420')throw Error('Local pghel14 fixture required')
const folder=out+'/hel'
mkdirSync(folder,{recursive:true})
const browser=await launch()
const width=Number(process.argv[2]||1280)
const obs=[]
const log=(step,expected,actual)=>{
 obs.push([step,expected,String(actual)])
 console.log(step,expected,actual)
 writeFileSync(folder+'/links-'+width+'.json',JSON.stringify(obs))
}
const invoice={id:'11111111-1111-4111-8111-111111111111',invoice_number:'2026-120',document_type:'invoice',customer:{name:'Valutaexempel'},status:'sent',currency:'EUR',total:100,total_sek:1100,exchange_rate:11,remaining_amount:100,invoice_date:'2026-12-01',due_date:'2027-01-05'}
const paid={...invoice,id:'22222222-2222-4222-8222-222222222222',customer:{name:'Reglerat exempel'},status:'paid',invoice_number:'2026-121',currency:'SEK',total:70,total_sek:70,remaining_amount:0}
const id=n=>'11111111-1111-4111-8111-'+String(n).padStart(12,'0')
const entries=Array.from({length:21},(_,i)=>({id:id(i+1),voucher_number:i+1,voucher_series:'A',entry_date:'2026-03-10',source_type:'manual',description:'Verifikationsprov '+(i+1),status:'posted',lines:[],journal_entry_lines:[],attachments:[]}))
const counts=Object.fromEntries(entries.slice(0,20).map(e=>[e.id,1]))
const nav=async(p,path)=>{
 const r=await p.goto(origin+path,{waitUntil:'domcontentloaded',timeout:65000})
 if(!r.ok())throw Error('HTTP '+r.status())
 await p.waitForTimeout(1000)
}
try{
 const ctx=await context(browser,'owner',width)
 for(const test of ['invoices','bookkeeping','reports']){
 const p=await ctx.newPage()
 p.setDefaultTimeout(30000)
 p.on('pageerror',e=>console.log('sidfel',e.name))
 try{
 if(test==='invoices'){
  if(!read('components/dashboard/DashboardContent.tsx').includes('/invoices?status=unpaid'))throw Error('changed URL')
  let mocked=0
  await p.route('**/rest/v1/invoices?*',async r=>{
    if(new URL(r.request().url()).hostname!=='127.0.0.1')return r.abort()
    mocked++
    await r.fulfill({json:[invoice,paid]})
  })
  await nav(p,'/invoices?status=unpaid')
  await p.getByText('Valutaexempel',{exact:false}).first().waitFor()
  if(!mocked)throw Error('mock missing')
  const active=p.locator('main [role=tab][aria-selected=true]:visible, main button[role=combobox]:visible').first()
  log('V1 flik','Obetalda',await active.innerText())
  const text=async()=>clean((await p.locator('main').innerText()).replace(/\s+/g,' '))
  log('V2 fakturor','1 100 kr att få in',await text())
  log('V1 betald före val',0,await p.getByText('Reglerat exempel',{exact:false}).count())
  if(width<640){
   await active.tap()
   await p.getByRole('option',{name:'Obetalda'}).tap()
  } else await p.getByRole('tab',{name:'Obetalda'}).click()
  await p.waitForTimeout(650)
  log('V1 betald efter val',0,await p.getByText('Reglerat exempel',{exact:false}).count())
  log('V1 obetald efter val',1,await p.getByText('Valutaexempel',{exact:false}).count())
  await p.reload({waitUntil:'domcontentloaded',timeout:50000})
  await p.getByText('Valutaexempel',{exact:false}).first().waitFor()
  log('V1 efter omladdning','Obetalda',await active.innerText())
 }
 if(test==='bookkeeping'){
  if(!read('components/dashboard/AttGoraSection.tsx').includes('/bookkeeping?missingUnderlag=true'))throw Error('changed URL')
  let fail=false,mocked=0,badPage=false
  await p.route(origin+'/api/bookkeeping/journal-entries?*',r=>{
    const params=new URL(r.request().url()).searchParams
    const skip=Number(params.get('offset'))
    if(badPage&&skip===0)return r.fulfill({status:503,json:{error:'Simulerat fel'}})
    return r.fulfill({json:{data:entries.slice(skip,skip+20),count:21}})
  })
  await p.route(origin+'/api/documents/counts?*',r=>{mocked++;return fail?r.fulfill({status:503,json:{error:'Simulerat fel'}}):r.fulfill({json:{data:counts}})})
  await p.route(origin+'/api/bookkeeping/no-doc-required',r=>r.fulfill({json:{data:[]}}))
  const sw=p.locator('#missing-attachments')
  const check=async()=>{
    await nav(p,'/bookkeeping?missingUnderlag=true')
    await sw.waitFor()
    await p.waitForTimeout(1150)
    if(!mocked)throw Error('mock missing')
    log('V3 filter'+(fail?' vid läsfel':''),'true',await sw.getAttribute('aria-checked'))
    if(await sw.getAttribute('aria-checked')==='false')await sw.click()
    await p.waitForTimeout(650)
  }
  await check()
  const badge=async()=>clean(await sw.locator('..').innerText())
  log('V4 sida 1','1 totalt',await badge())
  await p.getByRole('button',{name:'Nästa',exact:true}).click()
  await p.getByText('Verifikationsprov 21',{exact:false}).filter({visible:true}).first().waitFor()
  log('V4 sida 2','1 totalt',await badge())
  badPage=true
  const rtn=p.waitForResponse(r=>r.status()===503&&r.url().includes('/api/bookkeeping/journal-entries?'))
  await p.getByRole('button',{name:'Föregående',exact:true}).click()
  await rtn
  await p.waitForTimeout(600)
  const next=p.getByRole('button',{name:'Nästa',exact:true})
  log('V8 efter sidfel','2 av 2 eller felbesked',clean(await next.locator('..').innerText()))
  log('V8 rad från sida 2','Ej märkt som sida 1',await p.getByText('Verifikationsprov 21',{exact:false}).filter({visible:true}).count())
  log('V8 felbesked','true',/fel|misslyck|kunde inte|försök igen/i.test(await p.locator('main').innerText()))
  badPage=false;fail=true;mocked=0
  await check()
  log('V5 läsfel','Okänt',await badge())
  log('V5 felbesked','true',/fel|misslyck|kunde inte|försök igen/i.test(await p.locator('main').innerText()))
 }
 if(test==='reports'){
   if(!read('components/settings/AccountDangerZone.tsx').includes('/reports?type=sie'))throw Error('changed URL')
   let fail=true
   const periods=[{id:id(2),name:'2026',period_start:'2026-01-01',period_end:'2026-12-31',is_closed:false}]
   await p.route(origin+'/api/bookkeeping/fiscal-periods?*',r=>fail?r.fulfill({status:503,json:{error:'Simulerat fel'}}):r.fulfill({json:{data:periods,periods}}))
   const failed=p.waitForResponse(r=>r.status()===503&&r.url().includes('/api/bookkeeping/fiscal-periods?'))
   await nav(p,'/reports?type=sie')
   await failed
   await p.waitForTimeout(1200)
   log('V7 periodfel','Läsfel',clean(await p.locator('main').innerText()))
   fail=false
   await nav(p,'/reports?type=sie')
   await p.locator('main').getByText(/SIE/i).first().waitFor()
   log('V6 rubrik','Export',clean(await p.locator('main h1').first().innerText()))
   log('V6 exportformulär',1,await p.locator('#sie-export:visible').count())
   await nav(p,'/import?view=export#sie-export')
   await p.locator('#sie-export:visible').waitFor()
   log('V6 kontroll med katalogadress',1,await p.locator('#sie-export:visible').count())
 }
 }catch(e){log('Hinder '+test,'—',e.name);console.log(String(e.message).split('\n')[0].slice(0,90))}
 finally{await p.close()}
 }
 await ctx.close()
}finally{await browser.close()}
