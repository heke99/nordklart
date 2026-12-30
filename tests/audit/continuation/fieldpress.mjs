// Local, isolated, synthetic data only. No submit buttons and no change of
// company or workspace. Reject writes and observe immediate-save switches
// with an explicit browser-side 503, before they can reach the lab server.
import { readFileSync, writeFileSync } from 'node:fs'
import { suite, sql, origin, fixture, folder } from './suite.mjs'
import { launch, context } from '../ui/lab.mjs'
import { paths } from '../ui/paths.mjs'
const source = new URL('../../../docs/audits/system/underlag/fort-reglage.tsv', import.meta.url)
if (
  process.env.AUDIT_FLOW_COPY !== 'pgflow10' ||
  process.env.AUDIT_OUTBOX !== 'simulated' ||
  process.env.AUDIT_DOCUMENTS !== '1' ||
  !sql('show data_directory').endsWith('/pgflow10') ||
  origin !== 'http://127.0.0.1:3420'
)
  throw Error('Requires offline local lab')
const raw = readFileSync(source, 'utf8')
  .trimEnd()
  .split('\n')
  .slice(1)
  .map((l) => l.split('\t'))
  .filter((r) => r[6] !== 'button')
const items = raw.map(([view, role, width, , index, zone, type, label], n) => ({
  view,
  role,
  width: Number(width),
  index: Number(index),
  zone,
  type,
  label,
  code: 'R' + String(n + 1).padStart(4, '0'),
}))
const types = ['combobox', 'switch', 'checkbox', 'tab']
if (
  items.length !== 306 ||
  items.some(
    (r) =>
      !types.includes(r.type) ||
      !['viewer', 'admin', 'owner'].includes(r.role) ||
      ![390, 1440].includes(r.width),
  )
)
  throw Error('Invalid inventory')
const lookup = (role, width) => items.filter((i) => i.width === width && i.role === role)
const detail = process.argv.includes('--detail')
const retry = detail || process.argv.includes('--retry')
const prior = retry ? JSON.parse(readFileSync(folder + '/fieldpress.json', 'utf8')) : []
const heading = (r) => /^R[0-9]{4} /.test(r.name)
if (retry) {
  const first = prior.filter(heading)
  const complete = items.every((i) =>
    first.some((r) => {
      const [code, , width, role, view] = r.name.split(' ')
      return code === i.code && Number(width) === i.width && role === i.role && view === i.view
    }),
  )
  if (first.length !== items.length || !complete || !prior.some((r) => r.name === 'Sidfel · antal'))
    throw Error('Finish the matching initial run before retrying')
}
const second = detail ? JSON.parse(readFileSync(folder + '/fieldagain.json', 'utf8')) : []
if (detail && !second.some((r) => r.name === 'Omprov · Sidfel · antal'))
  throw Error('Finish the second pass before inspecting remaining blockers')
const unresolved = detail
  ? second.filter((r) => heading(r) && r.status === 'BLOCKED')
  : prior.filter((r) => heading(r) && r.status !== 'PASS')
if (retry && !unresolved.length) throw Error('No failed or blocked measures to retry')

const fields = [
  'ore_rounding',
  'invoice_show_ocr',
  'invoice_show_bankgiro',
  'invoice_show_plusgiro',
  'invoice_show_swish',
  'invoice_show_logo',
  'invoice_show_company_name',
]
const ownerCompany = () =>
  sql(
    "select count(*) from user_preferences p join auth.users u on u.id=p.user_id where u.email='owner@audit.example.org' and p.active_company_id='" +
      fixture.company +
      "'",
  )
const snapshot = () =>
  sql(
    [
      'company_settings',
      'company_automation_settings',
      'employees',
      'invoices',
      'assets',
      'supplier_invoices',
      'journal_entries',
      'transactions',
    ]
      .map(
        (t) =>
          "select '" +
          t +
          "',count(*),sum(xmin::text::bigint) from " +
          t +
          " where company_id='" +
          fixture.company +
          "'",
      )
      .join(' union all '),
  )
const kinds = new Set(['Val', 'Flik', 'Meny', 'Växla', 'Inaktiv', 'Visning', 'Hinder', 'Simulerat'])
const changeable = [
  '/invoices',
  '/deadlines',
  '/settings/bookkeeping',
  '/settings/automation',
  '/reports',
  '/bookkeeping',
]
const labelOf = (item) => item.label.slice(0, 20) || item.type
const one = (q) => q.first()
const actionTimeout = retry ? 15000 : 4500
const result = (mode, label, value, expected = true) => ({ mode, label, value, expected })
async function runGroup(b, role, width, group, save, stats, compare) {
  const ctx = await context(b, 'public', width)
  let signing = true
  let testing = false
  const intercepted = []
  let extra = 0
  try {
    await ctx.route('**/*', (route) => {
      const req = route.request(),
        u = new URL(req.url())
      if (![origin, 'http://127.0.0.1:58431'].includes(u.origin)) return route.abort()
      if (['GET', 'HEAD', 'OPTIONS'].includes(req.method())) return route.continue()
      if (
        signing &&
        req.method() === 'POST' &&
        ((u.origin !== origin && u.pathname === '/auth/v1/token') ||
          (u.origin === origin && u.pathname === '/api/auth/signup-draft/claim'))
      )
        return route.continue()
      if (u.origin === origin && req.method() === 'PUT' && u.pathname === '/api/settings') {
        const body = req.postDataJSON()
        intercepted.push(fields.map((f) => (Object.hasOwn(body, f) ? body[f] : null)))
      } else if (testing) {
        extra++
        console.log('Blocked local write', role, width, req.method(), u.pathname.split('/')[1])
      }
      return route.fulfill({ status: 503, json: { error: 'Lokalt avbrottsprov' } })
    })
    const p = await ctx.newPage()
    p.setDefaultTimeout(7500)
    const tap = (el) =>
      width === 390 ? el.tap({ timeout: actionTimeout }) : el.click({ timeout: actionTimeout })
    const route = group[0].view
    await p.goto(origin + '/login?next=' + encodeURIComponent(paths[route] ?? route), { waitUntil: 'load' })
    await p.waitForTimeout(500)
    await p.locator('[name=email]').fill(role + '@audit.example.org')
    await p.locator('[name=password]').fill(process.env.NKPW)
    await p.locator('form button[type=submit]').last().click()
    await p.waitForURL((u) => u.pathname !== '/login', { waitUntil: 'domcontentloaded', timeout: 42000 })
    signing = false
    let viewNow = ''
    p.on('pageerror', () => stats.errors.add(viewNow))
    const release = async () => {
      await p.keyboard.press('Escape')
      await p.waitForTimeout(185)
    }
    const visibility = async (el) => {
      await el.evaluate((e) => e.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }))
      const state = await el.evaluate((e) => {
        const r = e.getBoundingClientRect()
        const over = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
        return [r.left >= -1 && r.right <= window.innerWidth + 1, !!over && (e === over || e.contains(over))]
      })
      return state
    }
    for (const view of [...new Set(group.map((r) => r.view))]) {
      viewNow = view
      const work = group.filter((r) => r.view === view)
      const full = lookup(role, width).filter((r) => r.view === view)
      const path = paths[view] ?? view
      const modal = view === '/settings/[[...section]]'
      // Radix temporarily removes the dialog from the accessibility tree
      // while the nested listbox is open. Keep checking its visible trigger.
      const root = modal ? p.getByRole('dialog', { includeHidden: retry }).last() : p.locator('main')
      const all = (type) =>
        modal && detail && type === 'combobox'
          ? root.locator('[role=combobox][aria-label=Inställningar]:visible')
          : root.locator('[role="' + type + '"]:visible')
      const selected = () =>
        all('tab').evaluateAll((t) => t.findIndex((e) => e.getAttribute('aria-selected') === 'true'))
      const at = (item) => full.filter((i) => i.type === item.type).indexOf(item)
      const elFor = (item) => all(item.type).nth(at(item))
      const load = async () => {
        testing = false
        const res = await p.goto(origin + path, { waitUntil: 'load', timeout: 50000 })
        if (!res?.ok() || new URL(p.url()).pathname !== path) throw Error('Missing local view')
        if (modal) {
          await p.waitForTimeout(950)
          await p.keyboard.press('Control+Comma')
          await root.waitFor()
        }
        for (const type of new Set(full.map((i) => i.type))) {
          const expected = full.filter((i) => i.type === type).length
          await all(type)
            .nth(expected - 1)
            .waitFor({ timeout: 22000 })
        }
        await p.waitForTimeout(430)
        testing = true
      }
      const combo = async (item, el) => {
        const input = await el.evaluate((n) => n.localName === 'input')
        const text = async () => (input ? await el.inputValue() : (await el.innerText()).trim())
        const before = await text()
        const options = p.locator('[role=listbox]:visible [role=option]:visible')
        const lists = p.locator('[role=listbox]:visible')
        const open = async () => {
          const started = performance.now()
          await tap(el)
          await one(lists).waitFor({ timeout: retry ? 9000 : 4000 })
          await one(options).waitFor({ timeout: retry ? 9000 : 3800 })
          if (retry)
            console.log(
              'Menu visible',
              item.code,
              Math.round(performance.now() - started),
              'ms',
              await options.count(),
              'options',
            )
        }
        if (retry && view === '/invoices/new' && !item.label && at(item) === 2) {
          // A select with no options has no visible height. Observe expansion
          // independently of the rendered menu size and then choose a local customer.
          const caption = width + ' px Moms i ny faktura'
          await tap(el)
          await p.waitForTimeout(540)
          const expanded = (await el.getAttribute('aria-expanded')) === 'true'
          const choices = await options.count()
          await release()
          const closed = (await el.getAttribute('aria-expanded')) !== 'true'
          await tap(all('combobox').first())
          await tap(p.getByRole('option', { name: 'Kund 0001', exact: true }).first())
          await p.waitForTimeout(440)
          await open()
          const rates = (await options.allTextContents()).map((value) => parseInt(value, 10))
          compare(caption + ' · momssatser efter kundval', rates, [25, 12, 6, 0])
          await tap(options.filter({ hasText: /^12%$/ }).first())
          await one(lists).waitFor({ state: 'hidden' })
          const changed = (await text()) === '12%'
          await open()
          await tap(options.filter({ hasText: /^25%$/ }).first())
          await one(lists).waitFor({ state: 'hidden' })
          compare(
            caption + ' · byte till 12 och tillbaka till 25 procent',
            [changed, (await text()) === '25%'],
            [true, true],
          )
          return result(
            'Meny',
            'Moms före kundval · öppnad, val finns, går att stänga',
            [expanded, choices > 0, closed],
            [true, true, true],
          )
        }
        await open()
        const expanded = (await el.getAttribute('aria-expanded')) === 'true'
        const labels = await options.allTextContents()
        if (retry && view === '/settings/bookkeeping' && item.label === 'Regelverk') {
          if (!before.startsWith('K2 ')) throw Error('Expected local K2 fixture')
          await tap(options.filter({ hasText: /^K3 / }).first())
          const confirmation = p.getByRole('dialog', { name: 'Byta till K3?' })
          await confirmation.waitFor()
          const warning = (await confirmation.innerText()).includes('Bytet är permanent')
          await release()
          await confirmation.waitFor({ state: 'hidden' })
          return result(
            'Meny',
            'Regelverk · K3-val, varning, avbrutet och oförändrat K2',
            [expanded, warning, (await text()) === before],
            [true, true, true],
          )
        }
        const alternate = labels.findIndex((l) => l.trim() && l.trim() !== before)
        const previous = labels.findIndex((l) => l.trim() === before)
        const next = one(p.locator('[role=listbox]:visible [role=option]:visible').nth(alternate))
        if (
          !input &&
          changeable.includes(view) &&
          item.label !== 'Inställningar' &&
          previous >= 0 &&
          alternate >= 0 &&
          (await next.isEnabled())
        ) {
          await tap(next)
          await one(lists).waitFor({ state: 'hidden', timeout: 3600 })
          await p.waitForTimeout(230)
          const changed = (await text()) === labels[alternate].trim()
          await open()
          const back = (await options.allTextContents()).findIndex((l) => l.trim() === before)
          if (back < 0) throw Error('No return to previous choice')
          await tap(options.nth(back))
          await one(lists).waitFor({ state: 'hidden', timeout: 3600 })
          await p.waitForTimeout(225)
          return result(
            'Val',
            labelOf(item) + ' · öppnad, ändrad och återställd',
            [expanded, changed, (await text()) === before],
            [true, true, true],
          )
        }
        await release()
        const shut = !(await one(lists).isVisible()) && (await el.getAttribute('aria-expanded')) !== 'true'
        return result(
          'Meny',
          labelOf(item) + ' · öppnad med val, stängd och oförändrad',
          [expanded, labels.length > 0, shut, (await text()) === before],
          [true, true, true, true],
        )
      }
      const toggle = async (item, el) => {
        const before = await el.getAttribute('aria-checked')
        const inverse = before === 'true' ? 'false' : 'true'
        if (!['true', 'false'].includes(before)) throw Error('Expected binary control')
        if (retry && view === '/assets/[id]/dispose' && item.label === 'Bokför jämkning') {
          const vat = root.locator('#originalInputVat')
          await vat.waitFor()
          const correction = await root
            .getByText(/^Inom korrigeringstid/)
            .first()
            .innerText()
          const [left, months] = [...correction.matchAll(/([0-9]+)/g)].map((x) => Number(x[1]))
          if (!left || !months || left > months) throw Error('Missing correction period')
          const expected = (12000 * left) / months
          const amount = async (value) => {
            await vat.fill(value)
            await p.waitForTimeout(300)
            const text = await root
              .getByText('Beräknad jämkning', { exact: true })
              .locator('..')
              .locator('div')
              .first()
              .innerText()
            return Number(text.replace(/[^0-9,.-]/g, '').replace(',', '.'))
          }
          const probe = width + ' px Beräknad jämkning · 12 000 kr · ' + left + ' av ' + months + ' månader'
          compare(probe + ' med punkt', await amount('12000.00'), expected)
          compare(probe + ' med komma', await amount('12000,00'), expected)
          await vat.fill('12000')
          const transitions = await el.evaluateHandle((n) => {
            const changes = []
            const collect = (events) => changes.push(...events.map((e) => e.oldValue))
            const observer = new MutationObserver(collect)
            observer.observe(n, {
              attributes: true,
              attributeFilter: ['aria-checked'],
              attributeOldValue: true,
            })
            return { changes, observer }
          })
          await tap(el)
          await p.waitForTimeout(675)
          const phase = await transitions.evaluate(({ changes, observer }) => {
            observer.disconnect()
            return changes
          })
          await transitions.dispose()
          const after = await el.getAttribute('aria-checked')
          const hidden = await vat.isHidden()
          compare(width + ' px Avval av jämkning kvarstår utan omedelbar återaktivering', phase, ['true'])
          if (after === 'false') await tap(el)
          await p.waitForTimeout(260)
          return result(
            'Växla',
            'Bokför jämkning · först på, av efter tryck, fält dolt, återställning',
            [before, after, hidden, await el.getAttribute('aria-checked')],
            ['true', 'false', true, 'true'],
          )
        }
        if (view === '/settings/invoicing') {
          const start = intercepted.length
          const toast = p.getByText('Kunde inte spara', { exact: true })
          await tap(el)
          const warned = await toast
            .first()
            .waitFor({ timeout: 3000 })
            .then(
              () => true,
              () => false,
            )
          await p.waitForTimeout(240)
          const change = intercepted[start]
          const right =
            change?.filter((v) => v !== null).length === 1 && change[at(item)] === (inverse === 'true')
          return result(
            'Simulerat',
            'PDF ' + (at(item) + 1) + ' · endast rätt val, avslag, feltext, oförändrad',
            [intercepted.length - start, !!right, warned, (await el.getAttribute('aria-checked')) === before],
            [1, true, true, true],
          )
        }
        await tap(el)
        await p.waitForTimeout(165)
        const changed = (await el.getAttribute('aria-checked')) === inverse
        if (changed) await tap(el)
        await p.waitForTimeout(175)
        return result(
          'Växla',
          labelOf(item) + ' · ändrat och återställt läge',
          [changed, (await el.getAttribute('aria-checked')) === before],
          [true, true],
        )
      }
      const tab = async (item, el) => {
        const firstTab = await selected()
        const target = at(item)
        if (detail && view === '/settings/assistant') {
          // On soft navigation Next can place the active panel in a dialog.
          // Follow the exposed tabs and ignore the aria-hidden background.
          const label = (index) => full.filter((i) => i.type === 'tab')[index].label
          const pathMatches = (index) => (u) =>
            u.pathname === view && u.searchParams.get('view') === [null, 'skills', 'faq'][index]
          const dialog = p.getByRole('dialog').last()
          const wasDialog = await dialog.isVisible()
          const choose = async (index) => {
            await tap(p.getByRole('tab', { name: label(index), exact: true }).last())
            await p.waitForURL(pathMatches(index), { timeout: 24000, waitUntil: 'commit' })
            const active = p.getByRole('tab', { name: label(index), exact: true, selected: true }).last()
            await active.waitFor({ timeout: 14500 })
            const panel = p.getByRole('tabpanel').filter({ hasText: /\S/ }).last()
            await panel.waitFor({ timeout: 12000 })
            const content = await panel.evaluate((n) => [n.id, n.innerText.trim().length > 0])
            return [
              content[0] === (await active.getAttribute('aria-controls')),
              content[1],
              await dialog.isVisible(),
            ]
          }
          const route = [wasDialog]
          if (firstTab === target) route.push((await choose(1))[2])
          const reached = await choose(target)
          route.push(reached[2])
          const returned = target === firstTab ? reached : await choose(firstTab)
          if (target !== firstTab) route.push(returned[2])
          compare(
            width + ' px ' + label(target) + ' · dialog före och efter två flikbyten från helsida',
            route,
            [false, false, false],
          )
          const restored = pathMatches(firstTab)(new URL(p.url()))
          if (target === 0 && returned[2]) {
            await p.keyboard.press('Escape')
            const closed = await dialog.waitFor({ state: 'hidden', timeout: 14500 }).then(
              () => true,
              () => false,
            )
            const destination = new URL(p.url()).pathname
            compare(
              width + ' px Stäng dialogen efter återgång till Minne · kvar i inställningarna',
              [closed, destination === view ? 'Assistenten' : destination === '/salary' ? 'Lön' : 'Annan vy'],
              [true, 'Assistenten'],
            )
          }
          return result(
            'Flik',
            labelOf(item) + ' · aktiv flik, tillhörande innehåll och tillbaka i förgrunden',
            [reached[0], reached[1], returned[0], returned[1], restored],
            [true, true, true, true, true],
          )
        }
        const waitTab = async (index, initialWait) => {
          if (retry) {
            // Some tab switches (e.g. assistant settings) navigate to a
            // server-rendered URL. Wait for that URL and the selected tab.
            if (view === '/settings/assistant') {
              await p.waitForURL(
                (u) => u.pathname === view && u.searchParams.get('view') === [null, 'skills', 'faq'][index],
                { timeout: 26000, waitUntil: 'commit' },
              )
            }
            await all('tab').nth(index).and(p.locator('[aria-selected=true]')).waitFor({ timeout: 18500 })
            if (view === '/settings/assistant') {
              await root.getByRole('tabpanel').filter({ hasText: /\S/ }).first().waitFor({ timeout: 14500 })
            }
          }
          await p.waitForTimeout(initialWait)
        }
        if (firstTab === target) {
          const next = (target + 1) % (await all('tab').count())
          await tap(all('tab').nth(next))
          await waitTab(next, 210)
          if ((await selected()) !== next) throw Error('Alternative tab did not open')
        }
        await tap(el)
        await waitTab(target, 325)
        const correct = (await selected()) === target
        const hasContent = await el.evaluate((n) => {
          const panel = document.getElementById(n.getAttribute('aria-controls'))
          if (panel) return panel.getBoundingClientRect().height > 0 && panel.innerText.trim().length > 0
          const parent = n.closest('main') || document.body
          return parent.innerText.replace(n.closest('[role=tablist]')?.innerText ?? '', '').trim().length > 0
        })
        if (firstTab !== target && firstTab >= 0) {
          await tap(all('tab').nth(firstTab))
          await waitTab(firstTab, 225)
        }
        return result(
          'Flik',
          labelOf(item) + ' · markerad, innehåll, tillbaka',
          [correct, hasContent, (await selected()) === firstTab],
          [true, true, true],
        )
      }
      console.log('Opening', role, width, view, work.length)
      let again = true,
        failed = 0
      for (const item of [...work].sort((a, b) => Number(a.type === 'tab') - Number(b.type === 'tab'))) {
        let step = 'Öppna vy'
        try {
          if (detail && view === '/settings/assistant' && at(item) === 0) {
            // Seed one known predecessor for the modal's history-back action.
            await p.goto(origin + '/salary', { waitUntil: 'load' })
            if (new URL(p.url()).pathname !== '/salary') throw Error('Missing local predecessor')
          }
          if (again || (detail && view === '/settings/assistant')) {
            await load()
            again = false
          }
          step = 'Identifiera'
          const el = elFor(item)
          const matches = full.filter((i) => i.type === item.type)
          // In the second pass wait for journal filters and period captions
          // to reappear after asynchronous loading of the period list.
          if (retry)
            await all(item.type)
              .nth(matches.length - 1)
              .waitFor({ timeout: 13500 })
          if (retry && item.type === 'combobox' && item.label.startsWith('2026 (')) {
            await all(item.type)
              .filter({ hasText: item.label.slice(0, 19) })
              .first()
              .waitFor({ timeout: 13500 })
          }
          if ((await all(item.type).count()) !== matches.length) throw Error('Different control count')
          await el.waitFor({ timeout: 3500 })
          const aria = await el.ariaSnapshot({ timeout: 2200 })
          const label = (await el.innerText()).trim()
          const title = await el.evaluate((n) =>
            [n.getAttribute('aria-label'), n.labels?.[0]?.innerText, n.getAttribute('placeholder')]
              .filter(Boolean)
              .join(' ')
              .trim(),
          )
          const clean = (s) =>
            s
              .toLowerCase()
              .replace(/\s+/g, ' ')
              .replace(/\(\d+\)/g, '')
              .trim()
          const expected = clean(item.label).slice(0, 19)
          const match =
            !item.label ||
            [aria, label, title].some((s) => clean(s).includes(expected)) ||
            (item.label === 'Testpost' && /^Kund /.test(label))
          if (!match) throw Error('Different caption')
          if (!/^- (?:switch|checkbox|combobox|tab) ".*?"/.test(aria)) stats.unnamed.push(item.code)
          step = 'Nåbarhet'
          const [fit, hit] = await visibility(el)
          if (!fit) stats.cuts.push(item.code)
          if (!hit) stats.misses.push(item.code)
          step = 'Aktivering'
          const r = (await el.isDisabled())
            ? result('Inaktiv', labelOf(item) + ' spärrad', true)
            : item.type === 'combobox'
              ? await combo(item, el)
              : item.type === 'tab'
                ? await tab(item, el)
                : await toggle(item, el)
          save(item, r)
          if (JSON.stringify(r.value) !== JSON.stringify(r.expected)) again = true
        } catch (e) {
          console.log(
            'Interrupted',
            item.code,
            step,
            e.name,
            e.message.match(/^(?:Different |Expected |Missing |No return|Alternative )[^\n]+/)?.[0],
            e.stack?.match(/fieldpress.mjs:\d+/)?.[0],
          )
          save(item, result('Hinder', 'Ej slutförd', step + ' ' + e.name))
          again = true
          failed++
          if (failed === work.length) console.log('Unresolved view', view, width)
        }
      }
    }
    // Repeat the independent page error and clipping checks, with no second
    // R-code entry for controls already operated successfully.
    if (retry && !detail && role === 'owner' && width === 390) {
      viewNow = '/supplier-invoices'
      await p.goto(origin + viewNow, { waitUntil: 'load' })
      const allTab = p.locator('main').getByRole('tab', { name: 'Alla', exact: true })
      await allTab.waitFor({ timeout: 22000 })
      await p.waitForTimeout(620)
      const [inViewport, reachable] = await visibility(allTab)
      const geometry = await allTab.evaluate((tab) => {
        const list = tab.closest('[role=tablist]')
        const clip = list.getBoundingClientRect()
        const r = tab.getBoundingClientRect()
        const hidden = Math.max(0, Math.min(r.width, Math.max(clip.left, 0) - r.left))
        return [r.left, r.width, clip.left, list.clientWidth, list.scrollWidth, list.scrollLeft, hidden].map(
          Math.round,
        )
      })
      console.log('Alla tab · left width clipLeft clientWidth scrollWidth scrollLeft hidden', geometry)
      compare(
        '390 px Leverantörsfakturor · Alla efter centrering · avklippta px till vänster, inom skärm, träffbar mittpunkt',
        [geometry[6], inViewport, reachable],
        [0, true, true],
      )
      viewNow = '/settings/api'
      const errors = []
      p.on('pageerror', (error) =>
        errors.push(/\b418\b|hydration/i.test(error.message) ? 'Hydrering' : 'Annat fel'),
      )
      await p.goto(origin + viewNow, { waitUntil: 'load' })
      await p.locator('main [role=combobox]:visible').first().waitFor({ timeout: 22000 })
      await p.waitForTimeout(970)
      compare('390 px API-inställningar · inga sidfel under visning', errors, [])
    }
    stats.denied += intercepted.length
    stats.extra += extra
  } finally {
    await ctx.close()
  }
}
await suite(
  detail ? 'fielddetail' : retry ? 'fieldagain' : 'fieldpress',
  async ({ compare, blocked }) => {
    if (ownerCompany() !== '1') throw Error('Wait for original local company')
    const snapshotBefore = snapshot()
    const stats = { cuts: [], misses: [], errors: new Set(), unnamed: [], denied: 0, extra: 0 }
    const used = new Set()
    function save(item, r) {
      if (!kinds.has(r.mode) || used.has(item.code)) throw Error('Unknown mode or duplicate')
      used.add(item.code)
      const name = [item.code, r.mode, item.width, item.role, item.view, r.label].join(' ')
      if (r.mode === 'Hinder') blocked(name, r.value)
      else compare(name, r.value, r.expected)
    }
    const browser = await launch()
    try {
      for (const role of ['viewer', 'admin', 'owner'])
        for (const width of [390, 1440]) {
          const group = lookup(role, width).filter(
            (i) => !retry || unresolved.some((r) => r.name.startsWith(i.code + ' ')),
          )
          if (group.length) await runGroup(browser, role, width, group, save, stats, compare)
        }
    } finally {
      await browser.close()
    }
    const extraCheck = (name, actual, expected) =>
      compare((detail ? 'Fördjupning · ' : retry ? 'Omprov · ' : '') + name, actual, expected)
    extraCheck('Inventering i samma vy, roll och bredd', used.size, retry ? unresolved.length : 306)
    extraCheck(
      'Rätt bolag och oförändrade underlag i SQL',
      [ownerCompany() === '1', snapshotBefore === snapshot()],
      [true, true],
    )
    extraCheck('Andra nekade ändringsanrop efter inläsning', stats.extra, 0)
    const expectedDenials = retry
      ? unresolved.filter((r) =>
          items.some(
            (i) => i.type === 'switch' && i.view === '/settings/invoicing' && r.name.startsWith(i.code + ' '),
          ),
        ).length
      : 14
    extraCheck(
      'Simulerade avslag för direkt sparande i utskriftsinställningar',
      stats.denied,
      expectedDenials,
    )
    const runName = detail ? 'fielddetail' : retry ? 'fieldagain' : 'fieldpress'
    writeFileSync(folder + '/' + runName + '-names.json', JSON.stringify(stats.unnamed) + '\n', {
      mode: 0o600,
    })
    for (const [title, values] of [
      ['Saknar namn för hjälpmedel', stats.unnamed],
      ['Överbredd', stats.cuts],
      ['Mittpunkt täckt efter centrering', stats.misses],
      ['Sidfel', [...stats.errors]],
    ]) {
      console.log(title, values.join(' '))
      extraCheck(title + ' · antal', values.length, 0)
    }
  },
  'viewer',
)
