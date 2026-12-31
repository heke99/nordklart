// Local UI regression. Do not send either file or execute an actual import.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { origin } from './local.mjs'
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
  proxy: { server: 'http://127.0.0.1:9', bypass: '127.0.0.1' },
})
try {
  const page = await browser.newPage({ serviceWorkers: 'block' })
  const submissions = []
  let file = 0
  await page.route('**/api/import/bank-file/**', route => {
    if (route.request().url() === origin + '/api/import/bank-file/execute') {
      submissions.push(route.request().postDataJSON())
      return route.fulfill({ status: 422, json: { error: { code: 'BANK_FILE_EXECUTE_FAILED', message: 'Teststopp' } } })
    }
    assert.equal(route.request().url(), origin + '/api/import/bank-file/parse')
    file++
    const format = file === 1 ? 'generic_csv' : 'seb'
    return route.fulfill({ json: { data: {
      filename: 'test.csv', file_hash: String(file), detected_format: format, detected_format_name: format,
      parse_result: { format, issues: [], transactions: [{ date: '2025-01-02', description: 'Test', amount: 1 }],
        date_from: '2025-01-02', date_to: '2025-01-02',
        stats: { parsed_rows: 1, total_income: 1, total_expenses: 0, skipped_rows: 0 } },
    } } })
  })
  await page.goto(origin + '/login?next=/import')
  await page.locator('[name=email]').fill('owner@audit.example.org')
  await page.locator('[name=password]').fill(process.env.NKPW)
  await page.locator('form button[type=submit]').last().click()
  await page.waitForURL(u => u.pathname !== '/login', { waitUntil: 'domcontentloaded' })
  await page.goto(origin + '/import?mode=bank')
  const click = name => page.getByRole('button', { name, exact: true }).last().click()
  for (let n = 1; n <= 2; n++) {
    await page.locator('input[type=file]').setInputFiles({
      name: 'test.csv', mimeType: 'text/csv', buffer: Buffer.from('Datum;Beskrivning;Belopp\n2025-01-02;Test;1,00\n'),
    })
    await click('Fortsätt')
    await click('Importera 1 transaktioner')
    await page.getByRole('alert').filter({ hasText: 'Teststopp' }).waitFor({ timeout: 5000 })
    if (n === 1) {
      await click('Tillbaka')
      await click('Tillbaka')
    }
  }
  assert.equal(submissions.length, 2)
  assert.equal(submissions[0].file_hash, '1')
  assert(submissions[0].column_mapping)
  assert.equal(submissions[1].file_hash, '2')
  assert(!('column_mapping' in submissions[1]))
  console.log('CSV mapping only sent for the first file')

  // An unavailable connection list must not look like a new bank setup.
  let attempts = 0
  await page.route('**/rest/v1/bank_connections*', route => {
    if (route.request().method() === 'OPTIONS') return route.continue()
    const headers = { 'access-control-allow-origin': origin }
    attempts++
    return attempts === 1
      ? route.fulfill({ status: 400, json: { message: 'Unavailable' }, headers })
      : route.fulfill({ status: 200, json: [], headers })
  })
  await page.goto(origin + '/import?mode=psd2')
  await page.getByRole('alert').filter({ hasText: 'Det gick inte att läsa bankanslutningarna' }).waitFor({ timeout: 8000 })
  await click('Försök igen')
  await page.getByText('Anslut din bank', { exact: true }).first().waitFor({ timeout: 8000 })
  assert.equal(attempts, 2)
  console.log('Connection list recovered on retry')
} finally {
  await browser.close()
}
