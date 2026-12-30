// node tests/audit/skattekonto-vyer.mjs
// Two real client pages, simulated network and bank rows. No external traffic.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { build } from 'esbuild'
import { compile } from 'tailwindcss'
import { chromium } from 'playwright'

const read = file => readFileSync(file, 'utf8')
const mocks = {
  'next/link': 'export default "a"',
  'next/navigation': 'export const useSearchParams=()=>new URLSearchParams(), useRouter=()=>({})',
  'next-intl': `import sv from '@/messages/sv.json'
    const cache={}
    export const useLocale=()=>'sv'
    export function useTranslations(ns){
      const f=(key,args)=> (sv[ns]?.[key]??key).replace(/\\{(\\w+)\\}/g,(_,k)=>args?.[k]??k)
      f.rich=(key)=>f(key).replace(/<[^>]+>/g,'')
      return cache[ns]??=f
    }`,
  '@/contexts/CompanyContext': 'const company={id:"synthetic"};export const useCompany=()=>({company}),useCompanyOptional=useCompany',
  '@/lib/hooks/use-can-write': 'export const useCanWrite=()=>({canWrite:true})',
  '@/components/ui/use-toast': 'const toast=msg=>window.notices.push(msg.title);export const useToast=()=>({toast})',
  '@/lib/supabase/client': `const rows=[{id:'bank',date:'2026-03-08',amount:1500,description:'Bankbetalning',is_business:true,journal_entry_id:'bankentry'}]
    const q=new Proxy({},{get:(_,key)=>key==='then'?resolve=>resolve({data:rows,count:0}):()=>q})
    export const createClient=()=>q`,
  '@/components/transactions/MatchVoucherDialog': 'export const MatchVoucherDialog=()=>null',
  '@/components/bookkeeping/CorrectionAffordance': 'export default ()=>null',
  '@/lib/extensions/_generated/enabled-extensions': 'export const ENABLED_EXTENSION_IDS=new Set(["skatteverket"])',
}
for(const name of ['TransactionForm','BatchCategorySelector','BankSyncStatusChip','BankSyncNowButton',
  'BankSyncSinceLastVisit','TransactionInboxCard','InvoiceMatchDialog','InvoicePicker','SupplierInvoicePicker',
  'MatchAllocationDialog','BulkBookDialog','TransactionBookingDialog','QuickReviewDialog',
  'EditTransactionTitleDialog','TemplatePicker']) mocks['@/components/transactions/'+name]='export default ()=>null'

const contents = `
import {createRoot} from 'react-dom/client'
import Skattekonto from './app/(dashboard)/skattekonto/page'
import Transactions from './app/(dashboard)/transactions/page'
const root=createRoot(document.querySelector('main'))
window.show=(view,fail=true)=>{
  const View=view==='transactions'?Transactions:Skattekonto
  window.notices=[];window.writes=[];window.slow=false;window.fail=fail
  window.releaseCandidate=null;window.releaseSubmit=null;window.failCandidates=false
  root.render(<View key={Math.random()}/>)
}
const row=(id, text,extra={})=>({id,transaktionstext:text,transaktionsdatum:'2026-03-12',status:'booked',
  belopp_skatteverket:-7200, journal_entry_id:null, ...extra})
const linked=status=>row(status,'Verifikat '+status,{journal_entry_id:status,journal_entry:{status}})
const entries={
  booked:[row('a','Inbetalning A',{belopp_skatteverket:1575}),row('b','Arbetsgivaravgift B'),
    ...['draft','posted','reversed','cancelled'].map(linked)],
  overdue:[row('c','Förfallen skatt',{status:'upcoming',forfallodatum:'2026-03-05'})],
  upcoming:[row('d','Planerad moms',{status:'upcoming',forfallodatum:'2026-04-12'})],
}
window.fetch=async (url,options={})=>{
  if(url==='/api/settings')return Response.json({data:{entity_type:'aktiebolag'}})
  if(url.endsWith('/saldo') && window.partial==='saldo')return Response.json({data:{saldoSkatteverket:50}})
  if(url.endsWith('/transaktioner') && window.partial==='rows')return Response.json({data:{...entries,booked:[null]}})
  if(url.endsWith('/saldo'))return Response.json({data:{
    saldoSkatteverket:-47005.25,saldoKronofogden:0,rantaSkatteverket:0,rantaKronofogden:0,
    informationstext:['Syntetiskt underlag'],ocrNummer:'123456789',nastaAvstamningsdatum:'2026-04-01',
    senastUppdaterad:'2026-03-12T10:00:00Z'}})
  if(url.endsWith('/transaktioner'))return window.fail?Response.json({error:'Otillgänglig'},{status:503}):Response.json({data:entries})
  if(url.endsWith('/sync'))return Response.json({data:{booked:6,upcoming:2}})
  if(url.endsWith('/match-candidates')){
    if(window.failCandidates)return Response.json({error:'Avbrott'},{status:503})
    const id=url.split('/').at(-2)
    if(window.slow&&id==='a')await new Promise(resolve=>window.releaseCandidate=resolve)
    return Response.json({data:{candidates:['1','2'].map(n=>({description:'Kandidat '+id+n,entry_date:'2026-03-12',status:'posted',
      journal_entry_id:'v-'+id+n,voucher_number:Number(n),voucher_series:'A'}))}})
  }
  if(url.endsWith('/match')){
    window.writes.push([url,JSON.parse(options.body)])
    await new Promise(resolve=>window.releaseSubmit=resolve)
    return Response.json({error:'Avvisad'},{status:409})
  }
  throw Error('Oväntat anrop '+url)
}`
const bundle=await build({bundle:true,jsx:'automatic',write:false,metafile:true,
  define:{'process.env.NODE_ENV':'"production"'},
  stdin:{loader:'tsx',resolveDir:process.cwd(),contents},
  plugins:[{name:'synthetic',setup(b){
    b.onResolve({filter:/.*/},({path})=>Object.hasOwn(mocks,path)?{path,namespace:'mock'}:undefined)
    b.onLoad({filter:/.*/,namespace:'mock'},({path})=>({contents:mocks[path],resolveDir:process.cwd()}))
  }}]})
const tokens=read('app/globals.css').match(/:root\s*\{[\s\S]*?@theme inline\s*\{[^}]+\}/)[0]
const dark=read('app/globals.css').match(/@custom-variant dark[^;]+;/)[0]
const sheet=await compile([read('node_modules/tailwindcss/index.css'),dark,tokens].join('\n'))
const css=sheet.build([...Object.keys(bundle.metafile.inputs).filter(k=>k.startsWith('components/')||k.startsWith('app/'))
  .map(read).join(' ').split(/[\s'"`]+/),'text-foreground','bg-background'])
const axe=read(createRequire(import.meta.url).resolve('axe-core/axe.min.js'))
const show=(page,view)=>page.evaluate(name=>window.show(name),view)

const retry=async page=>{
  await page.evaluate(()=>window.fail=false)
  await page.getByRole('button',{name:'Försök igen'}).press('Enter')
  await page.getByText('Inbetalning A',{exact:true}).waitFor()
}
async function history(page){
  await page.getByRole('button',{name:/Att bokföra/}).press('Enter')
  await page.getByRole('menuitemradio',{name:'Alla transaktioner'}).focus()
  await page.keyboard.press('Enter')
  await page.getByRole('tab',{name:'Alla',exact:true}).waitFor()
}
if(process.argv.includes('--orca')){
  const {runOrca}=await import('./orca.mjs')
  await runOrca({bundle,css,show,scenario:async({page,focus,key,hear})=>{
    for(const view of ['skattekonto','transactions']){
      await show(page,view)
      await focus('button','Försök igen')
      await retry(page)
      if(view==='transactions'){
        await focus('button','Att bokföra (2)')
        await history(page)
        await focus('tab','Alla')
        await key('ArrowRight','Företag')
        await key('ArrowRight','Privat')
      }else{
        await hear('Genomförda',()=>page.getByRole('tab',{name:/Genomförda/}).focus())
        await key('ArrowRight','Förfallna')
        await key('ArrowRight','Kommande')
      }
    }
  }})
  process.exit(0)
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium'})
const failures=[]
const check=(value,label)=>{if(!value){failures.push(label);console.log('FAIL',label)}}
try{
  const page=await browser.newPage({locale:'sv-SE'})
  page.setDefaultTimeout(15000)
  page.on('pageerror',e=>{failures.push(e.message);console.error(e.message)})
  await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<html lang="sv"><title>Lokalt prov</title><body class="bg-background text-foreground"><main style="padding:16px"></main></body></html>'}))
  await page.goto('http://localhost/')
  await page.addStyleTag({content:css})
  await page.addScriptTag({content:bundle.outputFiles[0].text})
  await page.addScriptTag({content:axe})
  const audit=async label=>{
    await page.waitForTimeout(300)
    const result=await page.evaluate(async ()=>(await window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}))
      .violations.map(v=>[v.id,v.nodes[0].html.slice(0,125),v.nodes[0].failureSummary?.slice(0,165)]))
    check(!result.length,label+' '+JSON.stringify(result))
    check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),label+' page overflow')
    console.log('axe',label,result.length)
  }
  for(const width of [390,1280]){
    await page.setViewportSize({width,height:850})
    if(process.argv.includes('--retry-read')){
      for(const partial of ['rows','saldo']){
        await show(page,'skattekonto')
        const retryButton=page.getByRole('button',{name:'Försök igen'})
        await retryButton.waitFor()
        await page.evaluate(mode=>{window.partial=mode;window.fail=false},partial)
        await retryButton.press('Enter')
        await page.waitForTimeout(300)
        assert.deepEqual(failures,[])
        assert.equal(await retryButton.count(),1)
        if(partial==='rows')assert.equal(await page.getByRole('button',{name:'Matcha'}).count(),0)
        else await page.getByText('Inbetalning A',{exact:true}).waitFor()
        await page.evaluate(()=>window.partial=null)
        await retry(page)
        await page.getByText('Syntetiskt underlag').waitFor()
        await retryButton.waitFor({state:'hidden'})
        assert.equal(await page.evaluate(()=>window.writes.length),0)
        console.log('PASS',width,partial)
      }
      continue
    }
    for(const view of ['skattekonto','transactions']){
      const label=view+' '+width
      await show(page,view)
      await page.getByText('Försök igen').waitFor()
      check(!await page.getByText('Alla transaktioner bokförda!').isVisible(),label+' false all booked on error')
      await audit(label+' error')
      await retry(page)
      await audit(label+' loaded')
      const row=page.getByText('Inbetalning A',{exact:true})
      check(await row.evaluate(el=>el.clientWidth>=el.scrollWidth-1),label+' clipped tax description')
      const match=page.getByRole('button',{name:/^Matcha/})
      await page.evaluate(()=>window.slow=true)
      await match.nth(0).press('Enter')
      await page.waitForFunction(()=>window.releaseCandidate)
      await page.keyboard.press('Escape')
      await page.getByRole('dialog').waitFor({state:'hidden'})
      await match.nth(1).press('Enter')
      await page.getByText('Kandidat b1').waitFor()
      await page.evaluate(()=>window.releaseCandidate())
      await audit(label+' match')
      check(await page.getByText('Kandidat b1').isVisible(),label+' stale response replaced active row')
      const link=page.getByRole('dialog').getByRole('button',{name:'Koppla',exact:true})
      await link.first().press('Enter')
      await page.waitForFunction(()=>window.releaseSubmit)
      assert.ok(await link.last().isDisabled())
      assert.deepEqual(await page.evaluate(()=>window.writes),[['/api/extensions/ext/skatteverket/skattekonto/transaktioner/b/match',{journal_entry_id:'v-b1'}]])
      await page.evaluate(()=>window.releaseSubmit())
      await page.waitForFunction(()=>window.notices.includes('Kunde inte koppla transaktionen'))
      await page.keyboard.press('Escape')
      await page.getByRole('dialog').waitFor({state:'hidden'})
      await page.waitForTimeout(100)
      check(await match.nth(1).evaluate(el=>el===document.activeElement),label+' focus not returned to trigger')
      await page.evaluate(()=>window.failCandidates=true)
      await match.nth(1).press('Enter')
      await page.getByRole('dialog').getByText('Kunde inte hämta kandidater').waitFor()
      await page.evaluate(()=>window.failCandidates=false)
      await page.getByRole('dialog').getByText('Försök igen').press('Enter')
      await page.getByText('Kandidat b1').waitFor()
      await page.keyboard.press('Escape')
      await page.getByRole('dialog').waitFor({state:'hidden'})
      assert.equal(await page.evaluate(()=>window.writes.length),1)
      if(view==='transactions'){
        assert.equal(await page.getByRole('button',{name:'Att bokföra (2)'}).count(),1)
        await history(page)
        await page.getByText('Verifikat draft').waitFor()
        check(await page.getByText('Utkast',{exact:true}).isVisible(),label+' draft shown as posted')
        check(await page.getByText('Vänd',{exact:true}).isVisible(),label+' reversal shown as posted')
      }
      const tabs=page.getByRole('tab')
      await tabs.first().focus()
      for(let index=0;index<3;index++){
        if(index) await page.keyboard.press('ArrowRight')
        await page.locator('[role=tab][aria-selected=true]:focus').waitFor()
        const panel=page.getByRole('tabpanel')
        await panel.waitFor()
        const target=await tabs.nth(index).getAttribute('aria-controls')
        assert.equal(await panel.getAttribute('id'),target)
        assert.equal(await panel.getAttribute('aria-labelledby'),await tabs.nth(index).getAttribute('id'))
        const content=await panel.innerText()
        if(view==='skattekonto')assert.ok(content.includes(['Inbetalning A','Förfallen skatt','Planerad moms'][index]))
        if(view==='transactions'&&index===0){
          await panel.getByRole('button',{name:'Alla',exact:true}).press('Enter')
          await page.getByRole('menuitemradio',{name:'Skatteverket'}).focus()
          await page.keyboard.press('Enter')
          await page.getByText('Bankbetalning').waitFor({state:'hidden'})
          await tabs.first().focus()
        }
        if(view==='transactions'&&index===1)assert.ok(content.includes('Bankbetalning'))
        await audit(label+' panel '+index)
      }
      if(view==='skattekonto'){
        await page.evaluate(()=>window.fail=true)
        await page.getByText('Synkronisera nu').press('Enter')
        await page.getByText(/Visar tidigare hämtade uppgifter/).waitFor()
        await page.getByText('Planerad moms').waitFor()
        assert.ok(await page.getByRole('button',{name:'Matcha',exact:true}).isDisabled())
        await page.evaluate(()=>window.fail=false)
        await page.getByText('Försök igen').press('Enter')
        await page.getByText('Försök igen').waitFor({state:'hidden'})
        await page.getByText('Planerad moms').waitFor()
        assert.ok(await page.getByRole('button',{name:'Matcha',exact:true}).isEnabled())
      }
    }
  }
  assert.deepEqual(failures,[])
}finally{await browser.close()}
