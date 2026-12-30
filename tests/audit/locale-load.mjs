// Run against the prewarmed loopback production build before run-health-series.sh.
import { chromium } from 'playwright'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const origin = 'http://127.0.0.1:3420'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined })
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.continue() : route.abort())
  for (const [cookie, locale] of [['sv', 'sv'], ['en', 'en'], ['unknown', 'sv']]) {
    const { auth } = JSON.parse(await readFile(new URL('../../messages/' + locale + '.json', import.meta.url), 'utf8'))
    await page.context().addCookies([{ name: 'nordklart-locale', value: cookie, url: origin }])
    const response = await page.goto(origin + '/login', { waitUntil: 'networkidle' })
    assert.equal(response.status(), 200)
    const html = await response.text()
    assert(!html.includes('bankid_unavailable_body'), 'Dictionary leaked into page data')
    assert.equal(await page.locator('html').getAttribute('lang'), locale)
    assert.equal((await page.locator('label[for="password"]').innerText()).trim(), auth.password_label)
    assert.equal((await page.locator('a[href="/forgot-password"]').first().innerText()).trim(), auth.forgot_password)
    await page.locator('#email').fill('locale@example.invalid')
    assert.deepEqual(errors, [])
    console.log(cookie, locale, Buffer.byteLength(html), 'OK')
  }
} finally {
  await browser.close()
}
