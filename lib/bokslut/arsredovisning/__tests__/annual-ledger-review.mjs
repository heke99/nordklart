// Exercise the actual working paper in Swedish Chromium without any external requests.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { build } from 'esbuild'
const { chromium } = createRequire(import.meta.url)('playwright')

const bundle = await build({
  bundle: true, jsx: 'automatic', write: false, define: { 'process.env.NODE_ENV': '"production"' },
  stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
    import { useState } from 'react'
    import { createRoot } from 'react-dom/client'
    import { AnnualLedgerReview } from '@/components/bookkeeping/year-end/AnnualLedgerReview'
    const report = {review_basis: {
      booked_capital: 25000, equity: 12499.99, long_term_debt: 10000, deferred_tax: true, wages_without_staff: true,
      purchases: [{account: '4010', name: 'Varor', amount: 82000, needs_confirmation: true}],
    }}
    function Form() {
      const [value, setValue] = useState({})
      return <AnnualLedgerReview framework={window.framework} report={report} value={value}
        onChange={next => { window.saved = next; setValue(next) }} />
    }
    createRoot(document.querySelector('main')).render(<Form />)
  ` },
})
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' })
try {
  for (const framework of ['k2', 'k3']) {
    const page = await browser.newPage({ viewport: { width: framework === 'k2' ? 390 : 1280, height: 900 }, locale: 'sv-SE' })
    const problems = []
    page.on('pageerror', e => problems.push(e.message))
    await page.route('**/*', route => { problems.push('unexpected request'); return route.abort() })
    await page.setContent('<html lang="sv"><main></main></html>')
    await page.evaluate(f => { window.framework = f }, framework)
    await page.addScriptTag({ content: bundle.outputFiles[0].text })
    const capital = page.getByLabel('Registrerat aktiekapital i SEK')
    await capital.fill('24999')
    await page.getByText(/Kontrollera registreringen/).waitFor()
    await capital.fill('25000')
    await page.getByText(/Kontrollera registreringen/).waitFor({ state: 'hidden' })
    await page.getByText(/Möjlig kapitalbrist/).waitFor()
    assert.equal(await page.getByText(/K2 tillåter inte uppskjuten/).count(), framework === 'k2' ? 1 : 0)
    if (framework === 'k2') await page.getByLabel(/Kontrollbalansräkning under/).selectOption('not_required')
    await page.getByLabel(/Tillåtna värdejusteringar/).fill('0.01')
    await page.getByLabel(/Styrelsens bedömning/).fill('Värdering')
    await page.getByLabel(/Det finns bokförda löner/).fill('Slutlön')
    await page.getByLabel(/förfaller inom fem år/).fill('1234.56')
    await page.getByLabel(/4010 Varor/).selectOption('resale')
    assert.deepEqual(await page.evaluate(() => window.saved), {
      registered_capital_sek: 25000, capital_assessment: 'Värdering', capital_adjustment: 0.01,
      staff_zero_basis: 'Slutlön', debt_due_within_five_years: 1234.56, purchase_use: { '4010': 'resale' },
      ...(framework === 'k2' && { k2_control_balance: 'not_required' }),
    })
    await page.getByLabel(/4010 Varor/).selectOption('')
    assert.deepEqual(await page.evaluate(() => window.saved.purchase_use), {})
    assert.deepEqual(problems, [])
    console.log(framework, 'ok')
    await page.close()
  }
} finally {
  await browser.close()
}
