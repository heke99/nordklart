import { origin, fixture, sql, context, launch, clean, uuid, localRecord as one, write } from './lab.mjs'
const browser = await launch()
const ctx = await context(browser, 'owner', 1440)
const page = await ctx.newPage()
page.setDefaultTimeout(28000)
const rows = []
const button = (name) => page.getByRole('button', { name, exact: true }).first()
const link = (href) => page.locator('main a[href="' + href + '"]:visible').first()
const goto = (path) => page.goto(origin + path, { waitUntil: 'domcontentloaded' })
const path = () => clean(new URL(page.url()).pathname)
const submit = (url, method, cb) =>
  Promise.all([
    page.waitForResponse((r) => new URL(r.url()).pathname === url && r.request().method() === method),
    cb(),
  ]).then(([r]) => r)
const waitPath = (url) =>
  page.waitForURL((u) => u.pathname === url, { waitUntil: 'domcontentloaded', timeout: 30000 })
const n = (name, where) =>
  Number(sql(`select count(*) from ${name} where company_id='${fixture.company}' and ${where}`))
let view
async function step(name, expected, fn) {
  const start = performance.now()
  const row = { view, name, expected }
  try {
    const actual = await fn()
    row.actual = actual
    row.state = JSON.stringify(actual) === JSON.stringify(expected) ? 'PASS' : 'FAIL'
  } catch (e) {
    row.state = 'BLOCKED'
    row.actual = e.name
    console.log('Problem', e.name, path())
  }
  row.ms = Math.round(performance.now() - start)
  rows.push(row)
  write(process.env.GROUP ? 'sample-journeys' : 'journeys', rows)
  console.log(rows.length, row.state, name, row.actual)
  return row.state === 'PASS'
}
async function payroll() {
  view = '/salary'
  const route = '/api/salary/runs'
  const form = async (month) => {
    await page.locator('#period_year').fill('2026')
    await page.locator('#period_month').fill(String(month))
    await page
      .locator('#payment_date')
      .fill('2026-' + String(month === 13 ? 12 : month).padStart(2, '0') + '-25')
  }
  const click = () => button('Skapa och fortsätt').click()
  const count = (month) => n('salary_runs', 'period_year=2026 and period_month=' + month)
  await goto(view)
  await step('Anställda', '/salary/employees', async () => {
    await link('/salary/employees').click()
    await waitPath('/salary/employees')
    return path()
  })
  await step('Ny anställd', '/salary/employees/new', async () => {
    await link('/salary/employees/new').click()
    await waitPath('/salary/employees/new')
    return path()
  })
  await goto('/salary')
  if (
    !(await step('Ny lönekörning', '/salary/runs/new', async () => {
      await link('/salary/runs/new').click()
      await waitPath('/salary/runs/new')
      return path()
    }))
  )
    return
  view = path()
  await step('Avbryt', '/salary', async () => {
    await link('/salary').last().click()
    await waitPath('/salary')
    return path()
  })
  await goto('/salary/runs/new')
  await step('Skapa med månad 13', [true, 0], async () => {
    await form(13)
    await click()
    return [await page.locator('#period_month').evaluate((e) => e.validity.rangeOverflow), count(13)]
  })
  await step('Skapa april igen', [409, 1], async () => {
    await form(4)
    const r = await submit(route, 'POST', click)
    return [r.status(), count(4)]
  })
  const month = [9, 8, 7, 6, 5, 3].find((m) => count(m) === 0)
  if (!month) return
  let id
  await step('Skapa ny period', [201, 'draft', 1], async () => {
    await form(month)
    const r = await submit(route, 'POST', click)
    const { data } = await r.json()
    if (!data?.id) return [r.status(), null, count(month)]
    id = uuid(data.id)
    await waitPath('/salary/runs/' + id)
    return [r.status(), data.status, count(month)]
  })
  if (!id) return
  view = '/salary/runs/[id]'
  const run = route + '/' + id
  const current = () =>
    sql(`select status from salary_runs where company_id='${fixture.company}' and id='${id}'`)
  const countLines = () =>
    Number(sql(`select count(*) from salary_run_employees where salary_run_id='${id}'`))
  const numbers = () =>
    sql(
      `select total_gross::integer,total_tax::integer,total_net::integer from salary_runs where company_id='${fixture.company}' and id='${id}'`,
    )
      .split('|')
      .map(Number)
  await step('Beräkna, förhandsgranska och granska i tom körning', [true, true, true], async () => {
    await button('Beräkna').waitFor()
    return Promise.all(['Beräkna', 'Förhandsgranska', 'Till granskning'].map((s) => button(s).isDisabled()))
  })
  await step('Avbryt radering av eget utkast', [true, 'draft'], async () => {
    let seen = false
    page.once('dialog', async (d) => {
      seen = d.type() === 'confirm'
      await d.dismiss()
    })
    await button('Radera utkast').click()
    return [seen, current()]
  })
  await step('Kontrollera val vid dubbla anställda', 1, async () => {
    await page.getByRole('combobox').filter({ hasText: 'Lägg till anställd' }).first().click()
    const opts = page.getByRole('option', { name: 'Lab Lön', exact: true })
    await opts.first().waitFor()
    const total = await opts.count()
    await page.keyboard.press('Escape')
    return total
  })
  await step('Lägg till anställd', [201, 1, true], async () => {
    await page.getByRole('combobox').filter({ hasText: 'Lägg till anställd' }).first().click()
    const r = await submit(run + '/employees', 'POST', () =>
      page.getByRole('option', { name: 'Lab Lön', exact: true }).first().click(),
    )
    await page.locator('main table').first().waitFor()
    await page.waitForFunction(() =>
      [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Beräkna' && !b.disabled),
    )
    return [r.status(), countLines(), await button('Beräkna').isEnabled()]
  })
  if (countLines() === 1) {
    for (const name of ['Beräkna', 'Beräkna igen'])
      await step(name, [200, 20000, 6000, 14000], async () => {
        const r = await submit(run + '/calculate', 'POST', () => button('Beräkna').click())
        return [r.status(), ...numbers()]
      })
    await step('Ladda om och läs lönebelopp', [true, true, true], async () => {
      await page.reload({ waitUntil: 'domcontentloaded' })
      await page.locator('main table').first().waitFor()
      const text = (await page.locator('main').last().innerText()).replace(/\s/g, '')
      return ['20000', '6000', '14000'].map((s) => text.includes(s))
    })
    await step('Förhandsgranska', [200, true, 'draft'], async () => {
      const r = await submit(run + '/preview', 'GET', () => button('Förhandsgranska').click())
      await page.getByText('Förhandsgranskning — verifikationer').waitFor()
      return [r.status(), (await page.locator('main table').count()) >= 2, current()]
    })
    for (const [text, action, state, visible] of [
      ['Till granskning', 'review', 'review', 'Tillbaka till utkast'],
      ['Tillbaka till utkast', 'revert', 'draft', 'Beräkna'],
    ]) {
      await step(text, [200, state, true], async () => {
        const r = await submit(run + '/' + action, 'POST', () => button(text).click())
        await button(visible).waitFor()
        return [r.status(), current(), await button(visible).isVisible()]
      })
    }
  }
  if (current() === 'draft' && new URL(page.url()).pathname === '/salary/runs/' + id)
    await step('Radera eget testutkast', [true, 0, 0, '/salary'], async () => {
      page.once('dialog', async (d) => {
        if (d.type() === 'confirm' && d.message().startsWith('Radera utkastet')) await d.accept()
        else await d.dismiss()
      })
      const r = await submit(run, 'DELETE', () => button('Radera utkast').click())
      await waitPath('/salary')
      return [r.ok(), count(month), countLines(), path()]
    })
}
async function receipts() {
  view = '/receipts'
  async function open(label) {
    await goto(view)
    await page.getByRole('link', { name: label, exact: true }).first().click()
    await page.waitForURL((u) => u.pathname !== view, { waitUntil: 'domcontentloaded' })
  }
  await step('Ladda upp kvitto, hitta val för kvitto eller underlag', ['/import', true], async () => {
    await open('Ladda upp kvitto')
    const tab = page.getByRole('tab', { name: 'Importera', exact: true })
    await tab.waitFor()
    const text = await page.getByRole('tabpanel').first().innerText()
    return [path(), /kvitto|underlag|dokumentinkorg/i.test(text)]
  })
  await step('Öppna underlag', ['/e/general/invoice-inbox', true], async () => {
    await open('Öppna underlag')
    const inbox = page.getByRole('heading', { name: 'Dokumentinkorg', exact: true })
    await inbox.waitFor()
    return [path(), await inbox.isVisible()]
  })
  const checkbox = page.locator('#paid_with_private_funds')
  await step(
    'Skapa utlägg, privat betalning förvald',
    ['/supplier-invoices/new', 'true', 'true'],
    async () => {
      await open('Skapa utlägg')
      await checkbox.waitFor()
      return [
        path(),
        new URL(page.url()).searchParams.get('paid_with_private_funds'),
        await checkbox.getAttribute('aria-checked'),
      ]
    },
  )
  if (await checkbox.isVisible())
    await step('Välj privat, kontrollera knapp och avmarkera', ['true', 'false'], async () => {
      if ((await checkbox.getAttribute('aria-checked')) === 'false') await checkbox.click()
      await button('Registrera utlägg').waitFor()
      const val = await checkbox.getAttribute('aria-checked')
      await checkbox.click()
      return [val, await checkbox.getAttribute('aria-checked')]
    })
  await step('Öppna bolagskontroll ska döljas för vanlig ägare', 'dold', async () => {
    await goto(view)
    const a = page.getByRole('link', { name: 'Öppna bolagskontroll', exact: true })
    if (!(await a.count())) return 'dold'
    await a.click()
    await page.waitForURL((u) => u.pathname !== view, { waitUntil: 'commit' })
    return path()
  })
}
async function assets() {
  view = '/assets'
  await goto(view)
  await step('Ny tillgång och stäng med Escape', [true, true], async () => {
    await button('Ny tillgång').click()
    const dialog = page.getByRole('dialog').last()
    await dialog.waitFor()
    const open = await dialog.isVisible()
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    return [open, !(await dialog.isVisible())]
  })
  await step('Redan avyttrad post saknar ny avyttringsknapp', 0, async () => {
    const row = page.locator('tr').filter({ hasText: 'Lab avyttring' })
    await row.first().waitFor()
    return row.locator('a[href$="/dispose"]').count()
  })
  await step('Avyttra aktiv inventarie utan att godkänna', [true, true], async () => {
    const id = one('assets', "name='Lab inventarie'")
    const dest = '/assets/' + id + '/dispose'
    await link(dest).click()
    await waitPath(dest)
    await page
      .getByText(/Lab inventarie/)
      .first()
      .waitFor()
    return [path() === '/assets/[id]/dispose', n('assets', "id='" + id + "' and disposed_at is null") === 1]
  })
}
try {
  for (const group of [payroll, receipts, assets]) {
    if (!process.env.GROUP || process.env.GROUP === group.name)
      await group().catch((e) => console.log(group.name, e.name))
  }
} finally {
  await browser.close()
}
if (rows.some((r) => r.state !== 'PASS')) process.exitCode = 1
