// Run alone against the disposable 100-client fixture with consultants 248/249.
// The first POST never reaches the app. A manual retry commits a real POST,
// but the browser receives a network error instead of its response.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { fixture, login, origin, sql, uuid } from './local.mjs'

const original = uuid(fixture.company)
const switchUrl = origin + '/agency/clients/switch'
const selectionUrl = origin + '/api/company/selection'
const clientsUrl = origin + '/agency/clients'
const appUrl = origin + '/app'
assert.equal(new URL(origin).hostname, '127.0.0.1')
assert.equal(new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname, '127.0.0.1')

async function check(browser, width, actor, targetName) {
  const mobile = width === 390
  const account = 'labconsultant' + actor
  const email = account + '@audit.example.org'
  const active = () => sql(`select p.active_company_id from public.user_preferences p
    join auth.users u on u.id=p.user_id where u.email='${email}'`)
  const target = uuid(sql(`select id from public.companies where name='${targetName}'`))
  assert(target !== original)
  const page = await browser.newPage({ viewport: { width, height: 900 }, hasTouch: mobile, serviceWorkers: 'block' })
  page.setDefaultTimeout(45000)
  const open = name => page.getByRole('button', { name: 'Öppna ' + name, exact: true })
  const press = async button => {
    await button.scrollIntoViewIfNeeded()
    if (mobile) await button.tap()
    else await button.click()
  }
  async function verifyDashboard(name, id) {
    await page.waitForURL(appUrl, { waitUntil: 'domcontentloaded' })
    if (mobile) await page.getByRole('button', { name: 'Öppna meny' }).tap()
    await page.locator('aside:visible button:visible').filter({ has: page.getByText(name, { exact: true }) }).first().waitFor()
    assert(active() === id, 'Dashboard and saved preference disagree')
  }
  try {
    await page.goto(origin + '/login?next=/agency/clients')
    await page.locator('[name=email]').fill(email)
    await page.locator('[name=password]').fill(process.env.NKPW)
    await page.locator('form button[type=submit]').last().click()
    await page.waitForURL(u => u.pathname !== '/login', { waitUntil: 'domcontentloaded' })
    if (new URL(page.url()).pathname !== '/agency/clients') await page.goto(clientsUrl)
    const button = open(targetName)
    await button.waitFor()
    assert(active() === original, 'Expected Testbolag A before first switch')
    const row = page.locator('main tbody tr').filter({ has: button })
    const alert = row.getByRole('alert').filter({ hasText: 'Kunde inte bekräfta bolagsvalet' })

    for (const committed of [false, true]) {
      const expected = committed ? target : original
      const events = []
      const record = request => {
        const url = new URL(request.url())
        if (url.origin !== origin) return
        if (url.pathname === '/agency/clients/switch' || url.pathname === '/api/company/selection' ||
            (url.pathname === '/agency/clients' && request.method() === 'POST')) {
          events.push(request.method() + ' ' + url.pathname)
        }
        if (request.isNavigationRequest() && request.frame() === page.mainFrame()) events.push('navigate ' + url.pathname)
      }
      // Pause Chromium itself, so the real same-origin POST is sent exactly
      // once with its original browser context. Drop either the request or
      // the response before JavaScript can consume it.
      const cdp = await page.context().newCDPSession(page)
      await cdp.send('Fetch.enable', { patterns: [
        { urlPattern: switchUrl, requestStage: committed ? 'Response' : 'Request' },
      ] })
      cdp.on('Fetch.requestPaused', async event => {
        try {
          assert.equal(event.request.method, 'POST')
          assert(JSON.parse(event.request.postData).companyId === target, 'Unexpected switch target')
          if (committed) assert.equal(event.responseStatusCode, 200)
          assert(active() === expected, 'Unexpected preference before the browser sees a lost response')
        } catch (error) {
          failure = error
        } finally {
          await cdp.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'Failed' })
        }
      })
      let failure
      page.on('request', record)
      try {
        const read = page.waitForResponse(r => r.url() === selectionUrl && r.request().method() === 'GET')
          .then(async response => {
            if (failure) throw failure
            assert.equal(response.status(), 200)
            assert.match((await response.headerValue('cache-control')) ?? '', /no-store/i)
            // On success navigation can discard the body. Check the visible company and DB below.
            if (!committed) assert((await response.json()).companyId === expected, 'GET did not return the saved preference')
          })
        await Promise.all([read, press(button)])
        if (failure) throw failure
        const sequence = ['POST /agency/clients/switch', 'GET /api/company/selection']
        if (committed) {
          await verifyDashboard(targetName, target)
          sequence.push('navigate /app')
        } else {
          await alert.waitFor()
          // The message must stay in the affected row beyond a transient toast.
          await page.waitForTimeout(6000)
          assert(await alert.isVisible())
          assert.match(await alert.innerText(), /Kontrollera aktivt företag/)
          assert(await button.isEnabled(), 'Manual retry is unavailable')
          assert.equal(new URL(page.url()).pathname, '/agency/clients')
          assert(active() === original, 'Selection changed despite a pre-send failure')
        }
        assert.deepEqual(events, sequence)
        console.log(JSON.stringify({ width, phase: committed ? 'response-lost' : 'before-save',
          events, selectionMatches: true, persistentAlert: !committed }))
      } finally {
        page.off('request', record)
        await cdp.detach()
      }
    }

    // Ordinary user action after removing interception. Verify the reset in
    // both the rendered client menu and the local database.
    await page.goto(clientsUrl)
    if (process.argv.includes('--cancel-navigation')) {
      // HTTP 204 keeps the old document mounted after a successful save.
      // The user must be able to proceed without another POST.
      const back = open('Testbolag A')
      await back.waitFor()
      const posts = []
      page.on('request', request => {
        if (request.url() === switchUrl && request.method() === 'POST') posts.push(request)
      })
      const canceled = Promise.withResolvers()
      const intercept = async route => {
        if (!route.request().isNavigationRequest()) return route.continue()
        await route.fulfill({ status: 204 })
        canceled.resolve(true)
      }
      await page.route(appUrl, intercept)
      try {
        await press(back)
        assert.equal(await Promise.race([canceled.promise, page.waitForTimeout(15000)]), true)
      } finally {
        await page.unroute(appUrl, intercept)
      }
      assert.equal(page.url(), clientsUrl)
      assert(active() === original, 'Expected committed switch despite canceled navigation')
      const next = page.getByRole('link', { name: 'Fortsätt till aktiv arbetsyta' })
      await next.waitFor({ timeout: 5000 })
      assert(await page.getByRole('button', { name: 'Valt Testbolag A', exact: true }).isDisabled())
      await press(next)
      await verifyDashboard('Testbolag A', original)
      assert.equal(posts.length, 1)
      console.log(JSON.stringify({ width, phase: 'navigation-canceled', posts: posts.length, restored: true }))
      return
    }
    await press(open('Testbolag A'))
    await verifyDashboard('Testbolag A', original)
    console.log(JSON.stringify({ width, restored: true }))
  } finally {
    await page.close()
    // A red browser test may have stopped after the write. Use the same
    // local switch endpoint for cleanup, never a direct database update.
    if (active() === target) {
      const session = await login(account)
      try {
        const reset = await session.send('/agency/clients/switch', 'POST', { companyId: original })
        assert.equal(reset.http, 200)
        assert(active() === original, 'Testbolag A cleanup failed')
      } finally {
        await session.close()
      }
    }
  }
}

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
  proxy: { server: 'http://127.0.0.1:9', bypass: '127.0.0.1' },
})
try {
  const results = await Promise.allSettled([
    check(browser, 390, 248, 'Testkund 99'),
    check(browser, 1440, 249, 'Testkund 1'),
  ])
  for (const result of results) if (result.status === 'rejected') throw result.reason
} finally {
  await browser.close()
}
