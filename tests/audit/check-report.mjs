import { chromium } from 'playwright'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { out } from './inventory.mjs'

const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {})
const folder = resolve(process.argv[2] || out + '/report')
const get = (file) => readFileSync(resolve(folder, file), 'utf8')
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } })
    const errors = []
    page.on('pageerror', (error) => errors.push(error.name))
    await page.route('**/*', (r) => r.abort())
    await page.setContent(get('index.html'))
    for (const [name, file] of [
      ['API och databas', 'floden'],
      ['Webbläsare', 'webb'],
      ['Testfiler', 'tester'],
      ['HTTP-metoder', 'metoder'],
      ['Schemareferenser', 'schemaavvikelser'],
      ...(existsSync(resolve(folder, 'fordjupning.tsv'))
        ? [
            ['Fördjupning', 'fordjupning'],
            ['Metodtäckning', 'tackning'],
            ['Samtliga sidmallar', 'sidprov'],
            ['Inloggad byrålast', 'byralast'],
          ]
        : []),
    ]) {
      await page.selectOption('#type', { label: name }, { timeout: 2500 })
      const rows = get(file + '.tsv')
        .trimEnd()
        .split('\n')
        .slice(1)
      assert.equal(await page.locator('tbody tr').count(), rows.length)
      await page.fill('#query', 'default_payment_terms')
      assert.equal(
        await page.locator('tbody tr').count(),
        rows.filter((r) => r.includes('default_payment_terms')).length,
      )
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0)
    assert.deepEqual(errors, [])
    console.log('Report filters passed at', width)
    await page.close()
  }
} finally {
  await browser.close()
}
