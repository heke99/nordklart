// Browser component test. All requests, including navigation, are intercepted.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { build } from 'esbuild'
const { chromium } = createRequire(import.meta.url)('playwright')
const bundle = await build({
  bundle: true, write: false, jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' },
  stdin: { loader: 'tsx', resolveDir: process.cwd(), contents: `
    import {createRoot} from 'react-dom/client'
    import {OpenClientWorkspaceButton, WorkspaceSwitchGroup} from './components/agency/OpenClientWorkspaceButton'
    import {listenForCompanySwitch} from './lib/company/switch-channel'
    window.messages = []
    listenForCompanySwitch(id => window.messages.push(id))
    createRoot(document.querySelector('main')).render(<WorkspaceSwitchGroup>
      <OpenClientWorkspaceButton companyId="first" companyName="Alfa AB"/>
      <OpenClientWorkspaceButton companyId="second" companyName="Beta AB"/>
    </WorkspaceSwitchGroup>)` },
})
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' })
try {
  const context = await browser.newContext()
  const writes = []
  let destinations = 0
  await context.route('**/*', async route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/agency/clients/switch') {
      writes.push(route.request().postDataJSON())
      return route.fulfill({ json: { companyId: 'first' } })
    }
    // A 204 response cancels a browser navigation while keeping the DOM.
    if (path === '/app' && ++destinations === 1) return route.fulfill({ status: 204 })
    return route.fulfill({ contentType: 'text/html', body: '<main></main>' })
  })
  const tabs = await Promise.all([context.newPage(), context.newPage()])
  for (const tab of tabs) {
    tab.setDefaultTimeout(5000)
    await tab.goto('http://127.0.0.1:3100/agency/clients')
    await tab.addScriptTag({ content: bundle.outputFiles[0].text })
  }
  const [page, other] = tabs
  const canceled = page.waitForResponse(r => r.url().endsWith('/app') && r.status() === 204)
  await page.getByRole('button', { name: 'Öppna Alfa AB' }).evaluate(button => {
    button.click()
    button.click()
    document.querySelectorAll('button')[1].click()
  })
  await canceled
  await other.waitForFunction(() => window.messages.length > 0)
  assert.deepEqual(await other.evaluate(() => window.messages), ['first'])
  assert.deepEqual(await page.evaluate(() => window.messages), [])
  assert.equal(await page.locator('button:disabled').count(), 2)
  const resume = page.getByRole('link', { name: 'Fortsätt till aktiv arbetsyta' })
  assert.equal(await resume.count(), 1)
  await resume.click()
  await page.waitForURL('**/app')
  assert.deepEqual(writes, [{ companyId: 'first' }])
  assert.equal(destinations, 2)
  assert.deepEqual(await other.evaluate(() => window.messages), ['first'])
  console.log('PASS F70 double click, second tab, interrupted navigation and read-only recovery')
} finally { await browser.close() }
