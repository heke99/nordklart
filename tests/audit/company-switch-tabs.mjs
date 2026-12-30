import { chromium } from 'playwright'
import { build } from 'esbuild'
import assert from 'node:assert/strict'

const source = await build({
  entryPoints: ['lib/company/switch-channel.ts'], format: 'iife', globalName: 'switches',
  bundle: true, write: false, platform: 'browser',
})
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' })
try {
  const context = await browser.newContext()
  await context.route('**/*', route => route.fulfill({ contentType: 'text/html', body: '<main></main>' }))
  const tabs = await Promise.all([context.newPage(), context.newPage()])
  for (const tab of tabs) {
    await tab.goto('http://127.0.0.1:3420/agency/clients')
    await tab.addScriptTag({ content: source.outputFiles[0].text })
    await tab.evaluate(() => {
      window.seen = []
      window.stopListening = switches.listenForCompanySwitch(id => window.seen.push(id))
    })
  }
  for (const sender of [0,1]) {
    const name = 'company-' + sender
    await tabs[sender].evaluate(id => switches.announceCompanySwitch(id), name)
    await tabs[1-sender].waitForFunction(id => window.seen.includes(id), name)
  }
  assert.deepEqual(await tabs[0].evaluate(() => window.seen), ['company-1'])
  assert.deepEqual(await tabs[1].evaluate(() => window.seen), ['company-0'])
  await tabs[0].evaluate(() => {
    window.stopListening()
    switches.announceCompanySwitch('last')
  })
  await tabs[1].waitForFunction(() => window.seen.includes('last'))
  assert.deepEqual(await tabs[1].evaluate(() => window.seen), ['company-0', 'last'])
  console.log('PASS cross-tab broadcasts in both directions and after unmount')
} finally {
  await browser.close()
}
