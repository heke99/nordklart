// Follow-up to assets.mjs, after 2024 prechecks. Only in a fresh pgflow copy.
// Leave the new accounts and their entries together in the disposable history.
import { fixture, sql, suite, uuid } from './suite.mjs'
const { company } = fixture
const scope = "company_id='" + company + "'"
const period = uuid(
  sql(
    'select id from fiscal_periods where ' +
      scope +
      " and period_start='2024-01-01' and not is_closed and locked_at is null",
  ),
)
const path = '/api/bookkeeping/fiscal-periods/' + period + '/inventory'
const numbers = ['1460', '4960']
const absent = () =>
  numbers.filter(
    (n) => sql(`select count(*) from chart_of_accounts where ${scope} and account_number='${n}'`) === '0',
  )
const totals = () =>
  sql(`select count(distinct j.id),coalesce(sum(l.debit_amount-l.credit_amount) filter(where account_number='1460'),0),coalesce(sum(l.debit_amount-l.credit_amount) filter(where account_number='4960'),0)
 from journal_entries j join journal_entry_lines l on l.journal_entry_id=j.id where j.company_id='${company}' and j.fiscal_period_id='${period}' and j.source_type='year_end_inventory' and j.status='posted'`)
    .split('|')
    .map(Number)
await suite('stock', async ({ check, compare, blocked }) => {
  if (totals()[0] || absent().length !== 2) throw Error('Fresh stock fixture required')
  await check(
    'Aktivera lager och förändringskonto',
    '/api/bookkeeping/accounts/activate',
    'POST',
    { account_numbers: numbers },
    (r) => [r.http, r.json?.activated, r.json?.unknown?.length],
    [200, 2, 0],
  )
  compare('Båda provkontona upplagda', absent().length, 0)
  if (absent().length) return blocked('Lagerbokning efter aktivering', 'Saknade BAS-konton')
  const read = (title, v) =>
    check(
      title,
      path,
      'GET',
      undefined,
      (r) => [r.http, r.json?.data?.accounts?.find((a) => a.account === '1460')?.booked_balance],
      [200, v],
    )
  const post = (title, cost, nrv, expected, status, method = 'lowest_value') =>
    check(
      title,
      path,
      'POST',
      { counts: [{ account: '1460', cost, net_realizable_value: nrv, method }] },
      (r) => [r.http, r.json?.data?.valuations?.[0]?.value, !!r.json?.data?.journal_entry?.id],
      [status, expected, status === 201],
    )
  await read('Tomt lager vid start', 0)
  await post('Lägsta värdet för inköp 1200 och netto 950', 1200, 950, 950, 201)
  compare('SQL första inventeringen på 1460 och 4960', totals(), [1, 950, -950])
  await read('Återläs lagervärde', 950)
  await post('Upprepa samma inventering', 1200, 950, 950, 200)
  compare('SQL enbart första verifikationen', totals(), [1, 950, -950])
  await post('Ändra till 97 procent av 1000', 1000, null, 970, 201, 'alternative_97')
  compare('SQL justering med 20 kr', totals(), [2, 970, -970])
  await read('Återläs höjningen', 970)
  await post('Skriv ned till noll', 1200, 0, 0, 201)
  compare('SQL båda saldona noll', totals(), [3, 0, 0])
  await read('Återläs efter nedskrivning', 0)
  const out = await Promise.all(
    [1, 2].map((n) =>
      check(
        'Samtidig inventering ' + n,
        path,
        'POST',
        { counts: [{ account: '1460', cost: 1200, net_realizable_value: 950, method: 'lowest_value' }] },
        (r) => [200, 201, 409].includes(r.http),
        true,
      ),
    ),
  )
  compare(
    'Samtidiga inventeringar ger exakt en ny verifikation',
    out.filter((r) => r?.json?.data?.journal_entry?.id).length,
    1,
  )
  compare('SQL lager efter samtidiga försök', totals(), [4, 950, -950])
  await read('Återläs efter två försök', 950)
  compare(
    'SQL inga övergivna lagerutkast',
    Number(
      sql(
        `select count(*) from journal_entries where ${scope} and fiscal_period_id='${period}' and source_type='year_end_inventory' and status='draft'`,
      ),
    ),
    0,
  )
})
