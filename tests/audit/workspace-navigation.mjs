// Run from the repository root. Runs only a disposable local Next application
// with the production page, React Server Components, server action and feature
// resolver. No credentials, partner network or persistent data are required.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync, cpSync, rmSync, symlinkSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { createServer } from 'node:net'
import { chromium } from 'playwright'
const dest = mkdtempSync(join(tmpdir(), 'nk-workspace-'))
const addr = createServer()
await new Promise((r) => addr.listen(0, '127.0.0.1', r))
const port = addr.address().port
await new Promise((r) => addr.close(r))
const origin = 'http://127.0.0.1:' + port
let server, browser
function file(path, body) {
  const target = join(dest, path)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, body)
}
try {
  symlinkSync(resolve('node_modules'), join(dest, 'node_modules'), 'dir')
  const files = [
    'app/(dashboard)/layout.tsx',
    'app/(dashboard)/agency/layout.tsx',
    'components/agency/AgencyUnavailable.tsx',
    'components/dashboard/SessionUnavailable.tsx',
    'lib/agency/memberships.ts',
    'lib/access/company.ts',
    'lib/auth/unavailable.ts',
    'lib/company/context.ts',
    'lib/company/entity-type.ts',
    'lib/company/switch-channel.ts',
    'lib/dashboard/agent-identity.ts',
    'lib/logger.ts',
    'lib/supabase/counted-rows.ts',
    'lib/supabase/dashboard-session.ts',
    'lib/supabase/user-lookup-fetch.ts',
    'app/(dashboard)/agency/team/page.tsx',
    'contexts/CompanyContext.tsx',
    ...['CompanySwitcher', 'WorkspaceSwitcher', 'DashboardNav'].map(
      (n) => 'components/dashboard/' + n + '.tsx',
    ),
    'components/ui/button.tsx',
    'lib/utils.ts',
    'lib/branding/legal-identity.ts',
    'lib/workspace/actions.ts',
    'lib/workspace/resolve.ts',
    'lib/platform/feature-codes.ts',
    'lib/navigation/nav-builder.ts',
    'lib/navigation/feature-access-routing.ts',
    'lib/supabase/fetch-all.ts',
  ]
  for (const path of files) cpSync(path, join(dest, path))
  const { compile } = await import('tailwindcss')
  const tw = await compile(readFileSync('node_modules/tailwindcss/index.css', 'utf8'))
  file(
    'app/site.css',
    tw.build(
      files
        .map((f) => readFileSync(f, 'utf8'))
        .join(' ')
        .split(/[\s'"`]+/),
    ),
  )
  file('package.json', JSON.stringify({ name: 'workspace-test', private: true }))
  file(
    'tsconfig.json',
    JSON.stringify({
      compilerOptions: { paths: { '@/*': ['./*'], 'next-intl': ['./intl.ts'] }, jsx: 'react-jsx' },
    }),
  )
  file('next.config.mjs', 'export default {devIndicators:false,experimental:{cpus:1}}')
  file(
    'app/Ready.tsx',
    `'use client'
    import {useEffect} from 'react'
    export function Ready(){useEffect(()=>{document.body.dataset.ready='true'},[]);return null}`,
  )
  file('intl.ts', 'export const useTranslations=()=>key=>key')
  file(
    'app/layout.tsx',
    `import './site.css'
  import {Ready} from './Ready'
  export default function Layout({children}){return <html lang="sv"><body>{children}<Ready/></body></html>}`,
  )
  file(
    'proxy.ts',
    `import {NextResponse} from 'next/server'
  export function proxy(request){const headers=new Headers(request.headers);headers.set('x-pathname',request.nextUrl.pathname);return NextResponse.next({request:{headers}})}`,
  )
  for (const path of ['app', 'agency', 'platform', 'agency/clients']) {
    file(
      'app/(dashboard)/' + path + '/page.tsx',
      `export default function Page(){return <h1>Test ${path}</h1>}`,
    )
  }
  for (const [path, name] of Object.entries({
    'dashboard/MainContainer': 'MainContainer',
    'agent/AgentSheetProvider': 'AgentSheetProvider',
    RecaptIdentify: 'RecaptIdentify',
    'settings/SettingsHotkey': 'SettingsHotkey',
    'dashboard/SandboxBanner': 'SandboxBanner',
    'dashboard/MaintenanceBanner': 'MaintenanceBanner',
    'agency/InviteStaffDialog': 'InviteStaffDialog',
    'agency/PendingStaffInvites': 'PendingStaffInvites',
  }))
    file('components/' + path + '.tsx', `export function ${name}({children}){return children??null}`)
  for (const path of ['dashboard/CompanyTabSync', 'agent/AgentTrigger', 'common/CommandPalette'])
    file('components/' + path + '.tsx', 'export default function Blank(){return null}')
  file('components/ui/use-toast.ts', 'export const useToast=()=>({toast:()=>{}})')
  for (const [path, body] of Object.entries({
    'ops/maintenance': "getMaintenanceMode=()=>'off',getMaintenanceMessage=()=>''",
    'extensions/sectors': 'getExtensionNavItems=()=>[]',
    'branding/service': "getBranding=()=>({appName:'Nordklart'})",
    'sandbox/ensure-agent': 'ensureSandboxAgentProfile=()=>{}',
    worklist: 'countPendingOperations=()=>0,countUnbookedTransactions=()=>0',
    'auth/platform': "PLATFORM_ROLES=['platform_admin']",
    'platform/entitlements':
      'checkFeatureAccess=async()=>({allowed:true}),listCompanyFeatureAccess=async()=>[]',
    'year-end/period-access': 'hasActiveOneTimePurchase=()=>false',
    'agent/availability': 'isAiConfigured=()=>false',
    recapt: 'clearRecaptIdentity=()=>{}',
    'company/actions': "switchCompany=async()=>({error:'Byte nekades'})",
    'agency/commercial': "AGENCY_ADMIN_ROLES=['agency_owner']",
    'email/invite-templates': "AGENCY_INVITE_ROLE_LABELS={accountant:'Redovisningskonsult'}",
  }))
    file('lib/' + path + '.ts', 'export const ' + body)
  file(
    'lib/supabase/server.ts',
    `
   import {readFileSync,writeFileSync} from 'node:fs'
   export async function createClient(){
   const state=JSON.parse(readFileSync('prefs.json','utf8')), role=state.role,active=state.active_company_id
   const companies=active?['A','B'].map(id=>({id,name:'Bolag '+id,entity_type:'aktiebolag'})):[]
   const accessible=companies.map(c=>({
     company_id:c.id, company_name:c.name, entity_type:c.entity_type, access_source:'direct',
     effective_role:{owner:'company_owner',admin:'company_admin',viewer:'read_only'}[role],
     can_read:true, can_write:role!=='viewer',
   }))
   const tables={
   profiles:[{id:'me',full_name:'Kim'},{id:'other',full_name:'Sanna'}],
   user_preferences:[state],
   companies,
   agency_members:state.agency?[{id:'a',agency_id:'firm',status:'active',role:'agency_owner',user_id:'me',agencies:{name:'Byrå Alfa'}},{id:'b',agency_id:'firm',status:'active',role:'accountant',user_id:'other'}]:[],
   platform_roles:state.platform?[{user_id:'me',role:'platform_admin',revoked_at:null}]:[]
   }
   return {auth:{getUser:async()=>({data:{user:{id:'me'}}})},
   rpc(name,args) {
     if(name==='agency_client_context'){
       if(!active||!state.agency)return {data:[],error:null}
       const workspace={...state,active_agency_id:state.active_agency_id??null,company_access:{...accessible.find(r=>r.company_id===active),agency_id:null,can_review:false,can_manage_company:role==='owner',can_manage_agency:false,can_manage_platform:false}}
       const actor=this.rpc('dashboard_user_context',{}).data[0]
       const navigation=this.rpc('agency_navigation',{...args,p_company_id:active}).data[0]
       if(state.wrongSnapshot)navigation.company_id='B'
       return {data:[{workspace,actor,navigation,company:companies.find(c=>c.id===active)}],error:null}
     }
     if(name==='dashboard_user_context')return {data:[{user_id:'me',full_name:'Kim',team_id:null,team:null,can_manage_platform:!!state.platform}],error:null}
     if(name==='agency_navigation')return {data:accessible.filter(row=>row.company_id===args.p_company_id).map(row=>({company_id:row.company_id,settings:null,agent:null,unbooked:0,pending:0,features:args.p_feature_codes.map(feature_code=>({feature_code,enabled:true})),purchases:[]})),error:null}
     if(name==='agency_dashboard_summary')return {data:accessible.filter(row=>row.company_id===args.p_company_id).map(row=>({company_id:row.company_id,settings:null,agent:null,unbooked:0,pending:0})),error:null}
     if(name==='dashboard_workspace')return {data:[{...state,user_id:'me',company_access:accessible.find(row=>row.company_id===active)??null}],error:null}
     if(name==='resolve_company_access')return {data:accessible.filter(row=>row.company_id===args.p_company_id)}
     if(name==='list_accessible_companies')return {
       range:(from,to)=>({data:accessible.slice(from,to+1),count:accessible.length,error:null})
     }
     throw Error('Unexpected RPC: '+name)
   },
   from(table){
   let rows=tables[table]??[]
   const q={select:()=>q,order:()=>q,limit:n=>{rows=rows.slice(0,n);return q},
   range:(from,to)=>({data:rows.slice(from,to+1),count:rows.length,error:null}),
   eq(k,v){rows=rows.filter(r=>r[k]===v);return q},is(k,v){return q.eq(k,v)},
   in(k,vs){rows=rows.filter(r=>vs.includes(r[k]));return q},
   single:async()=>({data:rows[0]}),maybeSingle:async()=>({data:rows[0]}),then(done){done({data:rows})},
   upsert:async data=>{
    if(table!=='user_preferences'||data.user_id!=='me')throw Error('wrong table/user')
    if(state.reject)return {error:{message:'unavailable'}}
    writeFileSync('prefs.json',JSON.stringify({...state,...data}));return {error:null}
   }}
   return q
   }}
   }`,
  )
  const prefs = () => JSON.parse(readFileSync(join(dest, 'prefs.json'), 'utf8'))
  const reset = (overrides = {}) =>
    file(
      'prefs.json',
      JSON.stringify({
        user_id: 'me',
        active_company_id: 'A',
        active_workspace_type: 'company',
        role: 'owner',
        agency: true,
        platform: false,
        ...overrides,
      }),
    )
  reset()
  server = spawn(
    process.execPath,
    [resolve('node_modules/next/dist/bin/next'), 'dev', '--webpack', '-H', '127.0.0.1', '-p', String(port)],
    {
      cwd: dest,
      stdio: 'inherit',
      env: { PATH: process.env.PATH, HOME: dest, NEXT_TELEMETRY_DISABLED: '1', NEXT_DISABLE_SOURCEMAPS: '1' },
    },
  )
  const url = origin + '/app'
  for (let i = 0; i < 80; i++) {
    if (server.exitCode !== null) throw Error('Next exited early')
    const response = await fetch(url).catch(() => null)
    if (response) {
      assert.equal(response.status, 200)
      break
    }
    await new Promise((r) => setTimeout(r, 250))
  }
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' })
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(20000)
  const errors = []
  page.on('pageerror', (err) => {
    errors.push(err.message)
    console.error(err.message)
  })
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === origin ? r.continue() : r.abort()))
  const button = (name) => page.getByRole('button', { name })
  const link = (name) => page.getByRole('link', { name, exact: true })
  const dialog = page.getByRole('dialog', { name: 'Huvudmeny' })
  const opener = button('Öppna meny')
  async function open() {
    await opener.click()
    await dialog.waitFor()
  }
  async function switchTo(type, name, path) {
    await open()
    await button(name).press('Enter')
    await page.waitForURL(origin + path)
    await page.getByRole('heading', { name: 'Test ' + path.slice(1), exact: true }).waitFor()
    assert.equal(await dialog.count(), 0)
    assert.equal(prefs().active_workspace_type, type)
    assert.equal(prefs().active_company_id, 'A')
    console.log('PASS switch', type)
  }
  async function team() {
    await page.getByText('Byrå Alfa · 2 aktiva medarbetare', { exact: true }).waitFor()
    const rows = await page.locator('main li').allTextContents()
    assert.deepEqual(rows, ['Kim (du)byråägare', 'SannaRedovisningskonsult'])
    assert.equal(await dialog.count(), 0)
  }
  await page.goto(url)
  await switchTo('agency', /Byråarbetsyta/, '/agency')
  assert.equal(prefs().active_agency_id, 'firm')
  await open()
  await link('Team').click()
  await team()
  await page.reload()
  await team()
  await page.goBack()
  await page.waitForURL(origin + '/agency')
  await switchTo('company', /Bolagsarbetsyta/, '/app')
  reset({ platform: true, role: 'admin', agency: false })
  await page.reload()
  await switchTo('platform', /Platform admin/, '/platform')
  await switchTo('company', /Bolagsarbetsyta/, '/app')
  reset({ active_company_id: null, active_workspace_type: 'agency' })
  await page.goto(origin + '/agency/team')
  await team()
  await open()
  for (const name of ['Byråöversikt', 'Kunder', 'Team']) assert.equal(await link(name).count(), 1, name)
  assert.equal(await link('Rapporter').count(), 0)
  console.log('PASS team direct URL, click, reload, history and no company')
  reset({ agency: false, role: 'viewer' })
  await page.goto(url)
  for (const mode of ['Escape', 'click', 'close']) {
    await open()
    assert.equal(await button(/Byråarbetsyta|Platform admin/).count(), 0)
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press('Tab')
      assert(await page.evaluate(() => !!document.activeElement?.closest('[role=dialog]')))
    }
    if (mode === 'Escape') await page.keyboard.press('Escape')
    else if (mode === 'click') await page.mouse.click(380, 200)
    else await button('Stäng meny').click()
    await page.waitForFunction(() => document.activeElement?.ariaLabel === 'Öppna meny')
  }
  reset({ reject: true })
  await page.reload()
  await open()
  await button(/Byråarbetsyta/).click()
  await dialog
    .getByRole('alert')
    .filter({ hasText: /Kunde inte byta/ })
    .waitFor()
  assert.equal(new URL(page.url()).pathname, '/app')
  assert.equal(prefs().active_workspace_type, 'company')
  console.log('PASS reader, keyboard, backdrop and rejected switch')
  await page.keyboard.press('Escape')
  await open()
  await link('Redovisningsbyrå').click()
  await page.getByRole('heading', { name: 'Test agency', exact: true }).waitFor()
  await open()
  assert.equal(await link('Team').count(), 1, 'Team after client-side link to agency')
  await page.keyboard.press('Escape')
  await page.goBack()
  await page.waitForURL(url)
  await open()
  assert.equal(await link('Redovisningsbyrå').count(), 1)
  await button(/Bolag A/).click()
  const other = page.getByRole('option', { name: 'Bolag B' })
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-selected') === 'true')
  await page.keyboard.press('ArrowDown')
  assert(await other.evaluate((el) => document.activeElement === el))
  await other.click({ timeout: 3500 })
  assert.equal(await dialog.count(), 1)
  await dialog.getByText(/Byte nekades/).waitFor({ timeout: 3000 })
  await page.keyboard.press('Escape')
  await dialog.getByRole('listbox').waitFor({ state: 'detached' })
  assert.equal(await dialog.count(), 1)
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => document.activeElement?.ariaLabel === 'Öppna meny')
  assert.deepEqual(errors, [])
  console.log('PASS client navigation and failed company switch inside menu')
  reset({ active_workspace_type: 'agency', active_agency_id: 'firm', wrongSnapshot: true })
  await page.goto(origin + '/agency/clients')
  await page.getByRole('alert').filter({ hasText: 'Inloggningstjänsten' }).waitFor()
  assert.equal(await opener.count(), 0)
  assert.equal(prefs().active_company_id, 'A')
  reset({ active_workspace_type: 'agency', active_agency_id: 'firm' })
  await page.locator('body[data-ready=true]').waitFor()
  await Promise.all([page.waitForEvent('load'), button('Försök igen').click()])
  await page.locator('body[data-ready=true]').waitFor()
  await page.getByRole('heading', { name: 'Test agency/clients', exact: true }).waitFor()
  await open()
  assert.equal(await link('Team').count(), 1)
  await page.keyboard.press('Escape')
  assert.deepEqual(errors, [])
  console.log('PASS directory rejects another company, then reloads the verified agency menu')
} finally {
  await browser?.close()
  if (server && server.exitCode === null) {
    server.kill('SIGTERM')
    await new Promise((r) => server.once('exit', r))
  }
  rmSync(dest, { recursive: true, force: true })
}
