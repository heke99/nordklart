// Switch only the three local test users. Every visit finishes in company mode.
import { launch, context } from '../ui/lab.mjs'
import { suite, sql, origin, fixture } from './suite.mjs'
if (process.env.AUDIT_FLOW_COPY !== 'pgflow9' || !sql('show data_directory').endsWith('/pgflow9'))
  throw Error('Local flow lab required')
const targets = {
  company: ['/app', /^Bolagsarbetsyta/],
  agency: ['/agency', /^Byråarbetsyta/],
  platform: ['/platform', /^Platform admin/],
}
await suite('modebuttons', async ({ compare, check, blocked }) => {
  for (const role of ['admin', 'viewer', 'owner'])
    for (const width of [390, 1440]) {
      const mobile = width === 390
      const other = { admin: 'platform', owner: 'agency' }[role]
      const prefix = role + ' ' + width + ' '
      const test = (label, value, expect = true) => compare(prefix + label, value, expect)
      const where =
        " from user_preferences p join auth.users u on u.id=p.user_id where u.email='" +
        role +
        "@audit.example.org'"
      const state = () =>
        sql(
          "select active_workspace_type::text||'|'||(active_company_id='" +
            fixture.company +
            "')::int||'|'||(active_agency_id is not null)::int" +
            where,
        )
      const original = state()
      if (original !== 'company|1|0') {
        blocked(prefix + 'Utgångsläge', 'Annat testbolag eller annan arbetsyta')
        continue
      }
      const b = await launch()
      try {
        const ctx = await context(b, role, width)
        let step = 'Öppna'
        try {
          const p = await ctx.newPage()
          const error = []
          p.on('pageerror', () => error.push(1))
          const tap = (el) => (mobile ? el.tap() : el.click())
          const trigger = p.locator('button[aria-label="Öppna meny"]:visible')
          const sidebar = p
            .locator('aside:visible')
            .filter({ has: p.locator('button[aria-haspopup="listbox"]') })
          const shut = sidebar.getByRole('button', { name: 'Stäng meny' })
          const button = (mode) => sidebar.getByRole('button', { name: targets[mode][1] })
          async function open() {
            if (mobile && !(await sidebar.isVisible())) await trigger.tap()
            await sidebar.waitFor()
            await p.waitForTimeout(360)
          }
          async function dismiss() {
            if (await sidebar.isVisible()) await shut.tap()
            await sidebar.waitFor({ state: 'hidden' })
          }
          await p.goto(origin + '/settings/account', { waitUntil: 'domcontentloaded' })
          await p.waitForTimeout(970)
          await open()
          if (mobile) {
            step = 'Stäng via bakgrunden'
            const box = await sidebar.boundingBox()
            test('Fri yta vid sidan av meny', box.x + box.width < 355)
            await p.touchscreen.tap(364, 400)
            await p.waitForTimeout(580)
            test('Tryck utanför menyn stänger den', !(await sidebar.isVisible()))
            await dismiss()
            step = 'Stäng med Escape'
            await open()
            await p.keyboard.press('Escape')
            await p.waitForTimeout(580)
            test('Escape stänger huvudmenyn', !(await sidebar.isVisible()))
            await dismiss()
            test(
              'Fokus efter stängning återgår till öppningsknapp',
              await trigger.evaluate((n) => n === document.activeElement),
            )
            await open()
          }
          if (!other)
            test(
              'En arbetsyta ger inga lägesknappar',
              await sidebar
                .getByRole('button', { name: /^(Bolagsarbetsyta|Byråarbetsyta|Platform admin)/ })
                .count(),
              0,
            )
          else {
            test(
              'Bolag är valt och inaktivt medan andra läget kan väljas',
              [
                await button('company').getAttribute('aria-current'),
                await button('company').isDisabled(),
                await button(other).isEnabled(),
              ],
              ['page', true, true],
            )
            for (const mode of [other, 'company']) {
              step = 'Växla till ' + mode
              const start = performance.now()
              await tap(button(mode))
              await p.waitForURL((u) => u.pathname === targets[mode][0], {
                timeout: 45000,
                waitUntil: 'commit',
              })
              await p.waitForTimeout(850)
              test('Rätt adress ' + mode, new URL(p.url()).pathname, targets[mode][0])
              console.log('arrival', prefix, mode, Math.round(performance.now() - start))
              test(
                'SQL arbetsyta, bolag och byråläge ' + mode,
                state(),
                mode + '|1|' + Number(mode === 'agency'),
              )
              if (mobile) test('Mobilmenyn lämnar plats åt målsidan ' + mode, !(await sidebar.isVisible()))
              await open()
              test(
                'Visar aktivt läge ' + mode,
                [await button(mode).getAttribute('aria-current'), await button(mode).isDisabled()],
                ['page', true],
              )
              step = 'Läs om ' + mode
              await p.reload({ waitUntil: 'domcontentloaded' })
              await p.waitForTimeout(840)
              await open()
              test('Omladdning minns val ' + mode, await button(mode).getAttribute('aria-current'), 'page')
            }
          }
          step = 'Logga ut'
          const path = '/api/auth/logout'
          await check(
            prefix + 'Logga ut via sidomeny',
            path,
            'POST',
            undefined,
            (r) => r.http,
            200,
            async () => {
              const start = performance.now()
              const [res] = await Promise.all([
                p.waitForResponse((r) => r.request().method() === 'POST' && r.url() === origin + path),
                tap(sidebar.getByRole('button', { name: 'Logga ut' })),
              ])
              return { http: res.status(), ms: Math.round(performance.now() - start) }
            },
          )
          await p.waitForURL((u) => u.pathname === '/login', { waitUntil: 'domcontentloaded' })
          test('Utloggad på inloggningssidan', await p.locator('[name=email]').isVisible())
          test('Inga sidfel', error.length, 0)
        } catch (e) {
          blocked(prefix + step, e.name)
        } finally {
          await ctx.close()
        }
        test('SQL samma val och bolag efter besöket', state(), original)
      } finally {
        await b.close()
      }
    }
})
