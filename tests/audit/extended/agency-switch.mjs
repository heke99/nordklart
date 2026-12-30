// Local agency fixture. Two consultants open different clients, then return
// to the original company. Check both rendered names and committed preferences.
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { origin, sql } from './local.mjs'

const names = ['Testbolag A', ...Array.from({ length: 99 }, (_, i) => 'Testkund ' + (i + 1))]
async function check(browser, width, actor, client, ready) {
  const mobile = width === 390
  const email = 'labconsultant' + actor + '@audit.example.org'
  const active = () => sql(`select c.name from public.user_preferences p join auth.users u on u.id=p.user_id
    join public.companies c on c.id=p.active_company_id where u.email='${email}'`)
  const page = await browser.newPage({ viewport: { width, height: 900 }, hasTouch: mobile, serviceWorkers: 'block' })
  page.setDefaultTimeout(45000)
  await page.route('**/*', route => {
    const target = new URL(route.request().url())
    return [origin, process.env.NEXT_PUBLIC_SUPABASE_URL].includes(target.origin) ? route.continue() : route.abort()
  })
  try {
    await page.goto(origin + '/login?next=/agency/clients')
    await page.locator('[name=email]').fill(email)
    await page.locator('[name=password]').fill(process.env.NKPW)
    await page.locator('form button[type=submit]').last().click()
    await page.waitForURL(u => u.pathname !== '/login', { waitUntil: 'domcontentloaded' })
    for (const name of [client, 'Testbolag A']) {
      if (new URL(page.url()).pathname !== '/agency/clients') {
        await page.goto(origin + '/agency/clients', { waitUntil: 'domcontentloaded' })
      }
      const buttons = page.locator('main tbody tr button[aria-label^="Öppna "]')
      await buttons.nth(99).waitFor({ state: 'attached' })
      const labels = await buttons.evaluateAll(rows => rows.map(b => b.getAttribute('aria-label')).sort())
      assert.deepEqual(labels, names.map(n => 'Öppna ' + n).sort())
      const button = page.getByRole('button', { name: 'Öppna ' + name, exact: true })
      await button.scrollIntoViewIfNeeded()
      if (name === client) await ready()
      const start = performance.now()
      let navigations = 0
      const record = request => {
        if (request.isNavigationRequest() && new URL(request.url()).pathname === '/app') navigations++
      }
      page.on('request', record)
      if (mobile) await button.tap()
      else await button.click()
      await page.waitForURL(u => u.pathname === '/app', { waitUntil: 'domcontentloaded', timeout: 90000 })
      assert.equal(active(), name)
      if (mobile) await page.getByRole('button', { name: 'Öppna meny' }).tap()
      await page.locator('aside:visible button:visible').filter({ has: page.getByText(name, { exact: true }) }).first().waitFor()
      page.off('request', record)
      assert.equal(navigations, 1)
      console.log(width, name, 'OK', Math.round(performance.now()-start), 'ms')
    }
  } finally {
    await page.close()
  }
}
// Wait for both browsers before starting optional simultaneous list reads.
// The browsers use accounts 248 and 249, separate from the 248 list readers.
export async function runSwitchTest(load = async () => {}) {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' })
  const gate = Promise.withResolvers()
  let waiting = 0
  let traffic
  function ready() {
    if (++waiting === 2) {
      gate.resolve()
      traffic = load()
      traffic.catch(() => {}) // awaited below after both checks
    }
    return gate.promise
  }
  async function actor(...args) {
    try {
      await check(browser, ...args, ready)
    } catch (error) {
      // Release a waiting peer if a browser never reaches the barrier.
      gate.resolve()
      throw error
    }
  }
  try {
    const results = await Promise.allSettled([actor(390, 248, 'Testkund 99'), actor(1440, 249, 'Testkund 1')])
    await traffic
    for (const result of results) if (result.status === 'rejected') throw result.reason
    assert.equal(waiting, 2)
  } finally {
    await browser.close()
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await runSwitchTest()
