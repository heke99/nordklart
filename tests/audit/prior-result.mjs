// Run from the repository root with esbuild, Playwright and local Chromium.
// The real year-end wizard runs entirely in memory against synthetic responses.
import assert from 'node:assert/strict'
import { build } from 'esbuild'
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')

const stubs = {
  'next/navigation': `const q = new URLSearchParams(location.search)
    export const useRouter = () => ({}), useSearchParams = () => q`,
  'next/link': 'export default "a"',
  '@/components/agent/AgentSparkleButton': 'export default () => null',
  '@/components/ui/use-toast': 'export const useToast = () => ({ toast: value => window.toasts.push(value) })',
}
for (const name of ['AccrualsStep', 'DispositionsStep', 'ClosingEntryCard', 'InventoryCountCard', 'PreviewStep', 'ExecuteStep', 'ResultStep']) {
  stubs['@/components/bookkeeping/year-end/' + name] = 'export const ' + name + '=()=>null; export default ()=>null'
}
const bundle = await build({
  bundle: true, minify: true, write: false, jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' },
  stdin: { loader: 'tsx', resolveDir: process.cwd(), contents: `
    import {createRoot} from 'react-dom/client'
    import Wizard from './app/(dashboard)/bookkeeping/year-end/page'
    createRoot(document.getElementById('host')).render(<Wizard/>)
  ` },
  plugins: [{ name: 'local', setup(builder) {
    builder.onResolve({ filter: /.*/ }, ({ path }) => Object.hasOwn(stubs, path) ? { path, namespace: 'stub' } : undefined)
    builder.onLoad({ filter: /.*/, namespace: 'stub' }, ({ path }) => ({ contents: stubs[path] }))
  } }],
})
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' })
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.setDefaultTimeout(5000)
  await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: '<div id="host"></div>' }))

  async function load(amount, mode = 'ok') {
    await page.goto('http://127.0.0.1:6178/bookkeeping/year-end?period=year&company_id=demo')
    await page.evaluate(({ amount, mode }) => {
      const period = { id: 'year', name: '2024/25', period_start: '2024-07-01', period_end: '2025-06-30', is_closed: false }
      window.toasts = []
      window.posts = []
      window.reads = 0
      window.reviews = 0
      window.fetch = async (path, options) => {
        const base = '/api/bookkeeping/fiscal-periods'
        const success = data => Response.json({ data })
        if (path === base + '?company_id=demo') return Response.json({ periods: [period], entityType: 'aktiebolag' })
        if (path === base + '/year/year-end/runs?company_id=demo') return success([])
        if (path === base + '/year/bokslut-readiness?company_id=demo') {
          window.reads++
          const ready = window.posts.length > 0
          const blockerDetails = ready ? [] : [{ code: 'prior_result_on_2099', message: 'Tidigare resultat på 2099', checkCompleted: true }]
          return success({ period, ready, controls: [], warnings: [], reminders: [], blockerDetails,
            blockers: blockerDetails.map(d => d.message), entityType: 'aktiebolag' })
        }
        if (path !== base + '/year/prior-result?company_id=demo') throw Error('Unexpected request ' + path)
        if (options?.method !== 'POST') {
          window.reviews++
          if (mode === 'failedRead' && window.reviews === 1) return Response.json({ error: { message: 'Försök senare' } }, { status: 503 })
          return success({ amount, date: mode === 'wrongDate' ? '2024-07-02' : period.period_start, extra: true })
        }
        window.posts.push(JSON.parse(options.body))
        if (mode === 'uncertain') return success({})
        if (mode === 'conflict') return Response.json({ error: { code: 'STALE', message: 'Saldot har ändrats' } }, { status: 409 })
        return success({ entry_id: 'voucher' })
      }
    }, { amount, mode })
    await page.addScriptTag({ content: bundle.outputFiles[0].text })
  }
  const button = name => page.getByRole('button', { name, exact: true })
  const review = button('Granska omföring')
  const confirm = page.getByRole('checkbox', { name: /Jag har kontrollerat/ })
  const post = button('Bokför omföring')
  const posts = () => page.evaluate(() => window.posts)
  for (const [amount, debit, credit] of [['12345.60', '2099', '2098'], ['-12345.60', '2098', '2099']]) {
    await load(amount)
    await review.click()
    await confirm.waitFor()
    const rows = await page.locator('dl dd').allTextContents()
    assert.deepEqual(rows.slice(0, 2).map(text => text.replace(/\s/g, ' ')), ['2024-07-01', '12 345,60 kr'])
    assert.equal(rows[2].slice(0, 4), debit)
    assert.equal(rows[3].slice(0, 4), credit)
    await page.getByText(/inte längre kan öppnas igen.*inget beslut om utdelning/).waitFor()
    assert.equal(await post.isDisabled(), true)
    await confirm.check()
    await button('Avbryt').click()
    await review.click()
    await confirm.waitFor()
    assert.equal(await confirm.isChecked(), false)
    assert.deepEqual(await posts(), [])
    await confirm.check()
    await post.click()
    await page.getByText('Redo för bokslut', { exact: true }).waitFor()
    assert.deepEqual(await posts(), [{ amount, date: '2024-07-01' }])
    assert.equal(await page.evaluate(() => window.reads), 2)
    assert.equal(await button('Fortsätt').isEnabled(), true)
  }
  for (const [mode, amount] of [['wrongDate', '120.00'], ['failedRead', '120.00'], ['invalid', '0.00'], ['invalid', '120.123']]) {
    await load(amount, mode)
    await review.click()
    await page.getByRole('alert').waitFor()
    assert.equal(await post.count(), 0)
    if (mode === 'failedRead') {
      await review.click()
      await confirm.waitFor()
    }
    assert.deepEqual(await posts(), [])
  }
  for (const mode of ['conflict', 'uncertain']) {
    await load('120.00', mode)
    await review.click()
    await confirm.check()
    await post.click()
    await page.getByRole('alert').waitFor()
    assert.match(await page.getByRole('alert').innerText(), mode === 'conflict' ? /Saldot har ändrats.*STALE/ : /inte bekräftas/)
    assert.equal(await page.evaluate(() => window.toasts.length), 0)
    await review.click()
    await confirm.waitFor()
    assert.equal(await post.isDisabled(), true)
    assert.equal((await posts()).length, 1)
  }
  assert.deepEqual(errors, [])
  console.log('Prior result UI passed: profit, loss, cancellation, retry, stale and incomplete responses, refresh.')
} finally {
  await browser.close()
}
