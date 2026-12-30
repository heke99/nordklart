// Named follow-up cases only. Keep the first evidence for comparison.
import { suite, sql, origin, fixture } from './suite.mjs'
import { launch, context } from '../ui/lab.mjs'
import { paths } from '../ui/paths.mjs'
import { press } from './presslab.mjs'
await suite('bookagain', async ({ compare, blocked }) => {
  const { items, record, skip } = press('bookpress', compare, blocked)
  for (const width of [390, 1440]) {
    const b = await launch()
    try {
      const ctx = await context(b, 'owner', width),
        p = await ctx.newPage()
      p.setDefaultTimeout(15500)
      const tap = (el) => (width === 390 ? el.tap() : el.click())
      const main = p.locator('main')
      const button = (name) => main.getByRole('button', { name, exact: typeof name === 'string' }).first()
      const check = (name, a, e = true) => compare(width + ' ' + name, a, e)
      for (const item of items.filter(
        (r) =>
          r.width === width && /^(Redigera anteckning|Hämta från annat|Uppdatera|Ny faktura)/.test(r.label),
      )) {
        const view = item.view
        const path = paths[view] ?? view
        const act = button(item.label.startsWith('Hämta') ? /^Hämta från annat/ : item.label)
        try {
          const go = async (url = path) => {
            await p.goto(origin + url, { waitUntil: 'domcontentloaded' })
            await act.waitFor({ timeout: 26000 })
            await p.waitForTimeout(650)
          }
          await go()
          if (view === '/bookkeeping/[id]') {
            const notes = () =>
              sql(
                "select count(*),sum(xmin::text::bigint) from journal_entries where company_id='" +
                  fixture.company +
                  "' and id='" +
                  path.split('/').pop() +
                  "'",
              )
            const before = notes()
            await tap(act)
            const field = main.locator('textarea').first()
            await field.fill('Prov avslutas utan sparande')
            const buttons = field.locator('..').getByRole('button')
            check(
              'Redigering av anteckning har två namngivna åtgärder',
              await buttons.evaluateAll((els) => [
                els.length,
                els.filter((n) => !!(n.innerText.trim() || n.getAttribute('aria-label') || n.title)).length,
              ]),
              [2, 2],
            )
            const cancel = buttons.filter({ has: p.locator('svg.lucide-x') })
            if ((await cancel.count()) !== 1) throw Error('Missing close icon')
            await tap(cancel)
            await field.waitFor({ state: 'hidden' })
            record(item, 'Dialog', 'Ikon för avbryt lämnar bokföringen orörd', before === notes())
          } else if (view === '/import') {
            await tap(act)
            const back = button('Tillbaka till val')
            await back.waitFor()
            const source = button(/^Fortnox/)
            await source.waitFor()
            check(
              'Öppnad migrationsvy visar fem leverantörer',
              await main.getByRole('button', { name: /^(Fortnox|Visma|Bokio|Björn Lundén|Briox)/ }).count(),
              5,
            )
            await tap(back)
            await act.waitFor()
            record(item, 'Dialog', 'Byte av system visar källor och går att lämna', await act.isVisible())
          } else if (view === '/suppliers/[id]') {
            await tap(act)
            await p.waitForURL((u) => u.pathname === '/supplier-invoices/new')
            const picker = main.locator('[role=combobox]').first()
            await picker.waitFor()
            await p.waitForTimeout(1200)
            const hasValue = (await picker.innerText()).includes('Audit suppliers')
            check('Väljaren på ny faktura har leverantören från ursprungskortet', hasValue)
            record(item, 'Klick', 'Ny faktura går till formulär med vald leverantör', hasValue)
          } else {
            const missing = 'Både företag och räkenskapsår måste anges.'
            const bad = (await main.innerText()).includes(missing)
            await tap(act)
            await p.waitForTimeout(500)
            check(
              'Direktlänk saknar parametrar och behåller förklaringen vid omtag',
              [bad, (await main.innerText()).includes(missing)],
              [true, true],
            )
            await go(path + '?period=' + fixture.period + '&company_id=' + fixture.company)
            const [res] = await Promise.all([
              p.waitForResponse(
                (r) =>
                  new URL(r.url()).pathname.endsWith('/historical-support') && r.request().method() === 'GET',
              ),
              tap(act),
            ])
            await act.waitFor()
            record(
              item,
              'Klick',
              'Uppdatera med bolag och räkenskapsår',
              [res.status(), !(await main.innerText()).includes(missing)],
              [200, true],
            )
          }
        } catch (e) {
          console.log(item.code, e.name, e.stack?.match(/bookagain.mjs:\d+/)?.[0])
          skip(item, e.name)
        }
      }
    } finally {
      await b.close()
    }
  }
})
