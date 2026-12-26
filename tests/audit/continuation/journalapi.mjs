// Isolated local accrual company. Synthetic open items, application-only journal writes.
import { randomUUID } from 'node:crypto'
import { fixture, sql, uuid } from './suite.mjs'
import { root, integration, item } from './client.mjs'
const { company, owner, period } = fixture
const base = root + '/journal-entries'
const day = '2026-12-19'
const scope = "company_id='" + company + "'"
const tag = 'LJV' + randomUUID().replaceAll('-', '').slice(0, 12)
const data = (r) => r?.json?.data
const invalid = (r) => r.http >= 400 && r.http < 500
const scalar = (q) => Number(sql(q))
const entries = () => scalar('select count(*) from journal_entries where ' + scope + " and status='posted'")
if (
  scalar('select count(*) from webhooks') ||
  scalar('select count(*) from webhook_endpoints') ||
  scalar('select count(*) from transactions where ' + scope + ' and abs(amount) in(51.21,75.12,126.33)')
)
  throw Error('Fresh fixture required')
const lines = (d, c, n) => [
  { account_number: d, debit_amount: n, credit_amount: 0 },
  { account_number: c, debit_amount: 0, credit_amount: n },
]
await integration(
  'journalapi',
  ['bookkeeping:write', 'reports:read'],
  async ({ call, check, compare, blocked }) => {
    let seq = 0
    const voucher = async (label, d, c, n) => {
      const description = tag + ++seq
      const input = { fiscal_period_id: period, entry_date: day, description, lines: lines(d, c, n) }
      const ref = randomUUID()
      const draft = await call(
        label + ' skapa utkast',
        base,
        'POST',
        input,
        (r) => [r.http, data(r)?.status, data(r)?.lines?.length],
        [201, 'draft', 2],
        ref,
      )
      if (!data(draft)?.id) return null
      const id = uuid(data(draft).id)
      const url = base + '/' + id
      const where = scope + " and id='" + id + "'"
      await call(
        label + ' samma referens vid nytt försök',
        base,
        'POST',
        input,
        (r) => [r.replayed, data(r)?.id === id],
        [true, true],
        ref,
      )
      compare(
        label + ' SQL ett enda utkast',
        scalar(
          'select count(*) from journal_entries where ' +
            scope +
            " and description='" +
            description +
            "' and status='draft'",
        ),
        1,
      )
      const key = randomUUID()
      const posted = await call(
        label + ' bokför utkastet',
        url + '/commit',
        'POST',
        {},
        (r) => [r.http, data(r)?.status, data(r)?.voucher_number > 0],
        [200, 'posted', true],
        key,
      )
      if (!data(posted)?.voucher_number) return null
      const num = Number(data(posted).voucher_number)
      if (!Number.isSafeInteger(num) || num <= 0) throw Error('Invalid posted number')
      await call(
        label + ' försök igen med samma referens',
        url + '/commit',
        'POST',
        {},
        (r) => [r.replayed, data(r)?.id === id, data(r)?.voucher_number === num],
        [true, true, true],
        key,
      )
      await call(label + ' stoppa ombokning med ny referens', url + '/commit', 'POST', {}, invalid, true)
      await call(
        label + ' läs resultatet',
        url,
        'GET',
        undefined,
        (r) => [r.http, data(r)?.status, data(r)?.voucher_number === num],
        [200, 'posted', true],
      )
      compare(
        label + ' SQL belopp och konton',
        sql(
          "select count(*),sum(debit_amount) filter(where account_number='" +
            d +
            "'),sum(credit_amount) filter(where account_number='" +
            c +
            "') from journal_entry_lines where journal_entry_id in(select id from journal_entries where " +
            where +
            ' and voucher_number=' +
            num +
            " and status='posted')",
        )
          .split('|')
          .map(Number),
        [2, n, n],
      )
      return { id, num, series: data(posted).voucher_series }
    }
    const bad = {
      fiscal_period_id: period,
      entry_date: day,
      description: tag,
      lines: lines('6110', '1930', 51.21),
    }
    bad.lines[1].credit_amount = 51.2
    await call('Stoppa en differens på ett öre', base, 'POST', bad, invalid, true)
    compare(
      'SQL inget obalanserat utkast',
      scalar('select count(*) from journal_entries where ' + scope + " and description='" + tag + "'"),
      0,
    )
    const start = entries()
    const numbers = []
    for (const vendor of [false, true]) {
      const label = vendor ? 'Leverantör' : 'Kund'
      const t = vendor ? 'supplier_invoices' : 'invoices'
      const payment = vendor ? 'supplier_invoice_payments' : 'invoice_payments'
      const fk = vendor ? 'supplier_invoice_id' : 'invoice_id'
      const invoiceNumber = tag + (vendor ? 'L' : 'K')
      const reg = await voucher(
        label + ' registrering',
        vendor ? '6110' : '1510',
        vendor ? '2440' : '3001',
        126.33,
      )
      if (!reg) return blocked(label, 'Utebliven bokföring')
      numbers.push(reg)
      const id = uuid(
        vendor
          ? sql(`insert into supplier_invoices(company_id,user_id,supplier_id,arrival_number,supplier_invoice_number,invoice_date,due_date,currency,subtotal,subtotal_sek,vat_amount,total,total_sek,paid_amount,remaining_amount,registration_journal_entry_id)
select '${company}','${owner}','${item('suppliers', "name='Audit suppliers'")}',coalesce(max(arrival_number),0)+1,'${invoiceNumber}','${day}',date '${day}'+10,'SEK',126.33,126.33,0,126.33,126.33,0,126.33,'${reg.id}' from supplier_invoices where ${scope} returning id`)
          : sql(`insert into invoices(company_id,user_id,customer_id,invoice_number,status,invoice_date,due_date,currency,subtotal,subtotal_sek,vat_amount,total,total_sek,paid_amount,remaining_amount,journal_entry_id)
values('${company}','${owner}','${item('customers', "name='Kund 0001'")}','${invoiceNumber}','sent','${day}',date '${day}'+10,'SEK',126.33,126.33,0,126.33,126.33,0,126.33,'${reg.id}') returning id`),
      )
      const path = '/api/' + t.replace('_', '-') + '/' + id
      const link = path + '/link-to-voucher'
      const state = () =>
        sql(
          'select status,paid_amount,remaining_amount,(select count(*) from ' +
            payment +
            ' where ' +
            scope +
            ' and ' +
            fk +
            "='" +
            id +
            "') from " +
            t +
            ' where ' +
            scope +
            " and id='" +
            id +
            "'",
        )
          .split('|')
          .map((x, i) => (i ? Number(x) : x))
      const post = (name, j, fn = invalid, expected = true) =>
        check(label + ' ' + name, link, 'POST', { journal_entry_id: j }, fn, expected)
      await post('avvisa registreringen som betalning', reg.id)
      compare(label + ' SQL oförändrad efter avslag', state(), [vendor ? 'registered' : 'sent', 0, 126.33, 0])
      for (const part of [true, false]) {
        const step = part ? 'delbetalning' : 'slutbetalning',
          n = part ? 51.21 : 75.12
        const v = await voucher(label + ' ' + step, vendor ? '2440' : '1930', vendor ? '1930' : '1510', n)
        if (!v) return blocked(label, 'Betalningsverifikation saknas')
        numbers.push(v)
        const prior = entries()
        const status = part ? 'partially_paid' : 'paid',
          paid = part ? n : 126.33,
          rest = part ? 75.12 : 0
        const candidates = path + '/voucher-candidates'
        await check(
          label + ' ' + step + (part ? ' utanför träffgränsen' : ' finns bland förslag'),
          candidates,
          'GET',
          undefined,
          (r) => [r.http, !!data(r)?.candidates?.some((c) => c.journal_entry_id === v.id)],
          [200, !part],
        )
        await post(
          step + ' koppla befintlig post',
          v.id,
          (r) => [
            r.http,
            data(r)?.invoice_status,
            data(r)?.paid_amount,
            data(r)?.remaining_amount,
            data(r)?.payment_amount,
          ],
          [200, status, paid, rest, n],
        )
        await post(step + ' avvisa samma verifikation en gång till', v.id)
        compare(label + ' ' + step + ' SQL efter omförsök', state(), [status, paid, rest, part ? 1 : 2])
        compare(
          label + ' ' + step + ' rätt verifikation och belopp',
          scalar(
            'select count(*) from ' +
              payment +
              ' where ' +
              scope +
              ' and ' +
              fk +
              "='" +
              id +
              "' and journal_entry_id='" +
              v.id +
              "' and amount=" +
              n,
          ),
          1,
        )
        compare(label + ' ' + step + ' ingen ny bokning', entries() - prior, 0)
        await check(
          label + ' ' + step + ' förslaget försvinner',
          candidates,
          'GET',
          undefined,
          (r) => [r.http, data(r)?.candidates?.some((c) => c.journal_entry_id === v.id)],
          [200, false],
        )
      }
    }
    compare(
      'Sex verifikationer med olika nummer',
      [entries() - start, new Set(numbers.map((v) => v.series + v.num)).size],
      [6, 6],
    )
    compare(
      'SQL fordran, skuld och bank nettas',
      sql(
        'select ' +
          ['1510', '2440', '1930']
            .map((a) => "sum(debit_amount-credit_amount) filter(where account_number='" + a + "')")
            .join(',') +
          ' from journal_entry_lines where journal_entry_id in(select id from journal_entries where ' +
          scope +
          " and description like '" +
          tag +
          "%' and status='posted')",
      )
        .split('|')
        .map(Number),
      [0, 0, 0],
    )
    const gap = '/api/bookkeeping/voucher-gaps'
    for (const [i, v] of numbers.slice(0, 2).entries()) {
      if (!/^[A-Z]$/.test(v.series)) throw Error('Invalid test series')
      const query = gap + '?fiscal_period_id=' + period
      const exists = (r) => [
        r.http,
        data(r)?.gaps?.some((g) => g.series === v.series && g.gap_start <= v.num && g.gap_end >= v.num),
      ]
      await check('Bokfört nummer saknas i listan över luckor', query, 'GET', undefined, exists, [200, false])
      const args = {
        fiscal_period_id: period,
        voucher_series: v.series,
        gap_start: v.num,
        gap_end: v.num,
        explanation: 'Lab ' + tag,
      }
      const fn = i ? check : call
      const attempt = await fn(
        i ? 'Avslag på webbens sparförsök' : 'Avvisa förklaring av upptaget nummer via v1',
        i ? gap : root + '/voucher-gap-explanations',
        'POST',
        args,
        invalid,
        true,
      )
      compare(
        'SQL ingen förklaring för upptaget nummer',
        scalar(
          'select count(*) from voucher_gap_explanations where ' +
            scope +
            " and fiscal_period_id='" +
            period +
            "' and voucher_series='" +
            v.series +
            "' and gap_start=" +
            v.num +
            ' and gap_end=' +
            v.num,
        ),
        0,
      )
      await check('Ingen synlig lucka efter sparförsöket', query, 'GET', undefined, exists, [200, false])
      if (attempt?.http === 403) blocked('Validering av lucka i webbens API', '403 före kontroll av numret')
    }
  },
)
