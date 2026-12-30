// From repo root run CHROMIUM=/usr/bin/chromium node tests/audit/invoice-editor.cjs
// The real editor and its keyboard handlers, with two failed PATCH responses and a successful retry.
const { build } = require('esbuild')
const assert = require('node:assert/strict')
const { chromium } = require('playwright')
;(async () => {
  const script = await build({
    bundle: true,
    write: false,
    jsx: 'automatic',
    platform: 'browser',
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [
      {
        name: 'mock',
        setup(build) {
          build.onResolve(
            {
              filter:
                /^(next\/|next-intl|@\/contexts\/CompanyContext|@\/lib\/(hooks\/use-can-write|supabase\/client|api\/load-register)|@\/components\/(common|customers|agent|bookkeeping)\/|@\/components\/invoices\/(BankDetailsSetupDialog|FirstInvoiceLogoPrompt|InvoiceReviewContent)|@\/components\/ui\/(use-toast|confirmation-dialog))/,
            },
            (args) => ({ path: args.path, namespace: 'mock' }),
          )
          build.onLoad({ filter: /.*/, namespace: 'mock' }, (args) => ({
            resolveDir: process.cwd(),
            contents: `export default ()=>null;const db={from:()=>db,select:()=>db,eq:()=>db,single:async()=>({data:{ore_rounding:false,vat_registered:true,bankgiro:'123'}})};export const createClient=()=>db,loadRegister=async what=>what==='customers'?[window.customer]:[],useRouter=()=>({push:url=>window.push=url}), useCompany=()=>({company:{id:'A'}}),useTranslations=()=>Object.assign(k=>k,{rich:k=>k}),useCanWrite=()=>({canWrite:true}),useToast=()=>({toast:data=>window.toasts.push(data)}), ConfirmationDialog=()=>null,BankDetailsSetupDialog=()=>null,InvoiceReviewContent=()=>null,FirstInvoiceLogoPrompt=()=>null`,
          }))
        },
      },
    ],
    stdin: {
      contents: `import {createRoot} from 'react-dom/client'
import Editor from '@/components/invoices/InvoiceEditor'
const root = createRoot(document.body)
window.renderDraft = () => root.render(<><a href="/bookkeeping">Bokföring</a><Editor key={window.initial.id} mode="edit" initial={window.initial}/></>)
window.renderDraft()`,
      resolveDir: process.cwd(),
      loader: 'tsx',
    },
  })
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, headless: true })
  try {
    for (const width of [1250, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 910 } })
      page.on('pageerror', (err) => console.log(err.message))
      page.setDefaultTimeout(25000)
      await page.route('**/*', (r) =>
        r.fulfill({ contentType: 'text/html', body: '<html><body></body></html>' }),
      )
      await page.goto('http://localhost:8112/app')
      await page.evaluate(() => {
        window.toasts = []
        window.calls = []
        window.articles = []
        window.customer = {
          id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          customer_type: 'swedish_business',
          name: 'Prov AB',
        }
        window.initial = {
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          customer_id: customer.id,
          invoice_date: '2026-03-15',
          due_date: '2026-04-14',
          status: 'draft',
          currency: 'SEK',
          document_type: 'invoice',
          sale_type: 'goods',
          ore_rounding: false,
          items: [
            {
              description: 'Original',
              quantity: 1,
              unit: 'st',
              unit_price: 100,
              vat_rate: 25,
              revenue_account: '3001',
            },
          ],
        }
        window.fetch = async (url, options) => {
          if (options?.method === 'PATCH') {
            window.calls.push(JSON.parse(options.body))
            return window.calls.length < 3
              ? Response.json({ error: 'Sparfel' }, { status: 500 })
              : Response.json({ data: window.calls.at(-1) })
          }
          if (options?.method === 'POST' && url.endsWith('articles')) {
            window.articles.push(JSON.parse(options.body))
            return Response.json({
              data: { ...window.articles[0], id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' },
            })
          }
          return Response.json({ data: [] })
        }
      })
      await page.addScriptTag({ content: script.outputFiles[0].text })
      await page.waitForSelector('input')

      let dialogs = 0
      page.on('dialog', async (d) => {
        dialogs++
        await d.dismiss()
      })
      const link = page.getByText('Bokföring')
      const clickLink = async () => {
        await link.focus()
        await page.keyboard.press('Enter')
        assert(page.url().endsWith('/app'))
      }
      const toggle = page.locator('button[role=switch]').last()
      await toggle.click()
      await clickLink()
      assert.equal(dialogs, 1)
      await page.getByRole('button', { name: 'back', exact: true }).focus()
      await page.keyboard.press('Enter')
      assert.equal(dialogs, 2)
      assert.equal(await page.evaluate(() => window.push), undefined)
      await page.locator('[name="items.0.description"]').first().fill('Ändrad')
      await page.locator('[name="items.0.quantity"]').first().fill('3')
      await page.locator('[name="items.0.unit_price"]').first().fill('84')
      await page.getByText('save_as_article', { exact: true }).first().click()
      await page.waitForFunction(() => window.articles.length === 1)
      for (let i = 1; i <= 3; i++) {
        const save = page.getByText('save_changes', { exact: true }).first()
        await save.focus()
        await page.keyboard.press('Enter')
        await page.waitForFunction((i) => window.calls.length === i, i)
        if (i < 3) await clickLink()
      }
      const result = await page.evaluate(() => ({
        calls: window.calls,
        push: window.push,
        articles: window.articles.length,
      }))

      assert.equal(result.articles, 1)
      assert.equal(dialogs, 4)
      assert.equal(result.push, '/invoices/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
      for (const payload of result.calls) {
        assert.equal(payload.items[0].article_id, 'cccccccc-cccc-4ccc-8ccc-cccccccccccc')
        assert.equal(payload.items[0].quantity * payload.items[0].unit_price, 252)
        assert.equal(payload.items[0].description, 'Ändrad')
        assert.equal(payload.items[0].revenue_account, '3001')
        assert.equal(payload.sale_type, 'goods')
        assert.equal(payload.ore_rounding, true)
      }
      // M6. Real form registration and client-side cap check. Only the API
      // is simulated, so we can inspect exactly which buyer data reaches it.
      await page.evaluate(() => {
        window.customer = { ...window.customer, customer_type: 'individual', name: 'Köpare' }
        window.initial = {
          ...window.initial, id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', sale_type: 'services',
          items: [{
            ...window.initial.items[0], unit_price: 1000, deduction_type: 'rot', labor_hours: 2,
            deduction_amount: 375, housing_designation: 'Linden 7', work_type: 'BYGG',
          }],
        }
        window.renderDraft()
      })
      const priorRot = page.locator('[name="deduction_prior_usage.rot"]')
      const priorRut = page.locator('[name="deduction_prior_usage.rut"]')
      await page.locator('#deduction_personnummer').fill('synthetic')
      await priorRot.fill('49625')
      await priorRut.fill('25000.01')
      await page.getByText('deduction_cap_over', { exact: true }).waitFor()
      const save = page.getByText('save_changes', { exact: true }).first()
      await save.click()
      await page.waitForFunction(() => window.toasts.some(t => t.title === 'deduction_cap_over'))
      assert.equal(await page.evaluate(() => window.calls.length), 3)
      await priorRut.fill('25000')
      await page.getByText('deduction_cap_over', { exact: true }).waitFor({ state: 'hidden' })
      await save.click()
      await page.waitForFunction(() => window.calls.length === 4)
      assert.deepEqual(await page.evaluate(() => window.calls.at(-1).deduction_prior_usage), {
        rot: 49625, rut: 25000,
      })
      console.log('Invoice editor and ROT/RUT cap passed at width', width)
      await page.close()
    }
  } finally {
    await browser.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
