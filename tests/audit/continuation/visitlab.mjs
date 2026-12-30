import { origin, sql } from './suite.mjs'
import { context } from '../ui/lab.mjs'
if (process.env.AUDIT_FLOW_COPY !== 'pgflow9' || !sql('show data_directory').endsWith('/pgflow9'))
  throw Error('Requires disposable local UI copy')
export async function fresh(b, width) {
  const ctx = await context(b, 'public', width)
  const p = await ctx.newPage()
  const tap = (el) => (width < 500 ? el.tap() : el.click())
  const at = () => new URL(p.url()).pathname
  const visible = async (text) => (await p.locator('body').innerText()).includes(text)
  const measure = async () => p.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth))
  const errors = []
  p.on('pageerror', () => errors.push(1))
  function call(check, label, path, act, expect, extract = (r) => r.http, verb = 'POST') {
    return check(label, path, verb, undefined, extract, expect, async () => {
      const start = performance.now()
      const [res] = await Promise.all([
        p.waitForResponse(
          (r) =>
            r.request().method() === verb &&
            new URL(r.url()).pathname === path &&
            new URL(r.url()).origin === origin,
          { timeout: 17000 },
        ),
        act(),
      ])
      return { http: res.status(), ms: Math.round(performance.now() - start) }
    })
  }
  async function start(actor, next = '/app', observe) {
    if (!/^lab[a-z0-9]+$/.test(actor)) throw Error('Test fixture required')
    await p.goto(origin + '/login?next=' + encodeURIComponent(next), { waitUntil: 'domcontentloaded' })
    await p.locator('[name=email]').fill(actor + '@audit.example.org')
    await p.locator('[name=password]').fill(process.env.NKPW)
    const submit = () => tap(p.locator('form button[type=submit]').last())
    if (observe) await observe(submit)
    else await submit()
    await p.waitForURL((u) => u.pathname !== '/login', { waitUntil: 'domcontentloaded', timeout: 22000 })
  }
  return { ctx, p, at, tap, visible, call, measure, errors, start }
}
