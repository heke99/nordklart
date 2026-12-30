// Disposable laboratory only. Salary, accounting and AGI via application, no filing.
// Tax payment files remain local in a temporary browser context and are never transmitted.
import { chromium } from 'playwright'
import { read } from '../inventory.mjs'
import { suite, sql, uuid, origin } from './suite.mjs'
import { makeK2 } from './k2lab.mjs'
import { roundOre } from '../../../lib/money.ts'
const { actor, company, where, owner, org } = await makeK2('labtaxlocal', '556079')
const number = (q) => Number(sql(q))
const nums = (q) => sql(q).split('|').map(Number)
const count = (table, cond = 'true') =>
  number('select count(*) from ' + table + ' where ' + where + ' and ' + cond)
const path = '/api/skatteverket/tax-payments/',
  runs = '/api/salary/runs',
  dl = '/api/tax-deadlines/generate'
const idOf = (r) => (r?.json?.data?.id ? uuid(r.json.data.id) : null)
const http = (r) => r.http
const data = (r) => r?.json?.data
const identity = read('lib/salary/__tests__/personnummer.test.ts').match(
  /validatePersonnummer\('(\d{12})'\)/,
)?.[1]
if (
  !identity ||
  ['webhook_endpoints', 'webhooks', 'bank_connections', 'salary_runs', 'deadlines', 'journal_entries'].some(
    (t) => count(t) !== 0,
  )
)
  throw Error('Fresh fixture required')
const period = '2026-12',
  sys = "source='system'",
  taxes = path + period
const sy = new Date().getFullYear() + 1,
  dueYear = sy + '-01-18'
const due = sy === 2027 ? dueYear : sy + '-01-17'
sql(
  "update company_settings set pays_salaries=true, vat_registered=false, f_skatt=false, phone='0000000000',bankgiro=null where " +
    where,
)
await suite(
  'taxlocal',
  async ({ check, compare, blocked }) => {
    await check(
      'Endast nytt lokalt lönebolag',
      '/api/company/current',
      'GET',
      undefined,
      (r) => r.json?.companyId === company,
      true,
    )
    const custom = idOf(
      await check(
        'Egen manuell frist före automatiska datum',
        '/api/deadlines',
        'POST',
        { title: 'Lab uppföljning', due_date: due, deadline_type: 'other' },
        http,
        200,
      ),
    )
    const generate = (label) =>
      check(label, dl, 'POST', {}, (r) => [r.http, r.json?.success === true, Number(r.json?.created) > 0], [
        200,
        true,
        true,
      ])
    await generate('Skapa skattefrister för eget arbetsgivarbolag')
    compare(
      'SQL visar automatiska AGI-datum',
      count('deadlines', sys + " and tax_deadline_type='arbetsgivardeklaration'") > 0,
      true,
    )
    const agiDeadline =
      sys + " and tax_deadline_type='arbetsgivardeklaration' and tax_period='" + (sy - 1) + "-12'"
    const next = sql('select id from deadlines where ' + where + ' and ' + agiDeadline + ' limit 1')
    if (!next) {
      // A prior generated deadline in an otherwise empty company allows testing
      // preservation if regeneration fails during insertion. Never touch another tenant.
      sql(
        "insert into deadlines(company_id,user_id,title,due_date,deadline_type,source,tax_deadline_type,tax_period,is_auto_generated) values('" +
          company +
          "','" +
          owner +
          "','Lab AGI','" +
          due +
          "','tax','system','arbetsgivardeklaration','" +
          (sy - 1) +
          "-12',true)",
      )
    }
    const deadline = uuid(sql('select id from deadlines where ' + where + ' and ' + agiDeadline + ' limit 1'))
    await check(
      'Slutför lokal systemfrist inför omgenerering',
      '/api/deadlines/' + deadline + '/complete',
      'POST',
      {},
      (r) => [r.http, data(r)?.is_completed],
      [200, true],
    )
    compare(
      'SQL före omgenerering visar en klar och en egen frist',
      [count('deadlines', agiDeadline + ' and is_completed'), count('deadlines', "id='" + custom + "'")],
      [1, 1],
    )
    await generate('Generera på nytt med en redan avklarad systemfrist')
    compare(
      'Tidigare avklarad AGI-frist bevaras även vid misslyckad körning',
      count('deadlines', agiDeadline + ' and is_completed and completed_at is not null'),
      1,
    )
    compare('Manuellt skapad frist bevaras', count('deadlines', "id='" + custom + "'"), 1)
    await check(
      'Läs om avklarad AGI efter omgenerering',
      '/api/deadlines?status=completed',
      'GET',
      undefined,
      (r) => [r.http, data(r)?.filter((a) => a.tax_period === sy - 1 + '-12').length],
      [200, 1],
    )
    for (const [suffix, method, status] of [
      ['', 'GET', 200],
      ['/payment-file', 'GET', 404],
      ['/mark-paid', 'POST', 404],
    ]) {
      await check(
        'Före AGI ' + (suffix || 'status'),
        taxes + suffix,
        method,
        undefined,
        (r) => (suffix ? r.http : [r.http, data(r) === null]),
        suffix ? status : [status, true],
      )
    }
    await check(
      'Öppna testår via ordinarie flöde',
      '/api/bookkeeping/fiscal-periods',
      'POST',
      { name: 'Lab 2026', period_start: '2026-01-01', period_end: '2026-12-31' },
      http,
      201,
    )
    const employee = idOf(
      await check(
        'Skapa syntetisk sidoinkomst utan tabell',
        '/api/salary/employees',
        'POST',
        {
          first_name: 'Lab',
          last_name: 'Lön',
          personnummer: identity,
          employment_start: '2026-01-01',
          salary_type: 'monthly',
          monthly_salary: 21000,
          is_sidoinkomst: true,
          vacation_rule: 'none',
          clearing_number: '0000',
          bank_account_number: '0000000000',
        },
        http,
        201,
      ),
    )
    if (
      !employee ||
      count('employees', "id='" + employee + "' and tax_table_number is null and is_sidoinkomst") !== 1
    )
      return blocked('Lönekörning', 'Kräver ny anställd utan tabelluppslag')
    const make = async (month, adjust) => {
      const ym = '2026-' + month,
        tag = adjust ? 'Justerad' : 'Ordinarie'
      const created = idOf(
        await check(
          tag + ' månadslön',
          runs,
          'POST',
          { period_year: 2026, period_month: month, payment_date: ym + '-22' },
          http,
          201,
        ),
      )
      if (!created) return
      const route = runs + '/' + created,
        key = where + " and salary_run_id='" + created + "'"
      await check(
        tag + ' lägg till anställd',
        route + '/employees',
        'POST',
        { employee_id: employee },
        http,
        201,
      )
      await check(
        tag + ' räkna skatt och avgift',
        route + '/calculate',
        'POST',
        {},
        (r) => [r.http, data(r)?.total_tax, data(r)?.total_avgifter],
        [200, 6300, 6598.2],
      )
      await check(tag + ' granska', route + '/review', 'POST', {}, http, 200)
      if (adjust)
        await check(
          'Justera båda beloppen före attest',
          route + '/employees/' + employee,
          'PATCH',
          { tax_withheld_override: 6100, avgifter_amount_override: 6500, reason: 'Lab' },
          (r) => [r.http, data(r)?.tax_withheld_override, data(r)?.avgifter_amount_override],
          [200, 6100, 6500],
        )
      const amounts = nums(
        'select coalesce(tax_withheld_override,tax_withheld),coalesce(avgifter_amount_override,avgifter_amount) from salary_run_employees where ' +
          key,
      )
      compare(tag + ' SQL effektiv skatt och avgift', amounts, adjust ? [6100, 6500] : [6300, 6598.2])
      if (amounts.length !== 2) return
      for (const [action, label, expected] of [
        ['approve', 'attest', 'approved'],
        ['paid', 'lokal lönebekräftelse', 'paid'],
        ['book', 'bokföring via appen', 'booked'],
      ]) {
        const r = await check(
          tag + ' ' + label,
          route + '/' + action,
          'POST',
          {},
          (r) => [r.http, data(r)?.status],
          [200, expected],
        )
        if (data(r)?.status !== expected) return
      }
      const journal = nums(
        "select sum(l.credit_amount-l.debit_amount) filter(where account_number='2710'),sum(l.credit_amount-l.debit_amount) filter(where account_number='2731'),sum(l.debit_amount-l.credit_amount) from journal_entries j join journal_entry_lines l on j.id=l.journal_entry_id join salary_runs s on j.id in (s.salary_entry_id,s.avgifter_entry_id) where j.company_id='" +
          company +
          "' and s.company_id='" +
          company +
          "' and s.id='" +
          created +
          "' and j.status='posted'",
      )
      compare(tag + ' SQL på 2710 och 2731 samt balans', journal, [...amounts, 0])
      const xml = await check(
        tag + ' lokalt AGI-underlag utan inlämning',
        route + '/agi/xml',
        'GET',
        undefined,
        (r) => [r.http, r.bytes.includes(Buffer.from('Skatteverket'))],
        [200, true],
      )
      if (xml?.http !== 200) return
      const xmlAmount = (code) =>
        Number(xml.bytes.toString().match(new RegExp('faltkod="' + code + '">([0-9]+)<'))?.[1])
      const declared = [xmlAmount(497), xmlAmount(487)]
      compare(tag + ' AGI-fält 497 och 487 mot bokföringen i hela kronor', declared, amounts.map(Math.round))
      compare(
        tag + ' deklarationsrad i SQL mot effektiva belopp',
        nums('select total_tax,total_avgifter from agi_declarations where ' + key),
        amounts,
      )
      await check(
        tag + ' betalstatus mot effektiva belopp',
        path + ym,
        'GET',
        undefined,
        (r) => [
          r.http,
          data(r)?.total_tax,
          data(r)?.total_avgifter,
          !!data(r)?.tax_paid_at,
          !!data(r)?.tax_payment_file_generated_at,
        ],
        [200, ...amounts, false, false],
      )
      return { route, created, ym, tag, amounts, declared, key }
    }
    const adjusted = await make(12, true)
    if (!adjusted) return blocked('Betalningsvy', 'Kräver genererat underlag')
    const normal = await make(11, false)
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
    const numbers = (label) => Number(label.replace(/[^\d,.-]/g, '').replace(',', '.'))
    const pairSum = (values) => roundOre(values[0] + values[1])
    const taxState = (record) =>
      nums(
        "select (tax_payment_file_generated_at is not null)::int,(tax_paid_at is not null)::int,(tax_payment_file_format is not distinct from 'bg_lb')::int from agi_declarations where " +
          record.key,
      )
    const posted = count('journal_entries', "status='posted'")
    const flow = [adjusted, normal].filter(Boolean)
    let unsafe = 0
    try {
      const context = await browser.newContext({
        locale: 'sv-SE',
        timezoneId: 'Europe/Stockholm',
        viewport: { width: 1440, height: 900 },
        hasTouch: true,
        acceptDownloads: true,
        serviceWorkers: 'block',
        reducedMotion: 'reduce',
        proxy: { server: 'http://127.0.0.1:9', bypass: '127.0.0.1' },
      })
      await context.route('**/*', (route) => {
        const req = route.request(),
          u = new URL(req.url())
        if (![origin, process.env.NEXT_PUBLIC_SUPABASE_URL].includes(u.origin)) return route.abort()
        if (u.origin === origin && u.pathname.startsWith('/api/')) {
          if (/\/(agi\/submit|send|submit|payment\/|cron\/)/.test(u.pathname)) {
            unsafe++
            return route.abort()
          }
          if (
            /^\/api\/(?:extensions|company-registry|public|agent|bank|billing|salary\/tax-tables)/.test(
              u.pathname,
            )
          )
            return route.abort()
          if (u.pathname.startsWith('/api/skatteverket/') && !u.pathname.startsWith(path))
            return route.abort()
        }
        return route.continue()
      })
      const page = await context.newPage()
      page.setDefaultTimeout(10500)
      page.setDefaultNavigationTimeout(31000)
      const go = (to) => page.goto(origin + to, { waitUntil: 'domcontentloaded' })
      const mobile = () => page.viewportSize().width < 500
      const press = (el) => (mobile() ? el.tap() : el.click())
      const at = (pathname) =>
        page
          .waitForURL((u) => u.pathname === pathname, { waitUntil: 'commit', timeout: 24000 })
          .then(
            () => true,
            () => false,
          )
      const shown = (el) =>
        el.waitFor({ state: 'visible', timeout: 7000 }).then(
          () => true,
          () => false,
        )
      const title = page.getByText('Inbetalning till Skattekontot', { exact: true })
      const panel = title.locator('xpath=../..')
      const button = (name) => panel.getByRole('button', { name, exact: true })
      const download = button('Ladda ner betalfil'),
        paid = button('Markera som betald')
      const panelMoney = async (label) =>
        numbers(
          await panel.getByText(label, { exact: true }).locator('xpath=following-sibling::p').innerText(),
        )
      const observe = (label, endpoint, method, click, extract = http, expected = 200) =>
        check(label, endpoint, method, undefined, extract, expected, async () => {
          const start = performance.now()
          const [res] = await Promise.all([
            page.waitForResponse(
              (r) => new URL(r.url()).pathname === endpoint && r.request().method() === method,
              {
                timeout: 16000,
              },
            ),
            click(),
          ])
          const bytes = await res.body()
          return {
            http: res.status(),
            bytes,
            ms: Math.round(performance.now() - start),
            json: (res.headers()['content-type'] || '').includes('json')
              ? JSON.parse(bytes.toString())
              : null,
          }
        })
      await go('/login?next=/salary')
      await page.locator('[name=email]').fill(actor + '@audit.example.org')
      await page.locator('[name=password]').fill(process.env.NKPW)
      await page.locator('form button[type=submit]').last().click()
      compare('Lönelista i ny lokal webbsession', await at('/salary'), true)
      for (const record of flow) {
        const { ym, tag, created, declared, amounts } = record
        const endpoint = path + ym,
          detail = '/salary/runs/' + created
        try {
          if (record === normal) await page.setViewportSize({ width: 390, height: 844 })
          const link = page.locator('a[href="' + detail + '"]')
          await observe(
            tag + ' öppna från lönelistan och hämta betalstatus',
            endpoint,
            'GET',
            () => press(link),
            (r) => [r.http, !!data(r)?.tax_paid_at],
            [200, false],
          )
          compare(tag + ' öppnar rätt period', await at(detail), true)
          await title.waitFor()
          const screen = await Promise.all(
            ['Skatt', 'Arbetsgivaravgifter', 'Totalt att betala'].map(panelMoney),
          )
          compare(tag + ' panelens skatt, avgift och total mot bokföringen', screen, [
            ...amounts,
            pairSum(amounts),
          ])
          const dateShown = (await panel.innerText()).match(/Förfallodag:\s*(\d{4}-\d\d-\d\d)/)?.[1]
          compare(
            tag + ' visad förfallodag mot nästa bankdag enligt appens fristregler',
            dateShown,
            record === normal ? '2026-12-14' : '2027-01-18',
          )
          compare(
            tag + ' länkar till skattekontot utan besök',
            await panel.locator('a[target="_blank"][href^="https://www.skatteverket.se/"]').count(),
            1,
          )
          compare(
            tag + ' panelens båda lokala knappar ryms i bredd',
            await Promise.all(
              [download, paid].map((el) =>
                el.evaluate((e) => {
                  const b = e.getBoundingClientRect()
                  return b.left >= 0 && b.right <= innerWidth + 1
                }),
              ),
            ),
            [true, true],
          )
          if (record === adjusted) {
            await observe(
              'Utan bankgiro avvisas filen vid klick',
              endpoint + '/payment-file',
              'GET',
              () => press(download),
              (r) => [r.http, /saknas/i.test(r.json?.error)],
              [400, true],
            )
            compare(
              'Vyn visar fel när bankgiro saknas',
              await shown(page.getByText('Betalfil kunde inte genereras', { exact: true }).first()),
              true,
            )
            compare('Utan bankgiro lagras inget', taxState(record), [0, 0, 0])
            sql("update company_settings set bankgiro='0000-0001' where " + where)
            await check(
              'Felaktig sifferkontroll avvisar syntetisk avsändare',
              endpoint + '/payment-file',
              'GET',
              undefined,
              (r) => [r.http, /kontrollsiffra/.test(r.json?.error)],
              [400, true],
            )
            compare('Felaktig sifferkontroll lämnar betalningen orörd', taxState(record), [0, 0, 0])
            sql("update company_settings set bankgiro='0000-0000' where " + where)
          }
          const [, file] = await Promise.all([
            observe(tag + ' ladda ned skattefil via knappen', endpoint + '/payment-file', 'GET', () =>
              press(download),
            ),
            page.waitForEvent('download', { timeout: 14000 }),
          ])
          const bytes = []
          const stream = await file.createReadStream()
          for await (const b of stream) bytes.push(b)
          const bankFile = Buffer.concat(bytes)
          // DevTools may re-encode text/plain. Compare the downloaded bytes
          // to a second fetch of raw octets via the local API client instead.
          await check(
            tag + ' filnamn och bytevis likhet med andra nedladdningen',
            endpoint + '/payment-file',
            'GET',
            undefined,
            (r) => [
              r.http,
              bankFile.equals(r.bytes),
              file.suggestedFilename() === 'bg_lb_skatt_' + ym + '.txt',
            ],
            [200, true, true],
          )
          await file.delete()
          const rows = bankFile.toString('latin1').split('\r\n').filter(Boolean)
          compare(
            tag + ' tre LB-poster på 80 tecken',
            [rows.map((r) => r.slice(0, 2)), rows.map((r) => r.length)],
            [
              ['11', '14', '29'],
              [80, 80, 80],
            ],
          )
          const lb = Number(rows[1].slice(37, 49)) / 100
          compare(
            tag + ' mottagare och syntetisk OCR-bas',
            [rows[1].slice(2, 12) === '0050501055', rows[1].slice(12, 37).endsWith(org + rows[1][36])],
            [true, true],
          )
          compare(tag + ' LB-belopp mot AGI i hela kronor', lb, pairSum(declared))
          compare(tag + ' LB-belopp mot panelens total', lb, screen[2])
          compare(tag + ' LB-slutpost mot betalraden', Number(rows[2].slice(20, 32)) / 100, lb)
          compare(
            tag + ' LB-datum i huvud och betalrad mot gränssnittet',
            [rows[0].slice(44, 50), rows[1].slice(49, 55)],
            Array(2).fill(dateShown?.replaceAll('-', '').slice(2)),
          )
          const fileDate = rows[1].slice(49, 55)
          const date = new Date(
            Date.UTC(
              2000 + Number(fileDate.slice(0, 2)),
              Number(fileDate.slice(2, 4)) - 1,
              Number(fileDate.slice(4)),
            ),
          )
          compare(tag + ' betalfil anger vardag', ![0, 6].includes(date.getUTCDay()), true)
          compare(tag + ' genererat filformat och ingen betalning', taxState(record), [1, 0, 1])
          compare(
            tag + ' visas som nedladdad i panelen',
            await shown(panel.getByText(/Betalfil senast genererad/)),
            true,
          )
          await observe(
            tag + ' manuell bekräftelse från panel',
            endpoint + '/mark-paid',
            'POST',
            () => press(paid),
            (r) => [r.http, data(r)?.ok],
            [200, true],
          )
          compare(tag + ' SQL visar manuellt bekräftad betalning', taxState(record), [1, 1, 1])
          const mark = panel.getByText(/Markerad som betald/)
          compare(tag + ' vyn markerar betalningen', await shown(mark), true)
          await page.reload({ waitUntil: 'domcontentloaded' })
          compare(tag + ' markeringen består efter omladdning', await shown(mark), true)
          compare(tag + ' knappen för bekräftelse försvinner', await paid.count(), 0)
          await check(
            tag + ' återläsning efter markering',
            endpoint,
            'GET',
            undefined,
            (r) => [r.http, data(r)?.tax_payment_file_format, !!data(r)?.tax_paid_at],
            [200, 'bg_lb', true],
          )
          if (record === adjusted)
            compare(
              'November är fortfarande orörd när december är klar',
              normal ? taxState(normal) : null,
              [0, 0, 0],
            )
          await press(page.getByRole('link', { name: 'Tillbaka till löner', exact: true }))
          compare(tag + ' till lönelistan igen', await at('/salary'), true)
        } catch (e) {
          console.log(tag, e.name, e.stack?.match(/taxlocal\.mjs:\d+/)?.[0])
          blocked(tag + ' fortsatta reglage', e.name)
          await go('/salary')
        }
      }
    } finally {
      await browser.close()
    }
    compare(
      'Ingen ny verifikation via markering eller fil',
      count('journal_entries', "status='posted'"),
      posted,
    )
    compare(
      'Varken AGI-inlämning, betalningsverifikation eller bankanslutning',
      [
        count('agi_declarations', 'submitted_at is not null or tax_payment_journal_entry_id is not null'),
        count('salary_runs', 'agi_submitted_at is not null'),
        count('bank_connections'),
        unsafe,
      ],
      [0, 0, 0, 0],
    )
    // Retry after a successful manual confirmation. A retried request should preserve its original date.
    const paidDate = () => sql('select tax_paid_at from agi_declarations where ' + adjusted.key)
    const original = paidDate()
    if (original) {
      await check(
        'Upprepad manuell bekräftelse',
        taxes + '/mark-paid',
        'POST',
        {},
        (r) => r.http === 200 || r.http === 409,
        true,
      )
      compare('Upprepad bekräftelse bevarar redan registrerad tidpunkt', paidDate() === original, true)
    }
    if (count('deadlines', agiDeadline) === 0)
      sql(
        "insert into deadlines(company_id,user_id,title,due_date,deadline_type,source,tax_deadline_type,tax_period,is_auto_generated) values('" +
          company +
          "','" +
          owner +
          "','Lab AGI','" +
          due +
          "','tax','system','arbetsgivardeklaration','" +
          (sy - 1) +
          "-12',true)",
      )
    const before = uuid(sql('select id from deadlines where ' + where + ' and ' + agiDeadline + ' limit 1'))
    if (count('deadlines', agiDeadline + ' and is_completed') === 0)
      await check(
        'Kvittera systemfrist inför inställningsändring',
        '/api/deadlines/' + before + '/complete',
        'POST',
        {},
        (r) => [r.http, data(r)?.is_completed],
        [200, true],
      )
    compare(
      'SQL före inställningsändring visar klar systemfrist',
      count('deadlines', agiDeadline + ' and is_completed'),
      1,
    )
    await check(
      'Lägg till F-skatt via inställningar i det nya provbolaget',
      '/api/settings',
      'PUT',
      { f_skatt: true },
      (r) => [r.http, data(r)?.f_skatt, data(r)?.pays_salaries],
      [200, true, true],
    )
    compare(
      'SQL visar sparad inställning med löner och F-skatt',
      count('company_settings', 'f_skatt and pays_salaries'),
      1,
    )
    compare(
      'Sparade inställningar bevarar avklarad systemfrist',
      count('deadlines', agiDeadline + ' and is_completed'),
      1,
    )
    compare(
      'Sparade inställningar ger kommande F-skattefrister',
      count('deadlines', sys + " and tax_deadline_type='f_skatt'") > 0,
      true,
    )
    compare(
      'Sparade inställningar bevarar den manuella fristen',
      count('deadlines', "id='" + custom + "'"),
      1,
    )
  },
  actor,
)
