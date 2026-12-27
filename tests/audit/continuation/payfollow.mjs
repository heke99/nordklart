// pgflow10 only. New lab company and separate new employees for each width.
// No submission, bank contact, outbound mail or final bookkeeping.
import { readFileSync } from 'node:fs'
import { suite, sql, uuid, origin } from './suite.mjs'
import { makeK2 } from './k2lab.mjs'
import { launch, context } from '../ui/lab.mjs'
import { read } from '../inventory.mjs'
if (process.env.AUDIT_FLOW_COPY !== 'pgflow10' || !sql('show data_directory').endsWith('/pgflow10'))
  throw Error('Local pgflow10 only')
const { actor, where } = await makeK2('labslip', '556089')
sql("update company_settings set pays_salaries=true,bankgiro='0000-0000' where " + where)
const birth = read('lib/salary/__tests__/personnummer.test.ts').match(
  /validatePersonnummer\('(\d{8})\d{4}'\)/,
)?.[1]
if (!birth) throw Error('Local fixture missing')
function identity(index) {
  const digits = birth + String(981 + index)
  const sum = [...digits.slice(2)].reduce((acc, v, i) => {
    const a = Number(v) * (i % 2 ? 1 : 2)
    return acc + (a > 9 ? a - 9 : a)
  }, 0)
  return digits + ((10 - (sum % 10)) % 10)
}
// The LB account examples come from lib/salary/payment/__tests__/bg-lb-generator.test.ts.
const oldBank = ['6000', '1234567'],
  newBank = ['6000', '7654321']
const pair = (bank) => bank[0] + bank[1].padStart(10, '0')
const startSalary = 24000
const nums = (q) => sql(q).split('|').map(Number)
await suite(
  'payfollow',
  async ({ check, compare, blocked }) => {
    const post = (name, path, body = {}, expected = 200) =>
      check(name, path, 'POST', body, (r) => r.http, expected)
    const browser = await launch()
    try {
      await post(
        'Eget syntetiskt räkenskapsår',
        '/api/bookkeeping/fiscal-periods',
        { name: 'Lab 2026', period_start: '2026-01-01', period_end: '2026-12-31' },
        201,
      )
      const c = await context(browser, 'public', 390)
      await c.route('**/*', (r) => {
        const req = r.request(),
          u = new URL(req.url())
        if (![origin, 'http://127.0.0.1:58431'].includes(u.origin)) return r.abort()
        if (u.origin === origin && u.pathname.startsWith('/api/')) {
          if (
            /\/(submit|send|sign|cron|filing)(\/|$)/.test(u.pathname) ||
            /^\/api\/(skatteverket(?!\/tax-payments\/)|agent|bank|billing|extensions|company-registry|salary\/tax-tables)\b/.test(
              u.pathname,
            )
          )
            return r.abort()
          if (
            !['GET', 'HEAD', 'OPTIONS'].includes(req.method()) &&
            !/^\/api\/(auth|salary\/employees)\//.test(u.pathname)
          )
            return r.abort()
        }
        return r.continue()
      })
      const p = await c.newPage()
      p.setDefaultTimeout(26000)
      const main = p.locator('main').last()
      const field = (name) => main.locator('#' + name)
      const fill = (id, value) => field(id).fill(String(value))
      const button = (name, root = main) => root.getByRole('button', { name, exact: true }).first()
      const go = (path) => p.goto(origin + path, { waitUntil: 'domcontentloaded' })
      for (let i = 0; i < 2; i++) {
        await go('/login?next=/salary')
        await p.locator('[name=email]').waitFor()
        await p.waitForTimeout(800)
        await p.locator('[name=email]').fill(actor + '@audit.example.org')
        await p.locator('[name=password]').fill(process.env.NKPW)
        await p.locator('form button[type=submit]').last().click()
        if (
          await p
            .waitForURL((u) => u.pathname !== '/login', { waitUntil: 'commit', timeout: 16000 })
            .then(() => true)
            .catch(() => false)
        )
          break
        if (i) throw Error('Local login unavailable')
      }
      for (const [index, width] of [1440, 390].entries()) {
        const tag = width + ' px '
        let stage = 'förberedelser'
        const test = (name, actual, expected = true) => compare(tag + name, actual, expected)
        const click = (loc) => (width === 390 ? loc.tap() : loc.click())
        const ui = (name, path, method, action, expected = 200) =>
          check(
            tag + name,
            path,
            method,
            undefined,
            (r) => r.http,
            expected,
            async () => {
              const start = performance.now()
              const [response] = await Promise.all([
                p.waitForResponse((r) => r.request().method() === method && r.url() === origin + path),
                action(),
              ])
              return { http: response.status(), ms: Math.round(performance.now() - start) }
            },
          )
        const writes = []
        let api
        const observe = (req) => {
          if (!api || !req.url().startsWith(origin + api) || req.method() === 'GET') return
          writes.push({
            req,
            method: req.method(),
            value:
              req.method() === 'PATCH' && req.url() === origin + api
                ? req.postDataJSON()?.monthly_salary
                : null,
          })
        }
        p.on('request', observe)
        try {
          await p.setViewportSize({ width, height: width === 390 ? 844 : 900 })
          const emp = await post(
            tag + 'Ny sidoinkomst med konto',
            '/api/salary/employees',
            {
              first_name: 'Lab',
              last_name: 'Lön',
              personnummer: identity(index),
              employment_start: '2026-01-01',
              salary_type: 'monthly',
              monthly_salary: startSalary,
              is_sidoinkomst: true,
              vacation_rule: 'none',
              clearing_number: oldBank[0],
              bank_account_number: oldBank[1],
            },
            201,
          )
          const id = uuid(emp?.json?.data?.id),
            url = '/salary/employees/' + id
          api = '/api' + url
          const person = where + " and id='" + id + "'",
            benefit = where + " and employee_id='" + id + "'"
          const state = () =>
            nums(
              'select monthly_salary,(select count(*) from employee_benefits where ' +
                benefit +
                '),(select coalesce(sum(monthly_value),0) from employee_benefits where ' +
                benefit +
                ') from employees where ' +
                person,
            )
          const profile = async () => {
            await go(url)
            await field('monthly_salary').waitFor()
            await main.getByText('Laddar…', { exact: true }).first().waitFor({ state: 'hidden' })
          }
          const snapshot = async (
            label,
            action,
            expectedWrites = [],
            expectedState = [startSalary, 0, 0],
          ) => {
            stage = label
            const offset = writes.length
            await action()
            await p.waitForTimeout(300)
            const changes = writes.slice(offset)
            const observed = await Promise.all(
              changes.map(async ({ req, method, value }) => [
                method,
                (await req.response())?.status(),
                value,
              ]),
            )
            test(label + ' anrop, HTTP och eventuell ny lön', observed.sort(), expectedWrites)
            test(label + ' SQL lön, antal och värde', state(), expectedState)
          }
          const add = button('Lägg till förmån'),
            remove = button('Ta bort')
          const saveProfile = (title) => ui(title, api, 'PATCH', () => click(button('Spara ändringar')))
          const salary = (n) => fill('monthly_salary', n)
          const restore = async () => {
            if (state()[0] !== startSalary) {
              await salary(startSalary)
              await saveProfile('Explicit återställning av lönen')
            }
            test('Kontroll av återställd grundlön', state()[0], startSalary)
          }
          stage = 'attesterad körning'
          const ym = '2026-0' + (index + 4)
          const created = await post(
            tag + 'Ny lönekörning',
            '/api/salary/runs',
            { period_year: 2026, period_month: index + 4, payment_date: ym + '-24' },
            201,
          )
          const runId = uuid(created?.json?.data?.id),
            run = '/salary/runs/' + runId
          await post(tag + 'Lägg till nyanställd', '/api' + run + '/employees', { employee_id: id }, 201)
          for (const [action, label] of [
            ['calculate', 'Beräkna'],
            ['review', 'Granska'],
            ['approve', 'Godkänn'],
          ])
            await post(tag + label, '/api' + run + '/' + action)
          const pay = () =>
            nums(
              'select gross_salary,tax_withheld,net_salary from salary_run_employees where ' +
                benefit +
                " and salary_run_id='" +
                runId +
                "'",
            )
          test('SQL brutto, skatt och netto före kontorättning', pay(), [24000, 7200, 16800])
          stage = 'förmånsknappar'
          await profile()
          await salary(24100)
          await snapshot('Öppna Lägg till förmån', async () => {
            await click(add)
            await field('annual_market_value').waitFor()
          })
          await salary(24200)
          await snapshot('Avbryt förmån', async () => {
            await click(button('Avbryt'))
            await add.waitFor()
          })
          await click(add)
          await salary(24300)
          await snapshot('Redigera typ, belopp, beskrivning och datum', async () => {
            await click(field('benefit_type'))
            await click(p.getByRole('option', { name: 'Bilförmån', exact: true }))
            await fill('monthly_value', 375)
            await fill('benefit_description', 'Lab')
            await fill('valid_from', '2026-08-01')
            await fill('valid_to', '2026-09-30')
          })
          await salary(24400)
          await snapshot(
            'Spara bilförmån',
            async () => {
              await ui('Ny förmånsrad', api + '/benefits', 'POST', () => click(button('Spara')), 201)
              await remove.waitFor()
            },
            [['POST', 201, null]],
            [24000, 1, 375],
          )
          const row = main.locator('tr').filter({ hasText: 'Bilförmån' }).first()
          test(
            'Sparad rad har enbart Ta bort, ingen redigeringsknapp',
            [
              await row.getByRole('button').count(),
              await row.getByRole('link').count(),
              await button('Ta bort', row).isVisible(),
            ],
            [1, 0, true],
          )
          test(
            'Löneutkastet finns kvar i formuläret',
            Number(await field('monthly_salary').inputValue()),
            24400,
          )
          await salary(24500)
          await snapshot(
            'Klicka den sparade raden',
            () => click(row.getByText('Bilförmån', { exact: true })),
            [],
            [24000, 1, 375],
          )
          const bid = uuid(sql('select id from employee_benefits where ' + benefit))
          await salary(24600)
          await snapshot(
            'Ta bort sparad bilförmån',
            async () => {
              await ui('Ta bort endast förmån', api + '/benefits/' + bid, 'DELETE', () => click(remove))
              await remove.waitFor({ state: 'hidden' })
            },
            [['DELETE', 200, null]],
          )
          await profile()
          test(
            'Grundlön efter omladdning vid radering',
            Number(await field('monthly_salary').inputValue()),
            startSalary,
          )
          await restore()
          stage = 'Enter med befintlig förmån'
          await click(add)
          await fill('annual_market_value', 4200)
          await fill('valid_from', '2026-08-01')
          await ui(
            'Ny cykelförmån för tangentbordsprov',
            api + '/benefits',
            'POST',
            () => click(button('Spara')),
            201,
          )
          await remove.waitFor()
          test('Första förmån finns före Enter', state(), [24000, 1, 100])
          await click(add)
          await salary(24700)
          await fill('annual_market_value', 5400)
          await fill('benefit_description', 'Ny cykel')
          await fill('valid_from', '2026-09-01')
          test(
            'Första submit i öppet förmånsformulär är inte papperskorgen',
            await main.locator('form').evaluate(
              (f) =>
                Array.from(f.elements)
                  .find((el) => el.type === 'submit' && !el.disabled)
                  ?.getAttribute('aria-label') === 'Ta bort',
            ),
            false,
          )
          await snapshot(
            'Enter i beskrivningen av ny förmån ska inte radera den föregående',
            () => field('benefit_description').press('Enter'),
            [],
            [24000, 1, 100],
          )
          await profile()
          test(
            'Befintlig förmån och lön efter Enter och omladdning',
            [await remove.count(), Number(await field('monthly_salary').inputValue())],
            [1, 24000],
          )
          await restore()
          const account = async (label, selection) => {
            stage = label
            await profile()
            await fill('clearing_number', selection[0])
            await fill('bank_account_number', selection[1])
            await saveProfile(label)
            const ok = Number(
              sql(
                'select count(*) from employees where ' +
                  person +
                  " and clearing_number='" +
                  selection[0] +
                  "' and bank_account_number='" +
                  selection[1] +
                  "'",
              ),
            )
            await profile()
            test(
              label + ' kontroll mot SQL och ny öppning',
              [
                ok,
                (await field('clearing_number').inputValue()) === selection[0],
                (await field('bank_account_number').inputValue()) === selection[1],
              ],
              [1, true, true],
            )
          }
          const file = async (label, selection, old) => {
            stage = label
            await go(run)
            const bank = main.getByText('Betalfil till bank', { exact: true }).locator('xpath=../..')
            await bank.waitFor()
            const [dl] = await Promise.all([
              p.waitForEvent('download'),
              ui(label, '/api' + run + '/payment/bg-lb', 'GET', () =>
                click(button('Ladda ner betalfil', bank)),
              ),
            ])
            const lines = readFileSync(await dl.path())
              .toString('latin1')
              .split('\r\n')
              .filter(Boolean)
            await dl.delete()
            test(
              label + ' rätt LB-period, kontofält, netto och slutpost',
              [
                dl.suggestedFilename() === 'lon_' + ym + '.txt',
                lines.length,
                lines[1].slice(0, 2) === '54',
                lines[1].slice(2, 16) === pair(selection),
                lines[1].slice(2, 16) === pair(old),
                Number(lines[1].slice(41, 53)) / 100,
                Number(lines[2].slice(20, 32)) / 100,
              ],
              [true, 3, true, true, false, 16800, 16800],
            )
          }
          await file('LB före kontorättning', oldBank, newBank)
          await account('Rätta till annat numeriskt testkonto', newBank)
          await file('LB efter kontorättning', newBank, oldBank)
          test('SQL brutto, skatt och netto efter rättning', pay(), [24000, 7200, 16800])
          test(
            'Lönekörningen fortfarande enbart godkänd',
            Number(
              sql(
                'select count(*) from salary_runs where ' +
                  where +
                  " and id='" +
                  runId +
                  "' and status='approved' and agi_submitted_at is null and salary_entry_id is null and avgifter_entry_id is null",
              ),
            ),
            1,
          )
        } catch (e) {
          blocked(tag + stage, e.name)
          console.log(
            'Felsök',
            stage,
            e.stack
              .split('\n')
              .filter((l) => l.includes('payfollow.mjs'))
              .map((l) => l.match(/mjs:(\d+)/)?.[1]),
          )
        } finally {
          p.off('request', observe)
        }
      }
      await c.close()
    } finally {
      await browser.close()
    }
  },
  actor,
)
