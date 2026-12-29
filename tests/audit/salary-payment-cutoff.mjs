// Run from the repository root with node tests/audit/salary-payment-cutoff.mjs.
// A synthetic salary run, two local clock values and no payment or bank calls.
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromium } from 'playwright'

const bundle = await build({
  bundle: true,
  write: false,
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
  stdin: {
    resolveDir: process.cwd(),
    loader: 'tsx',
    contents: `
      import {createRoot} from 'react-dom/client'
      import {flushSync} from 'react-dom'
      import {PaymentFilePanel} from './components/salary/PaymentFilePanel'
      const root=createRoot(document.querySelector('main'))
      window.calls=[]
      window.fetch=async (url,options)=>{
        window.calls.push([url,options?.method || 'GET'])
        return new Response('synthetic file')
      }
      window.show=props=>flushSync(()=>root.render(
        <PaymentFilePanel key={JSON.stringify(props)} salaryRunId="local" periodLabel="2026-12"
          paymentFileFormat="bg_lb" paymentFileGeneratedAt="2026-11-25T10:00:00Z"
          defaultFormat="bg_lb" paymentDate="2026-12-04" {...props} />
      ))
    `,
  },
  plugins: [{
    name: 'local-toast',
    setup(builder) {
      builder.onResolve({ filter: /ui\/use-toast$/ }, ({ path }) => ({ path, namespace: 'stub' }))
      builder.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
        contents: 'export const useToast=()=>({toast:()=>{}})',
      }))
    },
  }],
})

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' })
try {
  const page = await browser.newPage({ timezoneId: 'America/New_York' })
  page.setDefaultTimeout(15000)
  await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: '<main></main>' }))
  await page.goto('http://localhost/')
  await page.clock.setFixedTime(new Date('2026-12-03T22:59:59Z'))
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const show = props => page.evaluate(p => window.show(p), props)
  const selector = page.getByRole('combobox', { name: 'Format' })
  const download = page.getByRole('button', { name: 'Ladda ner betalfil' })
  await show({})
  assert.equal(await download.isEnabled(), true)
  assert.match(await selector.innerText(), /Bankgirot LB-fil/)
  await show({paymentDate:'2026-12-05'})
  assert.equal(await download.isDisabled(), true)
  await page.clock.setFixedTime(new Date('2026-12-03T23:00:00Z'))
  await show({})
  assert.equal(await download.isDisabled(), true)
  assert.match(await selector.innerText(), /Välj betalformat/)
  assert.match(await page.locator('main').innerText(), /Senast genererad: Bankgirot LB-fil/)
  assert.match(await page.locator('main').innerText(), /3 december 2026.*4 december 2026/)
  await selector.click()
  assert.equal(await page.getByRole('option', {name:'Bankgirot LB-fil'}).isDisabled(), true)
  await page.getByRole('option', {name:/pain\.001/}).click()
  assert.equal(await download.isEnabled(), true)
  const [file] = await Promise.all([page.waitForEvent('download'), download.click()])
  assert.equal(file.suggestedFilename(), 'lon_2026-12.xml')
  assert.deepEqual(await page.evaluate(() => window.calls), [['/api/salary/runs/local/payment/pain001', 'GET']])
  await show({defaultFormat:'pain001'})
  assert.match(await selector.innerText(), /pain\.001/)
  await show({readOnly:true})
  assert.equal(await download.count(),0)
  assert.equal(await selector.count(),0)
  assert.match(await page.locator('main').innerText(), /Senast genererad: Bankgirot LB-fil/)
  console.log('F101 PASS salary panel, local selection, no settings write, history and read-only')
} finally {
  await browser.close()
}
