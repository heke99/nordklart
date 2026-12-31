// CHROMIUM=/usr/bin/chromium node tests/audit/agency-controls.mjs
// Synthetic state only. The async page functions use a small in-memory query double.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {chromium} from 'playwright'
import {build} from 'esbuild'
import {compile} from 'tailwindcss'

const mocks={
  'server-only':'',
  'next/navigation':`export const redirect=x=>{throw Error(x)},useRouter=()=>({refresh:()=>window.refreshes++})`,
  'next/link':'export default "a"',
  'next/headers':'export const cookies=()=>{throw Error("Unexpected cookie read")}',
  'next-intl':`import sv from '@/messages/sv.json'
    export const useTranslations=ns=>(key,args)=>(sv[ns][key]??key).replace(/\\{(\\w+)\\}/g,(_,k)=>args?.[k]??k)`,
  '@/components/ui/use-toast':'export const toast=event=>window.events.push(event),useToast=()=>({toast})',
  '@/contexts/CompanyContext':'export const useCompany=()=>({company:{id:"C",name:"Prov AB"}})',
  '@/lib/supabase/server':'export const createClient=async()=>window.db, createServiceClient=()=>window.db',
  '@/lib/auth/platform':'export const requirePlatformRole=async()=>{}',
  '@/lib/company/actions':'export const switchCompany=async()=>({error:"offline"})',
  '@/lib/access/company':'export const normalizeAccess=()=>{throw Error("Unexpected normalization")},resolveCompanyAccess=async()=>{throw Error("Unexpected company lookup")},listAccessibleCompanies=async()=>{window.directoryReads++;return window.owned}',
  '@/lib/agency/commercial':'export const AGENCY_ADMIN_ROLES=["agency_owner","agency_admin"]',
  '@/lib/email/invite-templates':'export const AGENCY_INVITE_ROLE_LABELS={accountant:"Redovisningskonsult"}',
}

const contents=`
import {createRoot} from 'react-dom/client'
import Team from './app/(dashboard)/agency/team/page'
import Clients from './app/(dashboard)/agency/clients/page'
import Companies from './app/(dashboard)/platform/companies/page'
import {CompanyAgencyLinksSection} from './components/settings/CompanyAgencyLinksSection'
import {CompanyMembersSection} from './components/settings/CompanyMembersSection'
import Tic from './components/extensions/general/TicWorkspace'
const root=createRoot(document.querySelector('main'))
window.directoryReads=0
window.owned=[{companyId:'C',name:'Prov AB',canManageCompany:true,accessSource:'direct'}]
window.tables={
  agency_members:['A','B'].map((agency_id,i)=>({agency_id,agencies:{name:'Byrå '+agency_id},id:'self'+agency_id,status:'active',role:i?'accountant':'agency_owner',user_id:'me'})),
  profiles:[{id:'me',full_name:'Kim'}],
  agency_clients:[{id:'L',agency_id:'A',company_id:'C',status:'active',approved_at:'2025-01-02'}],
  agency_client_overview_v:[{agency_id:'A',company_id:'C',agency_client_status:'active',company_name:'Prov AB',review_items_count:0}],
  platform_price_plans:[],
  platform_company_overview_v:Array.from({length:1101},(_,i)=>({id:String(i),name:'Bolag '+i,entity_type:i%2?'enskild_firma':'aktiebolag',pending_inbox_count:[0,2,100,101,1100].includes(i)?1:0,org_number:i===1100?'5560125790':'5555555555'}))
}
window.db={
  auth:{getUser:async()=>window.failure==='session'?{data:{user:null},error:{status:503}}:{data:{user:{id:'me'}}}},
  from(table){
    const directory=table==='agency_active_directory_v'
    if(directory)table='agency_client_overview_v'
    let rows=tables[table],from=0,to=999
    if(directory){
      rows=rows.filter(r=>r.agency_client_status==='active')
      rows=rows.map(r=>({...r,agency_total:rows.length}))
    }
    const query={
      select(){return query},order(){return query},
      is(k,v){rows=rows.filter(r=>r[k]===v);return query},
      eq(k,v){rows=rows.filter(r=>r[k]===v);return query},
      in(k,vs){rows=rows.filter(r=>vs.includes(r[k]));return query},
      or(filter){
        if(filter.includes('pending_inbox_count.gt.0'))rows=rows.filter(r=>r.pending_inbox_count>0)
        else if(filter.includes('org_number.ilike.%5560125790%')) rows=rows.filter(r=>r.org_number==='5560125790')
        return query
      },
      range(a,b){from=a;to=b;return query},
      then(done){done(window.failure===table
        ? {data:null,count:null,error:{message:'Internt läsfel'}}
        : {data:rows.slice(from,Math.min(to+1,from+1000)),count:rows.length,error:null})}
    }
    return query
  }
}
window.events=[]
window.calls=[]
window.refreshes=0
window.saved=[]
window.status='pending'
window.failure='none'
window.fetch=async (url,options={})=>{
  const body=options.body?JSON.parse(options.body):null
  calls.push({url,body})
  const ok=data=>Response.json({data})
  const fail=()=>Response.json({error:'Läsfel'},{status:503})
  if(url==='/api/company/members')return ok({members:[],invitations:[],canInvite:true})
  if(url.startsWith('/api/agency/staff/invite?'))return ok([])
  if(url.endsWith('/invite')){
    if(failure==='reject')return Response.json({error:'Leverans nekad',delivery:'failed'},{status:502})
    if(failure==='malformed')return ok({status:'pending'})
    return ok({email:body.email,status:'pending',delivery:'submitted'})
  }
  if(url==='/api/company/agency-links')return failure==='read'?fail():ok(status==='ended'?[]:[{id:'L',agency_name:'Byrå A',status,access_level:'review'}])
  if(url==='/api/company/agency-links/L'){window.status='ended';return ok({})}
  if(url==='/api/agency/clients')return ok({})
  if(url==='/api/settings')return ok({org_number:'5560125790'})
  if(url.startsWith('/api/extensions/ext/tic/profile?'))return failure==='lookup'?fail():ok({companyName:'Föreningen Prov',orgNumber:failure==='mismatch'?'556016-0680':'556012-5790',fiscalYearHistory:[],registration:{},fetchedAt:new Date().toISOString(),sniCodes:[],bankAccounts:[],statuses:[],signatory:[],representatives:[],payrolls:[],financialReports:[]})
  if(url==='/api/extensions/general/tic/data'){
    if(!body)return failure==='read'?fail():ok(saved)
    if(failure==='wrongSave')return ok({...body,value:{...body.value,orgNumber:'556016-0680'}})
    if(failure==='write')return Response.json({error:'Sparfel'},{status:500})
    saved=[body]
    return ok(body)
  }
  throw Error(url)
}
let version=0
window.show=async (view,params={})=>{
  const element=view==='team'?await Team():view==='clients'?await Clients():view==='platform'?await Companies({searchParams:Promise.resolve(params)}):view==='links'?<CompanyAgencyLinksSection/>:view==='company'?<CompanyMembersSection/>:<Tic userId="me"/>
  root.render(<div key={++version}>{element}</div>)
}
`
const bundle=await build({bundle:true,jsx:'automatic',write:false,metafile:true,define:{'process.env.NODE_ENV':'"production"'},
  stdin:{loader:'tsx',resolveDir:process.cwd(),contents},
  plugins:[{name:'fixture',setup(b){
    b.onResolve({filter:/.*/},({path})=>Object.hasOwn(mocks,path)?{path,namespace:'mock'}:undefined)
    b.onLoad({filter:/.*/,namespace:'mock'},({path})=>({contents:mocks[path],resolveDir:process.cwd()}))
  }}]})
const read=file=>readFileSync(file,'utf8')
const tw=await compile(read('node_modules/tailwindcss/index.css'))
const css=tw.build(Object.keys(bundle.metafile.inputs).filter(k=>k.startsWith('components/')||k.startsWith('app/')).map(read).join(' ').split(/[\s'"`]+/))
const button=(scope,name)=>scope.getByRole('button',{name,exact:true})
const show=async(page,view,params)=>{
  await page.evaluate(([view,params])=>window.show(view,params),[view,params])
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
}
const fail=(page,kind)=>page.evaluate(kind=>window.failure=kind,kind)

async function F118(page){
  await page.evaluate(()=>{
    for(let i=0;i<1000;i++){
      tables.agency_members.push({id:'m'+i,user_id:'u'+i,agency_id:'A',status:'active',role:'accountant'})
      tables.profiles.push({id:'u'+i,full_name:'Konsult '+i})
    }
    tables.agency_members.push({...tables.agency_members[0],id:'ended',status:'ended'})
  })
  await show(page,'team')
  const sections=page.locator('section')
  assert.equal(await sections.count(),2)
  assert.equal(await sections.nth(1).locator('li').count(),1)
  assert.equal(await sections.first().locator('li').count(),1001)
  assert.equal(await sections.first().getByText('Konsult 999',{exact:true}).count(),1)
  assert.equal(await button(page,'Bjud in medarbetare').count(),1)
  await page.evaluate(()=>tables.agency_members[0].status='ended')
  await show(page,'team')
  assert.equal(await sections.count(),1)
  assert.equal(await button(page,'Bjud in medarbetare').count(),0)
}

async function F17(page){
  await fail(page,'session')
  await show(page,'clients')
  assert.match(await page.getByRole('alert').innerText(),/Inloggningstjänsten svarar inte/)
  assert.equal(await button(page,'Försök igen').count(),1)
  assert.equal(await button(page,'Öppna Prov AB').count(),0)
  await fail(page,'none')
  await page.evaluate(()=>{for(const member of tables.agency_members)member.role='accountant'})
  await show(page,'clients')
  assert.equal(await button(page,'Öppna Prov AB').count(),1)
  assert.equal(await page.evaluate(()=>directoryReads),0,'active clients should use the overview without a second directory')
  await page.evaluate(()=>{tables.agency_clients[0].status='ended'})
  await show(page,'clients')
  assert.equal(await page.evaluate(()=>directoryReads),1,'history still needs the accessible names')
  assert.match(await page.locator('li').innerText(),/Prov AB/)
  await page.evaluate(()=>{tables.agency_clients[0].status='active';tables.agency_members[1].role='agency_admin'})
  await show(page,'clients')
  assert.equal(await page.evaluate(()=>directoryReads),2,'invitations must load the directory for any administrator membership')
}

async function F70(page){
  for(const [table,message] of [
    ['agency_members','Vi kunde inte läsa din byråtillhörighet'],
    ['agency_client_overview_v','Vi kunde inte läsa kundlistan'],
    ['agency_clients','Vi kunde inte läsa kundlistan'],
  ]){
    await fail(page,table)
    await show(page,'clients')
    assert.equal(await page.getByRole('heading').innerText(),message)
    assert.equal(await page.getByRole('alert').count(),1)
    assert.equal(await page.getByRole('table').count(),0)
    assert.equal(await page.getByText('Internt läsfel').count(),0)
    const [response]=await Promise.all([page.waitForNavigation(),button(page,'Försök igen').press('Enter')])
    assert.equal(response.request().method(),'GET')
    assert.equal(new URL(response.url()).pathname,'/agency/clients')
    await page.addStyleTag({content:css})
    await page.addScriptTag({content:bundle.outputFiles[0].text})
    await show(page,'clients')
    assert.equal(await button(page,'Öppna Prov AB').count(),1)
    assert.equal(await page.getByRole('alert').count(),0)
  }
}

async function F119(page){
  await show(page,'clients')
  const open=button(page,'Öppna Prov AB')
  assert.equal(await open.count(),1)
  // Simulate ending the relationship between the two independent reads.
  await page.evaluate(()=>Object.assign(tables.agency_clients[0],{status:'ended',ended_at:'2026-03-10'}))
  await show(page,'clients')
  assert.equal(await open.count(),0,'active overview outlived termination')
  assert.match(await page.locator('li').innerText(),/Byrå A.*Prov AB.*Avslutad.*2026-03-10/)
  await page.evaluate(()=>{window.owned=[];tables.agency_client_overview_v=[];tables.agency_members[0].role='accountant'})
  await show(page,'clients')
  assert.equal(await open.count(),0)
  assert.equal(await page.getByText('Prov AB').count(),0)
}

async function F145(page){
  for(const scope of ['team','company']){
    await show(page,scope)
    if(scope==='team')await button(page,'Bjud in medarbetare').click()
    const email=page.locator('input[type=email]'), send=button(page,scope==='team'?'Skicka inbjudan':'Bjud in')
    await email.fill('synthetic@example.invalid')
    for(const result of ['reject','malformed','success']){
      await fail(page,result)
      await page.evaluate(()=>window.events=[])
      await send.click()
      await page.waitForFunction(()=>events.length>0)
      const event=await page.evaluate(()=>events[0])
      if(result==='success')assert.equal(event.title,'Inbjudan skickad')
      else{
        assert.equal(event.variant,'destructive','false delivery on '+result+' in '+scope)
        assert.equal(await email.inputValue(),'synthetic@example.invalid')
      }
    }
  }
}

async function F147(page){
  await page.evaluate(()=>{tables.agency_clients[0].status='ended';tables.agency_clients[0].approved_at=null;tables.agency_client_overview_v=[]})
  await show(page,'clients')
  assert.match(await page.locator('li').innerText(),/Avslutad utan godkännande/)
  await button(page,'Koppla kundbolag · Byrå A').press('Enter')
  await page.getByRole('combobox',{name:'Kundbolag'}).press('Enter')
  await page.getByRole('option',{name:'Prov AB'}).press('Enter')
  await button(page,'Begär nytt godkännande').press('Enter')
  assert.deepEqual(await page.evaluate(()=>calls.at(-1).body),{agency_id:'A',company_id:'C',status:'pending'})
  const messages=[]
  page.on('dialog',async dialog=>{messages.push(dialog.message());await dialog.accept()})
  for(const status of ['pending','active']){
    await page.evaluate(status=>window.status=status,status)
    await show(page,'links')
    await button(page,status==='pending'?'Neka':'Återkalla').press('Enter')
    await page.getByText('Ingen byrå är kopplad till bolaget.').waitFor()
    assert.equal(await page.evaluate(()=>calls.findLast(call=>call.body?.action)?.body.action),status==='pending'?'decline':'revoke')
    assert.equal(await page.evaluate(()=>events.at(-1).title),status==='pending'?'Begäran avböjd':'Byråns åtkomst är återkallad.')
  }
  assert.equal(messages[0],'Tacka nej till begäran från Byrå A?')
  assert.match(messages[1],/Återkalla åtkomsten för Byrå A/)
  await fail(page,'read')
  await show(page,'links')
  assert.equal(await page.getByText('Ingen byrå är kopplad till bolaget.').count(),0,'read failure shown as empty')
  await fail(page,'none')
  await button(page,'Försök igen').click()
  await page.getByText('Ingen byrå är kopplad till bolaget.').waitFor()
}

async function F123(page){
  await fail(page,'read')
  await show(page,'tic')
  const retry=button(page,'Försök igen')
  await retry.waitFor()
  assert.equal(await page.evaluate(()=>calls.length),1,'unexpected lookup after read failure')
  for(const result of ['lookup','mismatch','write','wrongSave','none']){
    await fail(page,result)
    await retry.click()
    if(result!=='none'){
      await page.waitForFunction(n=>events.length>=n,['lookup','mismatch','write','wrongSave'].indexOf(result)+1)
      await retry.waitFor()
      if(result==='mismatch')assert.equal(await page.evaluate(()=>calls.filter(c=>c.body).length),0)
      assert.equal(await page.getByText('Föreningen Prov').count(),0)
    }
  }
  await page.getByText('Föreningen Prov').waitFor()
  const before=await page.evaluate(()=>calls.length)
  await show(page,'tic')
  await page.getByText('Föreningen Prov').waitFor()
  assert.equal(await page.evaluate(()=>calls.length),before+1)
}

async function F159(page){
  const cards=page.locator('a[href^="/platform/companies/"]')
  await show(page,'platform')
  assert.equal(await cards.count(),100)
  const ids=new Set()
  for(let i=1;i<=12;i++){
    if(i>1){
      const params=Object.fromEntries(new URL(await page.getByText('Nästa',{exact:true}).getAttribute('href'),'http://localhost').searchParams)
      await show(page,'platform',params)
    }
    for(const id of await cards.evaluateAll(links=>links.map(a=>a.href))) ids.add(id)
  }
  assert.equal(ids.size,1101)
  await show(page,'platform',{accountingStatus:'issues',entityType:'aktiebolag'})
  assert.equal(await cards.count(),4)
  await show(page,'platform',{accountingStatus:'issues',q:'556012-5790'})
  assert.equal(await cards.count(),1)
  await show(page,'platform',{q:'-'} )
  assert.equal(await cards.count(),0,'separator-only search should not match all org numbers')
}

if(process.argv.includes('--orca')){
  const {runOrca}=await import('./orca.mjs')
  await runOrca({bundle,css,show,agency:true})
  process.exit(0)
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium'})
try{
  for(const width of [390,1280]){
    for(const test of [F17,F70,F118,F119,F145,F147,F123,F159]){
      if(process.argv.length>2 && !process.argv.includes(test.name))continue
      const page=await browser.newPage({viewport:{width,height:844},hasTouch:true})
      page.setDefaultTimeout(20000)
      page.on('pageerror',err=>{console.error(err.message);process.exitCode=1})
      await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<main style="padding:16px"></main>'}))
      await page.goto(test===F70?'http://localhost/agency/clients':'http://localhost/')
      await page.addStyleTag({content:css})
      await page.addScriptTag({content:bundle.outputFiles[0].text})
      try{await test(page);console.log('PASS',width,test.name)}
      catch(err){console.error('FAIL',width,test.name,err.message,String(err.stack).split('\n').find(l=>l.includes('agency-controls')));process.exitCode=1}
      await page.close()
    }
  }
}finally{await browser.close()}
