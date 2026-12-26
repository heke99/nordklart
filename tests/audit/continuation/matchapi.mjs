// Isolated local accrual company. Synthetic open items, application-only journal writes.
import { randomUUID } from 'node:crypto'
import { fixture, sql, uuid } from './suite.mjs'
import { root, integration, item } from './client.mjs'
const { company, owner, period } = fixture
const day = '2026-12-17'
const scope = "company_id='" + company + "'"
const tag = 'LMV' + randomUUID().replaceAll('-', '').slice(0, 12)
const data = (r) => r?.json?.data
const invalid = (r) => r.http >= 400 && r.http < 500
const scalar = (q) => Number(sql(q))
if (scalar('select count(*) from webhooks') || scalar('select count(*) from webhook_endpoints'))
  throw Error('Fresh fixture required')
const lines = (d, c, n) => [
  { account_number: d, debit_amount: n, credit_amount: 0 },
  { account_number: c, debit_amount: 0, credit_amount: n },
]

await integration('matchapi', ['transactions:write'], async ({ call, check, compare, blocked }) => {
  const base = root + '/transactions'
  const amounts = [51.21, 75.12, -51.21, -75.12]
  const transactions = amounts.map((amount, i) => ({
    date: day,
    currency: 'SEK',
    amount,
    description: tag + i,
    external_id: tag + i,
  }))
  const ingested = await call(
    'Läs fyra egna betalningar',
    base + '/ingest',
    'POST',
    { transactions },
    (r) => [r.http, data(r)?.imported, data(r)?.duplicates],
    [200, 4, 0],
  )
  if (data(ingested)?.imported !== 4) return blocked('Bankmatchning', 'Fel ingångsvärden för betalningar')
  await call(
    'Samma betalningar via ny begäran',
    base + '/ingest',
    'POST',
    { transactions },
    (r) => [r.http, data(r)?.imported, data(r)?.duplicates],
    [200, 0, 4],
  )
  const ids = amounts.map((v, i) =>
    uuid(
      sql(
        'select id from transactions where ' +
          scope +
          " and description='" +
          tag +
          i +
          "' and amount=" +
          v +
          ' and journal_entry_id is null',
      ),
    ),
  )
  for (const vendor of [false, true]) {
    const label = vendor ? 'Leverantör' : 'Kund'
    const t = vendor ? 'supplier_invoices' : 'invoices'
    const payment = vendor ? 'supplier_invoice_payments' : 'invoice_payments'
    const fk = vendor ? 'supplier_invoice_id' : 'invoice_id'
    const invoiceNumber = tag + (vendor ? 'L' : 'K')

    const initial = await check(
      label + ' bokför registreringen',
      '/api/bookkeeping/journal-entries',
      'POST',
      {
        entry_date: day,
        fiscal_period_id: period,
        description: invoiceNumber,
        lines: lines(vendor ? '6110' : '1510', vendor ? '2440' : '3001', 126.33),
      },
      (r) => [r.http, data(r)?.status],
      [200, 'posted'],
    )
    if (!data(initial)?.id) return blocked(label, 'Utebliven bokföring')
    const reg = { id: uuid(data(initial).id) }
    const id = uuid(
      vendor
        ? sql(`insert into supplier_invoices(company_id,user_id,supplier_id,arrival_number,supplier_invoice_number,invoice_date,due_date,currency,subtotal,subtotal_sek,vat_amount,total,total_sek,paid_amount,remaining_amount,registration_journal_entry_id)
select '${company}','${owner}','${item('suppliers', "name='Audit suppliers'")}',coalesce(max(arrival_number),0)+1,'${invoiceNumber}','${day}',date '${day}'+10,'SEK',126.33,126.33,0,126.33,126.33,0,126.33,'${reg.id}' from supplier_invoices where ${scope} returning id`)
        : sql(`insert into invoices(company_id,user_id,customer_id,invoice_number,status,invoice_date,due_date,currency,subtotal,subtotal_sek,vat_amount,total,total_sek,paid_amount,remaining_amount,journal_entry_id)
values('${company}','${owner}','${item('customers', "name='Kund 0001'")}','${invoiceNumber}','sent','${day}',date '${day}'+10,'SEK',126.33,126.33,0,126.33,126.33,0,126.33,'${reg.id}') returning id`),
    )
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
    const url = (i) => base + '/' + ids[i] + (vendor ? '/match-supplier-invoice' : '/match-invoice')
    const body = { [fk]: id }
    await call(label + ' stoppa bankrad med fel tecken', url(vendor ? 0 : 2), 'POST', body, invalid, true)
    compare(label + ' SQL ingen åtgärd vid fel tecken', state(), [
      vendor ? 'registered' : 'sent',
      0,
      126.33,
      0,
    ])
    for (const part of [true, false]) {
      const step = label + (part ? ' delbetalning' : ' slutbetalning')
      const i = (part ? 0 : 1) + (vendor ? 2 : 0)
      const status = part ? 'partially_paid' : 'paid',
        paid = part ? 51.21 : 126.33,
        rest = part ? 75.12 : 0
      const key = randomUUID()
      const before = scalar('select count(*) from journal_entries where ' + scope)
      const expected = [200, status, paid, rest, true]
      const shape = (r) => [
        r.http,
        data(r)?.invoice_status,
        data(r)?.paid_amount,
        data(r)?.remaining_amount,
        !!data(r)?.journal_entry_id,
      ]
      const done = await call(step, url(i), 'POST', body, shape, expected, key)
      if (!data(done)?.journal_entry_id) {
        blocked(step, 'Ingen ny betalningsverifikation')
        break
      }
      const entry = uuid(data(done).journal_entry_id)
      await call(
        step + ' återspela sparat resultat',
        url(i),
        'POST',
        body,
        (r) => [r.replayed, ...shape(r), data(r)?.journal_entry_id === entry],
        [true, ...expected, true],
        key,
      )
      await call(
        step + ' ny referens får inte skapa ny betalning',
        url(i),
        'POST',
        body,
        (r) => invalid(r) || data(r)?.journal_entry_id === entry,
        true,
      )
      compare(step + ' SQL rätt status, betalt och kvar', state(), [status, paid, rest, part ? 1 : 2])
      compare(
        step + ' SQL antal nya verifikationer',
        scalar('select count(*) from journal_entries where ' + scope) - before,
        1,
      )
      compare(
        step + ' SQL betalningskoppling',
        scalar(
          'select count(*) from ' +
            payment +
            ' where ' +
            scope +
            ' and ' +
            fk +
            "='" +
            id +
            "' and transaction_id='" +
            ids[i] +
            "' and journal_entry_id='" +
            entry +
            "' and amount=" +
            Math.abs(amounts[i]),
        ),
        1,
      )
      compare(
        step + ' SQL banklänk',
        scalar(
          'select count(*) from transactions where ' +
            scope +
            ' and ' +
            fk +
            "='" +
            id +
            "' and id='" +
            ids[i] +
            "' and journal_entry_id='" +
            entry +
            "'",
        ),
        1,
      )
      compare(
        step + ' SQL bokfört på bank och motkonto',
        sql(
          "select sum(debit_amount-credit_amount) filter(where account_number='1930'),sum(debit_amount-credit_amount) filter(where account_number='" +
            (vendor ? '2440' : '1510') +
            "') from journal_entry_lines where journal_entry_id in(select id from journal_entries where " +
            scope +
            " and id='" +
            entry +
            "' and status='posted')",
        )
          .split('|')
          .map(Number),
        [amounts[i], -amounts[i]],
      )
    }
  }
})
