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
const dest = mkdtempSync(join(tmpdir(), 'nk-bankgiro-'))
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
  for (const path of [
    'components/nordklart/NordklartShell.tsx',
    'lib/utils.ts',
    'lib/bankgiro/provider-module.ts',
    'lib/platform/entitlements.ts',
    'lib/platform/feature-codes.ts',
    'lib/navigation/feature-access-routing.ts',
    ...['input', 'button', 'label', 'badge', 'textarea'].map((n) => 'components/ui/' + n + '.tsx'),
  ])
    cpSync(path, join(dest, path))
  cpSync('app/(dashboard)/payments/bankgiro', join(dest, 'app/payments/bankgiro'), { recursive: true })
  file('package.json', JSON.stringify({ name: 'bankgiro-test', private: true }))
  file('next.config.mjs', 'export default {devIndicators:false,experimental:{cpus:1}}')
  file('tsconfig.json', JSON.stringify({ compilerOptions: { paths: { '@/*': ['./*'] }, jsx: 'react-jsx' } }))
  file(
    'app/layout.tsx',
    'export default function Layout({children}){return <html lang="sv"><body>{children}</body></html>}',
  )
  file('lib/company/context.ts', "export const getActiveCompanyId=async()=> 'company'")
  file(
    'lib/supabase/server.ts',
    `
 import {readFileSync,writeFileSync,existsSync} from 'node:fs'
 const path='application.json'
 const read=()=>existsSync(path)?JSON.parse(readFileSync(path,'utf8')):null
 export async function createClient(){
 return {auth:{getUser:async()=>({data:{user:{id:'user'}}})},
 from(table){
 const current=read()
 const q={select:()=>q,eq:()=>q,in:()=>q,order:()=>q,limit:()=>q,
 then(resolve){return resolve({data:table==='payment_providers'?[{id:'p',name:'Testpartner'}]:table==='bankgiro_applications'&&current?[current]:[]})}}
 return q},
 async rpc(method,p){
 if(p.p_company_id!=='company')throw Error('wrong company')
 if(method==='company_feature_access')return {data:[{allowed:p.p_feature_code==='bankgiro.application',source_type:'subscription_item'}]}
 const old=read()
 if(p.p_provider_id!=='p'||(old?(method!=='resume_bankgiro_draft'||p.p_draft_id!==old.id||p.p_updated_at!==old.updated_at):method!=='request_bankgiro_application'))return {error:{code:'P0002'}}
 writeFileSync(path,JSON.stringify({id:'application',updated_at:new Date().toISOString(),status:p.p_status,provider_id:p.p_provider_id,
 expected_monthly_volume:p.p_expected_monthly_volume,use_case:p.p_use_case,beneficial_owners:p.p_beneficial_owners,company_questions:p.p_company_questions}))
 return {data:'application'}
 }}
 }`,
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
  const url = origin + '/payments/bankgiro'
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
  const page = await browser.newPage()
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === origin ? r.continue() : r.abort()))
  page.setDefaultTimeout(20000)
  const errors = []
  page.on('pageerror', (err) => {
    errors.push(err.message)
    console.error(err.message)
  })
  await page.goto(url)
  await page.getByText('Ny Bankgiroansökan', { exact: true }).waitFor()
  const data = () => JSON.parse(readFileSync(join(dest, 'application.json'), 'utf8'))
  await page.focus('#provider_id')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Tab')
  assert.equal(await page.evaluate(() => document.activeElement.id), 'expected_monthly_volume')
  await page.keyboard.type('12 345,67')
  await page.fill('#beneficial_owner_name', 'Anna Test')
  await page.fill('#company_activity', 'Testbutik')
  await page.fill('#use_case', 'Inbetalningar')
  await page.getByRole('button', { name: 'Spara utkast' }).press('Enter')
  await page.locator('input[name=draft_id]').waitFor({ state: 'attached' })
  await page.getByText(/Utkastet är sparat/).waitFor()
  assert.equal(data().status, 'draft')
  await page.reload()
  assert.equal(await page.inputValue('#expected_monthly_volume'), '12345.67')
  assert.equal(await page.inputValue('#beneficial_owner_name'), 'Anna Test')
  assert.equal(await page.inputValue('#use_case'), 'Inbetalningar')
  await page.fill('#expected_monthly_volume', '987,65')
  const submit = page.getByRole('button', { name: /Lämna till Nordklart/ })
  await submit.click()
  await page.getByText('Aktiv ansökan finns').waitFor()
  await page.getByText(/Ansökan har lämnats till Nordklart/).waitFor()
  assert.equal(await page.getByRole('link', { name: 'Påbörja ansökan' }).count(), 0)
  assert.equal(data().status, 'submitted')
  assert.equal(data().expected_monthly_volume, 987.65)
  assert.equal(await submit.isDisabled(), true)
  assert.deepEqual(errors, [])
  console.log('F136 PASS Next RSC keyboard, save, reload, resume, submit for review')
} finally {
  await browser?.close()
  if (server && server.exitCode === null) {
    server.kill('SIGTERM')
    await new Promise((r) => server.once('exit', r))
  }
  rmSync(dest, { recursive: true, force: true })
}
