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
    await page.locator('nav summary').click()
    await page.locator('nav details a[href="#prestanda"]').click()
    assert.equal(await page.evaluate(() => location.hash), '#prestanda')
    assert.equal(await page.locator('nav details').evaluate((el) => el.open), false)
    await page.locator('nav summary').click()
    await page.keyboard.press('Escape')
    assert.equal(await page.locator('nav details').evaluate((el) => el.open), false)
    assert.equal(facts.rows, 46)
    assert.equal(facts.images, 7)
    assert.equal(facts.broken.length, 0)
    assert.equal(await page.locator('#issues a').count(), 219)
    for (const [rank, n] of [
      ['P0', 47],
      ['P1', 129],
      ['P2', 42],
      ['Utred', 1],
    ]) {
      await page.locator('#rank').selectOption(rank)
      assert.equal(await page.locator('#issues a:visible').count(), n)
    }
    const codes = async (selector) =>
      page.locator(selector).evaluateAll((els) => els.map((e) => e.hash).sort())
    assert.deepEqual(await codes('#atgarder a[href^="#F"]'), await codes('#issues a[data-rank=P0]'))
    await page.locator('header a[href="#atgarder"]').click()
    assert.equal(await page.evaluate(() => location.hash), '#atgarder')
    await page.locator('#rank').selectOption('P0')
    await page.locator('#find').fill('F193')
    assert.equal(await page.locator('#issues a:visible').count(), 1)
    await page.locator('#issues a:visible').click()
    assert.equal(await page.evaluate(() => location.hash), '#F193')
    assert.ok((await page.locator('#F193').innerText()).includes('lönekonto'))
    await page.locator('#find').fill('F188')
    assert.equal(await page.locator('#issues a:visible').count(), 1)
    await page.locator('#issues a:visible').click()
    assert.equal(await page.evaluate(() => location.hash), '#F188')
    assert.ok((await page.locator('#F188').innerText()).includes('Resultaträkning'))
    await page.locator('#find').fill('F125')
    assert.equal(await page.locator('#issues a:visible').count(), 1)
    await page.locator('#issues a:visible').click()
    assert.equal(await page.evaluate(() => location.hash), '#F125')
    assert.ok((await page.locator('#F125').innerText()).includes('Omöppning fördubblar'))
    await page.locator('#find').fill('F71')
    assert.equal(await page.locator('#issues a:visible').count(), 1)
    await page.locator('#issues a:visible').click()
    assert.equal(await page.evaluate(() => location.hash), '#F71')
    assert.ok((await page.locator('#F71').innerText()).includes('Bokföring utanför'))
    await page.locator('#find').fill('F100')
    assert.equal(await page.locator('#issues a:visible').count(), 1)
    await page.locator('#issues a:visible').click()
    assert.equal(await page.evaluate(() => location.hash), '#F100')
    assert.ok((await page.locator('#F100').innerText()).includes('Skattebetalningens belopp'))
    await page.locator('#find').fill('')
    await page.locator('#rank').selectOption('')
    await page.evaluate(() => scrollTo(0, 0))
    await page.screenshot({ path: join(out, 'portable-' + width + '.png') })
    await page.locator('a[href="#tabeller"]').first().click()
    const f = await (await page.locator('iframe').elementHandle()).contentFrame()
    for (const [label, total, filters] of [
      [
        'Klick och bokföring',
        1487,
        [
          ['Godkänt', 1322],
          ['Avvikelse', 165],
          ['Blockerat', 0],
          ['Minst en sekund', 100],
          ['HTTP 5xx', 15],
          ['2xx med avvikelse', 10],
        ],
      ],
      [
        'Uppföljning per knapp',
        1801,
        [
          ['Menyprov', 216],
          ['Radgrupp', 177],
          ['Riktat prov', 108],
          ['Annat urval', 683],
          ['Utan koppling', 617],
          ['Utan namn', 5],
          ['Inaktiv', 230],
        ],
      ],
      [
        'Menyprov per knapp',
        1801,
        [
          ['Riktat menyprov', 216],
          ['Godkänt', 214],
          ['Avvikelse', 2],
          ['Blockerat', 0],
          ['Utanför menyprovet', 1585],
          ['Omtag', 28],
        ],
      ],
      [
        'Senaste metodtäckning',
        636,
        [
          ['Saknar svar', 38],
          ['Enbart svar', 0],
          ['Med jämförelse', 598],
        ],
      ],
      ['Återstående metoder', 38, []],
      ['Kvar efter nio omgångar', 41, []],
      [
        'Knappar efter omprov',
        1801,
        [
          ['Saknade koppling', 617],
          ['Annat urval förut', 683],
          ['Tidigare prov', 501],
          ['Visning', 52],
          ['Simulerat', 13],
          ['Dialog', 267],
          ['Klick', 752],
          ['Inaktiv', 216],
          ['Avvikelse', 25],
          ['Godkänt', 1275],
          ['Hinder', 0],
          ['Omtag', 10],
        ],
      ],
      ['Bolagsbyten för ägare', 200, []],
      ['Registerfrågor i SQL', 3, []],
      ['Fält att stämma av', 36, []],
      ['Reglage utan namn i ARIA-trädet', 110, []],
      [
        'Tab i formulär',
        456,
        [
          ['Fokus', 388],
          ['Utan namn och med fokus', 62],
          ['Utanför skärmen', 5],
          ['Omprov', 182],
          ['Följ upp', 12],
        ],
      ],
      [
        'Knappar och löneunderlag',
        2381,
        [
          ['Godkänt', 2114],
          ['Avvikelse', 221],
          ['Blockerat', 46],
          ['Minst en sekund', 23],
          ['HTTP 5xx', 10],
          ['2xx med avvikelse', 6],
        ],
      ],
      [
        'Mål för visade länkar',
        144,
        [
          ['Utan godkänd visning', 11],
          ['API', 4],
          ['Filer', 2],
        ],
      ],
      ['Tidigare reglage utan exakt träff', 12, []],
      ['Översiktens räknare', 12, []],
      ['Översiktens periodfrågor', 4, []],
      [
        'Övriga reglage efter omprov',
        306,
        [
          ['tab', 78],
          ['combobox', 180],
          ['checkbox', 10],
          ['Godkänt', 302],
          ['Avvikelse', 4],
          ['Blockerat', 0],
          ['switch', 38],
        ],
      ],
    ]) {
      console.log(width, label)
      await f.locator('#type').selectOption({ label })
      assert.equal(await f.locator('tbody tr').count(), total)
      for (const [name, n] of filters) {
        await f.locator('#status').selectOption({ label: name })
        assert.equal(await f.locator('tbody tr').count(), n)
      }
    }
    await f.locator('#type').selectOption({ label: 'Leverans och avstämning' })
    assert.equal(await f.locator('tbody tr').count(), 874)
    for (const [label, n] of [
      ['Avvikelse', 167],
      ['Blockerat', 2],
      ['2xx med avvikelse', 46],
      ['Minst en sekund', 9],
      ['HTTP 5xx', 25],
    ]) {
      await f.locator('#status').selectOption({ label })
      assert.equal(await f.locator('tbody tr').count(), n)
    }
    await f.locator('#query').fill('REMINDERLAB-043')
    assert.equal(await f.locator('tbody tr').count(), 1)
    await f.locator('#type').selectOption({ label: 'Metoder efter åtta omgångar' })
    for (const [label, n] of [
      ['Saknar svar', 51],
      ['Enbart svar', 0],
      ['Med jämförelse', 585],
    ]) {
      await f.locator('#status').selectOption({ label })
      assert.equal(await f.locator('tbody tr').count(), n)
    }
    await f.locator('#type').selectOption({ label: 'Kvar efter åtta omgångar' })
    assert.equal(await f.locator('tbody tr').count(), 51)
    await f.locator('#type').selectOption({ label: 'Kundarbete och perioder' }, { timeout: 5000 })
    assert.equal(await f.locator('tbody tr').count(), 1147)
    await f.locator('#status').selectOption({ label: 'Avvikelse' })
    assert.equal(await f.locator('tbody tr').count(), 158)
    await f.locator('#query').fill('TAXLOCAL-059')
    assert.equal(await f.locator('tbody tr').count(), 1)
    await f.locator('#type').selectOption({ label: 'Metoder efter sju omgångar' })
    for (const [label, n] of [
      ['Saknar svar', 115],
      ['Enbart svar', 0],
      ['Med jämförelse', 521],
    ]) {
      await f.locator('#status').selectOption({ label })
      assert.equal(await f.locator('tbody tr').count(), n)
    }
    await f.locator('#type').selectOption({ label: 'Knappar per vy' })
    assert.equal(await f.locator('tbody tr').count(), 352)
    await f.locator('#status').selectOption({ label: 'Utan säkert omprov' })
    assert.equal(await f.locator('tbody tr').count(), 4)
    await f.locator('#type').selectOption({ label: 'Bolagsbyten' })
    assert.equal(await f.locator('tbody tr').count(), 200)
    await f.locator('#type').selectOption({ label: 'Kvar efter sju omgångar' })
    assert.equal(await f.locator('tbody tr').count(), 115)
    await f.locator('#type').selectOption({ label: 'Registrering och bokslut' }, { timeout: 5000 })
    assert.equal(await f.locator('tbody tr').count(), 1102)
    await f.locator('#status').selectOption({ label: 'Avvikelse' })
    assert.equal(await f.locator('tbody tr').count(), 149)
    await f.locator('#query').fill('PERIODS-117')
    assert.equal(await f.locator('tbody tr').count(), 1)
    await f.locator('#type').selectOption({ label: 'Metoder efter sex omgångar' })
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
