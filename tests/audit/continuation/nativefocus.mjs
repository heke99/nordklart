// Browser keyboard sweep in the disposable local audit copy. No form entries or submissions.
import { readFileSync, writeFileSync } from 'node:fs'
import { launch, context, clean } from '../ui/lab.mjs'
import { caption } from '../ui/report.mjs'
import { paths } from '../ui/paths.mjs'
import { folder, origin, sql } from './suite.mjs'
if (
  process.env.AUDIT_FLOW_COPY !== 'pgflow10' ||
  process.env.AUDIT_OUTBOX !== 'simulated' ||
  origin !== 'http://127.0.0.1:3420' ||
  !sql('show data_directory').endsWith('/pgflow10')
)
  throw Error('Local flow lab required')
const file = folder + '/nativefocus.json'
const repeat = process.argv.includes('--repeat')
const rows = readFileSync(
  new URL('../../../docs/audits/system/underlag/ui-reglage.tsv', import.meta.url),
  'utf8',
)
  .trimEnd()
  .split('\n')
  .slice(1)
  .map((l) => l.split('\t'))
  .filter((r) => ['input', 'select', 'textarea'].includes(r[4]))
const tasks = new Map()
for (const r of rows) {
  const key = r.slice(0, 3).join(' ')
  if (!tasks.has(key)) tasks.set(key, { view: r[0], role: r[1], width: Number(r[2]), rows: [] })
  for (let i = 0; i < Number(r[15]); i++) tasks.get(key).rows.push(r)
}
if (tasks.size !== 85) throw Error('Unexpected inventory ' + tasks.size)
const all = repeat ? JSON.parse(readFileSync(file, 'utf8')) : {}
if (repeat && Object.keys(all).length !== tasks.size) throw Error('Incomplete first pass')
const b = await launch(),
  contexts = new Map()
const queue = [...tasks].filter(
  ([key]) =>
    !repeat || all[key].some((r) => ['Saknas', 'Hinder', 'Ej nått'].includes(r[10]) || r[11] === 'nej'),
)
const flush = () => writeFileSync(file, JSON.stringify(all, null, 1) + '\n', { mode: 0o600 })
async function inspect([key, t]) {
  const { view, role, width } = t,
    target = paths[view] ?? view,
    id = role + width
  if (!contexts.has(id)) contexts.set(id, context(b, role, width))
  const ctx = await contexts.get(id),
    p = await ctx.newPage()
  const modal = view === '/settings/[[...section]]'
  let stage = 'Besök',
    js = 0,
    stopped = 0
  p.on('pageerror', () => js++)
  await p.route('**/*', (route) => {
    const req = route.request()
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method())) {
      stopped++
      return route.abort()
    }
    return route.continue()
  })
  const old = all[key]
  try {
    const response = await p.goto(origin + target, { waitUntil: 'load', timeout: 40000 })
    if (!response.ok()) throw Error('HTTP')
    await p.waitForLoadState('networkidle', { timeout: 3500 }).catch(() => {})
    if (modal) {
      await p.keyboard.press('Control+Comma')
      await p.getByRole('dialog').last().waitFor({ timeout: 6500 })
    }
    if (repeat) {
      await p
        .waitForFunction(
          ({ modal, count }) => {
            const root = modal ? document.querySelector('[role=dialog]') : document
            return (
              root &&
              [...root.querySelectorAll('input,select,textarea')].filter((e) => {
                const r = e.getBoundingClientRect()
                return (
                  r.width &&
                  r.height &&
                  e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
                  !e.closest('[inert]') &&
                  !e.getAttribute('role')
                )
              }).length >= count
            )
          },
          { modal, count: t.rows.length },
          { timeout: 13000 },
        )
        .catch(() => {})
    }
    await p.waitForTimeout(repeat ? 1550 : 420)
    const path = new URL(p.url()).pathname
    if (modal ? !path.startsWith('/settings') : path !== target) throw Error('Route')
    stage = 'Fält'
    const fields = await p.evaluate((modal) => {
      const root = modal ? document.querySelector('[role=dialog]') : document
      const fields = []
      for (const e of root.querySelectorAll('input,select,textarea')) {
        const r = e.getBoundingClientRect()
        if (
          !r.width ||
          !r.height ||
          !e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) ||
          e.closest('[inert]') ||
          e.getAttribute('role')
        )
          continue
        e.setAttribute('data-native-audit', fields.length)
        fields.push({
          type: e.localName,
          label: (
            e.getAttribute('aria-label') ||
            e.innerText ||
            e.title ||
            e.placeholder ||
            e.labels?.[0]?.innerText ||
            ''
          )
            .trim()
            .slice(0, 95),
          zone: e.closest('[role=dialog]')
            ? 'dialog'
            : e.closest('main')
              ? 'main'
              : e.closest('nav,aside,header,footer')
                ? 'navigation'
                : 'övrigt',
          off: e.matches(':disabled,[aria-disabled=true]'),
          tab: e.tabIndex,
          tiny: r.width <= 1 && r.height <= 1,
        })
      }
      return fields
    }, modal)
    const cdp = await ctx.newCDPSession(p)
    const { root } = await cdp.send('DOM.getDocument', { depth: -1 })
    const map = new Map()
    function mark(n) {
      const a = n.attributes ?? []
      for (let i = 0; i < a.length; i += 2)
        if (a[i] === 'data-native-audit') map.set(n.backendNodeId, Number(a[i + 1]))
      for (const child of n.children ?? []) mark(child)
    }
    mark(root)
    const { nodes } = await cdp.send('Accessibility.getFullAXTree')
    for (const n of nodes) {
      const idx = map.get(n.backendDOMNodeId)
      if (n.ignored || idx === undefined) continue
      const label = n.name?.value || ''
      fields[idx].named = !!label.trim()
      if (label) fields[idx].label = label
    }
    await cdp.detach()
    for (const f of fields) f.label = caption({ ...f, label: clean(f.label) })
    stage = 'Tab'
    const wanted = new Set(fields.flatMap((f, i) => (f.tab >= 0 && !f.off ? [i] : [])))
    const limit = await p.evaluate((modal) => {
      if (!modal) {
        const el = document.body,
          attr = el.getAttribute('tabindex')
        el.tabIndex = -1
        el.focus()
        if (attr === null) el.removeAttribute('tabindex')
        else el.setAttribute('tabindex', attr)
      }
      return Math.min(
        1200,
        document.querySelectorAll('a[href],button,input,textarea,select,[tabindex],[contenteditable=true]')
          .length + 15,
      )
    }, modal)
    for (let n = 1; n <= limit && wanted.size; n++) {
      await p.keyboard.press('Tab')
      if (repeat && (await p.evaluate(() => document.activeElement?.hasAttribute('data-native-audit'))))
        await p.waitForTimeout(100)
      const hit = await p.evaluate(() => {
        const e = document.activeElement
        if (!e?.hasAttribute('data-native-audit')) return null
        const r = e.getBoundingClientRect()
        return [
          Number(e.getAttribute('data-native-audit')),
          Math.round(r.left) >= 0 &&
            Math.round(r.right) <= innerWidth &&
            Math.round(r.top) >= 0 &&
            Math.round(r.bottom) <= innerHeight,
        ]
      })
      if (hit && wanted.delete(hit[0])) {
        fields[hit[0]].n = n
        fields[hit[0]].fits = hit[1]
      }
    }
    const used = new Set()
    all[key] = t.rows.map((r, j) => {
      const i = fields.findIndex(
        (f, i) => !used.has(i) && f.type === r[4] && f.label === r[5] && f.zone === r[3],
      )
      const f = fields[i]
      if (f) used.add(i)
      const mode = !f
        ? 'Saknas'
        : f.off
          ? 'Inaktiv'
          : f.tab < 0 && f.tiny
            ? 'Hjälpfält'
            : f.tab < 0
              ? 'Utanför Tab'
              : f.n
                ? 'Fokus'
                : 'Ej nått'
      return [
        ...r.slice(0, 6),
        j + 1,
        r[8],
        f?.named == null ? 'okänt' : f.named ? 'ja' : 'nej',
        f?.n ?? '',
        mode,
        f?.n ? (f.fits ? 'ja' : 'nej') : '',
        old?.[j]?.[10] ?? '',
      ]
    })
    console.log(
      key,
      used.size,
      'of',
      t.rows.length,
      'other',
      fields.length - used.size,
      'unreached',
      wanted.size,
      'js',
      js,
      'intercepted',
      stopped,
    )
  } catch (e) {
    console.log('Interrupted', stage, key, e.name, e.stack?.match(/nativefocus.mjs:\d+/)?.[0])
    all[key] = t.rows.map((r, j) => [
      ...r.slice(0, 6),
      j + 1,
      r[8],
      'okänt',
      '',
      'Hinder',
      '',
      old?.[j]?.[10] ?? '',
    ])
  } finally {
    await p.close()
    flush()
  }
}
try {
  await Promise.all(
    Array.from({ length: repeat ? 1 : 2 }, async () => {
      while (queue.length) await inspect(queue.shift())
    }),
  )
} finally {
  await b.close()
}
