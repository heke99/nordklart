import { chromium } from 'playwright'
import { readFileSync, mkdirSync } from 'node:fs'
import { out, save } from './inventory.mjs'
const { NKPW } = process.env
if (!NKPW) throw Error('Local test password required')
const { period } = JSON.parse(readFileSync(out + '/fixture.json'))
const origin = 'http://127.0.0.1:3420'
const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {})
const ctx = await browser.newContext({
  serviceWorkers: 'block',
  viewport: { width: 1440, height: 900 },
  locale: 'sv-SE',
})
await ctx.route('**/*', (r) =>
  [origin, 'http://127.0.0.1:58431'].includes(new URL(r.request().url()).origin) ? r.continue() : r.abort(),
)
const rows = []
mkdirSync(out + '/shots', { recursive: true })
async function verify(path, fn) {
  const page = await ctx.newPage()
  page.setDefaultTimeout(18000)
  try {
    await page.goto(origin + path, { waitUntil: 'domcontentloaded' })
    const { actual, expected } = await fn(page)
    const status = JSON.stringify(actual) === JSON.stringify(expected) ? 'PASS' : 'FAIL'
    rows.push({ path, actual, expected, status })
    if (status === 'FAIL')
      await page
        .screenshot({ path: out + '/shots/search' + path.replaceAll('/', '-') + '.png' })
        .catch(() => {})
  } catch (e) {
    rows.push({ path, status: 'BLOCKED', reason: e.name })
    console.log(e.message.slice(0, 110))
  } finally {
    console.log(rows.at(-1))
    save('search.json', rows)
    page.close().catch(() => {})
  }
}
try {
  const login = await ctx.newPage()
  await login.goto(origin + '/login')
  await login.locator('[name=email]').fill('owner@audit.example.org')
  await login.locator('[name=password]').fill(NKPW)
  await login.locator('form button[type=submit]').last().click()
  await login.waitForURL((u) => u.pathname !== '/login', { waitUntil: 'commit' })
  for (const [path, name] of [
    ['/customers', 'Kund'],
    ['/suppliers', 'Leverantör'],
    ['/articles', 'Artikel'],
  ]) {
    await verify(path, async (page) => {
      const first = page.getByText(name + ' 0001', { exact: true }).first()
      const last = page.getByText(name + ' 1201', { exact: true }).first()
      await first.waitFor()
      const input = page.locator('main input[placeholder*="Sök" i]').last()
      await input.fill(name + ' 0001')
      await page.waitForTimeout(500)
      const foundFirst = await first.isVisible()
      await input.fill(name + ' 1201')
      await first.waitFor({ state: 'hidden' })
      await last.waitFor({ timeout: 3000 }).catch(() => {})
      return { expected: [true, true], actual: [foundFirst, await last.isVisible()] }
    })
  }
  await verify('/bookkeeping', async (page) => {
    await page
      .getByRole('combobox')
      .filter({ hasText: /Alla räkenskapsår|Alla år/i })
      .first()
      .click()
    await page.getByRole('option', { name: /^2026/ }).first().click()
    await page.waitForTimeout(600)
    await page.getByLabel('Verifikationsserie', { exact: true }).click()
    const result = page.waitForResponse(
      (r) => r.url().includes('journal-entries?') && r.url().includes('series=B'),
    )
    await page.getByRole('option', { name: 'Serie B', exact: true }).click()
    const r = await result
    const params = new URL(r.url()).searchParams
    const data = await r.json()
    await page.waitForTimeout(600)
    if (params.get('period_id') !== period) throw Error('Unexpected fiscal period')
    return { expected: [60, Number(params.get('limit'))], actual: [data.count, data.data.length] }
  })
  await verify('/agency/clients', async (page) => {
    await page.getByText('Testbolag A', { exact: true }).last().waitFor()
    return { expected: 100, actual: await page.locator('main tbody tr').count() }
  })
  await ctx.request.post(origin + '/api/auth/logout', { maxRedirects: 0 })
} finally {
  await browser.close()
}
if (rows.some((r) => r.status !== 'PASS')) process.exitCode = 1
