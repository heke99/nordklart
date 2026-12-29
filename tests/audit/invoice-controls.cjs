// Run from repo root with CHROMIUM and NK_CSS_DIR pointing to Chromium
// and the Next build's .next/static/chunks. No real API or provider calls.
const { build } = require('esbuild')
const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const fs = require('node:fs')
const path = require('node:path')
const cssDir = process.env.NK_CSS_DIR || '.next/static/chunks'
const css = fs
  .readdirSync(cssDir)
  .filter((f) => f.endsWith('.css'))
  .map((f) => fs.readFileSync(path.join(cssDir, f), 'utf8'))
  .join('\n')
assert(css.length)
async function run() {
  const script = await build({
    bundle: true,
    write: false,
    jsx: 'automatic',
    platform: 'browser',
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [
      {
        name: 'mock',
        setup(b) {
          b.onResolve(
            {
              filter:
                /^(next\/|next-intl|@\/contexts\/CompanyContext|@\/lib\/(hooks\/use-can-write|supabase\/client|api\/load-register)|@\/components\/(common|customers|agent)\/|@\/components\/bookkeeping\/(AccountCombobox|AccrualPeriodControl|Correction|Recordate|JournalEntry)|@\/components\/invoices\/(BankDetailsSetupDialog|FirstInvoiceLogoPrompt|InvoiceReviewContent)|@\/components\/ui\/(use-toast|account-number|confirmation-dialog)|\.\/(AddAccountDialog|EditAccountDialog))/,
            },
            (args) => ({ path: args.path, namespace: 'mock' }),
          )
          b.onLoad({ filter: /.*/, namespace: 'mock' }, (args) => ({
            resolveDir: process.cwd(),
            contents: `
 import React from 'react'
 import {createTranslator} from 'use-intl/core'
 import messages from './messages/sv.json'
 const tr = new Map()
 export const useTranslations=namespace=>{
 if(!tr.has(namespace))tr.set(namespace,createTranslator({namespace,locale:'sv',timeZone:'Europe/Stockholm',messages}))
 return tr.get(namespace)}
 export default ${args.path === 'next/link' ? '"a"' : '()=>null'}
 const db={from:()=>db,select:()=>db,eq:()=>db,single:async()=>({data:{vat_registered:true,bankgiro:'123'}})}
 export const createClient=()=>db, loadRegister=async what=>what==='customers'?window.customers:[],
 useLocale=()=>'sv',useRouter=()=>({push:url=>location.href=url,replace:url=>location.replace(url)}),useSearchParams=()=>new URLSearchParams(location.search),usePathname=()=>location.pathname,
 useCompanyOptional=()=>null,useCompany=()=>({company:{id:'A'}}),useCanWrite=()=>({canWrite:true}),useToast=()=>({toast:data=>window.toasts.push(data)}),
 ConfirmationDialog=()=>null,BankDetailsSetupDialog=()=>null,InvoiceReviewContent=()=>null,FirstInvoiceLogoPrompt=()=>null,
 AddAccountDialog=()=>null,EditAccountDialog=()=>null,AccountNumber=()=>null,useSourceTypeLabels=()=>({})
 `,
          }))
        },
      },
    ],
    stdin: {
      resolveDir: process.cwd(),
      loader: 'tsx',
      contents: `
import {createRoot} from 'react-dom/client'
import Editor from '@/components/invoices/InvoiceEditor'
import Finance from '@/components/invoices/InvoiceFinancingDialog'
import List from '@/app/(dashboard)/customers/page'
import Detail from '@/app/(dashboard)/customers/[id]/page'
import Entry from '@/app/(dashboard)/bookkeeping/[id]/page'
import Accounts from '@/components/bookkeeping/ChartOfAccountsManager'
const params=Promise.resolve({id:'c'})
const root=createRoot(document.body)
const render=()=>root.render(({
'/customers':<List/>, '/customers/c':<Detail params={params}/>,
'/entry':<Entry params={params}/>, '/accounts':<Accounts/>, '/edit':<Editor/>,
'/finance':<Finance invoiceId="i" open={true} canWrite={true} onOpenChange={()=>{}}/>
})[location.pathname])
const replace=history.replaceState.bind(history)
history.replaceState=(...args)=>{replace(...args);render()}
render()`,
    },
  })
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
  try {
    for (const width of [390, 1250]) {
      for (const test of [vat, list, notes, chart, finance]) {
        if (process.env.ONLY && !process.env.ONLY.includes(test.name)) continue
        const page = await browser.newPage({ viewport: { width, height: 900 } })
        page.setDefaultTimeout(20000)
        page.on('pageerror', (err) => console.error(test.name, err.message))
        await page.route('**/*', (r) => {
          const p = new URL(r.request().url()).pathname
          if (p === '/test.js')
            return r.fulfill({ contentType: 'text/javascript', body: script.outputFiles[0].text })
          if (p === '/test.css') return r.fulfill({ contentType: 'text/css', body: css })
          if (r.request().resourceType() !== 'document') return r.abort()
          return r.fulfill({
            contentType: 'text/html',
            body: '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/test.css"><body><script src="/test.js"></script>',
          })
        })
        await page.addInitScript(() => {
          window.toasts = []
          window.calls = []
          window.customers = ['Anders AB', 'Export', 'EU'].map((name, i) => ({
            name,
            id: ['c', 'd', 'e'][i],
            customer_type: ['swedish_business', 'non_eu_business', 'eu_business'][i],
            vat_number_validated: i === 2,
            created_at: '2026-03-15',
            invoices: [],
          }))
          const make = (status, recourse, until) => ({
            status,
            id: 'a',
            recourse,
            offers: [
              {
                status: status === 'paid_out' ? 'accepted' : 'open',
                payout_amount: 990,
                fee_amount: 10,
                fee_percent: 1,
                valid_until: until,
                recourse,
              },
            ],
          })
          let app = make('offer_created', true, '2020-03-24T11:00:00Z')
          window.fetch = async (url, opt = {}) => {
            const body = opt.body ? JSON.parse(opt.body) : {}
            window.calls.push({ url, method: opt.method, body })
            const ok = (data) => Response.json({ data })
            if (url.includes('financing')) {
              if (url.endsWith('/cancel')) app = { id: 'a', status: 'cancelled' }
              else if (url.endsWith('/accept')) app = make('paid_out', app.recourse)
              else if (opt.method === 'POST')
                app = make('offer_created', body.recourse, '2099-01-15T23:15:00Z')
              return ok({ readiness: 'sandbox_ready', eligible: true, issues: [], application: app })
            }
            if (url.includes('/customers/')) return ok(customers[0])
            if (url.endsWith('/chain'))
              return ok({
                entry: {
                  id: 'j',
                  status: 'draft',
                  entry_date: '2026-02-01',
                  description: 'Verifikat',
                  notes: 'Original',
                  source_type: 'manual',
                  lines: [],
                },
                chain: [],
              })
            if (url.endsWith('/notes'))
              return body.notes === 'Fel' ? Response.json({ error: 'Borttagen' }, { status: 404 }) : ok({})
            if (opt.method === 'DELETE')
              return Response.json(
                { error: 'Kontot används i utkast. Byt konto i utkasten eller inaktivera kontot.' },
                { status: 400 },
              )
            if (url.includes('accounts?active'))
              return ok([
                {
                  id: 'a',
                  account_class: 3,
                  account_number: '3999',
                  is_active: true,
                  account_name: 'Testkonto',
                  account_type: 'income',
                },
              ])
            return ok([])
          }
        })
        try {
          await test(page, width)
          console.log('PASS', width, test.name)
        } catch (err) {
          console.error(
            'FAIL',
            width,
            test.name,
            String(err).slice(0, 490),
            (await page.locator('body').innerText()).slice(0, 450),
          )
          process.exitCode = 1
        }
        await page.close()
      }
    }
  } finally {
    await browser.close()
  }
}
const go = (page, path) => page.goto('http://local.invalid/' + path)
const btn = (page, name) => page.getByRole('button', { name, exact: true })
async function list(page, width) {
  await go(page, 'customers?sort=name&dir=desc&archived=1')
  const input = page.getByPlaceholder('Sök kunder')
  await input.fill('Anders')
  await page.waitForFunction(() => location.search.includes('q=Anders'))
  assert.equal(await input.inputValue(), 'Anders')
  await page.getByText('Anders AB', { exact: true }).filter({ visible: true }).first().click()
  const back = page.getByText('Tillbaka till kunder')
  await back.waitFor()
  const del = btn(page, 'Ta bort')
  const box = await del.boundingBox()
  assert(box.x >= 0 && box.x + box.width <= width)
  await del.click()
  await page.getByRole('dialog').waitFor()
  await page.keyboard.press('Escape')
  await back.click()
  await input.waitFor()
  assert.equal(await input.inputValue(), 'Anders')
  assert.equal(new URL(page.url()).search, '?sort=name&dir=desc&archived=1&q=Anders')
  await page.getByText('Anders AB', { exact: true }).filter({ visible: true }).first().waitFor()
  const active = page.locator('a[href="/customers?sort=name&dir=desc&q=Anders"]')
  await active.click()
  await input.waitFor()
  assert.equal(await input.inputValue(), 'Anders')
  assert.equal(new URL(page.url()).search, '?sort=name&dir=desc&q=Anders')
}
async function notes(page) {
  await go(page, 'entry')
  const edit = btn(page, 'Redigera anteckning')
  await edit.click()
  await page.keyboard.press('Escape')
  await edit.waitFor()
  await edit.click()
  await btn(page, 'Avbryt').click()
  await edit.click()
  await page.getByRole('textbox').fill('Fel')
  await btn(page, 'Spara anteckning').click()
  await page.waitForFunction(() => window.toasts.length === 1)
  assert.equal(await page.getByRole('textbox').inputValue(), 'Fel')
  await page.getByRole('textbox').fill('Ny text')
  await btn(page, 'Spara anteckning').click()
  await page.getByText('Ny text', { exact: true }).waitFor()
}
async function chart(page) {
  await go(page, 'accounts')
  await page.getByRole('textbox').fill('3999')
  page.on('dialog', (d) => d.accept())
  await btn(page, 'Ta bort konto 3999').click()
  await page.waitForFunction(() => window.toasts[0]?.title.includes('används i utkast'))
}
async function finance(page) {
  for (const loan of [true, false]) {
    await go(page, 'finance')
    await page.getByText(/Testläge. Ansökan/).waitFor()
    assert.equal(await btn(page, 'Acceptera erbjudandet').count(), 0)
    await btn(page, 'Avsluta utgången ansökan').click()
    assert(await btn(page, 'Ansök om finansiering').isDisabled())
    await page.getByRole('radio', { name: loan ? /Belåning/ : /Försäljning/ }).check()
    await btn(page, 'Ansök om finansiering').click()
    await page.getByText(/2099-01-16/).waitFor()
    await btn(page, 'Acceptera erbjudandet').click()
    await page.getByText(loan ? /Kundfordran är pantsatt/ : /Kundfordran är överlåten/).waitFor()
    assert.equal(
      await page.evaluate(
        () => window.calls.find((c) => c.method === 'POST' && c.url.endsWith('/financing')).body.recourse,
      ),
      loan,
    )
  }
}
async function vat(page) {
  await go(page, 'edit')
  const row = (i) => page.locator('#invoice-' + i + '-vat')
  const pick = async (trigger, label) => {
    await trigger.click()
    await page.getByRole('option', { name: label, exact: true }).click()
  }
  const customer = page.getByRole('combobox', { name: 'Kund', exact: true })
  await row(0).waitFor()
  assert(await row(0).isDisabled())
  await row(0).click({ force: true })
  assert.equal(await page.getByRole('listbox').count(), 0)
  await pick(customer, 'Anders AB')
  await btn(page, 'Lägg till rad').click()
  await pick(row(0), '12%')
  await pick(row(1), '6%')
  assert.equal(await row(0).innerText(), '12%')
  assert.equal(await row(1).innerText(), '6%')
  for (const i of [0, 1]) await page.locator('#invoice-' + i + '-unit_price').fill('100')
  await page
    .getByText(/^218\s+kr$/)
    .first()
    .waitFor()
  await pick(customer, 'Export')
  for (const i of [0, 1]) {
    assert(await row(i).isDisabled())
    assert.match(await row(i).innerText(), /0%/)
  }
  await btn(page, 'Lägg till rad').click()
  await page.locator('#invoice-2-unit_price').fill('100')
  await page
    .getByText(/^300\s+kr$/)
    .first()
    .waitFor()
  await pick(customer, 'EU')
  for (const i of [0, 1, 2]) {
    assert(await row(i).isDisabled())
    assert.match(await row(i).innerText(), /omvänd/)
  }
  await pick(customer, 'Anders AB')
  await page
    .getByText(/^343\s+kr$/)
    .first()
    .waitFor()
  for (const [i, rate] of ['12%', '6%', '25%'].entries()) {
    assert.equal(await row(i).innerText(), rate)
    assert.equal(await row(i).getAttribute('aria-label'), 'Moms, rad ' + (i + 1))
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
