// Run from repository root with CHROMIUM set to a local Chromium executable.
// Real UI, translation strings, validation, GET and PUT. Local settings store.
// Tax deadline generation and external connections are intentionally excluded.
const { build } = require('esbuild')
const assert = require('node:assert/strict')
const { chromium } = require('playwright')

async function bundle(platform, entry, filter, stub) {
  const result = await build({
    bundle: true,
    write: false,
    jsx: 'automatic',
    platform,
    ...(platform === 'node'
      ? { format: 'cjs', packages: 'external' }
      : { define: { 'process.env.NODE_ENV': '"production"' } }),
    stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: entry },
    plugins: [
      {
        name: 'local',
        setup(b) {
          b.onResolve({ filter }, (args) => ({ path: args.path, namespace: 'stub' }))
          b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ resolveDir: process.cwd(), contents: stub }))
        },
      },
    ],
  })
  return result.outputFiles[0].text
}

async function run() {
  const api = { exports: {} }
  const server = await bundle(
    'node',
    "export {GET,PUT} from '@/app/api/settings/route'",
    /^@\/lib\/(api\/with-route-context|tax\/deadline-generator)$/,
    'export const withRouteContext=(_,fn)=>fn,didTaxFieldsChange=()=>false,regenerateTaxDeadlinesForUser=async()=>{}',
  )
  new Function('module', 'require', server)(api, require)
  const js = await bundle(
    'browser',
    `
 import {createRoot} from 'react-dom/client'
 import {TaxSettingsContent} from '@/components/settings/sections/TaxSettingsContent'
 createRoot(document.body).render(<TaxSettingsContent/>)
 `,
    /^(next\/navigation|next-intl|@\/contexts\/CompanyContext|@\/lib\/(hooks\/use-can-write|supabase\/client|extensions\/_generated\/enabled-extensions)|@\/components\/(ui\/use-toast|settings\/SkatteverketConnectPanel))$/,
    `
 import {createTranslator} from 'use-intl/core'
 import messages from './messages/sv.json'
 const tr = new Map(),router={}
 export const useTranslations=namespace=>{
 if(!tr.has(namespace))tr.set(namespace,createTranslator({namespace,locale:'sv',timeZone:'Europe/Stockholm',messages}))
 return tr.get(namespace)}
 const db={auth:{getUser:async()=>({data:{user:{id:'user'}}})},from:()=>db,select:()=>db,eq:()=>db,single:async()=> (await fetch('/api/settings')).json()}
 export const createClient=()=>db,useRouter=()=>router,useSearchParams=()=>new URLSearchParams(location.search),
 useCompany=()=>({company:{id:'company'}}),useCanWrite=()=>({canWrite:true}),useToast=()=>({toast:console.error}),
 ENABLED_EXTENSION_IDS=new Set(),SkatteverketConnectPanel=()=>null
 `,
  )
  const row = {
    company_id: 'company',
    entity_type: 'aktiebolag',
    vat_registered: false,
    preliminary_tax_monthly: null,
    f_skatt: false,
    pays_salaries: false,
    fiscal_year_start_month: 1,
  }
  const ctx = {
    companyId: 'company',
    user: { id: 'user' },
    supabase: {
      from(name) {
        assert.equal(name, 'company_settings')
        let changes
        return {
          select() {
            return this
          },
          eq(k, v) {
            assert.equal(row[k], v)
            return this
          },
          update(data) {
            changes = data
            return this
          },
          single() {
            return { data: { ...row } }
          },
          maybeSingle() {
            Object.assign(row, changes)
            return this.single()
          },
        }
      },
    },
  }
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' })
  try {
    const context = await browser.newContext()
    context.setDefaultTimeout(7500)
    const origin = 'http://local.invalid'
    await context.route('**/*', async (route) => {
      const req = route.request()
      if (req.url() === origin + '/settings/tax')
        return route.fulfill({
          contentType: 'text/html',
          body: '<!doctype html><body><script src="/ui.js"></script></body>',
        })
      if (req.url() === origin + '/ui.js') return route.fulfill({ contentType: 'text/javascript', body: js })
      if (req.url() !== origin + '/api/settings') return route.abort()
      const method = req.method()
      const res = await api.exports[method](
        new Request(req.url(), {
          method,
          headers: { 'content-type': 'application/json' },
          body: req.postData(),
        }),
        ctx,
      )
      return route.fulfill({ status: res.status, contentType: 'application/json', body: await res.text() })
    })
    const first = await context.newPage(),
      second = await context.newPage()
    for (const page of [first, second]) {
      page.on('pageerror', console.error)
      await page.goto(origin + '/settings/tax')
      await page.waitForSelector('#tax_contact_name')
    }
    async function save() {
      const response = first.waitForResponse((r) => r.request().method() === 'PUT')
      await first.locator('button[type=submit]').click()
      const res = await response
      assert.equal(res.status(), 200, await res.text())
      return res.request().postDataJSON()
    }
    await first.fill('#tax_contact_name', 'Kontakt Ett')
    await save()
    await second.reload()
    assert.equal(await second.inputValue('#tax_contact_name'), 'Kontakt Ett')
    assert.equal(row.preliminary_tax_monthly, null)
    const values = {
      tax_contact_name: 'Kontakt Två',
      tax_contact_email: 'test@example.invalid',
      tax_contact_phone: '0701234567',
      vat_number: 'SE556000000101',
      vat_deduction_percent: 85,
    }
    const flags = {
      f_skatt: true,
      vat_registered: true,
      voluntary_vat_rental: true,
      vat_base_over_40m: true,
      pays_salaries: true,
    }
    for (const name of Object.keys(flags)) await first.click('#' + name)
    for (const [name, value] of Object.entries(values)) await first.fill('#' + name, String(value))
    for (const [i, index] of [0, 1, 6].entries()) {
      await first.getByRole('combobox').nth(i).click()
      await first.getByRole('option').nth(index).click()
    }
    for (const amount of [1234, null, 0, 123.45]) {
      await first.fill('#preliminary_tax_monthly', String(amount ?? ''))
      const saved = await save()
      const expected = {
        ...flags,
        ...values,
        moms_period: 'monthly',
        periodisk_sammanstallning_period: 'quarterly',
        fiscal_year_start_month: 7,
        preliminary_tax_monthly: amount,
      }
      assert.deepEqual(saved, expected)
      await second.reload()
      await second.waitForSelector('#tax_contact_name')
      for (const [name, value] of Object.entries(expected)) {
        assert.equal(row[name], value, name)
        assert.equal(await second.inputValue('[name="' + name + '"]'), String(value ?? ''), name)
      }
    }
    console.log('F169 PASS contact then 14 fields in two tabs, monthly tax 1234, blank, 0, 123.45')
  } finally {
    await browser.close()
  }
}
run().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
