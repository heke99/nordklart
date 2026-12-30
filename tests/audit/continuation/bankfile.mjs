// Local v1 CSV import with a distinct synthetic reference per bank transaction.
import { randomUUID, randomInt } from 'node:crypto'
import { fixture, sql, uuid } from './suite.mjs'
import { root, integration } from './client.mjs'
const scope = "company_id='" + fixture.company + "'"
const tag = 'LBF' + randomUUID().replaceAll('-', '').slice(0, 12)
const day =
  sql(`select d::date from generate_series(date '2026-02-01',date '2026-11-30',interval '1 day') as d
 where not exists(select 1 from transactions where ${scope} and date=d::date)
 and not exists(select 1 from journal_entries where ${scope} and entry_date=d::date)
 order by random() limit 1`)
if (
  !/^2026-\d\d-\d\d$/.test(day) ||
  Number(sql('select count(*) from webhooks')) ||
  Number(sql('select count(*) from webhook_endpoints'))
)
  throw Error('Fresh fixture required')
const amount = randomInt(1100, 1390)
const values = [1, 2, 3, 4].map((i) => -(amount + i * 7 + i / 100))
const lines = values.map((v, i) =>
  [
    day,
    day,
    65021 + i,
    tag + i,
    v.toFixed(2).replace('.', ','),
    (80000 + values.slice(0, i + 1).reduce((a, b) => a + b, 0)).toFixed(2).replace('.', ','),
  ].join(';'),
)
const txFilter = scope + " and date='" + day + "' and description like '" + tag + "%'"
const stats = () =>
  sql(
    'select count(*),count(distinct description),sum(amount),count(journal_entry_id) from transactions where ' +
      txFilter,
  )
    .split('|')
    .map(Number)
const total = values.reduce((s, n) => s + Math.round(n * 100), 0) / 100
const checkSum = (id) =>
  sql(`select coalesce(sum(debit_amount-credit_amount) filter(where account_number='1930'),0),coalesce(sum(debit_amount-credit_amount) filter(where account_number='6110'),0)
 from journal_entry_lines where journal_entry_id in(select id from journal_entries where ${scope} and (source_id='${uuid(id)}' or reverses_id in(select id from journal_entries where ${scope} and source_id='${uuid(id)}')) and status in('posted','reversed'))`)
    .split('|')
    .map(Number)
const data = (r) => r?.json?.data
const post = root + '/transactions'
const rejected = (r) => r.http >= 400 && r.http < 500
await integration(
  'bankfile',
  ['transactions:write', 'operations:read'],
  async ({ call, compare, blocked }) => {
    const upload = async (label, rows, newCount, repeatCount) => {
      const f = new FormData()
      f.set(
        'file',
        new Blob(
          [['Bokföringsdag;Valutadag;Verifikationsnummer;Text;Belopp;Saldo', ...rows].join('\r\n') + '\r\n'],
          { type: 'text/csv' },
        ),
        'local.csv',
      )
      f.set('settlement_account', '1930')
      const op = await call(
        label + ' ta emot bankfil',
        root + '/imports/bank?format=seb',
        'POST',
        f,
        (r) => [r.http, data(r)?.type, !!data(r)?.operation_id, r.code ?? null],
        [202, 'import.bank', true, null],
      )
      if (!data(op)?.operation_id) return blocked(label, 'Inget operationsnummer')
      const url = '/api/v1/operations/' + uuid(data(op).operation_id)
      compare(label + ' rätt sökväg för uppföljning', data(op)?.poll_url === url, true)
      await call(
        label + ' läs slutresultat',
        url,
        'GET',
        undefined,
        (r) => [
          r.http,
          data(r)?.status,
          data(r)?.result?.transactions_imported,
          data(r)?.result?.transactions_duplicates,
          !!data(r)?.completed_at,
        ],
        [200, 'succeeded', newCount, repeatCount, true],
      )
    }
    await upload('Första filen', lines, 4, 0)
    compare('SQL antal, unika referenser, total och bokningar', stats(), [4, 4, total, 0])
    if (stats()[0] !== 4 || stats()[2] !== total || stats()[3] !== 0)
      return blocked('Bank till bokföring', 'Fel ingångsvärden från import')
    const ids = values.map((v, i) =>
      uuid(
        sql(
          'select id from transactions where ' +
            txFilter +
            " and description='" +
            tag +
            i +
            "' and amount=" +
            v,
        ),
      ),
    )
    await upload('Samma fil igen', lines, 0, 4)
    compare('SQL identisk fil ändrar ingenting', stats(), [4, 4, total, 0])
    const tx = (i, s) => post + '/' + ids[i] + '/' + s
    const cat = {
      is_business: true,
      category: 'expense_office',
      account_override: '6110',
      vat_treatment: 'exempt',
    }
    const first = await call(
      'Kategorisera första raden',
      tx(0, 'categorize'),
      'POST',
      cat,
      (r) => [r.http, data(r)?.journal_entry_created, !!data(r)?.journal_entry_id],
      [200, true, true],
    )
    const entry = data(first)?.journal_entry_id
    if (entry) {
      compare('Bokfört på rätt konton', checkSum(ids[0]), [values[0], -values[0]])
      await call(
        'Upprepa första kategoriseringen',
        tx(0, 'categorize'),
        'POST',
        cat,
        (r) => [r.http, data(r)?.already_had_journal_entry, data(r)?.journal_entry_id === entry],
        [200, true, true],
      )
      compare('SQL oförändrat efter omförsök', checkSum(ids[0]), [values[0], -values[0]])
      await call(
        'Ångra första kategoriseringen',
        tx(0, 'uncategorize'),
        'POST',
        {},
        (r) => [r.http, data(r)?.reversed_journal_entry_id === entry],
        [200, true],
      )
      compare(
        'SQL ursprunglig verifikation vänd',
        sql('select status from journal_entries where ' + scope + " and id='" + uuid(entry) + "'"),
        'reversed',
      )
      compare(
        'SQL första raden är åter öppen',
        Number(
          sql(
            'select count(*) from transactions where ' +
              txFilter +
              " and id='" +
              ids[0] +
              "' and is_business is null and category is null and journal_entry_id is null",
          ),
        ),
        1,
      )
      await call('Stoppa ännu en återföring', tx(0, 'uncategorize'), 'POST', {}, rejected, true)
      compare('SQL bokning och återföring tar ut varandra', checkSum(ids[0]), [0, 0])
    } else blocked('Återföring', 'Inget verifikationsnummer')
    const items = ids.map((transaction_id) => ({ transaction_id, categorization: cat }))
    const ref = randomUUID()
    for (const retry of [false, true]) {
      await call(
        retry ? 'Upprepa samma gruppreferens' : 'Bokför samtliga via gruppval',
        post + '/batch-categorize',
        'POST',
        { items },
        (r) => [
          r.http,
          r.replayed,
          data(r)?.summary?.succeeded,
          data(r)?.summary?.failed,
          data(r)?.results?.every((v, i) => v.ok && v.transaction_id === ids[i] && v.request_index === i),
        ],
        [200, retry, 4, 0, true],
        ref,
      )
      compare('SQL fyra länkade original', stats(), [4, 4, total, 4])
      for (const [i, id] of ids.entries())
        compare('SQL netto för rad ' + (i + 1), checkSum(id), [values[i], -values[i]])
    }
    await call(
      'Avstäm enbart provdagen',
      root + '/reconciliation/bank/run',
      'POST',
      { date_from: day, date_to: day, account_number: '1930' },
      (r) => [r.http, data(r)?.applied, data(r)?.errors],
      [200, 0, 0],
    )
    compare('SQL inga extra poster efter avstämning', stats(), [4, 4, total, 4])
    await upload('Samma bankrader i omvänd ordning', [...lines].reverse(), 0, 4)
    compare('SQL endast de fyra ursprungliga raderna efter omsortering', stats(), [4, 4, total, 4])
    await upload('Två rader i överlappande period', lines.slice(1, 3), 0, 2)
    compare('SQL varje ursprungsrad bara en gång även vid överlappning', stats(), [4, 4, total, 4])
    compare(
      'SQL bokfört belopp med återföring oavsett datum',
      ids.reduce((sum, id) => sum + Math.round(checkSum(id)[0] * 100), 0) / 100,
      total,
    )
    compare(
      'SQL bankdag och tillhörande rättelser tillsammans',
      Number(
        sql(
          `select coalesce(sum(debit_amount-credit_amount),0) from journal_entry_lines where account_number='1930' and journal_entry_id in(select id from journal_entries where ${scope} and (entry_date='${day}' or reverses_id in (select id from journal_entries where ${scope} and entry_date='${day}')) and status in ('posted','reversed'))`,
        ),
      ),
      total,
    )
  },
)
