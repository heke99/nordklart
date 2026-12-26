// Use only the dedicated local scheduler copy. The app builds the reminder, the recipient replies
// through the synthetic mailbox. No actual provider, bank connection, address or payment.
import { randomUUID } from 'node:crypto'
import { makeK2 } from './k2lab.mjs'
import { suite, sql, origin, uuid } from './suite.mjs'
import { launch } from '../ui/lab.mjs'
import { jobs } from './joblab.mjs'
const { actor, owner, company, where } = await makeK2('labjobs', '556085')
const today = sql("select (now() at time zone 'UTC')::date")
const year = today.slice(0, 4)
const counter = (key) => actor + 'x' + key
const address = (key) => counter(key) + '@audit.example.org'
const inbox = (k, path = 'counts') =>
  fetch('http://127.0.0.1:58438/' + path + '/' + counter(k)).then((r) => r.json())
const num = (q) => Number(sql(q))
const cnt = (table, test = 'true') =>
  num('select count(*) from ' + table + ' where ' + where + ' and ' + test)
const doc = (t) => "invoice_id='" + t.id + "'"
const state = (t) =>
  sql('select status,paid_amount,remaining_amount from invoices where ' + where + " and id='" + t.id + "'")
    .split('|')
    .map((x, i) => (i ? Number(x) : x))
const reminder = (t) =>
  sql(
    'select reminder_level,send_status,reminder_fee,interest_amount,fee_journal_entry_id is not null from invoice_reminders where ' +
      where +
      ' and ' +
      doc(t) +
      ' order by created_at limit 1',
  )
    .split('|')
    .map((x, i) => ([0, 2, 3].includes(i) ? Number(x) : x))
const fee = (t) =>
  num(
    'select coalesce(sum(l.credit_amount-l.debit_amount),0) from journal_entries e join journal_entry_lines l on e.id=l.journal_entry_id where e.' +
      where +
      " and e.source_type='reminder_fee' and e.source_id='" +
      t.id +
      "' and e.status='posted' and l.account_number='3990'",
  )
const levels = (t) =>
  sql(
    "select coalesce(string_agg(reminder_level::text,',' order by sent_at),'') from invoice_reminders where " +
      where +
      ' and ' +
      doc(t) +
      " and send_status='sent'",
  )
const own = (t) => cnt('invoice_reminders', doc(t))
const line = {
  description: 'Testtjänst',
  quantity: 1,
  unit: 'st',
  unit_price: 100,
  vat_rate: 25,
  revenue_account: '3001',
}
function draft(key, days) {
  const customer = randomUUID(),
    id = randomUUID()
  sql(`begin;
insert into customers(id,company_id,user_id,name,customer_type,email) values('${customer}','${company}','${owner}','Lab kund','swedish_business','${address(key)}');
insert into invoices(id,user_id,company_id,customer_id,invoice_date,due_date,delivery_date,status,subtotal,subtotal_sek,vat_amount,vat_amount_sek,total,total_sek,remaining_amount,vat_treatment,vat_rate,currency,document_type,sale_type)
 values ('${id}','${owner}','${company}','${customer}',date '${today}'-${days + 30},date '${today}'-${days},date '${today}'-${days + 30},'draft',100,100,25,25,125,125,125,'standard_25',25,'SEK','invoice','services');
insert into invoice_items(invoice_id,sort_order,description,quantity,unit,unit_price,line_total,vat_rate,vat_amount,revenue_account)
 values('${id}',0,'Testtjänst',1,'st',100,100,25,25,'3001');
commit;`)
  return { id, customer, key }
}
await suite(
  'reminderlab',
  async ({ check, compare, blocked }) => {
    const job = jobs(check)
    const post = (name, path, body, test = (r) => r.http, exp = 200) =>
      check(name, path, 'POST', body, test, exp)
    const invoice = (t) => '/api/invoices/' + uuid(t.id)
    const p = await post(
      'Eget provår för betalning och påminnelse',
      '/api/bookkeeping/fiscal-periods',
      { name: 'Lab', period_start: year + '-01-01', period_end: year + '-12-31' },
      (r) => r.http,
      201,
    )
    if (!p?.json?.data?.id) return blocked('År', 'Räkenskapsår saknas')
    sql(`insert into chart_of_accounts(user_id,company_id,account_number,account_name,account_class,account_type,normal_balance) values ('${owner}','${company}','3990','Lab avgift',3,'revenue','credit') on conflict(company_id,account_number) do nothing;
update company_settings set send_invoice_reminders=true,reminder_fee_enabled=true,reminder_fee_amount=60,reminder_interest_rate_override=0.1 where ${where};`)
    const partial = draft('partial', 20),
      aged = draft('late', 50),
      declined = draft('fail', 19),
      early = draft('early', 12),
      paid = draft('paid', 20),
      dispute = draft('dispute', 18)
    const trials = [partial, aged, declined, early, paid, dispute]
    for (const [i, t] of trials.entries()) {
      await post('Manuell leveransmarkering prov ' + (i + 1), invoice(t) + '/mark-sent', {})
      compare('SQL prov ' + (i + 1) + ' bokfört och utestående', state(t), ['sent', 0, 125])
    }
    await post('Delbetalning av 50 på 125 med konteringsrader', invoice(partial) + '/mark-paid', {
      lines: [
        { account_number: '1930', debit_amount: 50 },
        { account_number: '1510', credit_amount: 50 },
      ],
      payment_date: today,
    })
    compare('SQL nu återstår 75', state(partial), ['partially_paid', 50, 75])
    await post('Slutbetala kontrollfaktura', invoice(paid) + '/mark-paid', { payment_date: today })
    compare('SQL slutbetalning', state(paid), ['paid', 125, 0])
    const run = (title, method = 'GET') =>
      job(
        title,
        'invoices/reminders',
        method,
        (r) => [
          r.http,
          Number.isInteger(r.json?.processed),
          Number.isInteger(r.json?.sent),
          Number.isInteger(r.json?.failed),
        ],
        [200, true, true, true],
      )
    await run('Första ordinarie körningen')
    compare('SQL endast förfallna med positiv rest påminns', trials.map(own), [1, 1, 1, 0, 0, 1])
    compare('SQL delbetald behåller restbelopp och betald del', state(partial), ['partially_paid', 50, 75])
    compare('SQL nivå på 20 och 50 dagar', [levels(partial), levels(aged)], ['1', '3'])
    compare(
      'SQL avvisad leverans kan göras om utan bokad avgift',
      [reminder(declined)[1], fee(declined), (await inbox('fail'))?.refused ?? 0],
      ['failed', 0, 1],
    )
    compare(
      'SQL avgift på tre accepterade aviseringar',
      [fee(partial), fee(aged), fee(dispute)],
      [60, 60, 60],
    )
    const first = reminder(partial)
    compare(
      'SQL restunderlag, avgift, ränta och verifikationslänk',
      [first[1], first[2], first[3] > 0 && first[3] < 1, first[4]],
      ['sent', 60, true, 't'],
    )
    const action = '/api/invoices/reminders/action'
    const b = await launch()
    try {
      for (const [t, reply, width] of [
        [partial, 'marked_paid', 390],
        [dispute, 'disputed', 1440],
      ]) {
        const message = await inbox(t.key, 'action')
        const label = width + ' ' + (reply === 'marked_paid' ? 'Anmäl betalning' : 'Invändning')
        if (!message?.href || !/^\/invoice-action\/[a-zA-Z0-9_-]+$/.test(message.href)) {
          blocked(label, 'Ingen lokal påminnelse med svarslänk')
          continue
        }
        const due = Math.round((state(t)[2] + reminder(t)[2] + reminder(t)[3]) * 100) / 100
        compare(label + ' meddelandet visar rest med ränta och avgift', message.amount, due)
        const link = action + '?token=' + message.href.split('/').at(-1)
        const detail = await check(
          label + ' svarssidan hämtar samma belopp',
          '' + link,
          'GET',
          undefined,
          (r) => [r.http, r.json?.totalDue, !!r.json?.alreadyResponded],
          [200, due, false],
        )
        const ctx = await b.newContext({
          locale: 'sv-SE',
          timezoneId: 'Europe/Stockholm',
          viewport: { width, height: 880 },
          hasTouch: width === 390,
          serviceWorkers: 'block',
          reducedMotion: 'reduce',
          proxy: { server: 'http://127.0.0.1:9', bypass: '127.0.0.1' },
        })
        try {
          const page = await ctx.newPage()
          page.setDefaultTimeout(10500)
          await page.goto(origin + message.href, { waitUntil: 'domcontentloaded' })
          const redirected = new URL(page.url()).pathname === '/login'
          compare(
            label + ' vanlig mottagare kommer direkt till svarssidan',
            !redirected && new URL(page.url()).pathname === message.href,
            true,
          )
          if (redirected) {
            await page.locator('[name=email]').fill(actor + '@audit.example.org')
            await page.locator('[name=password]').fill(process.env.NKPW)
            await page.locator('form button[type=submit]').last().click()
            await page.waitForURL((u) => u.pathname !== '/login', {
              waitUntil: 'domcontentloaded',
              timeout: 25000,
            })
            if (new URL(page.url()).pathname !== message.href)
              await page.goto(origin + message.href, { waitUntil: 'domcontentloaded' })
            compare(
              label + ' fortsättning som inloggad testägare',
              new URL(page.url()).pathname === message.href,
              true,
            )
          }
          const button = page.getByRole('button', {
            name: reply === 'marked_paid' ? /Jag har betalat/ : /Kontakta avsändaren/,
          })
          await button.waitFor()
          const format = (n) => Number(n).toFixed(2).replace('.', ',')
          const body = (await page.locator('body').innerText()).replace(/\s/g, '')
          compare(label + ' synligt belopp samma som påminnelsen', body.includes(format(due)), true)
          compare(label + ' synligt belopp följer API', body.includes(format(detail?.json?.totalDue)), true)
          compare(
            label + ' ryms utan horisontell rullning',
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            true,
          )
          await check(
            label + ' verkligt klick i den lokala svarsvyn',
            action,
            'POST',
            undefined,
            (r) => [r.http, r.json?.success],
            [200, true],
            async (path) => {
              const start = performance.now()
              const [res] = await Promise.all([
                page.waitForResponse((r) => r.request().method() === 'POST' && r.url() === origin + path),
                width === 390 ? button.tap() : button.click(),
              ])
              return { http: res.status(), json: await res.json(), ms: Math.round(performance.now() - start) }
            },
          )
          await page.reload({ waitUntil: 'domcontentloaded' })
          await check(
            label + ' återläsning efter svar',
            link,
            'GET',
            undefined,
            (r) => [r.http, r.json?.alreadyResponded, r.json?.previousResponse],
            [200, true, reply],
          )
          compare(
            label + ' SQL svar har registrerats',
            cnt('invoice_reminders', doc(t) + " and response_type='" + reply + "' and action_token_used"),
            1,
          )
          compare(
            label + ' kundmeddelandet skapar ingen inbetalning',
            state(t),
            reply === 'marked_paid' ? ['partially_paid', 50, 75] : ['disputed', 0, 125],
          )
          if (reply === 'disputed')
            compare(
              'SQL ett invändningsärende',
              cnt('invoice_payment_adjustments', doc(t) + " and adjustment_type='dispute'"),
              1,
            )
        } catch (e) {
          blocked(label + ' gränssnitt', e.name)
        } finally {
          await ctx.close()
        }
      }
    } finally {
      await b.close()
    }
    await check(
      'Korrigera mottagaren efter misslyckad leverans',
      '/api/customers/' + declined.customer,
      'PATCH',
      { email: address('fixed') },
      (r) => r.http,
      200,
    )
    for (const [i, method] of ['POST', 'GET', 'POST'].entries()) {
      await run('Körning på nytt samma dag ' + (i + 1), method)
      compare(
        'Nivå tre följs inte av lägre nivå samma dag ' + (i + 1),
        [levels(aged), fee(aged), (await inbox('late'))?.accepted ?? 0],
        ['3', 60, 1],
      )
      compare(
        'Utebliven leverans återhämtas exakt en gång ' + (i + 1),
        [levels(declined), fee(declined), (await inbox('fixed'))?.accepted ?? 0],
        ['1', 60, 1],
      )
      compare(
        'Inga nya påminnelser efter betalning, svar eller invändning ' + (i + 1),
        [own(early), own(paid), own(partial), own(dispute)],
        [0, 0, 1, 1],
      )
    }
    const schedule = '/api/invoices/recurring'
    const make = await post(
      'Schema med en debitering som förfaller i dag',
      schedule,
      {
        name: 'Lokal kontroll',
        customer_id: early.customer,
        day_of_month: Number(today.slice(-2)),
        interval_months: 1,
        start_date: today,
        payment_terms_days: 20,
        items: [line],
        auto_send: false,
        max_occurrences: 1,
      },
      (r) => [r.http, r.json?.data?.next_run_date === today],
      [201, true],
    )
    if (!make?.json?.data?.id) return blocked('Schemaprov', 'Misslyckad schemastart')
    const id = uuid(make.json.data.id)
    const initial = cnt('invoices')
    const scheduled = num(
      "select count(*) from recurring_invoice_schedules where status='active' and next_run_date<= date(timezone('UTC', now()))",
    )
    for (const [i, method] of ['GET', 'POST'].entries()) {
      await job(
        'Skapa engångsutkast via schemakörning ' + (i + 1),
        'invoices/recurring',
        method,
        (r) => [r.http, r.json?.success, r.json?.failed, r.json?.spawned],
        [200, true, 0, i === 0 ? scheduled : 0],
      )
      compare(
        'SQL exakt ett nytt utkast utan leverans ' + (i + 1),
        [
          cnt('invoices') - initial,
          cnt('invoices', "status='draft' and total=125 and journal_entry_id is null"),
          (await inbox('early'))?.accepted ?? 0,
        ],
        [1, 1, 0],
      )
      compare(
        'SQL inga schemafel för öresutjämning ' + (i + 1),
        cnt(
          'recurring_invoice_runs',
          "schedule_id='" + id + "' and status='failed' and error like '%ore_rounding%'",
        ),
        0,
      )
      compare(
        'SQL schema avslutat och kört en gång ' + (i + 1),
        [
          cnt('recurring_invoice_schedules', "id='" + id + "' and status='ended' and generated_count=1"),
          cnt('recurring_invoice_runs', "schedule_id='" + id + "' and status='succeeded'"),
        ],
        [1, 1],
      )
    }
  },
  actor,
)
