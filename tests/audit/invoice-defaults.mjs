// Isolated F05 UI. The paired PostgREST contract runs in openapi-recovery.spec.ts.
import { build } from 'esbuild'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const mocks = {
  'next/navigation': 'export const useRouter=()=>({push(){}})',
  'next/link': 'export default "a"',
  'next-intl': `import sv from '@/messages/sv.json'
    const cache={}
    export const useLocale=()=>'sv'
    export const useTranslations=ns=>cache[ns]??=((key,args)=>(sv[ns]?.[key]??key).replace(/\\{(\\w+)\\}/g,(_,k)=>args?.[k]??k))`,
  '@/contexts/CompanyContext': 'export const useCompany=()=>({company:{id:"local"}})',
  '@/lib/hooks/use-can-write': 'export const useCanWrite=()=>({canWrite:true})',
  '@/lib/api/load-register': 'export const loadRegister=async()=>[]',
  '@/lib/extensions/_generated/enabled-extensions': 'export const ENABLED_EXTENSION_IDS=new Set()',
  '@/components/ui/use-toast': 'export const useToast=()=>({toast:message=>window.lastToast=message})',
  '@/components/settings/useSettings': 'export const useSettings=()=>({settings:window.config,updateSettings(){}})',
  '@/components/agent/AgentSparkleButton': 'export default ()=>null',
  '@/components/settings/InvoicePreviewCard': 'export const InvoicePreviewCard=()=>null',
  '@/components/settings/PdfPrintSettings': 'export const PdfPrintSettings=()=>null',
  '@/components/settings/BankNameCombobox': 'export const BankNameCombobox=()=>null',
  '@/components/customers/CustomerForm': 'export default ()=>null',
  '@/components/invoices/FirstInvoiceLogoPrompt': 'export const FirstInvoiceLogoPrompt=()=>null',
  '@/components/invoices/BankDetailsSetupDialog': 'export const BankDetailsSetupDialog=()=>null',
  '@/components/invoices/InvoiceReviewContent': 'export const InvoiceReviewContent=()=>null',
  '@/components/bookkeeping/AccrualPeriodControl': 'export default ()=>null',
  '@/components/bookkeeping/AccountCombobox': 'export default ()=>null',
  '@/lib/supabase/client': `const service={ from(table){
    return {
      select(columns){this.columns=columns;return this},
      eq(key,id){if(key!=='company_id'||id!=='local')throw Error('wrong company');return this},
      abortSignal(signal){this.signal=signal;return this},
      single(){if(table!=='company_settings'||!this.columns.includes('default_our_reference'))throw Error('wrong projection')
        if(window.failOnce){window.failOnce=false;return {data:null,error:{message:'unavailable'}}}
        return {data:window.config}},
    }
  }}
  export const createClient=()=>service`,
}
const bundle = await build({
  stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
    import {createRoot} from 'react-dom/client'
    import New from '@/app/(dashboard)/invoices/new/page'
    import Editor from '@/components/invoices/InvoiceEditor'
    import {InvoicingSettingsContent} from '@/components/settings/sections/InvoicingSettingsContent'
    window.config={invoice_default_days:30,accounting_method:'accrual',ore_rounding:false,vat_registered:true}
    const root=createRoot(document.querySelector('main'))
    const saved={id:'draft',our_reference:'Sparad referens',notes:'Sparad text',invoice_date:'2026-03-01',
      due_date:'2026-03-21',customer_id:'customer',currency:'SEK',items:[]}
    window.show=view=>root.render(view==='settings'?<InvoicingSettingsContent/>:
      view==='new'?<New/>:view==='create'?<Editor key="create" mode="create"/>:<Editor key="edit" mode="edit" initial={saved}/>)
    window.show('settings')
  ` },
  plugins: [{ name: 'local', setup(builder) {
    builder.onResolve({ filter: /.*/ }, ({ path }) => path in mocks ? { path, namespace: 'local' } : undefined)
    builder.onLoad({ filter: /.*/, namespace: 'local' }, ({ path }) => ({ contents:mocks[path], resolveDir:process.cwd() }))
  }}],
  define: { 'process.env.NODE_ENV': '"production"' }, bundle: true, jsx: 'automatic', write: false,
})
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' })
try {
  for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, serviceWorkers: 'block' })
    page.setDefaultTimeout(7500)
    const errors = []
    page.on('pageerror', err => errors.push(err.message))
    await page.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.origin !== 'http://localhost') return route.abort()
      if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body:'<main></main>' })
      if (url.pathname === '/api/settings' && route.request().method()==='PUT')
        return route.fulfill({ json:{ data:route.request().postDataJSON() } })
      return route.fulfill({ json:{ data:[] } })
    })
    await page.goto('http://localhost/')
    await page.addScriptTag({ content: bundle.outputFiles[0].text })
    await page.locator('#default_our_reference').fill('Nya projekt')
    await page.locator('#invoice_default_days').fill('0')
    await page.locator('#invoice_default_notes').fill('Standardtext')
    const sent = page.waitForRequest('http://localhost/api/settings')
    await page.locator('form button[type=submit]').click()
    const fields = (await sent).postDataJSON()
    assert.equal(fields.invoice_default_days, 0)
    assert.equal(fields.default_our_reference, 'Nya projekt')
    await page.evaluate(fields => Object.assign(window.config, fields), fields)
    for (const view of ['new', 'create', 'edit']) {
      await page.evaluate(view => { window.failOnce = true; window.show(view) }, view)
      await page.getByRole('alert').getByText(/läsa fakturainställningarna/).waitFor()
      assert.equal(await page.locator('#invoice-our-reference').count(), 0)
      await page.getByRole('button', { name: 'Försök igen' }).click()
      await page.getByRole('button', { name: view==='edit' ? 'Ta bort Sparad referens' : 'Ta bort Nya projekt' }).waitFor()
      assert.equal(await page.locator('textarea[name=notes]').inputValue(), view==='edit' ? 'Sparad text' : 'Standardtext')
      assert.equal(await page.locator('#invoice-due-date').inputValue(),
        view==='edit' ? '2026-03-21' : await page.locator('[name=invoice_date]').inputValue())
    }
    assert.deepEqual(errors, [])
    console.log(width, 'F05 settings, errors, retries, defaults and preserved draft OK')
    await page.close()
  }
} finally { await browser.close() }
