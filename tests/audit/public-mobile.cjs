// Fixed local production build only. Override FIREFOX for a local Playwright binary.
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { firefox, chromium } = require('playwright')
const origin = 'http://127.0.0.1:3420'
;(async () => {
  const browser = process.env.CHROMIUM
    ? await chromium.launch({ executablePath: process.env.CHROMIUM })
    : await firefox.launch({ executablePath: process.env.FIREFOX, timeout: 90000 })
  try {
    const page = await browser.newPage({ serviceWorkers: 'block', reducedMotion: 'reduce', locale: 'sv-SE' })
    await page.route('**/*', (route) =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
    )
    const errors = []
    const violations = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(90000)
    const paths = ['/dpa', '/personuppgiftsbitradesavtal', '/', '/priser', '/login']
    if (process.argv.includes('--public')) paths.push(
      '/allmanna-villkor', '/angerratt', '/bankgiro', '/boka-demo', '/bokforing', '/bokslut',
      '/bokslut/villkor', '/byra', '/cookies', '/dashboard', '/integritetspolicy', '/kontakt',
      '/om-oss', '/personuppgifter', '/prisvillkor', '/privacy', '/systemdokumentation',
    )
    for (const path of paths) {
      await page.setViewportSize({ width: 390, height: 844 })
      const response = await page.goto(origin + path, { waitUntil: 'domcontentloaded' })
      console.log('ROUTE', path, response.status(), new URL(response.url()).pathname)
      assert.equal(response.status(), 200)
      await page.addStyleTag({ content: '* { transition: none !important; animation: none !important; }' })
      await page.evaluate(() => document.fonts.ready.then(() => undefined))
      if (path === '/dpa' || path === '/personuppgiftsbitradesavtal') {
        await page.locator('h1').filter({ hasText: 'Personuppgiftsbiträdesavtal' }).first().waitFor()
        for (const width of [390, 360, 320]) {
          await page.setViewportSize({ width, height: 844 })
          for (const zoom of [1, 2]) {
            const sizes = await page.evaluate(async (zoom) => {
              document.body.style.zoom = String(zoom)
              await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
              const h = document.querySelector('h1')
              return [
                document.documentElement.scrollWidth,
                document.documentElement.clientWidth,
                h.scrollWidth,
                h.clientWidth,
              ]
            }, zoom)
            console.log(path, width, zoom, sizes)
            assert(sizes[0] <= sizes[1] && sizes[2] <= sizes[3])
          }
        }
        await page.evaluate(() => {
          document.body.style.zoom = ''
        })
        await page.setViewportSize({ width: 390, height: 844 })
      }
      await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') })
      const findings = await page.evaluate(async () =>
        (
          await axe.run(document, {
            runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
          })
        ).violations.map((v) => [
          v.id,
          v.nodes.length,
          v.nodes.slice(0, 2).map((n) => [n.target, n.failureSummary]),
        ]),
      )
      console.log(path, JSON.stringify(findings))
      if (process.argv.includes('--public')) {
        if (findings.length) violations.push([path, findings])
        if (path === '/privacy') {
          const table = page.getByRole('region', { name: 'Underbiträden', exact: true })
          await page.getByRole('link', { name: 'personuppgiftsbiträdesavtal (DPA)', exact: true }).focus()
          await page.keyboard.press('Tab')
          assert(await table.evaluate(el => document.activeElement === el && el.scrollWidth > el.clientWidth))
          await page.keyboard.press('ArrowRight')
          await page.waitForFunction(() => document.activeElement.scrollLeft > 0)
          await page.keyboard.press('Shift+Tab')
          assert(!await table.evaluate(el => document.activeElement === el))
          console.log('PASS privacy keyboard')
        }
      }
      if (path === '/' && process.env.CHECK_LOCAL_BADGE === '1') {
        // Compare local markup with a previously built page without changing that build.
        const source = readFileSync('components/marketing/NordklartPublicDashboard.tsx', 'utf8')
        const className = source.match(/<span className="([^"]+)">Exempelvy<\/span>/)[1]
        await page.getByText('Exempelvy', { exact: true }).evaluate((badge, value) => {
          badge.className = value
        }, className)
        const contrast = await page.evaluate(
          async () => (await axe.run(document, { runOnly: ['color-contrast'] })).violations,
        )
        assert.deepEqual(contrast, [])
        console.log('Local Exempelvy class with production CSS passed contrast')
      }
    }
    assert.deepEqual(violations, [])
    assert.deepEqual(
      errors.filter((x) => x.includes('#418')),
      [],
    )
  } finally {
    await browser.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
