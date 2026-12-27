import { chromium } from 'playwright'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { out } from './inventory.mjs'

const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {})
const folder = resolve(process.argv[2] || out + '/report')
const press = existsSync(resolve(folder, 'tryck-prov.tsv'))
const ninth = press ? 'Metoder efter nio omgångar' : 'Senaste metodtäckning'
const buttons = existsSync(resolve(folder, 'knapp-prov.tsv'))
const eighth = buttons ? 'Metoder efter åtta omgångar' : 'Senaste metodtäckning'
const delivery = existsSync(resolve(folder, 'leverans-prov.tsv'))
const seventh = delivery ? 'Metoder efter sju omgångar' : 'Senaste metodtäckning'
const extra = existsSync(resolve(folder, 'extra-prov.tsv'))
const sixth = extra ? 'Metoder efter sex omgångar' : 'Senaste metodtäckning'
const year = existsSync(resolve(folder, 'ar-prov.tsv'))
const fifth = year ? 'Metoder efter fem omgångar' : 'Senaste metodtäckning'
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
      ...(press
        ? [
            ['Knappar efter omprov', 'tryck-lage'],
            ['Knappar och löneunderlag', 'tryck-prov'],
            ['Bolagsbyten för ägare', 'tryck-tider'],
            ['Registerfrågor i SQL', 'tryck-register'],
            ['Fält att stämma av', 'tryck-schema'],
            ['Tab i formulär', 'tryck-tab'],
            ['Reglage utan namn i ARIA-trädet', 'tryck-namn'],
            ['Mål för visade länkar', 'tryck-lankar'],
            ['Tidigare reglage utan exakt träff', 'tryck-skillnad'],
            ['Översiktens räknare', 'tryck-oversikt'],
            ['Översiktens periodfrågor', 'tryck-period'],
            ['Övriga reglage efter omprov', 'tryck-falt'],
            ['Återstående metoder', 'tryck-kvar'],
            ['Senaste metodtäckning', 'tryck-metoder'],
          ]
        : []),
      ...(buttons
        ? [
            ['Klick och bokföring', 'knapp-prov'],
            [press ? 'Kvar efter nio omgångar' : 'Återstående metoder', 'knapp-kvar'],
            [ninth, 'knapp-metoder'],
            ['Menyprov per knapp', 'knapp-meny'],
            ['Uppföljning per knapp', 'knapp-lage'],
          ]
        : []),
      ...(delivery
        ? [
            ['Leverans och avstämning', 'leverans-prov'],
            [buttons ? 'Kvar efter åtta omgångar' : 'Återstående metoder', 'leverans-kvar'],
            [eighth, 'leverans-metoder'],
          ]
        : []),
      ...(extra
        ? [
            ['Kundarbete och perioder', 'extra-prov'],
            ['Bolagsbyten', 'extra-tider'],
            ['Knappar per vy', 'extra-knappar'],
            [delivery ? 'Kvar efter sju omgångar' : 'Återstående metoder', 'extra-kvar'],
            [seventh, 'extra-metoder'],
          ]
        : []),
      ...(year
        ? [
            ['Registrering och bokslut', 'ar-prov'],
            [sixth, 'ar-metoder'],
          ]
        : []),
      ...(existsSync(resolve(folder, 'flode-prov.tsv'))
        ? [
            ['Blandad byrålast', 'flode-last'],
            ['Bokföring och betalningar', 'flode-prov'],
            [fifth, 'flode-metoder'],
          ]
        : []),
      ...(existsSync(resolve(folder, 'fort-prov.tsv'))
        ? [
            ['Lön, flöden och API', 'fort-prov'],
            ['Samlad metodtäckning', 'fort-metoder'],
            ['Svar mot OpenAPI', 'fort-kontrakt'],
            ['Knappar före klick', 'fort-reglage'],
            ['Nytt visningsprov', 'fort-vyer'],
            ['Omprov före klick', 'fort-omprov'],
          ]
        : []),
      ['Webbläsare', 'webb'],
      ['Testfiler', 'tester'],
      ['HTTP-metoder', 'metoder'],
      ['Schemareferenser', 'schemaavvikelser'],
      ...(existsSync(resolve(folder, 'ui-klick.tsv'))
        ? [
            ['Mobil och surfplatta', 'ui-mobil'],
            ['Export och avstämning', 'ui-kontrollprov'],
            ['Omprov av vyer', 'ui-omprov'],
            ['Riktade UI-prov', 'ui-klick'],
            ['UI per vy', 'ui-vyer'],
            ['Visade reglage', 'ui-reglage'],
            ['Flikar och menyer', 'ui-menyer'],
            ['Saknade texter', 'ui-texter'],
            ['Tangentbord i kod', 'ui-tangentbord'],
            ['Bankhistorik', 'ui-bank'],
          ]
        : []),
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
      if (['ui-reglage', 'fort-reglage'].includes(file) && rows.length > 150) {
        const batch = await page.evaluate(() => {
          const text = []
          const readPage = () => {
            for (const r of document.querySelectorAll('tbody tr'))
              text.push([...r.cells].map((c) => c.textContent).join('\t'))
          }
          readPage()
          const next = document.querySelector('#next')
          for (let i = 0; !next.disabled && i < 200; i++) {
            next.click()
            readPage()
          }
          document.querySelector('#prev').click()
          return text
        })
        assert.equal(batch.length, rows.length)
        assert.ok(batch.every((text, i) => text === rows[i]))
        await page.fill('#query', '/settings/assistant')
        assert.equal(
          await page.locator('tbody tr').count(),
          Math.min(150, rows.filter((r) => r.includes('/settings/assistant')).length),
        )
      } else assert.equal(await page.locator('tbody tr').count(), rows.length)
      await page.fill('#query', 'default_payment_terms')
      assert.equal(
        await page.locator('tbody tr').count(),
        rows.filter((r) => r.includes('default_payment_terms')).length,
      )
    }
    if (existsSync(resolve(folder, 'fort-metoder.tsv'))) {
      for (const [label, file, choice, accept] of [
        ...(press
          ? [
              ['Senaste metodtäckning', 'tryck-metoder', 'Saknar svar', (r) => r[4] === '0'],
              ['Senaste metodtäckning', 'tryck-metoder', 'Med jämförelse', (r) => Number(r[5]) > 0],
              ['Knappar och löneunderlag', 'tryck-prov', 'Avvikelse', (r) => r[1] === 'FAIL'],
              ['Knappar och löneunderlag', 'tryck-prov', 'Blockerat', (r) => r[1] === 'BLOCKED'],
              ['Knappar och löneunderlag', 'tryck-prov', 'HTTP 5xx', (r) => Number(r[7]) >= 500],
              ['Övriga reglage efter omprov', 'tryck-falt', 'Avvikelse', (r) => r[10] === 'FAIL'],
              ['Övriga reglage efter omprov', 'tryck-falt', 'Blockerat', (r) => r[10] === 'BLOCKED'],
              [
                'Mål för visade länkar',
                'tryck-lankar',
                'Utan godkänd visning',
                (r) => r[7].startsWith('Utan tidigare'),
              ],
              ['Mål för visade länkar', 'tryck-lankar', 'Utan namn', (r) => Number(r[4]) > 0],
              [
                'Tab i formulär',
                'tryck-tab',
                'Utan namn och med fokus',
                (r) => r[10] === 'Fokus' && r[8] === 'nej',
              ],
              ['Tab i formulär', 'tryck-tab', 'Utanför skärmen', (r) => r[11] === 'nej'],
              ['Knappar efter omprov', 'tryck-lage', 'Avvikelse', (r) => r[11] === 'FAIL'],
              ['Knappar efter omprov', 'tryck-lage', 'Omtag', (r) => r[12].includes(',')],
              ...['Klick', 'Dialog', 'Inaktiv', 'Visning', 'Simulerat', 'Hinder', 'Tidigare prov'].map(
                (name) => ['Knappar efter omprov', 'tryck-lage', name, (r) => r[10] === name],
              ),
            ]
          : []),
        ...(buttons
          ? [
              [ninth, 'knapp-metoder', 'Saknar svar', (r) => r[4] === '0'],
              [ninth, 'knapp-metoder', 'Enbart svar', (r) => Number(r[4]) > 0 && r[5] === '0'],
              [ninth, 'knapp-metoder', 'Med jämförelse', (r) => Number(r[5]) > 0],
              ['Klick och bokföring', 'knapp-prov', 'Avvikelse', (r) => r[1] === 'FAIL'],
              ['Klick och bokföring', 'knapp-prov', 'Blockerat', (r) => r[1] === 'BLOCKED'],
              ['Klick och bokföring', 'knapp-prov', 'HTTP 5xx', (r) => Number(r[7]) >= 500],
              [
                'Klick och bokföring',
                'knapp-prov',
                '2xx med avvikelse',
                (r) => r[1] === 'FAIL' && r[7].startsWith('2'),
              ],
              ['Uppföljning per knapp', 'knapp-lage', 'Utan koppling', (r) => r[7] === 'Utan koppling'],
              ['Uppföljning per knapp', 'knapp-lage', 'Utan namn', (r) => !r[5]],
              ['Menyprov per knapp', 'knapp-meny', 'Riktat menyprov', (r) => r[8] !== 'Utanför menyprovet'],
              ['Menyprov per knapp', 'knapp-meny', 'Omtag', (r) => !!r[9]],
              ['Menyprov per knapp', 'knapp-meny', 'Godkänt', (r) => r[8] === 'PASS'],
              [
                'Menyprov per knapp',
                'knapp-meny',
                'Utanför menyprovet',
                (r) => r[8] === 'Utanför menyprovet',
              ],
            ]
          : []),
        ...(delivery
          ? [
              [eighth, 'leverans-metoder', 'Saknar svar', (r) => r[4] === '0'],
              [eighth, 'leverans-metoder', 'Enbart svar', (r) => Number(r[4]) > 0 && r[5] === '0'],
              [eighth, 'leverans-metoder', 'Med jämförelse', (r) => Number(r[5]) > 0],
              ['Leverans och avstämning', 'leverans-prov', 'Avvikelse', (r) => r[1] === 'FAIL'],
              ['Leverans och avstämning', 'leverans-prov', 'Blockerat', (r) => r[1] === 'BLOCKED'],
              [
                'Leverans och avstämning',
                'leverans-prov',
                '2xx med avvikelse',
                (r) => r[1] === 'FAIL' && r[7].startsWith('2'),
              ],
              ['Leverans och avstämning', 'leverans-prov', 'Minst en sekund', (r) => Number(r[8]) >= 1000],
              ['Leverans och avstämning', 'leverans-prov', 'HTTP 5xx', (r) => Number(r[7]) >= 500],
            ]
          : []),
        ...(extra
          ? [
              [seventh, 'extra-metoder', 'Saknar svar', (r) => r[4] === '0'],
              [seventh, 'extra-metoder', 'Enbart svar', (r) => Number(r[4]) > 0 && r[5] === '0'],
              [seventh, 'extra-metoder', 'Med jämförelse', (r) => Number(r[5]) > 0],
              ['Knappar per vy', 'extra-knappar', 'Utan namn', (r) => Number(r[6]) > 0],
              ['Knappar per vy', 'extra-knappar', 'Utan säkert omprov', (r) => Number(r[12]) > 0],
              ['Kundarbete och perioder', 'extra-prov', 'Avvikelse', (r) => r[1] === 'FAIL'],
              ['Kundarbete och perioder', 'extra-prov', 'Blockerat', (r) => r[1] === 'BLOCKED'],
              ['Kundarbete och perioder', 'extra-prov', 'HTTP 5xx', (r) => Number(r[7]) >= 500],
            ]
          : []),
        ...(year
          ? [
              [sixth, 'ar-metoder', 'Saknar svar', (r) => r[4] === '0'],
              [sixth, 'ar-metoder', 'Enbart svar', (r) => Number(r[4]) > 0 && r[5] === '0'],
              [sixth, 'ar-metoder', 'Med jämförelse', (r) => Number(r[5]) > 0],
              ['Registrering och bokslut', 'ar-prov', 'Avvikelse', (r) => r[1] === 'FAIL'],
              ['Registrering och bokslut', 'ar-prov', 'Blockerat', (r) => r[1] === 'BLOCKED'],
              ['Registrering och bokslut', 'ar-prov', 'HTTP 5xx', (r) => Number(r[7]) >= 500],
            ]
          : []),
        ...(existsSync(resolve(folder, 'flode-prov.tsv'))
          ? [
              [fifth, 'flode-metoder', 'Saknar svar', (r) => r[4] === '0'],
              [fifth, 'flode-metoder', 'Enbart svar', (r) => Number(r[4]) > 0 && r[5] === '0'],
              [fifth, 'flode-metoder', 'Med jämförelse', (r) => Number(r[5]) > 0],
              ['Bokföring och betalningar', 'flode-prov', 'Avvikelse', (r) => r[1] === 'FAIL'],
              ['Bokföring och betalningar', 'flode-prov', 'Blockerat', (r) => r[1] === 'BLOCKED'],
              ['Bokföring och betalningar', 'flode-prov', 'HTTP 5xx', (r) => Number(r[7]) >= 500],
            ]
          : []),
        ['Samlad metodtäckning', 'fort-metoder', 'Saknar svar', (r) => r[4] === '0'],
        ['Samlad metodtäckning', 'fort-metoder', 'Enbart svar', (r) => Number(r[4]) > 0 && r[5] === '0'],
        ['Samlad metodtäckning', 'fort-metoder', 'Med jämförelse', (r) => Number(r[5]) > 0],
        ['Lön, flöden och API', 'fort-prov', 'Avvikelse', (r) => r[1] === 'FAIL'],
        ['Lön, flöden och API', 'fort-prov', 'HTTP 5xx', (r) => Number(r[7]) >= 500],
        ['Svar mot OpenAPI', 'fort-kontrakt', 'Schemafel', (r) => r[7].startsWith('FAIL')],
        [
          'Knappar före klick',
          'fort-reglage',
          'Hinder utan säkert omprov',
          (r) => ['TIMEOUT', 'CHANGED', 'BLOCKED'].includes(r[8]) && r[10] !== 'READY',
        ],
      ]) {
        await page.selectOption('#type', { label })
        await page.selectOption('#status', { label: choice })
        const filtered = get(file + '.tsv')
          .trimEnd()
          .split('\n')
          .slice(1)
          .filter((row) => accept(row.split('\t')))
        const visible = await page
          .locator('tbody tr')
          .evaluateAll((rows) => rows.map((r) => Array.from(r.cells, (c) => c.textContent).join('\t')))
        assert.deepEqual(visible, file === 'fort-reglage' ? filtered.slice(0, 150) : filtered)
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0)
      }
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0)
    assert.deepEqual(errors, [])
    console.log('Report filters passed at', width)
    await page.close()
  }
} finally {
  await browser.close()
}
