import { origin, launch, context, write, fixture, localRecord } from './lab.mjs'
import { read } from '../inventory.mjs'
const browser = await launch()
const rows = []
let view
const page = await (await context(browser, 'owner', 1440)).newPage()
page.setDefaultTimeout(9500)
const main = page.locator('main')
const go = async (p, url = p) => {
  view = p
  await page.goto(origin + url, { waitUntil: 'domcontentloaded' })
}
const button = (name) => main.getByRole('button', { name, exact: true }).first()
async function check(name, expected, fn) {
  const row = { view, name, expected }
  const start = performance.now()
  try {
    row.actual = await fn()
    row.state = JSON.stringify(row.expected) === JSON.stringify(row.actual) ? 'PASS' : 'FAIL'
  } catch (e) {
    row.state = 'BLOCKED'
    row.actual = e.name
  }
  row.ms = Math.round(performance.now() - start)
  rows.push(row)
  write('choices', rows)
  console.log(rows.length, row.state, view, name, row.actual)
  return row.state === 'PASS'
}
async function help() {
  await go('/help')
  const names = ['Skatt', 'Moms', 'Faktura', 'Bokföring', 'Bank', 'Företag', 'Alla']
  const terms = Array.from(
    read('app/(dashboard)/help/page.tsx').matchAll(/category: '(\w[\wöäå]*)',/g),
    (m) => m[1],
  )
  const cards = main.locator('button:has(h3)')
  await cards.first().waitFor()
  for (const name of names)
    await check(
      'Kategori ' + name,
      name === 'Alla' ? terms.length : terms.filter((t) => t === name.toLowerCase()).length,
      async () => {
        await button(name).click()
        return cards.count()
      },
    )
  const total = await cards.count()
  for (let i = 0; i < total; i++) {
    const current = cards.nth(i)
    const title = await current.locator('h3').innerText()
    await check('Öppna och stäng ' + title, [true, true], async () => {
      await current.click()
      const center = () =>
        current.evaluate((e) => Boolean(e.nextElementSibling?.textContent.trim().length > 10))
      const shown = await center()
      await current.click()
      return [shown, !(await center())]
    })
  }
  await check('Sökning och återställning', [0, total], async () => {
    const search = main.locator('input[type=search]')
    await search.fill('xxtestxx')
    const empty = await cards.count()
    await search.clear()
    return [empty, await cards.count()]
  })
}
async function dialogs() {
  for (const [route, action] of [
    ['/agency', 'Bjud in medarbetare'],
    ['/agency/clients', 'Koppla kundbolag'],
    ['/deadlines', 'Ny deadline'],
    ['/deadlines', 'Skapa en deadline'],
    ['/transactions', 'Ny transaktion'],
    ['/kpi', 'Anpassa'],
    ['/settings/templates', 'Ny mall'],
  ]) {
    view = route
    await check(action + ' och Escape', [true, true], async () => {
      await go(route)
      await button(action).click()
      const d = page.getByRole('dialog').last()
      await d.waitFor()
      const open = await d.isVisible()
      await page.keyboard.press('Escape')
      await d.waitFor({ state: 'hidden' })
      return [open, await button(action).isVisible()]
    })
  }
  view = '/salary/employees/[id]'
  await check('Lägg till förmån och avbryt', [true, true], async () => {
    await go(
      view,
      '/salary/employees/' + localRecord('employees', 'id in (select employee_id from salary_run_employees)'),
    )
    const trigger = button('Lägg till förmån')
    await trigger.click()
    const cancel = button('Avbryt')
    await cancel.waitFor()
    const open = await trigger.isHidden()
    await cancel.click()
    await trigger.waitFor()
    return [open, await trigger.isVisible()]
  })
}
async function reports() {
  await page.clock.setFixedTime(new Date('2026-12-26T14:00:00Z'))
  for (const report of ['resultatrapport', 'balansrapport', 'income-statement', 'balance-sheet']) {
    await go('/reports/' + report)
    const mainPeriod = main.getByRole('combobox').first()
    await mainPeriod.waitFor()
    if (!(await mainPeriod.innerText()).includes('2026')) {
      await mainPeriod.click()
      await page.getByRole('option', { name: /2026/ }).first().click()
    }
    await button('Hela året').waitFor()
    await page.waitForLoadState('networkidle', { timeout: 3500 }).catch(() => {})
    const dates = main.locator('input[type=date]:visible')
    const match = (r) => new URL(r.url()).pathname === '/api' + view
    const cases = [
      ['Denna månad', '2026-12-01', '2026-12-31'],
      ['Förra månaden', '2026-11-01', '2026-11-30'],
      ['Detta kvartal', '2026-10-01', '2026-12-31'],
      ['Hittills i år', '2026-01-01', '2026-12-26'],
      ['Hela året', null, null],
    ]
    for (const [label, start, end] of cases) {
      await check(label, [true, start, end, 200], async () => {
        const [r] = await Promise.all([
          page.waitForResponse(match, { timeout: 24000 }),
          button(label).click(),
        ])
        const q = new URL(r.url()).searchParams
        return [q.get('period_id') === fixture.period, q.get('from_date'), q.get('to_date'), r.status()]
      })
    }
    await check('Anpassat efter hela året', ['2026-01-01', '2026-12-26'], async () => {
      await button('Anpassat').click()
      await dates.first().waitFor()
      return dates.evaluateAll((es) => es.map((e) => e.value))
    })
  }
}
try {
  for (const fn of [help, dialogs, reports]) await fn().catch((e) => console.log(fn.name, e.name))
} finally {
  await browser.close()
}
if (rows.length !== 62 || rows.some((r) => r.state !== 'PASS')) process.exitCode = 1
