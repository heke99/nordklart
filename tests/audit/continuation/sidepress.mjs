// Read-only except for ordinary workspace choices and local sign-in/sign-out.
// Run node sidepress.mjs viewer, admin, or owner in separate passes. Never share
// one role with a simultaneous company-switching pass.
import { launch, context } from '../ui/lab.mjs'
import { suite, sql, origin, fixture } from './suite.mjs'
import { paths } from '../ui/paths.mjs'
import { press } from './presslab.mjs'
const role = process.argv[2]
if (
  !['viewer', 'admin', 'owner'].includes(role) ||
  process.env.AUDIT_FLOW_COPY !== 'pgflow10' ||
  process.env.AUDIT_OUTBOX !== 'simulated' ||
  !sql('show data_directory').endsWith('/pgflow10')
)
  throw Error('Requires isolated flow lab and one named role')
const expected = { viewer: 9, admin: 39, owner: 258 }
const base = 'company|1|0'
const home = { company: '/app', agency: '/agency', platform: '/platform' }
const label = { company: /^Bolagsarbetsyta/, agency: /^Byråarbetsyta/, platform: /^Platform admin/ }
const logoutPath = '/api/auth/logout'
const current = (p) => new URL(p.url()).pathname
function state() {
  return sql(
    "select active_workspace_type::text||'|'||(active_company_id='" +
      fixture.company +
      "')::int||'|'||(active_agency_id is not null)::int from user_preferences p join auth.users u on u.id=p.user_id where u.email='" +
      role +
      "@audit.example.org'",
  )
}
await suite(
  'sidepress' + role,
  async ({ compare, blocked }) => {
    const { items, record, skip } = press('sidepress', compare, blocked)
    const work = items.filter((i) => i.role === role)
    if (items.length !== 306 || work.length !== expected[role] || work.some((i) => i.width !== 1440))
      throw Error('Unexpected inventory')
    const views = [...new Set(work.map((i) => i.view))]
    compare(
      'Antal menyer och knappar · ' + role,
      [views.length, work.length],
      [role === 'viewer' ? 9 : expected[role] / 3, expected[role]],
    )
    if (state() !== base) return blocked('Väntar på ursprungligt bolagsläge', 'Annan arbetsyta i bruk')
    const browser = await launch()
    try {
      const ctx = await context(browser, 'public', 1440)
      // Context's loopback-only proxy and the offline server prevent remote calls.
      // Reject other local API mutations without stopping the workspace UI's own navigation.
      await ctx.route(/\/(?:api|rest\/v1)\//, (route) => {
        const req = route.request(),
          u = new URL(req.url())
        if (![origin, process.env.NEXT_PUBLIC_SUPABASE_URL].includes(u.origin)) return route.abort()
        if (['GET', 'HEAD', 'OPTIONS'].includes(req.method())) return route.continue()
        if (
          req.method() === 'POST' &&
          u.origin === origin &&
          [logoutPath, '/api/auth/signup-draft/claim'].includes(u.pathname)
        )
          return route.continue()
        return route.abort()
      })
      let errors = 0
      const failures = []
      const completed = new Set()
      const note = (item, ...args) => {
        record(item, ...args)
        completed.add(item)
      }
      for (const view of views) {
        const p = await ctx.newPage()
        p.setDefaultTimeout(17500)
        p.on('pageerror', () => {
          errors++
          failures.push(view)
        })
        const nav = p
          .locator('aside:visible')
          .filter({ has: p.locator('button[aria-haspopup="listbox"]') })
          .first()
        const chip = (type) => nav.getByRole('button', { name: label[type] }).first()
        const exit = nav.getByRole('button', { name: 'Logga ut', exact: true })
        const at = async (path) =>
          p.waitForURL((u) => u.pathname === path, { waitUntil: 'commit', timeout: 28500 })
        const go = async (path) => {
          await p.goto(origin + path, { waitUntil: 'domcontentloaded', timeout: 35000 })
        }
        async function visit(path) {
          await go('/login?next=' + encodeURIComponent(path))
          if (current(p) === '/login') {
            await p.waitForLoadState('load')
            await p.waitForTimeout(330)
            await p.locator('[name=email]').fill(role + '@audit.example.org')
            await p.locator('[name=password]').fill(process.env.NKPW)
            await p.locator('form button[type=submit]').last().click()
            await p.waitForURL((u) => u.pathname !== '/login', {
              waitUntil: 'domcontentloaded',
              timeout: 32000,
            })
          }
          if (current(p) !== path) await go(path)
          await exit.waitFor()
          await p.waitForLoadState('load')
          await p.waitForTimeout(300)
          if (current(p) !== path) throw Error('Wrong source')
        }
        async function move(to) {
          const start = performance.now()
          const b = chip(to)
          await b.click()
          await at(home[to])
          await nav
            .locator('button[aria-current="page"]:disabled')
            .filter({ hasText: label[to] })
            .first()
            .waitFor()
          const actual = [
            current(p) === home[to],
            await chip(to).isDisabled(),
            (await chip(to).getAttribute('aria-current')) === 'page',
            state(),
          ]
          console.log('Växlat', role, to, Math.round(performance.now() - start))
          return actual
        }
        async function restore() {
          if (state() === base) return
          if (role !== 'owner' || state() !== 'agency|1|1') throw Error('Unexpected workspace')
          if (current(p) !== '/agency' || !(await chip('company').isVisible())) await go('/agency')
          await move('company')
          if (state() !== base) throw Error('Restore failed')
        }
        async function logOut() {
          const [reply] = await Promise.all([
            p.waitForResponse((r) => r.request().method() === 'POST' && r.url() === origin + logoutPath, {
              timeout: 28000,
            }),
            exit.click(),
          ])
          await at('/login')
          await p.locator('form [name=email]').waitFor()
          await p.waitForLoadState('domcontentloaded')
          return [
            reply.status(),
            current(p) === '/login',
            await p.locator('form [name=password]').isVisible(),
            !(await nav.isVisible()),
            state(),
          ]
        }
        const path = paths[view] ?? view
        const rows = work.filter((i) => i.view === view)
        const off = rows.find((i) => i.ready === 'DISABLED')
        const on = rows.find((i) => i.ready === 'READY' && i.label !== 'Logga ut')
        const out = rows.find((i) => i.label === 'Logga ut')
        const type = (item) => Object.keys(label).find((k) => label[k].test(item.label))
        let stage = 'Besök',
          failure = ''
        const start = performance.now()
        try {
          if (state() !== base) throw Error('Busy')
          await visit(path)
          if (off) {
            stage = 'Vald arbetsyta'
            const selected = chip(type(off))
            note(
              off,
              'Inaktiv',
              'Vald arbetsyta är markerad och spärrad',
              [
                await selected.isDisabled(),
                (await selected.getAttribute('aria-current')) === 'page',
                await chip(type(on)).isEnabled(),
              ],
              [true, true, true],
            )
            stage = 'Växla arbetsyta'
            const target = type(on)
            const result = await move(target)
            note(
              on,
              'Klick',
              'Byt till ' + (target === 'company' ? 'bolag' : 'byrå') + ' · rätt vy och SQL',
              result,
              [true, true, true, target + '|1|' + Number(target === 'agency')],
            )
            stage = 'Tillbaka'
            await restore()
            if (current(p) !== path) await go(path)
            await exit.waitFor()
            await p.waitForLoadState('load')
            await p.waitForTimeout(300)
            if (current(p) !== path) throw Error('Wrong origin')
          }
          stage = 'Utloggning'
          const actual = await logOut()
          note(out, 'Klick', 'Logga ut på denna sida · HTTP, formulär och SQL', actual, [
            200,
            true,
            true,
            true,
            base,
          ])
        } catch (e) {
          failure = e.name
          console.log('Avbrott', role, view, stage, e.name, e.stack?.match(/sidepress\.mjs:(\d+)/)?.[1] ?? '')
        } finally {
          await restore()
          await p.close()
          if (state() !== base) throw Error('Wrong workspace')
        }
        for (const i of rows) if (!completed.has(i)) skip(i, stage + ' · ' + failure)
        console.log('Klar', role, view, Math.round(performance.now() - start))
      }
      compare(
        'Slutläge i SQL och antal kontrollerade knappar · ' + role,
        [state(), completed.size],
        [base, work.length],
      )
      compare(
        'Inga JavaScript-fel · ' +
          role +
          (failures.length ? ' · ' + [...new Set(failures)].join(' ').slice(0, 150) : ''),
        errors,
        0,
      )
    } finally {
      await browser.close()
    }
  },
  role,
)
