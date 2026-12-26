import { chromium } from 'playwright'
import { join } from 'node:path'
import { out } from './inventory.mjs'
const report = process.argv[2] || join(out, 'Nordklart-granskning.html')
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {})
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.name))
    await page.route('**/*', (r) => r.abort())
    await page.setContent(readFileSync(report, 'utf8'))
    const facts = await page.evaluate(() => ({
      broken: [...document.querySelectorAll('a[href^="#"]')]
        .map((a) => a.hash)
        .filter((h) => !document.getElementById(h.slice(1))),
      width: document.documentElement.scrollWidth,
      images: document.images.length,
      links: document.links.length,
      rows: document.querySelectorAll('#matris tbody tr').length,
    }))
    console.log(facts, errors)
    assert.equal(facts.width, width)
    assert.equal(facts.rows, 46)
    assert.equal(facts.images, 7)
    assert.equal(facts.broken.length, 0)
    assert.equal(await page.locator('#issues a').count(), 98)
    for (const [rank, n] of [
      ['P0', 22],
      ['P1', 64],
      ['P2', 11],
      ['Utred', 1],
    ]) {
      await page.locator('#rank').selectOption(rank)
      assert.equal(await page.locator('#issues a:visible').count(), n)
    }
    await page.locator('#rank').selectOption('P0')
    await page.locator('#find').fill('F71')
    assert.equal(await page.locator('#issues a:visible').count(), 1)
    await page.locator('#issues a:visible').click()
    assert.equal(await page.evaluate(() => location.hash), '#F71')
    assert.ok((await page.locator('#F71').innerText()).includes('Bokföring utanför'))
    await page.locator('#find').fill('')
    await page.locator('#rank').selectOption('')
    await page.evaluate(() => scrollTo(0, 0))
    await page.screenshot({ path: join(out, 'portable-' + width + '.png') })
    await page.locator('a[href="#tabeller"]').first().click()
    const f = page.frameLocator('iframe')
    await f.locator('#type').selectOption({ label: 'Registrering och bokslut' }, { timeout: 5000 })
    assert.equal(await f.locator('tbody tr').count(), 1102)
    await f.locator('#status').selectOption({ label: 'Avvikelse' })
    assert.equal(await f.locator('tbody tr').count(), 149)
    await f.locator('#query').fill('PERIODS-117')
    assert.equal(await f.locator('tbody tr').count(), 1)
    await f.locator('#type').selectOption({ label: 'Senaste metodtäckning' })
    await f.locator('#status').selectOption({ label: 'Saknar svar' })
    assert.equal(await f.locator('tbody tr').count(), 156)
    await f.locator('#status').selectOption({ label: 'Enbart svar' })
    assert.equal(await f.locator('tbody tr').count(), 60)
    await f.locator('#status').selectOption({ label: 'Med jämförelse' })
    assert.equal(await f.locator('tbody tr').count(), 420)
    await f.locator('#type').selectOption({ label: 'Bokföring och betalningar' }, { timeout: 5000 })
    assert.equal(await f.locator('tbody tr').count(), 823)
    await f.locator('#status').selectOption({ label: 'Avvikelse' })
    assert.equal(await f.locator('tbody tr').count(), 164)
    await f.locator('#query').fill('BANKING-065')
    assert.equal(await f.locator('tbody tr').count(), 1)
    await f.locator('#type').selectOption({ label: 'Metoder efter fem omgångar' })
    await f.locator('#status').selectOption({ label: 'Saknar svar' })
    assert.equal(await f.locator('tbody tr').count(), 238)
    await f.locator('#type').selectOption({ label: 'Blandad byrålast' })
    assert.equal(await f.locator('tbody tr').count(), 25)
    await f.locator('#type').selectOption({ label: 'Lön, flöden och API' }, { timeout: 5000 })
    assert.equal(await f.locator('tbody tr').count(), 791)
    await f.locator('#query').fill('FAIL')
    assert.equal(await f.locator('tbody tr').count(), 77)
    await f.locator('#query').fill('SCREEN-017')
    assert.equal(await f.locator('tbody tr').count(), 1)
    await f.locator('#type').selectOption({ label: 'Knappar före klick' })
    assert.equal(await f.locator('tbody tr').count(), 150)
    await f.locator('#next').click()
    assert.ok((await f.locator('#num').innerText()).includes('151–300'))
    await f.locator('#type').selectOption({ label: 'Webbläsare' }, { timeout: 5000 })
    assert.equal(await f.locator('tbody tr').count(), 426)
    await f.locator('#query').fill('FAIL')
    assert.equal(await f.locator('tbody tr').count(), 16)
    await f.locator('#type').selectOption({ label: 'Riktade UI-prov' })
    assert.equal(await f.locator('tbody tr').count(), 461)
    await f.locator('#query').fill('FAIL')
    assert.equal(await f.locator('tbody tr').count(), 42)
    await f.locator('#type').selectOption({ label: 'Visade reglage' })
    assert.equal(await f.locator('tbody tr').count(), 150)
    await f.locator('#next').click()
    assert.ok((await f.locator('#num').innerText()).includes('151–300'))
    assert.deepEqual(errors, [])
    await page.close()
  }
} finally {
  await browser.close()
}
