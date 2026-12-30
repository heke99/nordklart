// CHROMIUM=/usr/bin/chromium node tests/audit/interview.mjs
// F185. Real React pages, keyboard and streamed event parser. All I/O is synthetic.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { compile } from 'tailwindcss'

const mocks = {
  'next/navigation': `
    export const useRouter=()=>({push:window.view,replace:window.view})
    export const usePathname=()=>location.pathname
    export function redirect(path){throw {redirect:path}}
    export function notFound(){throw Error('Missing fixture')}`,
  'next/headers': 'export const headers=()=>new Headers()',
  'next/link': 'export default "a"',
  'next-intl': 'export const useTranslations=()=>key=>key',
  '@/lib/branding/service': 'export const getBranding=()=>({navDensity:"slim"})',
  '@/lib/supabase/server': 'export const createClient=()=>window.db',
  '@/lib/supabase/client': 'export const createClient=()=>window.db',
  '@/lib/access/route-guards': 'export const getCompanyWriteAccess=()=>window.state.canWrite?{canWrite:true}:null',
  '@/lib/company/context': 'export const getActiveCompanyId=()=>"company"',
  '@/lib/agent/composer/tic-fetch': 'export const ensureTicSnapshot=async()=>null',
  '@/lib/sandbox/ensure-agent': 'export const ensureSandboxAgentProfile=async()=>null',
  '@/contexts/CompanyContext': 'export const useCompanyOptional=()=>window.state',
  '@/lib/hooks/use-can-write': 'export const useCanWrite=()=>window.state',
  '@/components/deadlines/UpcomingDeadlinesWidget': 'export const UpcomingDeadlinesWidget=()=>null',
  '@/components/deadlines/TaxTodoWidget': 'export const TaxTodoWidget=()=>null',
  '@/components/dashboard/AttGoraSection': 'export default ()=>null',
  '@/components/ui/use-toast': 'export const useToast=()=>({toast:()=>{}})',
  './AgentSheetProvider': 'export const useAgentSheet=()=>({identity:{displayName:"Liv"}})',
}
const contents = `
import {createRoot} from 'react-dom/client'
import {flushSync} from 'react-dom'
import Dashboard from './components/dashboard/DashboardContent'
import Setup from './app/(onboarding)/onboarding/agent/page'
import Layout from './app/(dashboard)/chat/layout'
import Intake from './app/(dashboard)/chat/intake/page'
import Conversation from './app/(dashboard)/chat/[id]/page'
const root=createRoot(document.getElementById('root'))
window.db={
  auth:{getUser:()=>({data:{user:{id:"user"}}}),signOut:async()=>{}},
  from(table){
    const row=()=>({
      company_settings:{is_sandbox:state.isSandbox}, companies:{name:'Prov AB',entity_type:'aktiebolag'},
      profiles:{full_name:'Test'},agent_profiles:state.profile,
      agent_conversations:{intent_id:'onboarding.intake',title:'Introduktion'}
    }[table])
    return {
      select(){return this},eq(){return this},order(){return this},is(){return this},
      single(){return {data:row()}},maybeSingle(){return {data:row(),error:table===state.readFailure?{}:null}},limit(){return {data:[]}},
      then(resolve){resolve({data:table==='agent_messages'?state.history:[],error:table===state.readFailure?{}:null})},
    }
  }
}
window.view=async path=>{
  let body
  try {
    if(path==='/app')body=<Dashboard companyId="company" isEmptyWorkspace={state.empty} agentBuilt={!!state.profile?.verified_at}
      summary={{ytd:{income:0,expenses:0,net:0},mtd:{income:0,expenses:0,net:0},deadlines:[],bankBalance:null}}
      worklist={{total:0,counts:{}}} suggestedMatches={[]}/>
    else if(path==='/onboarding/agent')body=await Setup()
    else if(path.startsWith('/chat/')){
      const children=path==='/chat/intake'?await Intake():await Conversation({params:{id:path.slice(6)}})
      body=await Layout({children})
    } else body=<p>{path}</p>
  } catch(e){if(e.redirect)return window.view(e.redirect);throw e}
  history.replaceState(null,'',path)
  flushSync(()=>root.render(<div key={path}>{body}</div>))
}
document.addEventListener('click',e=>{
  const link=e.target.closest('a')
  if(link){e.preventDefault();window.view(link.pathname)}
})
window.openCase=async ({path,aiAvailable,...args})=>{
  window.state={aiAvailable,canWrite:true,isSandbox:false,history:[],...args}
  window.testEnv=aiAvailable?{AI_BEDROCK_USE_INSTANCE_ROLE:'true'}:{}
  flushSync(()=>root.render(null))
  await window.view(path)
}
`
const fixture = await build({
  bundle:true, jsx:'automatic', write:false, metafile:true,
  define:{'process.env.NODE_ENV':'"production"', 'process.env':'window.testEnv'},
  stdin:{loader:'tsx', resolveDir:process.cwd(), contents},
  plugins:[{name:'fixture',setup(b){
    b.onResolve({filter:/.*/},({path})=>Object.hasOwn(mocks,path)?{path,namespace:'mock'}:undefined)
    b.onLoad({filter:/.*/,namespace:'mock'},({path})=>({contents:mocks[path],resolveDir:process.cwd()}))
  }}],
})
const read=file=>readFileSync(file,'utf8')
const tw=await compile(read('node_modules/tailwindcss/index.css'))
const css=tw.build(Object.keys(fixture.metafile.inputs).filter(k=>k.startsWith('components/')||k.startsWith('app/')).map(read).join(' ').split(/[\s'"\x60]+/))

const profile={company_id:'company', display_name:'Liv', profile_summary:'Syntetisk företagsprofil',
  horizontal_atoms:[],vertical_atoms:[],modifier_atoms:[],verification_questions:['Var säljer ni?']}
const verified={...profile,verified_at:'2026-01-02'}
const conversation='11111111-2222-4333-8444-555555555555'
const intro='Var säljer ni?'
const invoke='/api/agent/invoke'
const setup='/onboarding/agent'
const intake='/chat/intake'
const stream='/api/agent/onboarding/stream'
const verify='/api/agent/profile/verify'
const conversationEvent={kind:'conversation', conversation_id:conversation}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM || undefined})
async function run(width) {
  const page=await browser.newPage({viewport:{width,height:844},serviceWorkers:'block'})
  const errors=[], calls=[]
  let mode
  page.on('pageerror',err=>{errors.push(err.message); console.error(err.message)})
  page.setDefaultTimeout(10000)
  await page.route('**/*',async route=>{
    const req=route.request()
    const {origin,pathname}=new URL(req.url())
    if(req.resourceType()==='image')return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg"/>'})
    if(origin==='https://local.test' && req.resourceType()==='document' && ['/',setup,'/chat/'+conversation].includes(pathname)){
      return route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="sv"><body><div id="root"></div></body></html>'})
    }
    if(origin!=='https://local.test' || ![stream,verify,invoke].includes(pathname)){
      errors.push(req.url())
      return route.abort()
    }
    const body=req.postDataJSON()
    calls.push({path:pathname,body})
    const events=(...rows)=>route.fulfill({contentType:'application/x-ndjson',body:rows.map(r=>JSON.stringify(r)+'\n').join('')})
    if(pathname===stream) {
      const first={step:'tic',status:'success'}
      if(mode==='profile-cut')return events(first)
      return events(first,{step:'finalize',status:'success',profile},{step:'prewarm',status:'success'})
    }
    if(pathname===verify) {
      if(mode==='verify-error')return route.fulfill({status:503,json:{error:'Försök senare'}})
      await page.evaluate(saved=>{window.state.profile=saved},verified)
      return route.fulfill({json:{ok:true}})
    }
    if(mode==='reply-error'&&body.user_message)return route.fulfill({status:503,json:{error:'Försök senare'}})
    if(mode==='offline'){
      const message='Assistenten är inte aktiverad i den här installationen.'
      return route.fulfill({status:503,json:{code:'NOT_IMPLEMENTED',message,error:{message}}})
    }
    if(mode==='refusal')return events(conversationEvent,{kind:'error',message:'Kunde inte ställa frågan.'},{kind:'turn_complete',assistant_text:''})
    if(mode==='chat-cut')return events(conversationEvent)
    const text=body.user_message ? 'Tack, intervjun är klar.' : intro
    if(!body.user_message)await page.evaluate(text=>{window.state.history=[{role:'user',hidden:true,content:'Dold start'},{role:'assistant',content:[{type:'text',text}]}]},text)
    return events(conversationEvent,{kind:'text_delta',delta:text},{kind:'turn_complete',assistant_text:text})
  })
  await page.goto('https://local.test/')
  const mount=async()=>{
    await page.addStyleTag({content:css})
    await page.addScriptTag({content:fixture.outputFiles[0].text})
  }
  await mount()
  const button=name=>page.getByRole('button',{name,exact:true})
  const open=async(path,args={},simulate='success')=>{
    calls.length=0
    mode=simulate
    await page.evaluate(options=>window.openCase(options),{path,aiAvailable:true,...args})
  }
  async function tabTo(locator){
    await locator.waitFor()
    for(let i=0;i<28;i++){
      if(await locator.evaluate(el=>el===document.activeElement))return
      await page.keyboard.press('Tab')
    }
    assert.fail('Ej nåbar med Tab '+locator)
  }
  async function activate(locator){
    await tabTo(locator)
    await page.keyboard.press('Enter')
  }
  const link=page.locator('a[href="/onboarding/agent"]')
  const goBack=()=>activate(page.getByRole('link',{name:'Till översikten'}))
  const waitPath=path=>page.waitForURL('https://local.test'+path)
  const review=async()=>{
    await activate(button('Nästa'))
    await page.getByText('Syntetisk företagsprofil').waitFor()
  }
  const answer=async()=>{
    await waitPath('/chat/'+conversation)
    await page.getByText(intro).waitFor()
    assert.equal(await page.getByText('Dold start').count(),0)
    assert.equal(await button('Generera om').count(),0)
    await tabTo(page.getByRole('textbox',{name:'Svara på intervjun'}))
    await page.keyboard.type('I Sverige.')
    await page.keyboard.press('Enter')
    await page.getByText('Tack, intervjun är klar.').waitFor()
    const turns=calls.filter(c=>c.path===invoke).map(c=>c.body)
    assert.deepEqual(turns.map(t=>t.intent_id),['onboarding.intake','onboarding.intake'])
    assert.deepEqual(turns.map(t=>t.user_message),['','I Sverige.'])
    assert.deepEqual(turns.map(t=>t.conversation_id),[null,conversation])
    await tabTo(button('Generera om'))
  }
  for(const empty of [true,false]){
    for(const opts of [{aiAvailable:false},{canWrite:false},{isSandbox:true}]){
      await open('/app',{empty,...opts})
      assert.equal(await link.count(),0)
    }
    await open('/app',{empty,profile:empty?null:profile})
    await activate(link)
    await waitPath(setup)
    await review()
    await activate(button('Möt Liv'))
    await answer()
    assert.deepEqual(calls.map(c=>c.path),[...(empty?[stream]:[]),verify,invoke,invoke])
    await page.keyboard.press('Enter')
    await page.getByText('Tack, intervjun är klar.').waitFor()
    assert.equal(calls.filter(c=>c.path===invoke).length,3)
    assert.equal(calls.at(-1).body.user_message,'I Sverige.')
    assert.equal(calls.at(-1).body.conversation_id,conversation)
  }
  for(const aiAvailable of [false,true]){
    await open(setup,{aiAvailable,canWrite:false})
    await page.getByText(/Du behöver skrivbehörighet/).waitFor()
    assert.equal(await button('Nästa').count(),0)
    await goBack()
    await waitPath('/app')
    assert.deepEqual(calls,[])
  }
  await open(setup,{aiAvailable:false})
  await review()
  await page.getByText(/Intervjun är inte tillgänglig/).waitFor()
  await activate(button('Spara profil'))
  await waitPath('/app')
  assert.deepEqual(calls.map(c=>c.path),[stream,verify])
  for(const [args,text] of [[{aiAvailable:false,profile:verified},/inte aktiverad/],[{},/behöver bekräftas/]]){
    await open(intake,args)
    await page.getByText(text).waitFor()
    await goBack()
    await waitPath('/app')
    assert.equal(calls.length,0)
  }
  for(const aiAvailable of [false,true]){
    const demo={aiAvailable,profile:verified,isSandbox:true}
    await open(setup,demo)
    await waitPath('/app')
    await open(intake,demo)
    await page.getByText('Förhandsvisning i sandlådan').waitFor()
    await activate(button('Skapa konto för att använda Liv'))
    await waitPath('/register')
    assert.equal(calls.length,0)
  }
  await open(setup,{profile},'verify-error')
  await review()
  await activate(button('Möt Liv'))
  await page.getByRole('alert').waitFor()
  assert.deepEqual(calls.map(c=>c.path),[verify])
  mode='success'
  await activate(button('Möt Liv'))
  await answer()
  await open(setup,{},'profile-cut')
  await page.getByRole('alert').waitFor()
  await tabTo(button('Försök igen'))
  assert.deepEqual(calls.map(c=>c.path),[stream])
  mode='success'
  await Promise.all([page.waitForEvent('load'),page.keyboard.press('Enter')])
  await waitPath(setup)
  await mount()
  await page.evaluate(()=>window.openCase({path:location.pathname,aiAvailable:true}))
  await review()
  assert.deepEqual(calls.map(c=>c.path),[stream,stream])
  for(const [reason,text] of [['offline',/inte aktiverad/],['refusal',/Kunde inte ställa/],['chat-cut',/avbröts/]]){
    await open(intake,{profile:verified},reason)
    await page.getByRole('alert').filter({hasText:text}).waitFor()
    assert.equal(new URL(page.url()).pathname,intake)
    assert.deepEqual(calls.map(c=>c.path),[invoke])
    if(reason==='offline'){
      assert.equal(await page.getByRole('textbox',{name:'Svara på intervjun'}).count(),0)
      assert.equal(await button('Försök igen').count(),0)
      await goBack()
      await waitPath('/app')
    } else {
      mode='success'
      await activate(button('Försök igen'))
      await waitPath('/chat/'+conversation)
      assert.equal(calls.at(-1).body.conversation_id,conversation)
    }
  }
  const savedHistory=[{role:'assistant',content:[{type:'text',text:intro}]}]
  const conversationPath='/chat/'+conversation
  for(const readFailure of ['agent_conversations','agent_messages']){
    await open(conversationPath,{profile:verified,history:savedHistory,readFailure})
    await page.getByRole('alert').filter({hasText:'Samtalet kunde inte hämtas'}).waitFor()
    assert.equal(await page.getByRole('textbox',{name:'Svara på intervjun'}).count(),0)
    await tabTo(button('Försök igen'))
    await Promise.all([page.waitForEvent('load'),page.keyboard.press('Enter')])
    // Native GET forms may append an empty query string.
    const refreshed=new URL(page.url())
    assert.equal(refreshed.origin,'https://local.test')
    assert.equal(refreshed.pathname,conversationPath)
    assert.equal(refreshed.search,'')
    assert.deepEqual(calls,[])
    await mount()
    await open(conversationPath,{profile:verified,history:savedHistory})
    await page.getByText(intro).waitFor()
    assert.deepEqual(calls,[])
  }
  await open(conversationPath,{profile:verified,history:savedHistory},'reply-error')
  await tabTo(page.getByRole('textbox',{name:'Svara på intervjun'}))
  await page.keyboard.type('I Sverige.')
  await page.keyboard.press('Enter')
  await page.getByRole('alert').filter({hasText:'Försök senare'}).waitFor()
  assert.equal(await button('Generera om').count(),0)
  assert.deepEqual(calls.map(c=>c.body.user_message),['I Sverige.'])
  assert.deepEqual(errors,[])
  await page.close()
  console.log('PASS F185',width)
}
try {
  for(const width of [390,1280])await run(width)
} finally {
  await browser.close()
}
