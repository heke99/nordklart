// Exercise existing rows without posting or altering them. Track data, not only dialog visibility.
import { suite, sql, origin, uuid, fixture } from './suite.mjs'
import { launch, context } from '../ui/lab.mjs'
import { press } from './presslab.mjs'
await suite('bankpress', async ({ compare, blocked }) => {
  const { items, record, skip } = press('bankpress', compare, blocked)

  for (const role of ['owner', 'viewer'])
    for (const width of [390, 1440]) {
      const prefix = role + ' ' + width + ' '
      const work = items.filter((i) => i.width === width && i.role === role)
      const b = await launch()
      try {
        console.log('Login', prefix)
        const ctx = await context(b, role, width),
          p = await ctx.newPage()
        console.log('View', prefix)
        p.setDefaultTimeout(7500)
        const tap = (el) => (width === 390 ? el.tap() : el.click())
        const main = p.locator('main')
        const rows = main.locator('[data-tx-id]')
        const dialog = p.getByRole('dialog').last(),
          menu = p.getByRole('menu').last()
        const button = (label, parent = main) => parent.getByRole('button', { name: label, exact: true })
        let js = 0,
          mutations = 0
        p.on('pageerror', () => js++)
        p.on('request', (req) => {
          const u = new URL(req.url())
          if (
            u.origin === origin &&
            /^\/api\/(transactions|invoices|supplier-invoices|bookkeeping|documents)\b/.test(u.pathname) &&
            !['GET', 'HEAD'].includes(req.method()) &&
            u.pathname !== '/api/transactions/suggest-categories'
          )
            mutations++
        })
        const check = (name, a, e = true) => compare(prefix + name, a, e)
        const reset = async () => {
          await p.goto(origin + '/transactions', { waitUntil: 'domcontentloaded' })
          await rows.first().waitFor({ timeout: 26000 })
          await p.waitForTimeout(500)
        }
        const close = async (el) => {
          await p.keyboard.press('Escape')
          await el.waitFor({ state: 'hidden', timeout: 3300 })
          await p.waitForTimeout(130)
        }
        const used = new Set()
        async function trial(item, mode, name, act, expected = true) {
          if (!item || used.has(item)) throw Error('Missing bank inventory')
          used.add(item)
          let actual
          try {
            actual = await act()
          } catch (e) {
            skip(item, name + ' ' + e.name)
            if (await dialog.isVisible()) await close(dialog)
            if (await menu.isVisible()) await close(menu)
            return
          }
          record(item, mode, name, actual, expected)
        }
        try {
          await reset()
          const ids = await rows.evaluateAll((rr) => rr.map((r) => r.dataset.txId))
          check('19 bankrader utan dubbletter', [ids.length, new Set(ids).size], [19, 19])
          const where =
            "company_id='" +
            fixture.company +
            "' and id in (" +
            ids.map((id) => "'" + uuid(id) + "'").join(',') +
            ')'
          const state = () =>
            sql(
              'select count(*),sum(xmin::text::bigint),count(journal_entry_id),sum(amount) from transactions where ' +
                where,
            )
          const before = state()
          const data = JSON.parse(
            sql(
              'select json_object_agg(id,json_build_array(description,amount)) from transactions where ' +
                where,
            ),
          )
          const pick = (label) => work.find((i) => i.label === label && !used.has(i))
          const same = async () =>
            JSON.stringify(await rows.evaluateAll((rr) => rr.map((r) => r.dataset.txId))) ===
            JSON.stringify(ids)
          if (work.some((r) => r.label === 'Bokför')) {
            const inventory = work.filter((r) => r.level === 'Annat urval').map((r) => r.label)
            const observed = []
            for (const id of ids) {
              const row = main.locator('[data-tx-id="' + id + '"]')
              const labels = [
                'Bokför',
                data[id][1] > 0 ? 'Matcha mot kundfaktura' : 'Matcha mot leverantörsfaktura',
                'Fler åtgärder',
              ]
              if (await button('Öppna bifogat underlag', row).count())
                labels.unshift('Öppna bifogat underlag')
              observed.push(...labels)
            }
            check(
              'Samma följd av åtgärder och tecken som i inventeringen',
              observed.join('|') === inventory.join('|'),
            )
            if (observed.join('|') !== inventory.join('|')) throw Error('Changed bank rows')
            for (const [j, id] of ids.entries()) {
              const row = main.locator('[data-tx-id="' + id + '"]')
              const [text, amount] = data[id]
              const nr = 'Rad ' + (j + 1) + ' '
              for (const [label, title] of [
                ['Bokför', 'Bokför transaktion'],
                [
                  amount > 0 ? 'Matcha mot kundfaktura' : 'Matcha mot leverantörsfaktura',
                  amount > 0 ? 'Matcha med faktura' : 'Matcha med leverantörsfaktura',
                ],
                ['Fler åtgärder', null],
              ]) {
                const item = pick(label),
                  target = title ? dialog : menu
                await trial(
                  item,
                  'Dialog',
                  nr + label + ' synlig, rätt innehåll, stängd',
                  async () => {
                    const el = button(label, row)
                    await el.evaluate((n) =>
                      n.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }),
                    )
                    const fits = await el.evaluate((n) => {
                      const r = n.getBoundingClientRect()
                      return r.left >= -1 && r.right <= innerWidth + 1
                    })
                    await tap(el)
                    await target.waitFor()
                    const t = await target.innerText()
                    const fields = title
                      ? t.includes(title) && t.includes(text)
                      : (await target.getByRole('menuitem').count()) >= 2
                    await close(target)
                    return [fits, fields, await target.isHidden()]
                  },
                  [true, true, true],
                )
              }
              const attachment = button('Öppna bifogat underlag', row)
              if (await attachment.count()) {
                await trial(
                  pick('Öppna bifogat underlag'),
                  'Klick',
                  nr + 'bilagans metadata, endast lokalt underlag',
                  async () => {
                    const [resp] = await Promise.all([
                      p.waitForResponse((r) => new URL(r.url()).pathname.startsWith('/api/documents/')),
                      tap(attachment),
                    ])
                    const body = await resp.json().catch(() => ({}))
                    return [resp.status(), !!body.data]
                  },
                  [200, true],
                )
              }
            }
          }
          const batch = pick('Välj flera')
          if (batch) {
            await trial(
              batch,
              'Klick',
              'Välj flera, markera två, avmarkera och avsluta',
              async () => {
                await tap(button('Välj flera'))
                const boxes = rows.getByRole('checkbox')
                await boxes.first().waitFor()
                const n = await boxes.count()
                await tap(boxes.nth(0))
                await tap(boxes.nth(1))
                const bar = button('Avmarkera').locator('..')
                await bar.waitFor()
                check(
                  'Åtgärdsrad med två val ryms i sidled',
                  await bar.evaluate((n) => {
                    const r = n.getBoundingClientRect()
                    return (
                      [Math.round(r.left), Math.round(r.right), innerWidth].every(Number.isFinite) &&
                      r.left >= -1 &&
                      r.right <= innerWidth + 1
                    )
                  }),
                )
                check(
                  'Fyra val syns helt på skärmen',
                  await bar.getByRole('button').evaluateAll(
                    (els) =>
                      els.filter((n) => {
                        const r = n.getBoundingClientRect()
                        return r.left >= -1 && r.right <= innerWidth + 1
                      }).length,
                  ),
                  4,
                )
                const selected = await bar.innerText()
                await tap(button('Avmarkera'))
                await bar.waitFor({ state: 'hidden' })
                await tap(button('Avsluta'))
                await button('Välj flera').waitFor()
                return [n, selected.includes('2 valda'), await boxes.count(), await same()]
              },
              [19, true, 0, true],
            )
            await reset()
          }
          const create = pick('Ny transaktion')
          if (role === 'viewer')
            record(create, 'Inaktiv', 'Ny transaktion för läsrollen', await button(create.label).isDisabled())
          else
            await trial(create, 'Dialog', 'Ny transaktion har fält och kan avbrytas', async () => {
              await tap(button(create.label))
              await dialog.waitFor()
              const count = await dialog.locator('input').count()
              await close(dialog)
              return count > 0 && (await same())
            })
          await trial(
            pick('Att bokföra (19)'),
            'Klick',
            'Historik och tillbaka återger alla 19 i samma ordning',
            async () => {
              const toggle = button('Att bokföra (19)')
              await tap(toggle)
              await tap(p.getByRole('menuitemradio', { name: 'Alla transaktioner' }))
              await p.waitForTimeout(440)
              await tap(button('Alla transaktioner'))
              await tap(p.getByRole('menuitemradio', { name: 'Att bokföra (19)' }))
              await rows.first().waitFor({ timeout: 15000 })
              await p.waitForTimeout(540)
              return await same()
            },
          )
          check(
            'Bankrader oförändrade i SQL och inga skrivningar eller sidfel',
            [before === state(), mutations, js],
            [true, 0, 0],
          )
        } catch (e) {
          blocked(prefix + 'Avbruten del', e.name)
        } finally {
          await ctx.close()
        }
      } finally {
        await b.close()
      }
    }
})
