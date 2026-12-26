import { origin, launch, context, write } from './lab.mjs'
// A tab change may remount the tab list. Check the visible layer by label after each route change.
const browser = await launch()
const rows = []
try {
  for (const width of [1440, 390]) {
    const ctx = await context(browser, 'owner', width)
    const page = await ctx.newPage()
    const base = '/settings/assistant'
    await page.goto(origin + '/salary', { waitUntil: 'domcontentloaded' })
    await page.goto(origin + base, { waitUntil: 'domcontentloaded' })
    for (const [name, value] of [
      ['Kompetens', 'skills'],
      ['FAQ', 'faq'],
      ['Minne', null],
    ]) {
      const row = { view: base + ' · ' + width + ' px', name: 'Flik ' + name, expected: [true, true, true] }
      const start = performance.now()
      try {
        const dialog = page.getByRole('dialog', { name: 'Inställningar' })
        const layer = () => dialog.isVisible().then((open) => (open ? dialog : page))
        const btn = (root) => root.getByRole('tab', { name, exact: true }).last()
        const before = await layer()
        const button = btn(before)
        await button.click({ timeout: 11000 })
        await page
          .waitForURL((u) => u.searchParams.get('view') === value, { timeout: 8500, waitUntil: 'commit' })
          .catch(() => {})
        await page.waitForTimeout(1000)
        const current = await layer()
        const active = await btn(current).getAttribute('aria-selected')
        const ready = await current.getByRole('tabpanel').last().isVisible()
        const lookup =
          name === 'FAQ'
            ? await current.getByText('Kunskapsbas (FAQ)', { exact: true }).last().isVisible()
            : true
        row.name +=
          ' · ' + (before === page ? 'helsida' : 'dialog') + ' → ' + (current === page ? 'helsida' : 'dialog')
        row.actual = [
          new URL(page.url()).searchParams.get('view') === value,
          active === 'true',
          ready && lookup,
        ]
        row.state = JSON.stringify(row.expected) === JSON.stringify(row.actual) ? 'PASS' : 'FAIL'
      } catch (e) {
        row.state = 'BLOCKED'
        row.actual = e.name
      }
      row.ms = Math.round(performance.now() - start)
      rows.push(row)
      write('assistant', rows)
      console.log(width, name, row.state, row.actual)
    }
    const start = performance.now()
    const row = {
      view: base + ' · ' + width + ' px',
      name: 'Escape från Minne efter flikbyten',
      expected: true,
    }
    try {
      const open = page.getByRole('dialog', { name: 'Inställningar' })
      await page.keyboard.press('Escape')
      await open.waitFor({ state: 'hidden', timeout: 8500 })
      await page.waitForTimeout(1000)
      const dest = new URL(page.url()).pathname
      row.name += ' · mål ' + (dest.startsWith('/settings') || dest === '/salary' ? dest : 'annan vy')
      row.actual = !(await open.isVisible())
      row.state = row.actual ? 'PASS' : 'FAIL'
    } catch (e) {
      row.state = 'BLOCKED'
      row.actual = e.name
    }
    row.ms = Math.round(performance.now() - start)
    rows.push(row)
    write('assistant', rows)
    console.log(width, row.name, row.state)
    await ctx.close()
  }
} finally {
  await browser.close()
}
if (rows.some((r) => r.state !== 'PASS')) process.exitCode = 1
