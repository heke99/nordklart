// node tests/audit/responsive-next.mjs [--faq]
// Disposable Next app with actual intercepted and full-page routes. Only synthetic session and data.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync, cpSync, rmSync, symlinkSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { createServer } from 'node:net'
import { run } from './responsive-run.mjs'
const dest = mkdtempSync(join(tmpdir(), 'nk-responsive-'))
const addr = createServer()
await new Promise((r) => addr.listen(0, '127.0.0.1', r))
const port = addr.address().port
await new Promise((r) => addr.close(r))
const origin = 'http://127.0.0.1:' + port
let server
function file(path, body) {
  const target = join(dest, path)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, body)
}
try {
  symlinkSync(resolve('node_modules'), join(dest, 'node_modules'), 'dir')
  for (const path of [
    'lib',
    'components',
    'extensions',
    'types',
    'messages',
    'app/globals.css',
    'postcss.config.mjs',
  ])
    cpSync(path, join(dest, path), { recursive: true })
  for (const path of [
    'settings/assistant/page.tsx',
    'settings/layout.tsx',
    '@settingsModal',
    'articles/[id]/page.tsx',
    'agency/clients/page.tsx',
    'bookkeeping/[id]/page.tsx',
    'reports/[slug]/page.tsx',
    'salary/employees/page.tsx',
    'skattekonto/page.tsx',
    'platform/companies/[companyId]/page.tsx',
    'platform/skatteverket/page.tsx',
  ])
    cpSync('app/(dashboard)/' + path, join(dest, 'app', path), { recursive: true })
  file('package.json', JSON.stringify({ name: 'responsive-test', private: true }))
  file(
    'next.config.mjs',
    'export default {devIndicators:false,onDemandEntries:{maxInactiveAge:600000,pagesBufferLength:24},experimental:{cpus:1}}',
  )
  file('tsconfig.json', JSON.stringify({ compilerOptions: { paths: { '@/*': ['./*'] }, jsx: 'react-jsx' } }))
  file('app/intl.tsx', "'use client';export { NextIntlClientProvider } from 'next-intl'")
  file(
    'app/layout.tsx',
    `
import './globals.css'
import {cookies} from 'next/headers'
import {NextIntlClientProvider} from './intl'
import {MainContainer} from '@/components/dashboard/MainContainer'
import sv from '@/messages/sv.json'
import en from '@/messages/en.json'
export default async function Layout({children,settingsModal}){
 const jar=await cookies()
 const locale=jar.get('locale')?.value==='en'?'en':'sv'
 const user=jar.get('fixture')?.value
 return <html lang={locale}><body>{user==='member'?<NextIntlClientProvider locale={locale} messages={locale==='en'?en:sv} timeZone="Europe/Stockholm">
 <main className="safe-area-main-padding md:!pb-0 md:pl-64"><MainContainer companyId="demo">{children}</MainContainer></main>{settingsModal}
 </NextIntlClientProvider>:<p>Sign in</p>}</body></html>
}`,
  )
  file(
    'app/salary/page.tsx',
    'import Link from "next/link";export default function Page(){return <Link href="/settings/assistant">Assistant</Link>}',
  )
  file('app/(dashboard)/settings/billing/page.tsx', 'export default function Page(){return null}')
  file(
    'components/settings/sections/index.ts',
    "import {AssistantSettingsContent} from './AssistantSettingsContent'; export const SETTINGS_SECTIONS={assistant:AssistantSettingsContent}",
  )
  file(
    'components/agent/AgentSheetProvider.tsx',
    'export const useAgentSheet=()=>({identity:{isVerified:true}})',
  )
  file(
    'contexts/CompanyContext.tsx',
    'const company={id:"demo",name:"Demo",entity_type:"aktiebolag"}; export const useCompany=()=>({company,companyId:company.id});export const useCompanyOptional=useCompany',
  )
  file('lib/hooks/use-can-write.ts', 'export const useCanWrite=()=>({canWrite:true})')
  file('lib/company/actions.ts', 'export const switchCompany=async()=>({})')
  file('lib/agency/commercial.ts', 'export const AGENCY_ADMIN_ROLES=["agency_owner"]')
  file('lib/access/company.ts', 'export const listAccessibleCompanies=async()=>[]')
  file('lib/auth/platform.ts', 'export const requirePlatformRole=async()=>({role:"platform_admin"})')
  file('lib/skatteverket/sysorg.ts', 'export const getSkvConfigStatus=()=>({checks:[],environment:"test"})')
  file(
    'lib/platform/company-detail.ts',
    'export const getPlatformCompanyDetail=async()=>({company:{id:"demo",name:"LångtFöretagsnamn".repeat(7),entity_type:"aktiebolag",workspace_kind:"company",active_member_count:2,member_count:2},planVersions:[],subscriptions:[],users:[],grants:[],integrityIssues:[]})',
  )
  const actions = readFileSync('app/(dashboard)/platform/companies/[companyId]/page.tsx', 'utf8').match(
    /\b\w+From(?:Company)?CardAction\b/g,
  )
  file(
    'app/platform/companies/[companyId]/actions.ts',
    "'use server';" +
      [...new Set(actions)].map((name) => 'export async function ' + name + '(){}').join('\n'),
  )
  file(
    'lib/supabase/server.ts',
    `
const clients=Array.from({length:100},(_,i)=>({agency_id:"a",id:String(i),company_id:String(i),company_name:i+"Långtkundnamn".repeat(8),status:"active",bank_status:"not_connected",vat_status:"needs_attention",year_end_status:"not_started"}))
export function createClient(){
 return {auth:{getUser:async()=>({data:{user:{id:"member"}}})},from(name){
 const data=name==="agency_members"?[{agency_id:"a",role:"agency_owner",agencies:{name:"Byrå",company_id:"a"}}]:clients
 const q={count:0,data,select:()=>q,eq:()=>q,in:()=>q,order:()=>q,range:(a,b)=>({data:data.slice(a,b+1)})}
 return q}}
}
export const createServiceClient=createClient`,
  )
  server = spawn(
    process.execPath,
    [resolve('node_modules/next/dist/bin/next'), 'dev', '--webpack', '-H', '127.0.0.1', '-p', String(port)],
    {
      cwd: dest,
      stdio: 'inherit',
      env: { PATH: process.env.PATH, HOME: dest, NEXT_TELEMETRY_DISABLED: '1', NEXT_DISABLE_SOURCEMAPS: '1' },
    },
  )
  const url = origin + '/salary'
  for (let i = 0; i < 80; i++) {
    if (server.exitCode !== null) throw Error('Next exited early')
    const response = await fetch(url).catch(() => null)
    if (response) {
      assert.equal(response.status, 200)
      assert.ok((await response.text()).includes('Sign in'))
      break
    }
    await new Promise((r) => setTimeout(r, 250))
  }
  await run(origin, ['sv', 'en'], process.argv.includes('--faq'))
} finally {
  if (server && server.exitCode === null) {
    server.kill('SIGTERM')
    await new Promise((r) => server.once('exit', r))
  }
  rmSync(dest, { recursive: true, force: true })
}
