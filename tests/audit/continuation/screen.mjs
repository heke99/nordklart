import { suite, sql, origin, uuid, fixture } from './suite.mjs'
import { launch, context } from '../ui/lab.mjs'
import { testIdentity } from './person.mjs'
const company = "company_id='" + fixture.company + "'"
const people = '/api/salary/employees',
  runs = '/api/salary/runs'
const rowId = (r) => (r?.http === 201 ? uuid(r.json.data.id) : null)
const http = (r) => r.http
await suite('screen', async ({ check, compare, blocked }) => {
  const browser = await launch()
  let emp, run
  const status = (title, url, method, body, expected = 200) => check(title, url, method, body, http, expected)
  try {
    const ctx = await context(browser, 'owner', 1440)
    const page = await ctx.newPage()
    const e = rowId(
      await status(
        'Anställd för webbprov',
        people,
        'POST',
        {
          first_name: 'Lab',
          last_name: 'Webb',
          employment_start: '2026-01-01',
          salary_type: 'monthly',
          monthly_salary: 21000,
          is_sidoinkomst: true,
          vacation_rule: 'none',
          personnummer: testIdentity(),
        },
        201,
      ),
    )
    if (!e) return blocked('Kalender', 'Saknar testanställd')
    emp = people + '/' + e
    const id = rowId(
      await status(
        'Skapa septemberutkast',
        runs,
        'POST',
        { period_year: 2026, period_month: 9, payment_date: '2026-09-24' },
        201,
      ),
    )
    if (!id) return blocked('Kalender', 'Saknar utkast')
    run = runs + '/' + id
    const key = company + " and id='" + id + "'"
    const person = rowId(
      await status('Lägg till testanställd', run + '/employees', 'POST', { employee_id: e }, 201),
    )
    if (!person) return blocked('Kalender', 'Kunde inte lägga till anställd')
    const salary = () => Number(sql('select total_gross from salary_runs where ' + key))
    const btn = (name) => page.getByRole('button', { name, exact: true })
    const link = (name) => page.getByRole('link', { name, exact: true })
    async function press(name, url, expected = 200, method = 'POST', control = btn(name)) {
      await check('Klicka ' + name, url, method, undefined, http, expected, async () => {
        const start = performance.now()
        const [response] = await Promise.all([
          page.waitForResponse((r) => r.url() === origin + url && r.request().method() === method),
          control.click(),
        ])
        await response.finished()
        return { http: response.status(), ms: Math.round(performance.now() - start) }
      })
    }
    await page.goto(origin + run.slice(4))
    const calc = async () => {
      await press('Beräkna', run + '/calculate')
      await page.getByText('Beräkning klar', { exact: true }).first().waitFor()
      await page.waitForFunction(() =>
        [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Beräkna' && !b.disabled),
      )
    }
    await calc()
    compare('SQL före sjukdag', salary(), 21000)
    const row = page.locator('tr').filter({ hasText: 'Lab Webb' })
    const gross = async () =>
      Number((await row.locator('td').nth(1).innerText()).replace(/[^0-9,]/g, '').replace(',', '.'))
    compare('Brutto i anställdas lista', await gross(), 21000)
    await link('Lab Webb').click()
    const day = btn('15')
    await day.waitFor()
    await day.click()
    await btn('Frånvaro…').click()
    const dialog = page.getByRole('dialog')
    compare(
      'Förvalt sjukfrånvaro och åtta timmar',
      [
        (await dialog.innerText()).includes('Sjukfrånvaro'),
        await dialog.getByLabel('Timmar per dag').inputValue(),
      ],
      [true, '8'],
    )
    await press('Spara', emp + '/absence', 201, 'POST', dialog.getByRole('button', { name: 'Spara' }))
    await dialog.waitFor({ state: 'hidden' })
    await page.getByTitle('Sjukfrånvaro (8h)').waitFor()
    compare(
      'SQL sjukfrånvaro från webben',
      Number(
        sql(
          `select count(*) from salary_absence_days where ${company} and employee_id='${e}' and absence_date='2026-09-15' and absence_type='sick' and hours=8`,
        ),
      ),
      1,
    )
    await link('Tillbaka till lönekörning').click()
    const review = btn('Till granskning')
    await review.waitFor()
    compare(
      'Granskning spärrad eller lön omräknad efter kalenderändring',
      (await review.isDisabled()) || salary() !== 21000,
      true,
    )
    if (await review.isEnabled()) {
      await press('Till granskning', run + '/review')
      await btn('Tillbaka till utkast').waitFor()
      compare('Granskningsläget visar ändrad lön', [salary(), await gross()], [20224.62, 20224.62])
      await press('Tillbaka till utkast', run + '/revert')
      await btn('Beräkna').waitFor()
    }
    await calc()
    const deductions = sql(
      `select count(*),sum(amount) from salary_line_items where ${company} and salary_run_employee_id='${person}' and item_type='sick_karens'`,
    )
      .split('|')
      .map(Number)
    compare('SQL en karensrad', deductions, [1, -775.38])
    compare('SQL grundlön minus en karensrad', salary(), 20224.62)
    compare('Synlig bruttolön efter Beräkna', await gross(), 20224.62)
    await press('Förhandsgranska', run + '/preview', 200, 'GET')
    await page.getByText('Förhandsgranskning — verifikationer', { exact: true }).waitFor()
    compare(
      'Öppna verifikationsunderlag',
      await page.getByText('Förhandsgranskning — verifikationer', { exact: true }).isVisible(),
      true,
    )
    compare(
      'Ingen bokföring, betalfil eller AGI',
      sql(
        'select count(*) from salary_runs where ' +
          key +
          ' and (salary_entry_id is not null or payment_file_generated_at is not null or agi_submitted_at is not null)',
      ),
      '0',
    )
  } catch (error) {
    blocked('Webbprov avbrutet', error.name)
    console.log(
      error.stack
        .split('\n')
        .filter((l) => l.includes('screen.mjs:'))
        .map((l) => l.split('screen.mjs:').pop()),
    )
  } finally {
    await browser.close()
    if (run) {
      const key = company + " and id='" + uuid(run.split('/').pop()) + "'"
      if (sql('select status from salary_runs where ' + key) === 'review')
        await status('Återgå till eget utkast', run + '/revert', 'POST', {})
      if (sql('select status from salary_runs where ' + key) === 'draft')
        await status('Rensa eget utkast', run, 'DELETE')
    }
    if (emp) {
      await status('Rensa egen septemberkalender', emp + '/absence?from=2026-09-01&to=2026-09-30', 'DELETE')
      await status('Avsluta syntetisk anställning', emp, 'DELETE')
    }
  }
})
