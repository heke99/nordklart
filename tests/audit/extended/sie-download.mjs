// Disposable volume lab only. Pass the original sie-current.mjs reference file.
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { fixture, origin, sql, uuid } from './local.mjs'

const reference = process.argv[2]
assert(/^\/tmp\/sie-current-[a-zA-Z0-9]+\/reference$/.test(reference))
const before = await readFile(reference)
const period = uuid(fixture.previous)
const owner = uuid(sql("select id from auth.users where email='owner@audit.example.org'"))
const company = uuid(fixture.company)
const previous = uuid(sql(`select active_company_id from user_preferences where user_id='${owner}'`))
function selectCompany(from, to) {
  assert.equal(sql(`update user_preferences set active_company_id='${to}'
    where user_id='${owner}' and active_company_id='${from}' returning active_company_id`), to)
}
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
  proxy: { server: 'http://127.0.0.1:9', bypass: '127.0.0.1' },
})
try {
  selectCompany(previous, company)
  const page = await browser.newPage({ acceptDownloads: true })
  await page.goto(origin + '/login?next=/import')
  await page.locator('[name=email]').fill('owner@audit.example.org')
  await page.locator('[name=password]').fill(process.env.NKPW)
  await page.locator('form button[type=submit]').last().click()
  await page.waitForURL(u => u.pathname !== '/login', { waitUntil: 'domcontentloaded' })
  await page.goto(origin + '/import?view=export')
  const panel = page.locator('#sie-export')
  await panel.getByRole('combobox').click()
  await page.getByRole('option', { name: /2025-01-01 — 2025-12-31/ }).click()
  await panel.getByRole('checkbox').uncheck()
  const button = panel.getByRole('button', { name: 'Ladda ner SIE' })
  const downloads = []
  page.on('download', () => downloads.push(Date.now()))
  const path = origin + '/api/reports/sie-export?period_id=' + period
  for (const [status, contentType, body, text] of [
    [409, 'application/json', JSON.stringify({ error: { code: 'CONFLICT' } }), 'Det gick inte'],
    [409, 'application/json', '{}', 'Bokföringen ändrades'],
    [200, 'text/html', '<html>Login</html>', 'Det gick inte'],
    [200, 'application/octet-stream', '', 'Det gick inte'],
  ]) {
    await page.route(path, route => route.fulfill({ status, contentType, body }), { times: 1 })
    await button.click()
    await panel.getByRole('alert').filter({ hasText: text }).waitFor()
    assert.equal(downloads.length, 0)
  }
  let requests = 0
  page.on('request', request => { if (request.url() === path) requests++ })
  const started = Date.now()
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 240000 }),
    (async () => {
      await button.click()
      const progress = panel.getByRole('button', { name: 'Skapar SIE-fil…' })
      await progress.waitFor()
      assert(await progress.isDisabled())
      assert.equal(await panel.getByRole('alert').count(), 0)
    })(),
  ])
  const bytes = await readFile(await download.path())
  const ms = Date.now() - started
  assert.equal(requests, 1)
  assert.equal(downloads.length, 1)
  assert.equal(download.suggestedFilename(), 'export_' + period + '.se')
  assert(bytes.includes('#FORMAT PC8\r\n'))
  // The program name and company headers differ from the generator-only fixture.
  const body = Buffer.from('#RAR 0 20250101 20251231\r\n')
  assert(before.includes(body) && bytes.includes(body))
  assert(bytes.subarray(bytes.indexOf(body)).equals(before.subarray(before.indexOf(body))))
  console.log(JSON.stringify({ ms, bytes: bytes.length, compared: bytes.length - bytes.indexOf(body) }))
} finally {
  try { await browser.close() } finally { selectCompany(company, previous) }
}
