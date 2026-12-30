// Disposable app started with offline.mjs and a local HTTP mail simulator only.
import { randomUUID } from 'node:crypto'
import { integration } from './client.mjs'
import { makeK2 } from './k2lab.mjs'
import { uuid, sql, origin } from './suite.mjs'
import { launch } from '../ui/lab.mjs'
if (process.env.AUDIT_OUTBOX !== 'simulated' || !(await fetch('http://127.0.0.1:58438/counts/labready')).ok)
  throw Error('Local test provider required')
const { actor, owner, company, where } = await makeK2('laboutbox', '556084')
const root = '/api/invoices/'
const v1 = '/api/v1/companies/' + company + '/invoices/'
const recipient = (key) => actor + 'x' + key + '@audit.example.org'
const base = (item, verb = 'send') => root + uuid(item.id) + '/' + verb
const count = (q) => Number(sql('select count(*) from ' + q))
const mail = async (key) => {
  const data = await (await fetch('http://127.0.0.1:58438/counts/' + actor + 'x' + key)).json()
  return ['accepted', 'refused', 'pdfs', 'subjects', 'body'].map((name) => data?.[name] ?? 0)
}
const deliveries = (key) =>
  sql(
    "select count(*) filter(where status='sent'),count(*) filter(where status='failed'),count(*) filter(where status='pending') from email_deliveries where " +
      where +
      " and recipient='" +
      recipient(key) +
      "'",
  )
    .split('|')
    .map(Number)
function draft(key, email = true, accrual = false) {
  const id = randomUUID(),
    customer = randomUUID()
  sql(`begin;
insert into customers(id,company_id,user_id,name,customer_type,email) values('${customer}','${company}','${owner}','Lab kund','swedish_business',${email ? "'" + recipient(key) + "'" : 'null'});
insert into invoices(id,user_id,company_id,customer_id,invoice_date,due_date,delivery_date,status,subtotal,subtotal_sek,vat_amount,vat_amount_sek,total,total_sek,remaining_amount,vat_treatment,vat_rate,currency,document_type,sale_type)
 values ('${id}','${owner}','${company}','${customer}',current_date,current_date+30,current_date,'draft',100,100,25,25,125,125,125,'standard_25',25,'SEK','invoice','services');
insert into invoice_items(invoice_id,sort_order,description,quantity,unit,unit_price,line_total,vat_rate,vat_amount,revenue_account,accrual_period_start,accrual_period_end,accrual_balance_account)
 values('${id}',0,'Testtjänst',1,'st',100,100,25,25,'3001',${accrual ? "date_trunc('month',current_date),date_trunc('month',current_date)+interval '3 months - 1 day','2970'" : 'null,null,null'});
commit;`)
  return { id, customer, key }
}
const row = (t) => where + " and id='" + uuid(t.id) + "'"
const entry = (t) => sql("select coalesce(journal_entry_id::text,'') from invoices where " + row(t))
const number = (t) => sql("select coalesce(invoice_number,'') from invoices where " + row(t))
const state = (t) => [
  sql('select status from invoices where ' + row(t)),
  !!number(t),
  !!entry(t),
  count('journal_entries where ' + where + " and source_id='" + t.id + "' and status='posted'"),
]
const money = (t) =>
  entry(t)
    ? sql(
        "select account_number||'='||round(sum(debit_amount-credit_amount)) from journal_entry_lines where journal_entry_id='" +
          uuid(entry(t)) +
          "' group by account_number order by 1",
      ).split('\n')
    : []
const expected = ['1510=125', '2611=-25', '3001=-100']
const success = [1, 0, 1, 1, 1],
  none = [0, 0, 0, 0, 0]
const unsent = ['draft', false, false, 0],
  sent = ['sent', true, true, 1]
const code = (r) => r.http
const web = (r) => [r.http, !!r.json?.success, !!r.json?.partial, !!r.json?.messageId]
const response = [200, true, false, true]
const committed = (r) => [
  r.http,
  r.json?.data?.status ?? null,
  r.json?.data?.total ?? null,
  !!r.json?.data?.journal_entry_id,
  r.json?.data?.warnings?.length ?? 0,
]
const recorded = [200, 'sent', 125, true, 0]
const year = Number(sql('select extract(year from current_date)'))
await integration(
  'outbox',
  ['invoices:write'],
  async ({ check, compare, call, blocked }) => {
    const post = (name, path, body, extract = code, expect = 200) =>
      check(name, path, 'POST', body, extract, expect)
    const period = await post(
      'Öppna eget provår för fakturor',
      '/api/bookkeeping/fiscal-periods',
      { name: 'Lab', period_start: year + '-01-01', period_end: year + '-12-31' },
      code,
      201,
    )
    if (!period?.json?.data?.id) return blocked('Prova utskick', 'Året saknas')
    sql(
      "insert into chart_of_accounts(user_id,company_id,account_number,account_name,account_class,account_type,normal_balance) values ('" +
        owner +
        "','" +
        company +
        "','2970','Lab förutbetalt',2,'liability','credit') on conflict(company_id,account_number) do nothing",
    )
    const missing = draft('empty', false)
    await post(
      'Tom e-post ska stoppa sändning före numrering',
      base(missing),
      {},
      (r) => r.http >= 400 && r.http < 500,
      true,
    )
    compare('SQL fortfarande ett onumrerat obokfört utkast', state(missing), unsent)
    await post(
      'E-faktura utan ansluten leverantör ska stoppas',
      base(missing, 'send-einvoice'),
      {},
      (r) => [r.http, r.json?.data?.status ?? null],
      [200, 'validation_failed'],
    )
    compare('Ingen ändring efter försök utan e-fakturamottagare', state(missing), unsent)
    const first = draft('normal')
    await post('Skicka utkast till lokal godkänd mottagare', base(first), {}, web, response)
    compare('Lokal mottagare fick ett anrop, PDF, ämne och innehåll', await mail(first.key), success)
    compare('SQL en lyckad leverans', deliveries(first.key), [1, 0, 0])
    compare('SQL eget nummer, skickad, en länkad bokning', state(first), sent)
    compare('SQL fordran, utgående moms och försäljning', money(first), expected)
    const original = [number(first), entry(first)]
    await post('Avsiktligt omskick av samma faktura', base(first), {}, web, response)
    compare('Två simulerade leveranser av samma dokument', await mail(first.key), [2, 0, 2, 2, 2])
    compare(
      'Omskick behåller nummer och verifikation',
      [
        !!original[0] && number(first) === original[0],
        !!original[1] && entry(first) === original[1],
        state(first),
      ],
      [true, true, sent],
    )
    const failure = draft('fail')
    await post('Simulerat avvisad leverans', base(failure), {}, code, 502)
    compare('Lokal leverantör avvisade bara en gång', await mail(failure.key), [0, 1, 1, 1, 1])
    compare('SQL avvisad leverans, ingen öppen leverans', deliveries(failure.key), [0, 1, 0])
    compare('SQL ingen bokning eller statusövergång vid fel', state(failure), ['draft', true, false, 0])
    const old = number(failure)
    await check(
      'Rätta e-postadressen på kundkortet',
      '/api/customers/' + failure.customer,
      'PATCH',
      { email: recipient('retry') },
      code,
      200,
    )
    await post('Skicka igen efter rättad adress', base(failure), {}, web, response)
    compare(
      'Nytt försök levererar en gång med tidigare nummer',
      [old !== '' && old === number(failure), await mail('retry'), state(failure)],
      [true, success, sent],
    )
    const extra = draft('accrual', true, true)
    await post('Skicka med tre perioder från innevarande månad', base(extra), {}, web, response)
    compare('SQL skuld för ännu inte intäktsförd tjänst', money(extra), ['1510=125', '2611=-25', '2970=-100'])
    compare(
      'SQL ett schema för tre perioder',
      count('accrual_schedules where ' + where + " and invoice_id='" + extra.id + "' and months=3"),
      1,
    )
    for (const reject of [false, true]) {
      const t = draft(reject ? 'vfail' : 'vok')
      const path = v1 + t.id + '/send'
      const name = reject ? 'V1 avvisad' : 'V1 godkänd'
      await call(
        name + ' förhandsvisning',
        path + '?dry_run=true',
        'POST',
        {},
        (r) => [
          r.http,
          r.json?.data?.would_send_to === recipient(t.key),
          !!r.json?.data?.would_create_journal_entry,
        ],
        [200, true, true],
      )
      compare(
        name + ' ingen sändning eller ändring av utkastet efter förhandsvisning',
        [state(t), await mail(t.key)],
        [unsent, none],
      )
      const key = randomUUID()
      await call(
        name + ' sändning',
        path,
        'POST',
        {},
        reject ? code : committed,
        reject ? 502 : recorded,
        key,
      )
      compare(name + ' resultat i SQL', state(t), reject ? ['draft', true, false, 0] : sent)
      compare(
        name + ' meddelande hos den lokala mottagaren',
        await mail(t.key),
        reject ? [0, 1, 1, 1, 1] : success,
      )
      if (!reject) {
        await call(
          name + ' ny begäran med samma referens',
          path,
          'POST',
          {},
          (r) => [r.http, r.replayed],
          [200, true],
          key,
        )
        await call(name + ' ny referens efter leverans ska stoppas', path, 'POST', {}, code, 409)
        compare(
          'SQL och simulering efter två omförsök',
          [state(t), money(t), await mail(t.key)],
          [sent, expected, success],
        )
      }
    }
    const b = await launch()
    try {
      for (const width of [1440, 390]) {
        const mobile = width === 390
        const ctx = await b.newContext({
          locale: 'sv-SE',
          timezoneId: 'Europe/Stockholm',
          viewport: { width, height: mobile ? 844 : 900 },
          hasTouch: mobile,
          serviceWorkers: 'block',
          reducedMotion: 'reduce',
          proxy: { server: 'http://127.0.0.1:9', bypass: '127.0.0.1' },
        })
        const p = await ctx.newPage()
        const t = draft('screen' + width)
        const url = '/invoices/' + t.id
        const go = (el) => (mobile ? el.tap() : el.click())
        const trigger = p.getByRole('button', { name: 'Skicka via e-post', exact: true }).first()
        const dialog = p.getByRole('dialog')
        let step = 'Öppna sida'
        try {
          p.setDefaultTimeout(15000)
          await post(width + ' Slutför testutkast före dialog', base(t, 'finalize'), {}, code, 200)
          await p.goto(origin + '/login?next=' + url)
          await p.locator('[name=email]').fill(actor + '@audit.example.org')
          await p.locator('[name=password]').fill(process.env.NKPW)
          await p.locator('form button[type=submit]').last().click()
          await p.waitForURL((u) => u.pathname !== '/login', { waitUntil: 'domcontentloaded' })
          if (new URL(p.url()).pathname !== url) await p.goto(origin + url)
          step = 'Öppna e-postdialogen'
          await go(trigger)
          await dialog.waitFor()
          const confirm = dialog.getByRole('button', { name: 'Skicka faktura', exact: true })
          await confirm.waitFor()
          compare(
            width + ' dialogen visar mottagarens adress och belopp',
            [
              (await dialog.innerText()).includes(recipient(t.key)),
              (await dialog.innerText()).includes('125'),
            ],
            [true, true],
          )
          step = 'Avbryt'
          await go(dialog.getByRole('button', { name: 'Avbryt', exact: true }))
          await dialog.waitFor({ state: 'hidden' })
          compare(
            width + ' Avbryt ger ingen leverans eller bokföring',
            [state(t), await mail(t.key)],
            [['draft', true, false, 0], none],
          )
          step = 'Bekräfta i dialog'
          await go(trigger)
          await confirm.waitFor()
          const result = await check(
            width + ' Bekräfta verkligt klick med simulerad leverans',
            base(t),
            'POST',
            undefined,
            web,
            response,
            async (path) => {
              const start = performance.now()
              const [res] = await Promise.all([
                p.waitForResponse((r) => r.request().method() === 'POST' && r.url() === origin + path, {
                  timeout: 35000,
                }),
                go(confirm),
              ])
              return { http: res.status(), json: await res.json(), ms: Math.round(performance.now() - start) }
            },
          )
          if (result?.http === 200) {
            await dialog.waitFor({ state: 'hidden' })
            const toasted = await p
              .getByText('Faktura skickad', { exact: true })
              .first()
              .waitFor({ timeout: 2600 })
              .then(
                () => true,
                () => false,
              )
            compare(
              width + ' Bekräftelse och varning vid eventuella delfel',
              [
                toasted,
                !!result.json?.partial &&
                  /arkiver|misslycka|kunde inte/i.test(await p.locator('body').innerText()),
              ],
              [true, !!result.json?.partial],
            )
          }
          compare(
            width + ' leverans, status och bokföring',
            [await mail(t.key), state(t), money(t)],
            [success, sent, expected],
          )
          await p.reload({ waitUntil: 'domcontentloaded' })
          compare(
            width + ' återläst faktura kan markeras betald',
            await p
              .getByRole('button', { name: 'Markera som betald', exact: true })
              .first()
              .waitFor()
              .then(
                () => true,
                () => false,
              ),
            true,
          )
        } catch (e) {
          blocked(width + ' ' + step, e.name)
        } finally {
          await ctx.close()
        }
      }
    } finally {
      await b.close()
    }
  },
  { actor, company },
)
