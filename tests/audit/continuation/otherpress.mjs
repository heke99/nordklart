// Named, benign controls only. Do not send messages or commit account, platform or external changes.
import { suite, sql, origin } from './suite.mjs'
import { launch, context } from '../ui/lab.mjs'
import { press } from './presslab.mjs'
import { paths } from '../ui/paths.mjs'
await suite('otherpress', async ({ compare, blocked }) => {
  const { items, record, skip } = press('otherpress', compare, blocked)
  for (const role of ['public', 'new', 'admin', 'owner'])
    for (const width of [390, 1440]) {
      const work = items.filter((i) => i.width === width && i.role === role)
      const b = await launch()
      try {
        console.log('Start', role, width, work.length)
        const ctx = await context(b, 'public', width),
          p = await ctx.newPage()
        if (role !== 'public') {
          await p.goto(origin + '/login?next=' + encodeURIComponent(paths[work[0].view] ?? work[0].view))
          await p.locator('[name=email]').fill(role + '@audit.example.org')
          await p.locator('[name=password]').fill(process.env.NKPW)
          await p.locator('form button[type=submit]').last().click()
          await p.waitForURL((u) => u.pathname !== '/login', { waitUntil: 'domcontentloaded' })
        }
        p.setDefaultTimeout(7500)
        const tap = (el) => (width === 390 ? el.tap() : el.click())
        const dialog = p.locator('[role="dialog"]:visible,[role="alertdialog"]:visible').last()
        const button = (name) => p.getByRole('button', { name, exact: typeof name === 'string' })
        let js = 0,
          attempt = 0
        p.on('pageerror', () => js++)
        await p.route('**/*', async (r) => {
          const req = r.request(),
            u = new URL(req.url())
          if (![origin, 'http://127.0.0.1:58431'].includes(u.origin)) return r.abort()
          if (
            !['GET', 'HEAD', 'OPTIONS'].includes(req.method()) &&
            (u.pathname.startsWith('/api/platform') ||
              req.headers()['next-action'] ||
              u.pathname.startsWith('/api/auth') ||
              u.pathname.includes('/feedback') ||
              u.pathname.includes('/sync'))
          ) {
            attempt++
            return r.fulfill({ status: 422, json: { error: 'Lokalt avvisad åtgärd' } })
          }
          return r.continue()
        })
        const check = (name, a, e = true) => compare(role + ' ' + width + ' ' + name, a, e)
        const pause = () => p.waitForTimeout(540)
        for (const view of [...new Set(work.map((i) => i.view))]) {
          const target = paths[view] ?? view
          const steps = work.filter((r) => r.view === view)
          const go = async () => {
            await p.goto(origin + target, { waitUntil: 'domcontentloaded', timeout: 42000 })
            await pause()
          }
          let again = true
          for (const item of steps.sort(
            (a, b) => Number(b.ready === 'DISABLED') - Number(a.ready === 'DISABLED'),
          )) {
            const name = item.label
            const prefix = name.slice(0, 23)
            const card =
              ['/companies/new', '/onboarding', '/register', '/e/[sector]/[slug]'].includes(view) &&
              name !== 'Fortsätt'
            const el = card
              ? button(new RegExp('^' + name.split(' ')[0])).first()
              : view === '/pending'
                ? p.locator('main button:visible').filter({ hasText: /Alla/ }).first()
                : button(name).first()
            let mode = 'Klick',
              value = true,
              expect = true,
              detail = prefix
            try {
              if (again || new URL(p.url()).pathname !== target) {
                await go()
                again = false
              }
              await el.waitFor({ timeout: 14500 })
              const visible = async () =>
                el.evaluate((n) => {
                  const r = n.getBoundingClientRect()
                  return r.left >= -1 && r.right <= innerWidth + 1 && r.width > 0
                })
              const pressIt = () => tap(el)
              const close = async () => {
                await dialog.waitFor()
                const nonempty = (await dialog.innerText()).trim().length > 0
                await p.keyboard.press('Escape')
                await dialog.waitFor({ state: 'hidden', timeout: 3200 })
                await pause()
                return nonempty && new URL(p.url()).pathname === target
              }
              if (item.ready === 'DISABLED') {
                mode = 'Inaktiv'
                value = await el.isDisabled()
              } else if (view === '/register' && card) {
                const group = name.startsWith('Företag') || name.startsWith('Redovisningsbyrå')
                await tap(
                  button(
                    group
                      ? name.startsWith('Företag')
                        ? /^Redovisningsbyrå/
                        : /^Företag/
                      : name.startsWith('Enskild')
                        ? /^Aktiebolag/
                        : /^Enskild firma/,
                  ).first(),
                )
                await pressIt()
                await pause()
                value = await el.evaluate((n) => n.className.includes('ring-primary'))
                check(
                  prefix + ' annonserar valt registreringsalternativ',
                  await el.evaluate((n) =>
                    ['aria-selected', 'aria-pressed', 'aria-checked'].some(
                      (k) => n.getAttribute(k) === 'true',
                    ),
                  ),
                )
              } else if (['/companies/new', '/onboarding'].includes(view) && card) {
                await pressIt()
                const next = button('Fortsätt').first()
                await tap(next)
                const field = p.locator('#org_number')
                await field.waitFor()
                const hint = await field.getAttribute('placeholder')
                value = !!hint && hint.includes('ÅÅMMDD') === name.startsWith('Enskild')
                await tap(button('Tillbaka').first())
                await el.waitFor()
              } else if (
                view === '/register' ||
                view === '/login' ||
                view === '/forgot-password' ||
                view === '/reset-password'
              ) {
                const old = attempt
                const form = el.locator('xpath=ancestor::form[1]')
                await pressIt()
                await pause()
                value = [
                  new URL(p.url()).pathname === target,
                  old === attempt,
                  (await form.locator(':invalid,[aria-invalid=true]').count()) > 0 ||
                    (await p.locator('[role=alert]').count()) > 0 ||
                    (await el.isDisabled()),
                ]
                expect = [true, true, true]
                detail = prefix + ' tomt formulär stoppat'
              } else if (view === '/confirm-email' || view === '/mfa/enroll' || name === 'Synkronisera nu') {
                mode = 'Visning'
                value = await visible()
                detail = prefix + ' ryms utan sidscroll'
              } else if (view === '/platform') {
                await pressIt()
                await pause()
                value =
                  (await el.isDisabled()) ||
                  (await el.getAttribute('aria-pressed')) !== null ||
                  new URL(p.url()).pathname !== '/platform'
                detail = 'Superadmin aktiv har tydlig funktion eller status'
              } else if (view === '/platform/companies') {
                const query = p.locator('input[name=q]')
                await query.fill('Testbolag A')
                await pressIt()
                await p.waitForURL((u) => u.searchParams.get('q') === 'Testbolag A')
                await p
                  .locator('main')
                  .getByText('Testbolag A', { exact: true })
                  .first()
                  .waitFor({ timeout: 11000 })
                value = true
              } else if (view.startsWith('/platform/')) {
                mode = 'Visning'
                value = await visible()
                detail = prefix + ' ryms utan ändring av roller eller abonnemang'
              } else if (view === '/pending') {
                mode = 'Dialog'
                await pressIt()
                await pause()
                value =
                  (await p
                    .locator(
                      '[role=menu]:visible,[role=listbox]:visible,[role=dialog]:visible,[data-state=open]:visible',
                    )
                    .count()) > 0
                await p.keyboard.press('Escape')
              } else if (view === '/deadlines' && name === 'Rensa') {
                await pressIt()
                await pause()
                value =
                  (await p
                    .locator('main')
                    .getByText(/Inga|deadline/i)
                    .count()) > 0
              } else if (view === '/e/[sector]/[slug]') {
                mode = 'Dialog'
                const old = attempt,
                  prior = await p.locator('main').innerText()
                await pressIt()
                await pause()
                value = [
                  old === attempt,
                  prior !== (await p.locator('main').innerText()) || (await dialog.isVisible()),
                ]
                expect = [true, true]
                again = true
              } else if (view === '/skattekonto') {
                mode = 'Dialog'
                await pressIt()
                await pause()
                if (await dialog.isVisible()) value = await close()
                else value = (await p.locator('textarea:visible,input[type=file]').count()) > 0
              } else {
                mode = 'Dialog'
                const old = attempt
                await pressIt()
                await pause()
                if (await dialog.isVisible()) value = (await close()) && attempt === old
                else {
                  value =
                    (await p
                      .locator('main form:visible,[role=listbox]:visible,main textarea:visible')
                      .count()) > 0 && attempt === old
                  again = true
                }
              }
            } catch (e) {
              skip(item, prefix + ' ' + e.name)
              again = true
              continue
            }
            record(item, mode, detail, value, expect)
          }
        }
        check('Inga JavaScript-fel', js, 0)
        check('Inga försök att sända formulär eller ändra plattformsdata', attempt, 0)
      } finally {
        await b.close()
      }
    }
  compare(
    'Lokala testföretaget finns kvar',
    Number(sql("select count(*) from companies where name='Testbolag A'")),
    1,
  )
})
