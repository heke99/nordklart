// Local agency fixture. Two consultants open different clients, then return
// to the original company. Check both rendered names and committed preferences.
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { origin, sql } from './local.mjs'

// Optional local-http-timing.cjs stamps the first Node event and headers.
// Playwright's browser clock and Node must run on this same machine.
// Keep relative timings only. The driver also measures event delivery lag.
async function localStages(response, click) {
  const received = Number(await response.headerValue('x-audit-received'))
  const headers = Number(await response.headerValue('x-audit-headers'))
  assert(received && headers >= received, 'Preload local-http-timing.cjs on the loopback Next server')
  const gateway = await response.headerValue('x-audit-gateway')
  const traceId = await response.headerValue('x-audit-destination')
  const timing = response.request().timing()
  assert(timing.startTime > 0 && timing.responseStart >= 0)
  return {
    ...(traceId && { traceId: Number(traceId) }),
    ...(gateway && { gateway: JSON.parse(gateway) }),
    dispatched: Math.round(timing.startTime - click),
    received: received - click,
    headers: headers - click,
    browserHeaders: Math.round(timing.startTime + timing.responseStart - click),
  }
}

const names = ['Testbolag A', ...Array.from({ length: 99 }, (_, i) => 'Testkund ' + (i + 1))]
async function check(browser, width, actor, client, gates, round) {
  const mobile = width === 390
  const email = 'labconsultant' + actor + '@audit.example.org'
  const active = () => sql(`select c.name from public.user_preferences p join auth.users u on u.id=p.user_id
    join public.companies c on c.id=p.active_company_id where u.email='${email}'`)
  const page = await browser.newPage({ viewport: { width, height: 900 }, hasTouch: mobile, serviceWorkers: 'block' })
  const prefetch = new Map()
  // Only count known local destinations. Never log query strings, full
  // referrers or dynamic path segments from application data.
  const prefetchBySource = {}
  const known = new Set(['/agency', '/agency/team', '/app', '/invoices', '/invoices/new', '/bank-automation',
    '/import', '/bookkeeping', '/onboarding/agent', '/transactions', '/pending', '/supplier-invoices',
    '/deadlines', '/settings/banking', '/e/general/invoice-inbox', '/reports', '/select-company'])
  const posts = []
  page.on('request', request => {
    const url = new URL(request.url())
    if (url.origin !== origin || !request.headers()['next-router-prefetch']) return
    prefetch.set(url.pathname, (prefetch.get(url.pathname) ?? 0) + 1)
    const sourcePath = new URL(request.headers().referer || '/', origin).pathname
    const source = sourcePath === '/app' ? 'dashboard' : sourcePath === '/agency/clients' ? 'directory' : 'other'
    const counts = prefetchBySource[source] ??= {}
    const target = known.has(url.pathname) ? url.pathname : 'other'
    counts[target] = (counts[target] ?? 0) + 1
  })
  page.setDefaultTimeout(45000)
  try {
    await page.goto(origin + '/login?next=/agency/clients')
    await page.locator('[name=email]').fill(email)
    await page.locator('[name=password]').fill(process.env.NKPW)
    await page.locator('form button[type=submit]').last().click()
    await page.waitForURL(u => u.pathname !== '/login', { waitUntil: 'domcontentloaded' })
    const targets = round
      ? Array.from({ length: 99 }, (_, i) => names[1 + (names.indexOf(client) - 1 + 31 * (round - 1) + (mobile ? 98 : 1) * i) % 99])
      : [client]
    targets.push('Testbolag A')
    assert.equal(new Set(targets).size, targets.length)
    for (const [index, name] of targets.entries()) {
      const returning = performance.now()
      if (new URL(page.url()).pathname !== '/agency/clients') {
        await page.goto(origin + '/agency/clients', { waitUntil: 'domcontentloaded' })
      }
      const buttons = page.locator('main tbody tr button[aria-label^="Öppna "]')
      await buttons.nth(99).waitFor({ state: 'attached' })
      const labels = await buttons.evaluateAll(rows => rows.map(b => b.getAttribute('aria-label')).sort())
      assert.deepEqual(labels, names.map(n => 'Öppna ' + n).sort())
      const button = page.getByRole('button', { name: 'Öppna ' + name, exact: true })
      await button.scrollIntoViewIfNeeded()
      if (index === 0) {
        const arrow = await button.evaluate(element => {
          const style = getComputedStyle(element, '::before')
          return style.content === '""' && style.maskImage.includes('image/svg+xml') &&
            parseFloat(style.width) > 0 && parseFloat(style.height) > 0
        })
        assert(arrow, 'Missing workspace arrow')
      }
      const returnMs = Math.round(performance.now() - returning)
      if (gates[index]) await gates[index].ready()
      const start = performance.now()
      const click = Date.now()
      const actions = []
      let navigationStart, headersAt, appResponse
      let navigations = 0
      let switchStatus = null
      let switchResponse
      const record = request => {
        if (request.method() === 'POST' && ['/agency/clients', '/agency/clients/switch'].includes(new URL(request.url()).pathname)) {
          actions.push(request)
          posts.push(new URL(request.url()).pathname)
        }
        if (request.isNavigationRequest() && new URL(request.url()).pathname === '/app') {
          navigationStart = performance.now()
          navigations++
        }
      }
      const responseTime = response => {
        if (actions.includes(response.request())) {
          switchResponse = response
          switchStatus = response.status()
        }
        if (response.request().isNavigationRequest() && new URL(response.url()).pathname === '/app') {
          headersAt = performance.now()
          appResponse = response
        }
      }
      page.on('request', record)
      page.on('response', responseTime)
      if (mobile) await button.tap()
      else await button.click()
      try {
        await page.waitForURL(u => u.pathname === '/app', { waitUntil: 'domcontentloaded', timeout: 90000 })
      } catch (error) {
        // Keep failed clicks in the evidence even when a peer completed its switch.
        // Never log headers, response bodies or account identifiers.
        const stages = process.env.AUDIT_SWITCH_TIMING === '1' ? {
          selection: switchResponse ? await localStages(switchResponse, click).catch(() => null) : null,
        } : undefined
        console.log(JSON.stringify({ failedSwitch: true, round, width, name, switchStatus, stages,
          posts: actions.length, navigations, saved: active() === name,
          retryEnabled: await button.isEnabled({ timeout: 1500 }).catch(() => null) }))
        throw error
      }
      const domAt = performance.now()
      if (mobile) await page.getByRole('button', { name: 'Öppna meny' }).tap()
      await page.locator('aside:visible button:visible').filter({ has: page.getByText(name, { exact: true }) }).first().waitFor()
      const elapsed = Math.round(performance.now() - start)
      assert.equal(active(), name)
      page.off('request', record)
      page.off('response', responseTime)
      assert.equal(actions.length, 1)
      assert.equal(switchStatus, 200)
      assert(start <= navigationStart && navigationStart <= headersAt && headersAt <= domAt)
      const companyId = sql(`select active_company_id from public.user_preferences p join auth.users u on u.id=p.user_id where u.email='${email}'`)
      // Chromium filters Secure cookies on the laboratory HTTP origin.
      // Check the issued cookie on the destination response itself.
      const cookies = await appResponse.headerValues('set-cookie')
      assert(cookies.some(value => value.startsWith(`nordklart-company-id=${companyId};`) &&
        /; HttpOnly/i.test(value)), 'Missing current company cookie on /app')
      assert.equal(navigations, 1)
      const stages = process.env.AUDIT_SWITCH_TIMING === '1' ? {
        selection: await localStages(switchResponse, click),
        destination: await localStages(appResponse, click),
      } : undefined
      console.log(JSON.stringify({ round, width, name, elapsed, stages, returnMs: index ? returnMs : null, navigations, switchStatus,
        beforeNavigationMs: Math.round(navigationStart - start),
        headersMs: Math.round(headersAt - navigationStart), domMs: Math.round(domAt - headersAt),
        visibleMs: Math.round(start + elapsed - domAt) }))
    }
    assert.deepEqual(posts, targets.map(() => '/agency/clients/switch'))
    if (process.env.AUDIT_PREFETCH === '1') console.log(JSON.stringify({ width, prefetchBySource }))
    const teamPrefetch = prefetch.get('/agency/team') ?? 0
    console.log(JSON.stringify({ width, teamPrefetch, totalPrefetch: [...prefetch.values()].reduce((a, b) => a + b, 0) }))
    if (process.argv.includes('--menu') && !mobile) {
      assert.equal(teamPrefetch, 0, 'Unexpected automatic team request')
      // The team link belongs to the agency menu. /app shows the client menu.
      await page.goto(origin + '/agency/clients', { waitUntil: 'domcontentloaded' })
      await page.locator('aside:visible a[href="/agency/team"]').click()
      await page.getByRole('heading', { name: 'Byråteam', exact: true }).waitFor()
      assert.equal(new URL(page.url()).pathname, '/agency/team')
    }
  } finally {
    await page.close()
  }
}
// Wait for both browsers before starting optional simultaneous list reads.
// The browsers use accounts 248 and 249, separate from the 248 list readers.
export async function runSwitchTest(load = async () => {}, round = 0, bothDirections = false) {
  assert(!bothDirections || !round, 'Two load bursts require the single-client round')
  // Reject off-host connections without turning off Chromium's HTTP cache.
  assert.equal(new URL(origin).hostname, '127.0.0.1')
  assert.equal(new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname, '127.0.0.1')
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
    proxy: { server: 'http://127.0.0.1:9', bypass: '127.0.0.1' },
  })
  let traffic
  // Each leg starts only when both target buttons are ready. Finish the
  // previous burst (including its counter snapshot) before reusing readers.
  const gates = Array.from({ length: bothDirections ? 2 : 1 }, (_, index) => {
    const gate = Promise.withResolvers()
    let waiting = 0
    return {
      get waiting() { return waiting },
      release: gate.resolve,
      async ready() {
        if (index) await traffic
        if (++waiting === 2) {
          gate.resolve()
          traffic = load(index)
          traffic.catch(() => {}) // awaited on return or after both checks
        }
        const failure = await gate.promise
        if (failure) throw failure
      },
    }
  })
  async function actor(...args) {
    try {
      await check(browser, ...args, gates, round)
    } catch (error) {
      // Release a waiting peer if a browser never reaches the barrier.
      for (const gate of gates) gate.release(bothDirections ? error : undefined)
      throw error
    }
  }
  try {
    const results = await Promise.allSettled([actor(390, 248, 'Testkund 99'), actor(1440, 249, 'Testkund 1')])
    await traffic
    for (const result of results) if (result.status === 'rejected') throw result.reason
    for (const gate of gates) assert.equal(gate.waiting, 2)
  } finally {
    await browser.close()
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--all')) {
    for (const round of [1, 2, 3]) await runSwitchTest(undefined, round)
  } else await runSwitchTest()
}
