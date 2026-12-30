// Local owner. Visit in the current table order and restore the starting company last.
import { press } from './presslab.mjs'
// Separate ordinary horizontal input from Playwright's automatic centering on click.
import { chromium } from 'playwright'
import { writeFileSync } from 'node:fs'
import { folder, suite, sql, origin } from './suite.mjs'
const width = Number(process.argv[2])
if (![390, 1440].includes(width)) throw Error('Use 390 or 1440')
const mobile = width === 390
const user = 'owner@audit.example.org'
const active = () =>
  sql(
    "select c.name from public.user_preferences p join auth.users u on u.id=p.user_id join companies c on c.id=p.active_company_id where u.email='" +
      user +
      "'",
  )
const names = Array.from({ length: 99 }, (_, i) => 'Testkund ' + (i + 1)).concat(['Testbolag A'])
if (sql("select count(distinct name) from companies where name ~ '^Testkund [0-9]+$'") !== '99')
  throw Error('Expected agency fixture')
const url = origin + '/agency/clients'
const times = []
await suite(mobile ? 'clientmobile' : 'clientdesktop', async ({ compare, blocked }) => {
  const { items, record, skip } = press('clientpress', compare, blocked)
  const coded = items.filter((i) => i.width === width)
  if (coded.length !== 100 || active() !== 'Testbolag A') throw Error('Wrong client sample')
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
  try {
    const ctx = await browser.newContext({
      locale: 'sv-SE',
      timezoneId: 'Europe/Stockholm',
      viewport: { width, height: mobile ? 844 : 900 },
      hasTouch: mobile,
      reducedMotion: 'reduce',
      serviceWorkers: 'block',
      proxy: { server: 'http://127.0.0.1:9', bypass: '127.0.0.1' },
    })
    const page = await ctx.newPage()
    const cdp = await ctx.newCDPSession(page)
    page.setDefaultTimeout(9000)
    page.setDefaultNavigationTimeout(45000)
    await page.goto(origin + '/login?next=/agency/clients')
    await page.locator('[name=email]').fill(user)
    await page.locator('[name=password]').fill(process.env.NKPW)
    await page.locator('form button[type=submit]').last().click()
    await page.waitForURL((u) => u.pathname !== '/login', { waitUntil: 'domcontentloaded' })
    const rows = page.locator('main tbody tr')
    const buttons = rows.getByRole('button', { name: 'Öppna', exact: true })
    const openList = async () => {
      if (page.url() !== url) await page.goto(url, { waitUntil: 'domcontentloaded' })
      await rows.last().waitFor()
      if ((await rows.count()) !== 100 || (await buttons.count()) !== 100) throw Error('Missing rows')
    }
    await openList()
    const map = await rows.evaluateAll((rs) => rs.map((r) => r.cells[0].firstElementChild.textContent.trim()))
    compare(
      'Precis en Öppna på var och en av de 100 väntade raderna',
      [new Set(map).size, names.every((n) => map.includes(n)), await buttons.count()],
      [100, true, 100],
    )
    const visible = () =>
      buttons.evaluateAll(
        (bs) =>
          bs.filter((b) => {
            const r = b.getBoundingClientRect(),
              box = b.closest('table').parentElement.getBoundingClientRect()
            return r.left >= Math.max(box.left, 0) && r.right <= Math.min(box.right, innerWidth)
          }).length,
      )
    const sizes = () =>
      rows.first().evaluate((r) => {
        const box = r.closest('table').parentElement
        return [box.clientWidth, box.scrollWidth, box.scrollLeft, getComputedStyle(box).overflowX]
      })
    const info = await sizes()
    console.log('Table dimensions', width, ...info)
    const before = await visible()
    const y = await rows.first().evaluate((r) => {
      const rect = r.getBoundingClientRect()
      window.scrollBy(0, rect.y - 210)
      return Math.round(r.getBoundingClientRect().y + 15)
    })
    if (mobile) {
      for (let attempt = 0; attempt < 4; attempt++) {
        for (let i = 0; i < 10; i++) {
          await cdp.send('Input.dispatchTouchEvent', {
            type: i ? 'touchMove' : 'touchStart',
            touchPoints: [{ x: 340 - i * 33, y }],
          })
          await page.waitForTimeout(20)
        }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        await page.waitForTimeout(235)
      }
    } else {
      await page.mouse.move(900, y)
      await page.mouse.wheel(980, 0)
      await page.waitForTimeout(260)
    }
    const after = await visible()
    const end = await sizes()
    compare(
      'Öppna syns i sidled direkt eller efter vanlig horisontell rullning',
      Math.max(before, after),
      100,
    )
    compare(
      'Hela åtgärdskolumnen nåbar utan programmatisk centrering',
      [before, after, end[2] > 0, info[3] === 'hidden' && info[1] > info[0]],
      before === 100 ? [100, 100, false, false] : [0, 100, true, false],
    )
    let errors = 0,
      passed = 0
    const visit = map.filter((n) => n !== 'Testbolag A').concat('Testbolag A')
    for (const [i, name] of visit.entries()) {
      const rowNumber = map.indexOf(name)
      const item = coded[rowNumber]

      try {
        const listStart = performance.now()
        if (i > 0) await openList()
        const msList = Math.round(performance.now() - listStart)
        const button = rows
          .nth(rowNumber)
          .filter({ has: page.getByText(name, { exact: true }) })
          .getByRole('button', { name: 'Öppna', exact: true })
        if ((await button.count()) !== 1) throw Error('Unstable row')
        await button.evaluate((b) =>
          b.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }),
        )
        if (i === 0) compare('Första knappen syns efter centrerat omprov', await visible(), 100)
        const start = performance.now()
        if (mobile) await button.tap()
        else await button.click()
        await page.waitForURL((u) => u.pathname === '/app', {
          waitUntil: 'domcontentloaded',
          timeout: i === 99 ? 150000 : 16000,
        })
        if (mobile) await page.getByRole('button', { name: 'Öppna meny' }).tap()
        const expected = page
          .locator('aside:visible button:visible')
          .filter({ has: page.getByText(name, { exact: true }) })
        const shown = await expected
          .first()
          .waitFor({ timeout: 4500 })
          .then(
            () => true,
            () => false,
          )
        const msOpen = Math.round(performance.now() - start)
        const actual = [new URL(page.url()).pathname === '/app', shown, active() === name]
        record(
          item,
          'Klick',
          'Centrerad rad ' + (rowNumber + 1) + ' rätt vy, synligt namn och aktivt bolag i SQL',
          actual,
          [true, true, true],
        )
        if (actual.every(Boolean)) passed++
        times.push([rowNumber + 1, msList, msOpen])
        console.log('ms', width, i + 1, msList, msOpen)
        if (!actual.every(Boolean)) errors++
      } catch (e) {
        skip(item, 'Rad ' + (rowNumber + 1) + ' kundbyte ' + e.name)
        errors++
      }
      if (errors >= 4 && i < 6)
        return blocked('Återstående kundbyten', 'Upprepade fel vid listan eller bolagsbyte')
    }
    compare('Samtliga byten stämmer med databasen och nya vyn', passed, 100)
    compare('Ursprungligt bolag återvalt i SQL', active() === 'Testbolag A', true)
    if (times.length > 1) {
      for (const [col, tag] of [
        [1, 'lista'],
        [2, 'byte'],
      ]) {
        const sample = times
          .slice(col === 1 ? 1 : 0)
          .map((r) => r[col])
          .sort((a, b) => a - b)
        for (const q of [50, 95]) {
          const observed = sample[Math.ceil(sample.length * (q / 100)) - 1]
          console.log('Latency', width, tag, q, observed)
        }
      }
    }
    writeFileSync(
      folder + '/' + (mobile ? 'clientmobile' : 'clientdesktop') + '-times.json',
      JSON.stringify(times) + '\n',
      { mode: 0o600 },
    )
  } finally {
    await browser.close()
  }
})
