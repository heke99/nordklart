import { origin, launch, context, fixture, folder, localRecord as one, write } from './lab.mjs'
// Follow the same page while resizing. A control may sit in a scrollable table.
const browser = await launch()
const measurements = []
const paths = [
  ['/articles/[id]', '/articles/' + one('articles', "name='Audit articles'"), 'main button'],
  ['/agency/clients', null, 'main table tbody tr'],
  [
    '/bookkeeping/[id]',
    '/bookkeeping/' + one('journal_entries', "description='Audit reference 125'"),
    'main button',
  ],
  ['/reports/trial-balance', null, 'main [aria-label="Visa verifikat"]'],
  ['/reports/resultatrapport', null, 'main table'],
  ['/skattekonto', null, 'main h1'],
  ['/salary/employees', null, 'main table a'],
  ['/platform/companies/[companyId]', '/platform/companies/' + fixture.company, 'main button'],
  ['/platform/skatteverket', null, 'main h1'],
]
try {
  for (const role of ['owner', 'admin']) {
    const ctx = await context(browser, role, 390)
    const page = await ctx.newPage()
    for (const [view, url, selector] of paths) {
      if ((role === 'admin') !== view.startsWith('/platform/')) continue
      await page.setViewportSize({ width: 390, height: 844 })
      try {
        await page.goto(origin + (url || view), { waitUntil: 'domcontentloaded' })
        await page
          .locator(selector + ':visible')
          .first()
          .waitFor({ timeout: 26000 })
        await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {})
        if (new URL(page.url()).pathname !== (url || view)) throw Error('Redirect')
      } catch (e) {
        measurements.push({ view, role, problem: e.name })
        write('mobile', measurements)
        continue
      }
      for (const width of [390, 320, 768, 1440]) {
        await page.setViewportSize({ width, height: 844 })
        await page.waitForTimeout(540)
        await page.evaluate(() => window.scrollTo({ left: 0, top: 0, behavior: 'instant' }))
        const facts = await page.evaluate(() => {
          const active = [
            ...document.querySelectorAll('main button,main a[href],main select,main input,main textarea'),
          ].filter(
            (e) =>
              e.getBoundingClientRect().width > 1 &&
              e.getBoundingClientRect().height > 1 &&
              e.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
          )
          const outside = active.filter((e) => {
            const r = e.getBoundingClientRect()
            return r.right > innerWidth + 1 || r.left < -1
          })
          const full = outside.filter((e) => e.getBoundingClientRect().left >= innerWidth)
          const bounds = outside.map((e) => Math.round(e.getBoundingClientRect().right))
          return {
            excess: document.documentElement.scrollWidth - innerWidth,
            all: active.length,
            outside: outside.length,
            full: full.length,
            right: Math.max(...bounds, 0),
          }
        })
        const row = { view, role, width, ...facts }
        if (width === 390 && view === '/articles/[id]')
          await page.screenshot({ path: folder + '/artikel-mobil.png', animations: 'disabled' })
        if (width === 390 && view === '/salary/employees') {
          const emp = page.locator('main table a').first()
          const dest = await emp.getAttribute('href')
          row.tap = await emp
            .tap({ timeout: 8000 })
            .then(() => page.waitForURL((u) => u.pathname === dest, { timeout: 16000, waitUntil: 'commit' }))
            .then(
              () => true,
              () => false,
            )
          if (row.tap) {
            await page.goto(origin + view, { waitUntil: 'domcontentloaded' })
            await emp.waitFor()
          }
        }
        measurements.push(row)
        write('mobile', measurements)
        console.log(view, width, facts.excess, facts.outside, facts.full, row.tap)
      }
    }
    await ctx.close()
  }
} finally {
  await browser.close()
}
