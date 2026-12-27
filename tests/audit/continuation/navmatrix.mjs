// Revisit every measured mobile menu trigger and desktop company switcher in fort-reglage.
// No actual change of company: select the already active option and verify the preference in SQL.
import { readFileSync, writeFileSync } from 'node:fs'
import { suite, sql, origin, folder } from './suite.mjs'
import { context, launch } from '../ui/lab.mjs'
import { paths } from '../ui/paths.mjs'
if (!sql('show data_directory').endsWith('/pgflow9')) throw Error('Local flow lab required')
const buttons = readFileSync(
  new URL('../../../docs/audits/system/underlag/fort-reglage.tsv', import.meta.url),
  'utf8',
)
  .trimEnd()
  .split('\n')
  .slice(1)
  .map((l) => l.split('\t'))
const work = buttons
  .filter(
    (r) =>
      r[6] === 'button' &&
      ((r[2] === '390' && r[7] === 'Öppna meny') || (r[2] === '1440' && r[7] === 'FÖRETAG Testbolag A')),
  )
  .map(([view, role, w, , index]) => ({ view, role, width: Number(w), index: Number(index) }))
if (work.length !== 216 || new Set(work.map((r) => [r.view, r.role, r.width].join('|'))).size !== 216)
  throw Error('Unexpected menu inventory')
const current = () =>
  sql(
    "select u.email,p.active_company_id from user_preferences p join auth.users u on u.id=p.user_id where u.email in ('owner@audit.example.org','admin@audit.example.org','viewer@audit.example.org') order by 1",
  )
const before = current()
const b = await launch()
const confirm = process.argv.includes('--confirm')
const first =
  process.argv.includes('--repeat') || confirm
    ? JSON.parse(readFileSync(folder + (confirm ? '/nav-second.json' : '/nav-detail.json'), 'utf8'))
    : null
const good = (r) =>
  r.stage === 'klar' &&
  r.correctPage &&
  r.name &&
  r.current &&
  r.expanded &&
  r.add &&
  r.fits &&
  r.closeSame &&
  r.closed &&
  (r.closedMobile ?? true) &&
  r.stayed &&
  !r.changed &&
  !r.js
const pending = []
for (const [i, r] of work.entries()) {
  if (first) {
    const old = first[i]
    if (
      !old?.stage ||
      r.view !== old.view ||
      r.role !== old.role ||
      r.width !== old.width ||
      r.index !== old.index
    )
      throw Error('Incomplete initial visit')
    if (good(old)) {
      Object.assign(r, old)
      continue
    }
    r.first = old.first ?? (old.stage === 'klar' ? 'Avvikelse' : old.stage)
    if (confirm) r.second = old.stage
  }
  pending.push(r)
}
const active = new Map()
for (const role of ['owner', 'viewer', 'admin'])
  for (const width of [1440, 390])
    if (pending.some((r) => r.role === role && r.width === width))
      active.set(role + width, await context(b, role, width))
function snapshot() {
  writeFileSync(
    folder + (confirm ? '/nav-final.json' : first ? '/nav-second.json' : '/nav-detail.json'),
    JSON.stringify(work, null, 2) + '\n',
    { mode: 0o600 },
  )
}
async function inspect(r) {
  const { width, role, view } = r
  const ctx = active.get(role + width)
  const p = await ctx.newPage()
  const mobile = width === 390
  const target = paths[view] ?? view
  const nav = p.locator('aside:visible').filter({ has: p.locator('button[aria-haspopup="listbox"]') })
  const trigger = p.locator('[aria-label="Öppna meny"]:visible')
  const chooser = nav.locator('button[aria-haspopup="listbox"]')
  const selected = p.locator('[role="option"][aria-selected="true"]:visible')
  const tap = (el) => (mobile ? el.tap() : el.click())
  p.setDefaultTimeout(confirm ? 40000 : first ? 10000 : 4500)
  p.setDefaultNavigationTimeout(confirm ? 65000 : 21000)
  let stage = 'open'
  const started = performance.now()
  r.changed = 0
  r.js = 0
  p.on('pageerror', () => r.js++)
  p.on('request', (req) => {
    if (req.method() !== 'GET' && new URL(req.url()).pathname.includes('/switch')) r.changed++
  })
  try {
    await p.goto(origin + target, { waitUntil: 'domcontentloaded' })
    await (mobile ? trigger : chooser).waitFor()
    await p.waitForTimeout(first ? 1700 : 380)
    r.load = Math.round(performance.now() - started)
    r.correctPage = new URL(p.url()).pathname === target
    const old = p.url()
    if (mobile) {
      stage = 'menu'
      const s = performance.now()
      await trigger.tap()
      await chooser.waitFor()
      r.menu = Math.round(performance.now() - s)
    }
    r.name = (await chooser.innerText()).includes('Testbolag A')
    stage = 'company'
    const s = performance.now()
    await tap(chooser)
    await selected.waitFor()
    r.list = Math.round(performance.now() - s)
    r.current = (await selected.innerText()).includes('Testbolag A')
    r.expanded = (await chooser.getAttribute('aria-expanded')) === 'true'
    r.add = (await p.locator('a[href="/select-company"]:visible').count()) > 0
    r.fits = await selected.evaluate((el) => {
      const box = el.getBoundingClientRect()
      return box.left >= -1 && box.right <= innerWidth + 1 && box.top >= -1 && box.bottom <= innerHeight + 1
    })
    stage = 'same'
    await tap(selected)
    await selected.waitFor({ state: 'hidden' })
    r.closeSame = (await chooser.getAttribute('aria-expanded')) === 'false'
    stage = 'escape'
    await tap(chooser)
    await selected.waitFor()
    await p.keyboard.press('Escape')
    await selected.waitFor({ state: 'hidden' })
    r.closed = (await chooser.getAttribute('aria-expanded')) === 'false'
    if (mobile) {
      stage = 'close'
      await nav.getByRole('button', { name: 'Stäng meny' }).tap()
      await nav.waitFor({ state: 'hidden' })
      r.closedMobile = await trigger.isVisible()
    }
    r.stayed = p.url() === old
    r.stage = 'klar'
  } catch (e) {
    r.stage = stage + ' ' + e.name
  } finally {
    await p.close()
  }
  snapshot()
  if (r.stage !== 'klar' || pending.length % 20 === 0) console.log(pending.length, role, width, view, r.stage)
}
try {
  await Promise.all(
    Array.from({ length: confirm ? 1 : first ? 2 : 5 }, async () => {
      while (pending.length) await inspect(pending.shift())
    }),
  )
} finally {
  await b.close()
}
snapshot()
if (before !== current()) throw Error('Preference changed during menu visit')
if (confirm)
  await suite('navmatrix', async ({ compare, blocked }) => {
    compare(
      'SQL tre provroller före och efter hela omgången',
      [before.split('\n').length, before === current()],
      [3, true],
    )
    for (const r of work) {
      const label = r.width + ' ' + r.role + ' ' + r.view
      if (r.stage !== 'klar') {
        blocked(label, r.stage)
        continue
      }
      compare(
        label + ' Rätt vy och aktivt bolag',
        [r.correctPage, r.name, r.current, r.expanded, r.add, r.fits],
        [true, true, true, true, true, true],
      )
      compare(
        label + ' Befintligt val, stängning, oförändrad sida och inga bytesanrop',
        [r.closeSame, r.closed, r.closedMobile ?? true, r.stayed, r.changed, r.js],
        [true, true, true, true, 0, 0],
      )
    }
  })
