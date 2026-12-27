// Local pgflow10 only. Never call submission, external bank or mail services.
// April's booked calendar is read-only. All persisted actions use new synthetic records.
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { press } from './presslab.mjs'
import { suite, sql, uuid, origin, fixture } from './suite.mjs'
import { launch, context } from '../ui/lab.mjs'
import { testIdentity } from './person.mjs'
import { makeK2 } from './k2lab.mjs'
import { login } from '../extended/local.mjs'
if (process.env.AUDIT_FLOW_COPY !== 'pgflow10' || !sql('show data_directory').endsWith('/pgflow10'))
  throw Error('Local pgflow10 required')
const orig = "company_id='" + fixture.company + "'"
const existing = sql(
  'select r.id,s.employee_id from salary_runs r join salary_run_employees s on r.id=s.salary_run_id and s.company_id=r.company_id where r.' +
    orig +
    " and r.period_year=2026 and r.period_month=4 and r.status='booked' limit 1",
)
  .split('|')
  .map(uuid)
const numbers = (q) => sql(q).split('|').map(Number)
const val = (q) => Number(sql(q))
const cal = '/salary/runs/[id]/employees/[employeeId]',
  people = '/salary/employees',
  edit = people + '/[id]',
  create = people + '/new',
  runs = '/salary/runs',
  run = runs + '/[id]',
  fresh = runs + '/new'
const oldApi = '/api' + runs + '/' + existing[0]
const before = () =>
  numbers(
    'select count(*),sum(gross_salary),sum(net_salary),sum(tax_withheld),(select count(*) from salary_absence_days where ' +
      orig +
      " and employee_id='" +
      existing[1] +
      "'),(select count(*) from salary_worked_days where " +
      orig +
      " and employee_id='" +
      existing[1] +
      "') from salary_run_employees where " +
      orig +
      " and salary_run_id='" +
      existing[0] +
      "'",
  )
const emptyBank = () =>
  val(
    'select count(*) from company_settings where ' +
      orig +
      " and coalesce(bankgiro,'')='' and coalesce(iban,'')=''",
  )
const prior = before()
const zipinfo = (b) =>
  JSON.parse(
    execFileSync(
      'python3',
      [
        '-c',
        [
          'import io,sys,zipfile,subprocess,json',
          'z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read()))',
          'texts=["".join(subprocess.run(["pdftotext","-layout","-","-"],input=z.read(i),capture_output=True).stdout.decode().split()) for i in z.namelist()]',
          'print(json.dumps([len(texts),*[sum(str(n) in t for t in texts) for n in [20000,6000,14000]]]))',
        ].join('\n'),
      ],
      { input: b, encoding: 'utf8' },
    ),
  )
await suite('paypress', async ({ check, compare, blocked }) => {
  const { items, record, skip } = press('paypress', compare, blocked)
  const done = new Set()
  if (items.length !== 112) throw Error('Unexpected frozen payroll index')
  const browser = await launch()
  const sessions = new Map()
  async function session(actor, width, callback) {
    const loggedIn = sessions.has(actor)
    const c = sessions.get(actor) ?? (await context(browser, 'public', 390))
    const tag = width + ' px '
    const test = (name, actual, expected = true) => compare(tag + name, actual, expected)
    const mark = (view, idx, title, actual, expected = true, mode = 'Klick') => {
      const item = items.find((a) => a.width === width && a.view === view && a.index === idx)
      if (!item || done.has(item)) throw Error('Unexpected payroll index')
      record(item, mode, title, actual, expected)
      done.add(item)
    }

    const step = async (label, body) => {
      try {
        return await body()
      } catch (e) {
        blocked(tag + label, e.name)
        console.log(
          'Moment',
          label,
          e.stack
            .split('\n')
            .filter((l) => l.includes('paypress.mjs'))
            .slice(0, 2)
            .map((l) => l.match(/mjs:(\d+)/)?.[1]),
        )
      }
    }
    try {
      await c.route('**/*', (r) => {
        const req = r.request(),
          u = new URL(req.url())
        if (![origin, 'http://127.0.0.1:58431'].includes(u.origin)) return r.abort()
        if (u.origin === origin && u.pathname.startsWith('/api/')) {
          if (/\/(submit|send|sign|cron|filing)(\/|$)/.test(u.pathname)) return r.abort()
          if (
            u.pathname.startsWith('/api/skatteverket/') &&
            !u.pathname.startsWith('/api/skatteverket/tax-payments/')
          )
            return r.abort()
          if (
            /^\/api\/(extensions|company-registry|agent|bank|billing|salary\/tax-tables)\b/.test(u.pathname)
          )
            return r.abort()
          if (
            !['GET', 'HEAD', 'OPTIONS'].includes(req.method()) &&
            !/^\/api\/(?:auth\/|salary\/|skatteverket\/tax-payments\/)/.test(u.pathname)
          )
            return r.abort()
        }
        return r.continue()
      })
      const p = await c.newPage()
      await p.setViewportSize({ width, height: width === 390 ? 844 : 900 })
      p.setDefaultTimeout(18000)
      const main = p.locator('main').last()
      const go = (path) => p.goto(origin + path, { waitUntil: 'domcontentloaded' })
      const button = (name, scope = main) => scope.getByRole('button', { name, exact: true }).first()
      const field = (name) => main.locator('#' + name)
      const fill = (id, value) => field(id).fill(value)
      const click = (locator, opts) => (width === 390 ? locator.tap(opts) : locator.click(opts))
      const select = async (id, label) => {
        await click(field(id))
        await click(p.getByRole('option', { name: label, exact: true }))
      }
      const at = async (path) =>
        p.waitForURL((u) => u.pathname === path, { waitUntil: 'commit', timeout: 28000 })
      const ui = (label, path, method, action, expected = 200, extract = (r) => r.http) =>
        check(tag + label, path, method, undefined, extract, expected, async () => {
          const start = performance.now()
          const [resp] = await Promise.all([
            p.waitForResponse((r) => r.request().method() === method && r.url() === origin + path, {
              timeout: 24000,
            }),
            action(),
          ])
          return {
            http: resp.status(),
            ms: Math.round(performance.now() - start),
            json: resp.headers()['content-type']?.includes('json')
              ? await resp.json().catch(() => null)
              : null,
          }
        })
      if (!loggedIn) {
        for (let attempt = 0; attempt < 2; attempt++) {
          await go('/login?next=/salary')
          await p.locator('[name=email]').waitFor()
          await p.waitForTimeout(800)
          await p.locator('[name=email]').fill(actor + '@audit.example.org')
          await p.locator('[name=password]').fill(process.env.NKPW)
          await p.locator('form button[type=submit]').last().click()
          const changed = await p
            .waitForURL((u) => u.pathname !== '/login', { waitUntil: 'commit', timeout: 13000 })
            .then(() => true)
            .catch(() => false)
          if (changed) break
          if (attempt === 1) throw Error('Local login unavailable')
        }
        sessions.set(actor, c)
      }
      await callback({ width, p, main, button, field, fill, go, click, select, at, ui, mark, step, test })
    } finally {
      if (width === 390 || !sessions.has(actor)) {
        await c.close()
        sessions.delete(actor)
      } else for (const page of c.pages()) await page.close()
    }
  }
  async function booked({ width, p, main, go, click, button, test, mark, step, ui }) {
    await step('Bokad kalender', async () => {
      await go(runs + '/' + existing[0] + '/employees/' + existing[1])
      const prev = button('Föregående månad'),
        next = button('Nästa månad')
      const cells = main.locator('div.grid-cols-7 > button')
      const month = (label) => main.getByText(label, { exact: true }).first()
      await cells.nth(41).waitFor({ timeout: 30000 })
      test(
        'Bokad kalender visar april och 42 datum',
        [await month('april 2026').isVisible(), await cells.count()],
        [true, 42],
      )
      let writes = 0
      p.on('request', (req) => {
        if (/\/(absence|worked-hours)/.test(req.url()) && req.method() !== 'GET') writes++
      })
      await click(prev)
      await month('mars 2026').waitFor()
      mark(
        cal,
        24,
        'Föregående visar mars och första datum',
        await cells
          .first()
          .innerText()
          .then((x) => x.trim().startsWith('23')),
      )
      await click(next)
      await month('april 2026').waitFor()
      mark(
        cal,
        25,
        'Nästa återgår till april och rätt rutnät',
        await cells
          .first()
          .innerText()
          .then((x) => x.trim().startsWith('30')),
      )
      for (let i = 0; i < 42; i++) {
        const day = cells.nth(i),
          item = items.find((a) => a.width === width && a.view === cal && a.index === 26 + i)
        const observed = await day.locator('span').first().innerText()
        const locked = await day.isDisabled()
        if (locked) await click(day, { force: true })
        const unchanged = await day.evaluate(
          (el) => el.disabled && !el.classList.contains('ring-primary') && el !== document.activeElement,
        )
        mark(
          cal,
          26 + i,
          'Dag ' + item.label + ' plats ' + (i + 1) + ' spärrad efter tryck',
          [observed.trim() === item.label, locked, unchanged, writes],
          [true, true, true, 0],
          'Inaktiv',
        )
      }
      test(
        'Ingen dagdialog eller skrivning efter 42 tryck',
        [await p.getByRole('dialog').count(), writes],
        [0, 0],
      )
      test('SQL ursprunglig lön, timmar och frånvaro oförändrade', before(), prior)
    })
    await step('Avvisade filer utan bankuppgifter', async () => {
      if (emptyBank() !== 1)
        return blocked(width + ' px Saknade bankuppgifter', 'Företagsinställningar ändrade')
      await go(runs + '/' + existing[0])
      const file = button(
        'Ladda ner betalfil',
        main.getByText('Betalfil till bank', { exact: true }).locator('xpath=../..'),
      )
      const tax = button(
        'Ladda ner betalfil',
        main.getByText('Inbetalning till Skattekontot', { exact: true }).locator('xpath=../..'),
      )
      await file.waitFor({ timeout: 28000 })
      const state = () =>
        numbers(
          'select (r.payment_file_generated_at is not null)::int,(a.tax_paid_at is not null)::int,(a.tax_payment_file_generated_at is not null)::int from salary_runs r join agi_declarations a on a.salary_run_id=r.id where r.' +
            orig +
            " and r.id='" +
            existing[0] +
            "'",
        )
      const priorFiles = state()
      await ui(
        'Bankgiro saknas för lönefil',
        oldApi + '/payment/bg-lb',
        'GET',
        () => click(file),
        [400, true],
        (r) => [r.http, /saknas/i.test(r.json?.error)],
      )
      await ui(
        'Saknat bankgiro stoppar skattefil',
        '/api/skatteverket/tax-payments/2026-04/payment-file',
        'GET',
        () => click(tax),
        [400, true],
        (r) => [r.http, /saknas/i.test(r.json?.error)],
      )
      test('Inga ändrade fil- eller betalningsflaggor efter avslag', state(), priorFiles)
    })
  }
  async function employee({ p, main, button, field, fill, go, click, at, ui, mark, step, test }) {
    let id
    await step('Anställning', async () => {
      await go(create)
      await field('first_name').waitFor({ timeout: 28000 })
      await click(button('Spara'))
      test('Tomt namn stoppar formuläret', await field('first_name').evaluate((e) => e.validity.valueMissing))
      for (const [k, v] of Object.entries({
        first_name: 'Lab',
        last_name: 'Testlön',
        personnummer: testIdentity(),
        employment_start: '2026-01-01',
        employment_end: '2026-12-31',
        monthly_salary: '21000',
        phone: '00000000',
        email: 'labpaypress@audit.example.org',
        clearing_number: '0000',
        bank_account_number: '0000000000',
      }))
        await fill(k, v)
      await click(button('Ange tabell manuellt'))
      await fill('tax_table_number', '43')
      await click(button('Spara'))
      const tooHigh = await field('tax_table_number').evaluate((el) => el.validity.rangeOverflow)
      await fill('tax_table_number', '32')
      mark(
        create,
        44,
        'Tabell 43 stoppas, 32 tillåts',
        [tooHigh, await field('tax_table_number').evaluate((el) => el.validity.valid)],
        [true, true],
      )
      await ui(
        'Manuell tabell utan kommun stoppas',
        '/api' + people,
        'POST',
        () => click(button('Spara')),
        [400, true],
        (r) => [r.http, /kommun|tax_municipality/i.test(JSON.stringify(r.json))],
      )
      await click(main.locator('form input[type=checkbox]').first())
      const created = await ui(
        'Spara sidoinkomst efter felrättning',
        '/api' + people,
        'POST',
        () => click(button('Spara')),
        201,
      )
      if (!created?.json?.data?.id) return
      id = uuid(created.json.data.id)
      await at(people)
      const key = orig + " and id='" + id + "'"
      mark(
        create,
        53,
        'SQL Nyanställd med sidoinkomst och lön',
        numbers('select is_sidoinkomst::int,monthly_salary,is_active::int from employees where ' + key),
        [1, 21000, 1],
      )
    })
    if (!id) return
    const key = orig + " and id='" + id + "'",
      path = people + '/' + id,
      api = '/api' + path
    const state = () =>
      numbers(
        'select monthly_salary,(email is not null)::int,(phone is not null)::int,is_active::int from employees where ' +
          key,
      )
    const benefits = () =>
      numbers(
        'select count(*),coalesce(sum(monthly_value),0) from employee_benefits where ' +
          orig +
          " and employee_id='" +
          id +
          "' and is_active",
      )
    await step('Spara anställning', async () => {
      await go(path)
      await field('monthly_salary').waitFor({ timeout: 28000 })
      test(
        'Registrerat slutdatum enligt formuläret',
        (await field('employment_end').inputValue()) === '2026-12-31',
      )
      await fill('employment_end', '')
      await fill('phone', '')
      await fill('email', '')
      await fill('monthly_salary', '22000')
      const res = await ui('Spara lön och rensa kontaktfält', api, 'PATCH', () =>
        click(button('Spara ändringar')),
      )
      mark(
        edit,
        50,
        'Ny lön och tomma kontaktfält sparade i SQL',
        [res?.http, ...state()],
        [200, 22000, 0, 0, 1],
      )
      await p.reload()
      await field('monthly_salary').waitFor()
      test(
        'Pågående anställning utan slutdatum i UI och SQL',
        [
          (await field('employment_end').inputValue()) === '',
          val('select (employment_end is null)::int from employees where ' + key),
        ],
        [true, 1],
      )
      test(
        'Omladdad lön, e-post och telefon',
        [
          await field('monthly_salary').inputValue(),
          (await field('email').inputValue()) === '',
          (await field('phone').inputValue()) === '',
        ],
        ['22000', true, true],
      )
    })
    await step('Förmåner', async () => {
      await go(path)
      const add = button('Lägg till förmån')
      await add.waitFor({ timeout: 27000 })
      const autosaves = []
      p.on('response', (r) => {
        if (r.url() === origin + api && r.request().method() === 'PATCH') autosaves.push(r.status())
      })
      await fill('monthly_salary', '23000')
      await click(add)
      await field('annual_market_value').waitFor()
      mark(
        edit,
        48,
        'Öppnar cykelförmån utan en ny förmånsrad',
        [await field('annual_market_value').isVisible(), ...benefits()],
        [true, 0, 0],
      )
      await click(button('Avbryt'))
      await add.waitFor()
      await p.waitForTimeout(800)
      test(
        'Avbryt förmån sparar ingen osparad lön',
        [autosaves.length, state()[0], ...benefits()],
        [0, 22000, 0, 0],
      )
      await click(add)
      await fill('monthly_salary', '24000')
      await fill('annual_market_value', '4200')
      await fill('valid_from', '2026-02-01')
      const result = await ui(
        'Spara årsvärde 4200 i cykelförmån',
        api + '/benefits',
        'POST',
        () => click(button('Spara')),
        201,
      )
      if (result?.http === 201) {
        test('SQL förmån efter 3000 i fribelopp', benefits(), [1, 100])
        await p.reload()
        await add.waitFor()
        test(
          'Förmånssparande ändrar inte personens grundlön',
          [state()[0], Number(await field('monthly_salary').inputValue())],
          [22000, 22000],
        )
        const benefit = uuid(result.json.data.id)
        await fill('monthly_salary', '25000')
        await ui('Ta bort egen förmån', api + '/benefits/' + benefit, 'DELETE', () =>
          click(button('Ta bort')),
        )
        test('SQL aktiv förmån borttagen', benefits(), [0, 0])
        await p.waitForTimeout(600)
        test('Borttagning av förmån ändrar inte grundlön', [autosaves.length, state()[0]], [0, 22000])
      }
    })
    await step('Avsluta anställning', async () => {
      await go(path)
      const deactivate = button('Inaktivera')
      await deactivate.waitFor({ timeout: 28000 })
      p.once('dialog', (d) => d.dismiss())
      await click(deactivate)
      test('Avbruten bekräftelse lämnar aktiv person', state().at(-1), 1)
      p.once('dialog', (d) => d.accept())
      const result = await ui('Bekräfta inaktivering av egen anställd', api, 'DELETE', () =>
        click(deactivate),
      )
      await at(people)
      mark(
        edit,
        24,
        'SQL behåller posten som inaktiv efter bekräftelse',
        [result?.http, state().at(-1)],
        [200, 0],
      )
    })
  }
  async function active(
    { width, p, main, button, field, fill, go, click, at, ui, mark, step, test },
    own,
    employeeId,
  ) {
    const { company, where } = own
    const month = width === 1440 ? 5 : 6,
      ym = '2026-0' + month,
      date = ym + '-25'
    const download = async (action) => {
      const [dl, result] = await Promise.all([p.waitForEvent('download', { timeout: 14000 }), action()])
      const name = dl.suggestedFilename(),
        b = readFileSync(await dl.path())
      await dl.delete()
      return { b, name, result }
    }
    const bank = main.getByText('Betalfil till bank', { exact: true }).locator('xpath=../..')
    const tax = main.getByText('Inbetalning till Skattekontot', { exact: true }).locator('xpath=../..')
    const getFile = (scope) => click(button('Ladda ner betalfil', scope))
    const taxApi = '/api/skatteverket/tax-payments/' + ym
    const created = await step('Lönekörning', async () => {
      await go(fresh)
      await field('period_month').waitFor({ timeout: 26000 })
      await fill('period_year', '2026')
      await fill('period_month', '13')
      await click(button('Skapa och fortsätt'))
      test(
        'Månad 13 hindrar registrering',
        await field('period_month').evaluate((e) => e.validity.rangeOverflow),
      )
      await fill('period_month', String(month))
      await fill('payment_date', date)
      const created = await ui(
        'Skapa ny körning',
        '/api' + runs,
        'POST',
        () => click(button('Skapa och fortsätt')),
        201,
      )
      if (!created?.json?.data?.id) return
      const id = uuid(created.json.data.id),
        path = '/api' + runs + '/' + id
      await at(runs + '/' + id)
      const key = where + " and id='" + id + "'"
      mark(
        fresh,
        29,
        'Ny period och utbetalningsdag i SQL och rätt detaljvy',
        numbers(
          "select (status='draft')::int,period_year,period_month,(payment_date='" +
            date +
            "')::int from salary_runs where " +
            key,
        ),
        [1, 2026, month, 1],
      )
      const pick = main.getByRole('combobox').filter({ hasText: 'Lägg till anställd' }).first()
      await pick.waitFor()
      test(
        'Tomt utkast spärrar beräkna, granska och förhandsgranskning',
        await Promise.all(
          ['Beräkna', 'Till granskning', 'Förhandsgranska'].map((t) => button(t).isDisabled()),
        ),
        [true, true, true],
      )
      await click(pick)
      await ui(
        'Välj anställd',
        path + '/employees',
        'POST',
        () => click(p.getByRole('option', { name: 'Lab Lön', exact: true })),
        201,
      )
      await ui('Beräkna', path + '/calculate', 'POST', () => click(button('Beräkna')))
      test(
        'SQL brutto, skatt, netto och arbetsgivaravgift',
        numbers(
          'select gross_salary,tax_withheld,net_salary,avgifter_amount from salary_run_employees where ' +
            where +
            " and salary_run_id='" +
            id +
            "' and employee_id='" +
            employeeId +
            "'",
        ),
        [20000, 6000, 14000, 6284],
      )
      for (const [act, title, status] of [
        ['review', 'Till granskning', 'review'],
        ['revert', 'Tillbaka till utkast', 'draft'],
        ['review', 'Till granskning', 'review'],
        ['approve', 'Godkänn', 'approved'],
        ['paid', 'Markera som betald', 'paid'],
        ['book', 'Bokför', 'booked'],
      ]) {
        const r = await ui(
          'Lön ' + title,
          path + '/' + act,
          'POST',
          () => click(button(title)),
          [200, status],
          (r) => [r.http, r.json?.data?.status],
        )
        if (r?.http !== 200) return
      }
      test(
        'Bokförda 2710, 2731, 1930 och balans',
        numbers(
          "select sum(l.credit_amount-l.debit_amount) filter(where account_number='2710'),sum(l.credit_amount-l.debit_amount) filter(where account_number='2731'),sum(l.credit_amount-l.debit_amount) filter(where account_number='1930'),sum(l.debit_amount-l.credit_amount) from journal_entries j join journal_entry_lines l on j.id=l.journal_entry_id join salary_runs s on j.id in (s.salary_entry_id,s.avgifter_entry_id) where j.company_id='" +
            company +
            "' and s.company_id='" +
            company +
            "' and s.id='" +
            id +
            "' and j.status='posted'",
        ),
        [6000, 6284, 14000, 0],
      )
      return { path, id }
    })
    if (!created) return
    const { id, path } = created
    const key = where + " and salary_run_id='" + id + "'"
    await step('Lönespecifikation i ZIP', async () => {
      const { b, name } = await download(() => click(button('Ladda ner alla')))
      mark(
        run,
        24,
        'ZIP för rätt period med en PDF och rätt brutto, skatt, netto',
        [name === 'Lonespec_' + ym + '.zip', ...zipinfo(b)],
        [true, 1, 1, 1, 1],
      )
    })
    await step('Lokal XML utan inlämning', async () => {
      const { b, name } = await download(() =>
        ui('Hämta AGI lokalt', path + '/agi/xml', 'GET', () => click(button('Ladda ner AGI-fil (XML)'))),
      )
      const code = (c) => Number(b.toString().match(new RegExp('faltkod="' + c + '">([0-9]+)<'))?.[1] ?? -1)
      mark(
        run,
        33,
        'AGI-filens period, fält 497, 487, 011 och 001',
        [name === 'AGI_' + ym.replace('-', '') + '.xml', ...['497', '487', '011', '001'].map(code)],
        [true, 6000, 6284, 20000, 6000],
      )
      test(
        'SQL skatt, avgift, ej betald och ej inlämnad',
        numbers(
          'select total_tax,total_avgifter,(tax_paid_at is null)::int,(submitted_at is null)::int from agi_declarations where ' +
            key,
        ),
        [6000, 6284, 1, 1],
      )
    })
    await step('Bankhjälp och SEPA', async () => {
      const help = button('Så importerar du filen i din bank', bank)
      await click(help)
      const shown = await help.getAttribute('aria-expanded')
      const guides = await bank.locator('button[aria-expanded=true] + div strong').count()
      const choose = async (name) => {
        await click(bank.getByRole('combobox'))
        await click(p.getByRole('option', { name, exact: true }))
      }
      await choose('SEPA pain.001 (XML)')
      const sepa = await bank.locator('button[aria-expanded=true] + div strong').count()
      await ui('SEPA utan IBAN avvisas', path + '/payment/pain001', 'GET', () => getFile(bank), 400)
      await choose('Bankgirot LB-fil')
      await click(help)
      mark(
        run,
        29,
        'Bankinstruktioner expandera, byt format, fäll ihop',
        [shown, guides, sepa, await help.getAttribute('aria-expanded')],
        ['true', 4, 3, 'false'],
      )
    })
    const rows = (b) => b.toString('latin1').split('\r\n').filter(Boolean)
    const shape = (ls) => [ls.map((l) => l.slice(0, 2)), ls.map((l) => l.length)]
    await step('Lönefil', async () => {
      await go(runs + '/' + id)
      await bank.waitFor()
      const { b, name } = await download(() =>
        ui('Hämta lönefil', path + '/payment/bg-lb', 'GET', () => getFile(bank)),
      )
      const ls = rows(b)
      test('Lönefil posttyper och längder', shape(ls), [
        ['11', '54', '29'],
        [80, 80, 80],
      ])
      const ymd = date.replaceAll('-', '').slice(2)
      mark(
        run,
        28,
        'LB period, konto, nettolön, slutpost och dagar',
        [
          name === 'lon_' + ym + '.txt',
          ls[1].slice(2, 16) === '00000000000000',
          Number(ls[1].slice(41, 53)) / 100,
          Number(ls[2].slice(20, 32)) / 100,
          ls[0].slice(44, 50),
          ls[1].slice(53, 59),
        ],
        [true, true, 14000, 14000, ymd, ymd],
      )
    })
    await step('Skattefil', async () => {
      if (!val('select count(*) from agi_declarations where ' + key)) return
      await tax.waitFor()
      const { b, name } = await download(() =>
        ui('Hämta skattefil', taxApi + '/payment-file', 'GET', () => getFile(tax)),
      )
      const ls = rows(b)
      test('Skattefil posttyper och längder', shape(ls), [
        ['11', '14', '29'],
        [80, 80, 80],
      ])
      mark(
        run,
        31,
        'LB period, mottagare, skatt plus avgift, slutpost och samma datum',
        [
          name === 'bg_lb_skatt_' + ym + '.txt',
          ls[1].slice(2, 12) === '0050501055',
          Number(ls[1].slice(37, 49)) / 100,
          Number(ls[2].slice(20, 32)) / 100,
          ls[0].slice(44, 50) === ls[1].slice(49, 55),
        ],
        [true, true, 12284, 12284, true],
      )
      test('Skattefilens betalningsdag på vardag', ls[1].slice(49, 55), month === 5 ? '260612' : '260713')
    })
    await step('Betalningsstatus utan faktisk betalning', async () => {
      if (!val('select count(*) from agi_declarations where ' + key)) return
      const status = () =>
        numbers(
          'select (tax_payment_file_generated_at is not null)::int,(tax_paid_at is not null)::int,(submitted_at is null)::int from agi_declarations where ' +
            key,
        )
      test('Skattefil registrerad utan inlämning eller betalning', status(), [1, 0, 1])
      await ui('Markera skatt som betald', taxApi + '/mark-paid', 'POST', () =>
        click(button('Markera som betald', tax)),
      )
      await p.reload()
      await tax.waitFor()
      mark(
        run,
        32,
        'Betalningsflagga i SQL utan inlämning och uppdaterad vy',
        [
          ...status(),
          await button('Markera som betald', tax).count(),
          (await tax.innerText()).includes('Markerad som betald'),
        ],
        [1, 1, 1, 0, true],
      )
    })
    await step('Ändra och rensa bankkonto', async () => {
      const profile = people + '/' + employeeId
      const accountKey = where + " and id='" + employeeId + "'"
      const save = async (title, clearing, number, expected = 200) => {
        await go(profile)
        await field('bank_account_number').waitFor()
        await fill('clearing_number', clearing)
        await fill('bank_account_number', number)
        return ui(title, '/api' + profile, 'PATCH', () => click(button('Spara ändringar')), expected)
      }
      const checkFile = async (title, expectedStatus, expectAccount) => {
        await go(runs + '/' + id)
        await bank.waitFor()
        const dl = p.waitForEvent('download', { timeout: 5500 }).catch(() => null)
        const r = await ui(title, path + '/payment/bg-lb', 'GET', () => getFile(bank), expectedStatus)
        if (r?.http === 200) {
          const file = await dl
          if (!file) throw Error('Missing local file')
          const line = rows(readFileSync(await file.path()))[1]
          await file.delete()
          test(
            title + ' kontroll av konto och belopp i LB',
            [line.slice(2, 16) === expectAccount, Number(line.slice(41, 53)) / 100],
            expectedStatus === 200 ? [true, 14000] : [false, 0],
          )
        }
      }
      const target = '00010000000001'
      await save('Ange annat provkonto', '0001', '0000000001')
      await checkFile('Ny export med annat konto', 200, target)
      await save('Rensa clearing och kontonummer', '', '')
      await p
        .getByText('Anställd uppdaterad', { exact: true })
        .first()
        .waitFor({ timeout: 4000 })
        .catch(() => {})
      test(
        'Kvittens uppdaterad och tomma kontofält före omladdning',
        [
          await p.getByText('Anställd uppdaterad', { exact: true }).first().isVisible(),
          (await field('clearing_number').inputValue()) === '',
          (await field('bank_account_number').inputValue()) === '',
        ],
        [true, true, true],
      )
      test(
        'SQL saknar clearing och konto efter tömning',
        numbers(
          "select (coalesce(clearing_number,'')='')::int,(coalesce(bank_account_number,'')='')::int from employees where " +
            accountKey,
        ),
        [1, 1],
      )
      await p.reload()
      await field('bank_account_number').waitFor()
      test(
        'Omladdning efter rensning bevarar inte det gamla kontot',
        (await field('clearing_number').inputValue()) + (await field('bank_account_number').inputValue()) ===
          target,
        false,
      )
      await checkFile('Tömt konto ska hindra ny lönefil', 400, target)
      const wrong = await save('Avvisa kontonummer helt utan siffror', '0001', 'saknas', 400)
      test(
        'SQL avvisar bokstäver som konto',
        val('select count(*) from employees where ' + accountKey + " and bank_account_number='saknas'"),
        0,
      )
      if (wrong?.http === 200)
        await checkFile('Skapa inte lönefil med nollutfyllt konto', 400, '00010000000000')
      await save('Återställ provkontot med nytt positivt val', '0000', '0000000000')
    })
  }
  async function ownPayroll() {
    const own = await makeK2('labslip', '556089')
    sql(
      "update company_settings set pays_salaries=true, vat_registered=false,f_skatt=false, phone='0000000000',bankgiro='0000-0000' where " +
        own.where,
    )
    const lab = await login(own.actor)
    try {
      const post = (name, path, body = {}, expected = 201) =>
        check(name, path, 'POST', body, (r) => r.http, expected, lab.send)
      await post('Eget syntetiskt år', '/api/bookkeeping/fiscal-periods', {
        name: 'Lab 2026',
        period_start: '2026-01-01',
        period_end: '2026-12-31',
      })
      const emp = await post('Ny syntetisk löntagare med konto', '/api/salary/employees', {
        first_name: 'Lab',
        last_name: 'Lön',
        personnummer: testIdentity(),
        employment_start: '2026-01-01',
        salary_type: 'monthly',
        monthly_salary: 20000,
        is_sidoinkomst: true,
        vacation_rule: 'none',
        clearing_number: '0000',
        bank_account_number: '0000000000',
      })
      if (!emp?.json?.data?.id) return
      for (const width of [1440, 390])
        await session(own.actor, width, (tools) => active(tools, own, uuid(emp.json.data.id)))
    } finally {
      await lab.close()
    }
  }
  try {
    await ownPayroll()
    for (const width of [1440, 390])
      await session('owner', width, async (tools) => {
        await booked(tools)
        await employee(tools)
      })
  } finally {
    await browser.close()
  }
  for (const item of items) if (!done.has(item)) skip(item, 'Delflöde återstår')
})
