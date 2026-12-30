import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { fixture, sql, origin, uuid } from '../extended/local.mjs'
import { out } from '../inventory.mjs'
export { origin, fixture, sql, uuid }
export const folder = out + '/ui'
mkdirSync(folder, { recursive: true })
export const clean = (s) =>
  String(s ?? '')
    .replace(/[a-f0-9-]{36}/gi, '[id]')
    .replace(/lab-invalid/g, '[token]')
    .replace(/[\w.+-]+@[\w.-]+/g, '[e-post]')
    .replace(/\d{6,}[-+ ]?\d*/g, '[nr]')
    .replace(/[\r\n\t ]+/g, ' ')
    .trim()
    .slice(0, 125)
export const write = (name, rows) =>
  writeFileSync(folder + '/' + name + '.json', JSON.stringify(rows, null, 2))
export const launch = () => chromium.launch({ executablePath: process.env.CHROMIUM })
export async function context(browser, role, width) {
  const ctx = await browser.newContext({
    locale: 'sv-SE',
    timezoneId: 'Europe/Stockholm',
    viewport: { width, height: width === 390 ? 844 : 900 },
    hasTouch: width === 390 || width === 360,
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
    proxy: { server: 'http://127.0.0.1:9', bypass: '127.0.0.1' },
  })
  ctx.setDefaultTimeout(15000)
  ctx.setDefaultNavigationTimeout(45000)
  // Keep the browser cache enabled. Non-local destinations use an unserved loopback proxy.
  if (role !== 'public') {
    if (!['owner', 'viewer', 'admin', 'new', 'labef', 'labbalanced'].includes(role))
      throw Error('Local test roles only')
    const page = await ctx.newPage()
    await page.goto(origin + '/login?next=/salary')
    await page.locator('[name=email]').fill(role + '@audit.example.org')
    await page.locator('[name=password]').fill(process.env.NKPW)
    await page.locator('form button[type=submit]').last().click()
    await page.waitForURL((u) => u.pathname !== '/login', { waitUntil: 'commit', timeout: 45000 })
    await page.close()
  }
  return ctx
}
export function localRecord(table, where = 'true') {
  return uuid(
    sql(`select id from ${table} where company_id='${fixture.company}' and ${where} order by id limit 1`),
  )
}
