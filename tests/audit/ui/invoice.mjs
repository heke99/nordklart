import { origin, launch, context, fixture, sql, write } from './lab.mjs'
// Revisit REG022 in isolation. Never confirm the invoice or save payment details.
const browser = await launch()
const rows = []
const page = await (await context(browser, 'owner', 1440)).newPage()
page.setDefaultTimeout(27000)
const main = page.locator('main')
const dialog = page.getByRole('dialog').last()
const toggle = dialog.getByRole('button', { name: 'Internationella betalningar', exact: true })
const count = () => sql("select count(*) from invoices where company_id='" + fixture.company + "'")
const original = count()
async function check(name, fn) {
  const row = { view: '/invoices/new', name, expected: true }
  const start = performance.now()
  try {
    row.actual = await fn()
    row.state = row.actual ? 'PASS' : 'FAIL'
  } catch (e) {
    row.state = 'BLOCKED'
    row.actual = e.name
  }
  row.ms = Math.round(performance.now() - start)
  rows.push(row)
  write('invoice', rows)
  console.log(name, row.state, row.actual)
  return row.state === 'PASS'
}
try {
  if (
    await check('REG022 · välj kund, fyll 125 kr och öppna betalningsdialog', async () => {
      await page.goto(origin + '/invoices/new', { waitUntil: 'domcontentloaded' })
      await main.getByRole('combobox').first().click()
      await page.getByRole('option', { name: 'Kund 0001', exact: true }).first().click()
      for (const [key, value] of [
        ['description', 'Lab fakturakontroll'],
        ['quantity', '2'],
        ['unit_price', '50'],
      ])
        await main.locator('[name="items.0.' + key + '"]').fill(value)
      await main.getByRole('button', { name: 'Granska & skapa', exact: true }).click()
      await toggle.waitFor()
      return count() === original
    })
  ) {
    await page.waitForTimeout(500)
    await check('Internationella betalningar direkt åtkomlig när dialogen öppnas', async () =>
      toggle.evaluate((e) => {
        const r = e.getBoundingClientRect()
        const target = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
        if (target?.closest('#bank-name-listbox')) return false
        if (!e.contains(target)) throw Error('Different element')
        return true
      }),
    )
    await check('Stäng eventuell banklista genom att trycka på dialogrubriken', async () => {
      await dialog.getByRole('heading').first().click()
      return dialog.locator('#bank-name-listbox').isHidden()
    })
    await check('Visa IBAN och BIC', async () => {
      await toggle.click()
      await dialog.locator('#iban').waitFor()
      return dialog.locator('#bic').isVisible()
    })
    await check('Dölj de internationella fälten', async () => {
      await toggle.click()
      await dialog.locator('#iban').waitFor({ state: 'hidden' })
      return dialog.locator('#bic').isHidden()
    })
    await check('Avbryt, uppgifterna kvar i formuläret och ingen ny faktura', async () => {
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' })
      return (
        (await main.locator('[name="items.0.description"]').inputValue()) === 'Lab fakturakontroll' &&
        count() === original
      )
    })
  }
} finally {
  await browser.close()
}
if (rows.some((r) => r.state !== 'PASS')) process.exitCode = 1
