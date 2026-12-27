import { suite, sql, origin, fixture } from './suite.mjs'
import { launch, context } from '../ui/lab.mjs'
if (!sql('show data_directory').endsWith('/pgflow10')) throw Error('Local pgflow10 only')
await suite('bankfit', async ({ compare, blocked }) => {
  const snapshot = () =>
    sql(
      "select count(*),sum(xmin::text::bigint),sum(amount) from transactions where company_id='" +
        fixture.company +
        "'",
    )
  const previous = snapshot()
  const b = await launch()
  try {
    const c = await context(b, 'owner', 390),
      p = await c.newPage()
    const main = p.locator('main')
    const btn = (name) => main.getByRole('button', { name, exact: true })
    const bar = btn('Avmarkera').locator('..')
    await p.goto(origin + '/transactions', { waitUntil: 'domcontentloaded' })
    const rows = main.locator('[data-tx-id]')
    await rows.first().waitFor({ timeout: 27000 })
    const dev = await c.newCDPSession(p)
    for (const w of [320, 360, 390, 430, 768, 1440]) {
      await p.setViewportSize({ width: w, height: 844 })
      await p.waitForTimeout(600)
      await btn('Välj flera').tap()
      const boxes = rows.getByRole('checkbox')
      await boxes.nth(0).tap()
      await boxes.nth(1).tap()
      await bar.waitFor()
      const measure = () =>
        bar.evaluate((parent) => {
          const names = ['Avmarkera', 'Ta bort', 'Bokför i klump', 'Bokför']
          const buttons = [...parent.querySelectorAll('button')]
          if (buttons.length !== 4 || buttons.some((b, i) => b.innerText.trim() !== names[i]))
            throw Error('Unexpected actions')
          const bounds = buttons.map((b) => b.getBoundingClientRect())
          return {
            cuts: bounds.map((r) => Math.ceil(Math.max(0, -r.left, r.right - innerWidth))),
            hits: bounds.map((r, i) => {
              const x = r.left + r.width / 2,
                y = r.top + r.height / 2
              return buttons[i].disabled
                ? null
                : x >= 0 && x < innerWidth && buttons[i].contains(document.elementFromPoint(x, y))
            }),
            y: Math.round(bounds[0].top + 12),
          }
        })
      const initial = await measure()
      const title = w + ' px Avmarkera, Ta bort, Bokför i klump och Bokför'
      compare(title + ' antal pixlar utanför vyn', initial.cuts, [0, 0, 0, 0])
      compare(title + ' mittpunkt för aktiva val, null för spärrat', initial.hits, [true, true, null, true])
      if (w < 500) {
        for (let i = 0; i < 10; i++)
          await dev.send('Input.dispatchTouchEvent', {
            type: i ? 'touchMove' : 'touchStart',
            touchPoints: [{ x: Math.round(w * (0.91 - 0.09 * i)), y: initial.y }],
          })
        await dev.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        await p.waitForTimeout(450)
        const after = await measure()
        compare(
          title + ' bästa synlighet före eller efter svepning',
          after.cuts.map((n, i) => Math.min(n, initial.cuts[i])),
          [0, 0, 0, 0],
        )
      }
      await btn('Avsluta').tap()
      await bar.waitFor({ state: 'hidden' })
    }
    compare('SQL bankrader oförändrade efter markering och avbrott', snapshot() === previous, true)
  } catch (e) {
    blocked('Mät flervalsrad', e.name)
  } finally {
    await b.close()
  }
})
