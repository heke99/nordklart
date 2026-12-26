import { existsSync, readFileSync } from 'node:fs'
import { out, read } from '../inventory.mjs'
import { origin, fixture, context, launch, localRecord as one, clean, write } from './lab.mjs'
const { pages } = JSON.parse(readFileSync(out + '/inventory.json'))
const sale = one('invoices', "notes='Lab sale control'")
const emp = one('employees', 'id in (select employee_id from salary_run_employees)')
const run = one('salary_runs', 'period_month=4 and period_year=2026')
const bill = one('supplier_invoices', "supplier_invoice_number='Audit-2026-01'")
const paths = {
  '/settings/[[...section]]': '/salary',
  '/assets/[id]/dispose': '/assets/' + one('assets', "name='Lab inventarie'") + '/dispose',
  '/invoices/[id]': '/invoices/' + sale,
  '/invoices/[id]/credit': '/invoices/' + sale + '/credit',
  '/invoices/[id]/edit': '/invoices/' + one('invoices', "notes='Lab edit'") + '/edit',
  '/invoices/recurring/[id]': '/invoices/recurring/' + one('recurring_invoice_schedules'),
  '/salary/employees/[id]': '/salary/employees/' + emp,
  '/salary/runs/[id]': '/salary/runs/' + run,
  '/salary/runs/[id]/employees/[employeeId]': '/salary/runs/' + run + '/employees/' + emp,
  '/expenses/[id]': '/expenses/' + bill,
  '/supplier-invoices/[id]': '/supplier-invoices/' + bill,
  '/chat/[id]': '/chat/' + one('agent_conversations', "title='Lab konversation'"),
  '/customers/[id]': '/customers/' + one('customers', "name='Kund 0001'"),
  '/articles/[id]': '/articles/' + one('articles', "name='Audit articles'"),
  '/suppliers/[id]': '/suppliers/' + one('suppliers', "name='Audit suppliers'"),
  '/bookkeeping/[id]': '/bookkeeping/' + one('journal_entries', "description='Audit reference 125'"),
  '/platform/companies/[companyId]': '/platform/companies/' + fixture.company,
  '/extensions/[sector]': '/extensions/general',
  '/extensions/[sector]/[extension]': '/extensions/general/nordklart-migration',
  '/e/[sector]/[slug]': '/e/general/nordklart-migration',
  '/invite/[token]': '/invite/lab-invalid',
  '/invoice-action/[token]': '/invoice-action/lab-invalid',
  '/docs/api/reference/[slug]': '/docs/api/reference/companies',
  '/docs/api/cookbook/[slug]': '/docs/api/cookbook/quickstart',
}
const tests = []
for (const { path, file } of pages) {
  const role = path.startsWith('/platform')
    ? 'admin'
    : file.startsWith('app/(public)') ||
        path.startsWith('/docs/') ||
        [
          '/login',
          '/forgot-password',
          '/confirm-email',
          '/register',
          '/reset-password',
          '/invite/[token]',
        ].includes(path)
      ? 'public'
      : path.startsWith('/onboarding') || path === '/select-company'
        ? 'new'
        : 'owner'
  if (path === '/reports/[slug]') {
    for (const [, slug] of read('lib/reports/catalog.ts').matchAll(/slug: '([\w-]+)'/g)) {
      if (slug !== 'kassaflodesanalys')
        tests.push({ role, path, view: '/reports/' + slug, url: '/reports/' + slug })
    }
  } else tests.push({ role, path, view: path, url: paths[path] ?? path })
}
for (const view of [
  '/app',
  '/articles',
  '/customers',
  '/invoices',
  '/bookkeeping',
  '/transactions',
  '/salary',
  '/reports',
  '/settings/account',
])
  tests.push({ role: 'viewer', path: view, view, url: view })
if (tests.some((t) => t.url.includes('['))) throw Error('Missing local path')
const width = Number(process.argv[2] || 1440)
if (![390, 1440].includes(width)) throw Error('Expected width')
const subset = process.env.VIEWS ? new RegExp(process.env.VIEWS) : null
const first = 'controls-' + width
const recheck = process.env.UI_RECHECK === '1'
const retry = process.env.UI_TRIAL_RECHECK === '1'
const trial = retry || process.env.UI_TRIAL === '1'
if (trial && (subset || recheck)) throw Error('Run actionability separately')
const prefix = (retry ? 'retry-' : trial ? 'trial-' : subset ? 'sample-' : recheck ? 'recheck-' : '') + first
const load = (name) => JSON.parse(readFileSync(out + '/ui/' + name + '.json'))
const prior = retry ? load('trial-' + first) : recheck ? load(first) : []
const saved = process.env.UI_RESUME === '1' && existsSync(out + '/ui/' + prefix + '.json') ? load(prefix) : []
const same = (x, y) => x.role === y.role && x.view === y.view
function needsCheck(t) {
  if (saved.some((r) => same(t, r))) return false
  if (retry) {
    const row = prior.find((r) => same(t, r))
    return (
      row &&
      (row.state === 'BLOCKED' ||
        row.controls.some((c) => c.trial && !['READY', 'DISABLED'].includes(c.trial)))
    )
  }
  if (subset) return subset.test(t.view)
  if (!recheck) return true
  const r = prior.find((x) => same(x, t))
  if (!r) return false
  return (
    r.state === 'BLOCKED' ||
    r.errors.some(([code, path]) => code === 404 && path.startsWith('/api/salary/')) ||
    r.controls.some((c) => c.checked && c.checked !== 'PASS') ||
    (r.state === 'OPEN' && r.role === 'owner' && !r.controls.some((c) => c.zone === 'main')) ||
    (r.state === 'OPEN' &&
      ['/articles', '/customers', '/suppliers'].includes(t.view) &&
      r.controls.length < 10)
  )
}
const queue = tests
  .filter(needsCheck)
  .sort((a, b) => Number(a.view === '/app') - Number(b.view === '/app') || a.role.localeCompare(b.role))

const browser = await launch()
const contexts = new Map()
async function inspect(ctx, page, { role, path, view, url }) {
  const row = { view, path, role, width, controls: [], errors: [], js: 0, requests: 0 }
  const start = performance.now()
  if (path.startsWith('/docs/')) {
    const r = await ctx.request.get(origin + url, { maxRedirects: 0 })
    row.http = r.status()
    row.state = 'EXTERNAL'
    row.dest = new URL(r.headers().location ?? '/', origin).hostname
    return row
  }
  page.removeAllListeners('response')
  page.removeAllListeners('pageerror')
  page.on('pageerror', () => row.js++)
  page.on('response', (r) => {
    const u = new URL(r.url())
    if (![origin, 'http://127.0.0.1:58431'].includes(u.origin)) return
    if (['fetch', 'xhr'].includes(r.request().resourceType())) row.requests++
    if (r.status() >= 400) row.errors.push([r.status(), clean(u.pathname)])
  })
  try {
    const r = await page.goto(origin + url, { waitUntil: 'load', timeout: view === '/app' ? 185000 : 60000 })
    row.http = r.status()
    await page.waitForFunction(() => document.body?.innerText.trim().length > 4, {}, { timeout: 7500 })
    await page.waitForLoadState('networkidle', { timeout: 4800 }).catch(() => {
      row.busy = true
    })
    if (retry) await page.waitForTimeout(1000)
    if (recheck && ['/expenses/new', '/settings'].includes(view))
      await page.waitForURL((u) => u.pathname !== view, { timeout: 8500 }).catch(() => {})
    if (
      recheck &&
      role === 'owner' &&
      view !== '/settings/[[...section]]' &&
      new URL(page.url()).pathname === url
    ) {
      await page
        .locator('main :is(a,button,input,textarea):visible')
        .first()
        .waitFor({ timeout: 5000 })
        .catch(() => {})
    }
    await page.waitForTimeout(recheck ? 650 : 220)
    const modal = path === '/settings/[[...section]]'
    if (modal) {
      await page.keyboard.press('Control+Comma')
      await page.getByRole('dialog').last().waitFor()
    }
    const final = new URL(page.url()).pathname
    row.dest = clean(final)
    row.ready = Math.round(performance.now() - start)
    if (modal ? !final.startsWith('/settings') : final !== url) {
      row.state = 'REDIRECT'
      return row
    }
    if (!r.ok()) {
      row.state = 'HTTP'
      return row
    }
    const data = await page.evaluate((modal) => {
      const root = modal ? document.querySelector('[role=dialog]') : document
      const elements = Array.from(
        root.querySelectorAll(
          'button,a[href],input,select,textarea,summary,[role=button],[role=link],[role=tab],[role=combobox],[role=checkbox],[role=switch],[role=menuitem],[role=radio],[contenteditable=true]',
        ),
      )
      const controls = []
      for (const [idx, e] of elements.entries()) {
        const r = e.getBoundingClientRect()
        if (
          !r.width ||
          !r.height ||
          !e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) ||
          e.closest('[inert]')
        )
          continue
        const type = e.getAttribute('role') || e.localName
        const label = (
          e.getAttribute('aria-label') ||
          e.innerText ||
          e.title ||
          e.placeholder ||
          e.labels?.[0]?.innerText ||
          ''
        )
          .trim()
          .slice(0, 95)
        let link = ''
        if (e.localName === 'a') {
          const dest = new URL(e.href, location.href)
          link = dest.origin === location.origin ? dest.pathname : 'extern'
        }
        const kind = e.getAttribute('aria-haspopup')
        const expanded = e.getAttribute('aria-expanded')
        const probe =
          type === 'tab'
            ? 'tab'
            : type === 'combobox' && e.localName === 'button'
              ? 'listbox'
              : kind === 'menu'
                ? 'menu'
                : expanded !== null && e.getAttribute('aria-controls') && e.localName === 'button' && !kind
                  ? 'disclosure'
                  : null
        e.setAttribute('data-nk-test', idx)
        controls.push({
          idx,
          type,
          label,
          link,
          probe,
          disabled: e.matches(':disabled,[aria-disabled=true]'),
          tab: e.tabIndex,
          w: Math.round(r.width),
          h: Math.round(r.height),
          zone: e.closest('[role=dialog]')
            ? 'dialog'
            : e.closest('main')
              ? 'main'
              : e.closest('nav,aside,header,footer')
                ? 'navigation'
                : 'övrigt',
        })
      }
      const missing = [
        ...new Set(
          document.body.innerText.match(
            /(?:article_detail|invoice_detail|accruals|invoice_editor)\.[a-z0-9_]+/gi,
          ) || [],
        ),
      ]
      return {
        controls,
        missing,
        overflow: Math.round(document.documentElement.scrollWidth - innerWidth),
        nodes: document.getElementsByTagName('*').length,
        title: !!document.title,
        crash:
          /Application error:|This page could not be found|Unhandled Runtime Error|Internal Server Error/i.test(
            document.body.innerText,
          ),
      }
    }, modal)
    Object.assign(row, data)
    row.state = data.crash ? 'ERROR' : 'OPEN'
    const session = await ctx.newCDPSession(page)
    try {
      const dom = await session.send('DOM.getDocument', { depth: -1, pierce: true })
      const map = new Map()
      function visit(node) {
        const a = node.attributes ?? []
        for (let i = 0; i < a.length; i += 2)
          if (a[i] === 'data-nk-test') map.set(node.backendNodeId, Number(a[i + 1]))
        for (const child of node.children ?? []) visit(child)
      }
      visit(dom.root)
      const { nodes } = await session.send('Accessibility.getFullAXTree')
      const names = new Map(
        nodes
          .filter((n) => !n.ignored && map.has(n.backendDOMNodeId))
          .map((n) => [map.get(n.backendDOMNodeId), n.name?.value || '']),
      )
      for (const el of row.controls) {
        el.named = names.has(el.idx) ? Boolean(names.get(el.idx).trim()) : null
        el.label = clean(names.get(el.idx) || el.label)
        el.link = clean(el.link)
      }
    } finally {
      await session.detach()
    }
    const hits = await page.evaluate(() => {
      const result = {}
      for (const e of document.querySelectorAll('[data-nk-test]')) {
        const i = e.getAttribute('data-nk-test')
        if (e.matches(':disabled,[aria-disabled=true]')) continue
        e.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
        const r = e.getBoundingClientRect()
        const x = r.left + r.width / 2,
          y = r.top + r.height / 2
        const over = document.elementFromPoint(x, y)
        result[i] = over === e || e.contains(over)
      }
      window.scrollTo({ top: 0, behavior: 'instant' })
      return result
    })
    for (const c of row.controls) c.hit = hits[c.idx] ?? null
    if (trial) {
      // Playwright checks scrolling, visibility, stability and hit testing.
      // No handler, navigation or submission is invoked by trial clicks.
      row.controls = row.controls.filter((c) =>
        ['button', 'tab', 'combobox', 'switch', 'checkbox', 'radio', 'menuitem'].includes(c.type),
      )
      for (const c of row.controls) {
        if (c.disabled) {
          c.trial = 'DISABLED'
          continue
        }
        const el = page.locator('[data-nk-test="' + c.idx + '"]')
        const start = performance.now()
        try {
          if (retry)
            await el.evaluate((e) =>
              e.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }),
            )
          if (width === 390) await el.tap({ trial: true, timeout: retry ? 6500 : 2400 })
          else await el.click({ trial: true, timeout: retry ? 6500 : 2400 })
          c.trial = 'READY'
        } catch (e) {
          if (retry)
            c.note = /intercepts pointer events/.test(e.message)
              ? 'Övertäckt'
              : /not stable/.test(e.message)
                ? 'Rörelse'
                : 'Ej fastställt'
          c.trial = (await el.count()) === 0 ? 'CHANGED' : e.name === 'TimeoutError' ? 'TIMEOUT' : 'BLOCKED'
        }
        c.ms = Math.round(performance.now() - start)
      }
      return row
    }
    row.before = row.requests
    if (!modal)
      for (const c of row.controls) {
        if (
          !c.probe ||
          c.disabled ||
          c.link ||
          c.zone === 'navigation' ||
          /logga ut|radera|ta bort|godkänn|spara|skicka|betala|bekräfta|bokför nu|skapa konto|anslut|importera|starta om/i.test(
            c.label,
          )
        )
          continue
        let el = page.locator('[data-nk-test="' + c.idx + '"]')
        const started = performance.now()
        try {
          if (!(await el.isVisible())) continue
          if (c.probe === 'tab' && (await el.getAttribute('aria-selected')) === 'true') continue
          const before = await el.getAttribute('aria-expanded')
          if (before === 'true') continue
          const id = await el.getAttribute('aria-controls')
          await el.click({ timeout: recheck ? 8500 : 3200 })
          if (c.probe === 'tab' || c.probe === 'disclosure') {
            // A disclosure can remount when its content changes. Match the panel relationship.
            if (c.probe === 'disclosure' && id && /^[a-z0-9_:.-]+$/i.test(id))
              el = page.locator('button[aria-controls="' + id + '"]')
            const attr = c.probe === 'tab' ? 'aria-selected' : 'aria-expanded'
            await el
              .and(page.locator('[' + attr + '="true"]'))
              .waitFor({ state: 'attached', timeout: recheck ? 4500 : 2000 })
          } else
            await page
              .locator('[role=' + c.probe + ']:visible')
              .first()
              .waitFor({ timeout: recheck ? 4500 : 1800 })
          c.checked = 'PASS'
        } catch (e) {
          c.checked = e.name === 'TimeoutError' ? 'TIMEOUT' : 'BLOCKED'
        }
        c.ms = Math.round(performance.now() - started)
        if (
          c.probe === 'disclosure' &&
          (await el.isVisible()) &&
          (await el.getAttribute('aria-expanded')) === 'true'
        )
          await el.click({ timeout: recheck ? 5000 : 1500 }).catch(() => {})
        if (c.probe === 'menu' || c.probe === 'listbox') await page.keyboard.press('Escape')
        if (new URL(page.url()).pathname !== final) break
      }
  } catch (e) {
    row.state = 'BLOCKED'
    row.reason = e.name
  }

  return row
}
try {
  async function worker() {
    const tabs = {}
    while (queue.length) {
      const t = queue.shift()
      if (!contexts.has(t.role)) contexts.set(t.role, context(browser, t.role, width))
      const ctx = await contexts.get(t.role)
      if (!tabs[t.role] || tabs[t.role].isClosed()) tabs[t.role] = await ctx.newPage()
      const row = await inspect(ctx, tabs[t.role], t)
      if (row.state === 'BLOCKED' || row.state === 'REDIRECT') await tabs[t.role].close().catch(() => {})
      saved.push(row)
      console.log(
        saved.length,
        t.role,
        t.view,
        row.state,
        row.controls.length,
        row.controls.filter((x) => x.checked).length,
        row.js,
      )
      write(prefix, saved)
    }
  }
  await Promise.all(Array.from({ length: recheck ? 1 : retry ? 2 : trial ? 3 : 2 }, () => worker()))
} finally {
  await browser.close()
}
