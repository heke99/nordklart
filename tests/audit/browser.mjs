import { chromium, firefox, webkit } from 'playwright'
import { readFileSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { out, read, save } from './inventory.mjs'
const inventory = JSON.parse(readFileSync(out + '/inventory.json', 'utf8'))
const engine = process.env.BROWSER || 'chromium'
const role = process.env.ACTOR || 'public'
const origin = 'http://127.0.0.1:3420'
const auth = 'http://127.0.0.1:58431'
const axes = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
const sizes = { desktop: [1440, 900], mobile: [390, 844], tablet: [820, 1180] }
const size = process.env.VIEW || 'desktop'
const [width, height] = sizes[size]
const config = { timeout: 45000 }
if (engine === 'chromium' && process.env.CHROMIUM) config.executablePath = process.env.CHROMIUM
const results = [],
  key =
    (process.env.FILTER && process.env.EXTRA !== '1' ? 'sample-' : 'browser-') +
    role +
    '-' +
    engine +
    '-' +
    size
const write = () => save(key + '.json', results)
const browser = await { chromium, firefox, webkit }[engine].launch(config)
mkdirSync(out + '/shots', { recursive: true })
const ctx = await browser.newContext({
  viewport: { width, height },
  locale: 'sv-SE',
  timezoneId: 'Europe/Stockholm',
  reducedMotion: 'reduce',
  serviceWorkers: 'block',
})
await ctx.route('**/*', (route) => {
  const u = new URL(route.request().url())
  return [origin, auth].includes(u.origin) ? route.continue() : route.abort()
})
let page = await ctx.newPage()
page.setDefaultTimeout(18000)
page.setDefaultNavigationTimeout(40000)
let failures = [],
  errors = 0,
  problems = []
function monitor() {
  const current = page
  page.on('pageerror', (e) => {
    if (page !== current) return
    errors++
    problems.push(e.name + ' ' + e.message.slice(0, 120).replace(/(https?:|[a-zA-Z0-9._-]{30,}).*/, '…'))
  })
  page.on('response', (r) => {
    if (page !== current) return
    const u = new URL(r.url())
    if (r.status() >= 400 && [origin, auth].includes(u.origin))
      failures.push([u.pathname.replace(/[a-f0-9-]{36}/g, '[id]'), r.status()])
  })
}
monitor()
await ctx.addInitScript(() => {
  window.auditVitals = {}
  if (!('PerformanceObserver' in window)) return
  for (const name of ['largest-contentful-paint', 'layout-shift']) {
    if (!PerformanceObserver.supportedEntryTypes.includes(name)) continue
    new PerformanceObserver((list) => {
      for (const row of list.getEntries()) {
        if (name === 'largest-contentful-paint') window.auditVitals.lcp = Math.round(row.startTime)
        else if (!row.hadRecentInput) window.auditVitals.shift = (window.auditVitals.shift || 0) + row.value
      }
    }).observe({ type: name, buffered: true })
  }
})
async function signIn() {
  if (!['owner', 'viewer', 'new', 'admin'].includes(role) || !process.env.NKPW)
    throw Error('Missing local fixture')
  await page.goto(origin + '/login', { waitUntil: 'load' })
  await page.locator('[name=email]').fill(role + '@audit.example.org')
  await page.locator('[name=password]').fill(process.env.NKPW)
  await page.locator('form button[type=submit]').last().click()
  await page.waitForURL((u) => u.pathname !== '/login')
  if (new URL(page.url()).pathname === '/villkor/godkann') {
    await page.getByRole('checkbox').first().click()
    await page
      .getByRole('button', { name: /godkänn|acceptera/i })
      .first()
      .click()
    await page.waitForURL((u) => u.pathname !== '/villkor/godkann')
  }
  await page.goto(origin + '/app', { waitUntil: 'domcontentloaded' })
  const final = new URL(page.url()).pathname
  const pass =
    role === 'owner' || role === 'viewer'
      ? final === '/app'
      : role === 'new'
        ? final === '/onboarding'
        : !final.startsWith('/login')
  results.push({ path: '/login', step: 'login', final, status: pass ? 'PASS' : 'FAIL', failures })
  write()
  if (!pass) throw Error('Local login did not reach expected workspace: ' + final)
}
async function inspect(path, url = path) {
  failures = []
  errors = 0
  problems = []
  const entry = { path, step: 'render', status: 'BLOCKED' }
  try {
    {
      console.log('checking', path)
      const previous = page
      page = await ctx.newPage()
      monitor()
      previous.close().catch(() => {})
    }
    const response = await page.goto(origin + url, { waitUntil: 'domcontentloaded', timeout: 45000 })
    await page.waitForFunction(() => document.body?.innerText.trim().length > 4, {}, { timeout: 6500 })
    await page.waitForTimeout(role === 'public' ? 300 : 700)
    const details = await page.evaluate(() => ({
      final: location.pathname,
      title: Boolean(document.title),
      h1: document.querySelectorAll('h1').length,
      overflow: document.documentElement.scrollWidth - innerWidth,
      controls: document.querySelectorAll('button,a[href],input,textarea,select').length,
      empty: document.body.innerText.trim().length < 5,
      crashed:
        /Application error:|This page could not be found|Unhandled Runtime Error|Internal Server Error/i.test(
          document.body.innerText,
        ),
      ...window.auditVitals,
    }))
    if (url !== path && details.final === url) details.final = path
    details.final = details.final.replace(/[0-9a-f-]{36}/g, '[id]')
    Object.assign(entry, details, { http: response.status(), errors, failures, problems })
    if (
      !response.ok() ||
      details.empty ||
      details.crashed ||
      details.overflow > 2 ||
      errors ||
      failures.some((f) => f[1] >= 500)
    )
      entry.status = 'FAIL'
    else if (details.final !== path) entry.status = 'BLOCKED'
    else entry.status = 'PASS'
    if (
      engine === 'chromium' &&
      size === 'desktop' &&
      details.final === path &&
      details.controls < 500 &&
      process.env.SKIP_AXE !== '1'
    ) {
      try {
        await page.evaluate(axes)
        entry.axe = await page.evaluate(async () => {
          const { violations } = await window.axe.run(document, {
            runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
          })
          return violations.map((v) => ({
            id: v.id,
            impact: v.impact,
            count: v.nodes.length,
            selector: v.nodes[0]?.target?.[0]?.slice(0, 100),
          }))
        })
      } catch {
        entry.axeError = true
      }
    }
    if (path === '/agency/clients' && details.overflow > 2) {
      const table = page.locator('main table').first()
      if (await table.count()) {
        await table.evaluate((t) => t.scrollIntoView({ block: 'start' }))
        await page.waitForTimeout(500)
        entry.tableWidth = await table.evaluate((t) => t.scrollWidth)
      }
    }
    if (entry.status === 'FAIL' || ['/', '/login', '/app', '/customers', '/bookkeeping'].includes(path))
      await page
        .screenshot({ path: out + '/shots/' + key + path.replaceAll('/', '-') + '.png', timeout: 6000 })
        .catch(() => {})
  } catch (e) {
    entry.reason = e.name
    entry.failures = failures
    console.log(e.message.split('\n')[0].slice(0, 120))
  }
  results.push(entry)
  write()
  console.log(path, entry.status, entry.http, entry.final, entry.overflow, entry.axe?.length)
}
try {
  if (role !== 'public') await signIn()
  const candidates = inventory.pages.filter(({ file, path }) => {
    if (path.includes('[')) return false
    if (process.env.FILTER && !new RegExp(process.env.FILTER).test(path)) return false
    if (role === 'public')
      return (
        path.startsWith('/docs/api') ||
        file.startsWith('app/(public)') ||
        ['/login', '/register', '/forgot-password', '/confirm-email', '/reset-password'].includes(path)
      )
    if (
      role === 'owner' &&
      [
        '/access-pending',
        '/companies/new',
        '/villkor/godkann',
        '/account/set-password',
        '/mfa/enroll',
        '/mfa/verify',
      ].includes(path)
    )
      return true
    if (role === 'admin') return path.startsWith('/platform')
    if (role === 'new') return path.startsWith('/onboarding') || path === '/select-company'
    if (role === 'viewer')
      return ['/app', '/customers', '/bookkeeping', '/reports', '/settings/account'].includes(path)
    return file.startsWith('app/(dashboard)') && !path.startsWith('/platform')
  })
  if (process.env.DYNAMIC === '1' && (role === 'owner' || role === 'admin')) {
    if (process.env.PGHOST !== '127.0.0.1' || process.env.PGPORT !== '58433') throw Error('Expected local DB')
    const { company } = JSON.parse(readFileSync(out + '/fixture.json'))
    if (!/^[a-f0-9-]{36}$/.test(company)) throw Error('Missing fixture')
    if (role === 'owner') {
      for (const [table, segment] of [
        ['customers', 'customers'],
        ['suppliers', 'suppliers'],
        ['articles', 'articles'],
        ['journal_entries', 'bookkeeping'],
      ]) {
        const id = execFileSync(
          'psql',
          ['-XAtq', '-c', `select id from ${table} where company_id='${company}' order by id limit 1`],
          { encoding: 'utf8' },
        ).trim()
        if (/^[a-f0-9-]{36}$/.test(id)) await inspect('/' + segment + '/[id]', '/' + segment + '/' + id)
      }
      for (const [, slug] of read('lib/reports/catalog.ts').matchAll(/slug: '([\w-]+)'/g)) {
        if (slug !== 'kassaflodesanalys') await inspect('/reports/' + slug)
      }
    } else await inspect('/platform/companies/[companyId]', '/platform/companies/' + company)
  }
  if (process.env.EXTRA === '1' && role === 'owner') {
    if (process.env.PGHOST !== '127.0.0.1' || process.env.PGPORT !== '58433') throw Error('Expected local DB')
    const { company } = JSON.parse(readFileSync(out + '/fixture.json'))
    if (!/^[a-f0-9-]{36}$/.test(company)) throw Error('Missing fixture')
    const id = execFileSync(
      'psql',
      [
        '-XAtq',
        '-c',
        `select id from supplier_invoices where company_id='${company}' and supplier_invoice_number='Audit-2026-01'`,
      ],
      { encoding: 'utf8' },
    ).trim()
    if (/^[a-f0-9-]{36}$/.test(id)) await inspect('/supplier-invoices/[id]', '/supplier-invoices/' + id)
    await inspect('/extensions/[sector]', '/extensions/general')
    await inspect('/extensions/[sector]/[extension]', '/extensions/general/nordklart-migration')
    await inspect('/e/[sector]/[slug]', '/e/general/nordklart-migration')
    await inspect('/sandbox')
  }
  for (const { path } of candidates) await inspect(path)
  if (role !== 'public') {
    const response = await ctx.request.post(origin + '/api/auth/logout', { maxRedirects: 0 })
    await page.goto(origin + '/app', { waitUntil: 'domcontentloaded' })
    const final = new URL(page.url()).pathname
    results.push({
      step: 'logout',
      path: '/api/auth/logout',
      http: response.status(),
      final,
      status: response.ok() && final === '/login' ? 'PASS' : 'FAIL',
    })
  }
} catch (err) {
  results.push({ path: '/login', step: 'error', status: 'BLOCKED', reason: err.name, failures })
  console.error(err.name, new URL(page.url()).pathname, failures.slice(-3))
  process.exitCode = 1
} finally {
  write()
  await browser.close()
}
if (results.some((r) => r.status === 'FAIL')) process.exitCode = 1
