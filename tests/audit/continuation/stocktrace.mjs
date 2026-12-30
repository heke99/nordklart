// Confirm a final balance after two identical updates followed by ONE later count.
// This uses only 1460 / 4960 of the synthetic 2024 trial, after stockretry.
import { setTimeout as delay } from 'node:timers/promises'
import { fixture, sql, suite, uuid } from './suite.mjs'
const scope = "company_id='" + fixture.company + "'"
const period = uuid(
  sql(
    'select id from fiscal_periods where ' +
      scope +
      " and period_start='2024-01-01' and not is_closed and locked_at is null",
  ),
)
const path = '/api/bookkeeping/fiscal-periods/' + period + '/inventory'
const query = `select j.status,round(extract(epoch from (j.committed_at-j.created_at))),sum(l.debit_amount-l.credit_amount) filter(where account_number='1460'),sum(l.debit_amount-l.credit_amount) filter(where account_number='4960') from journal_entries j join journal_entry_lines l on l.journal_entry_id=j.id where j.company_id='${fixture.company}' and j.fiscal_period_id='${period}' and j.source_type='year_end_inventory' group by j.id order by j.voucher_number`
const state = () =>
  sql(query)
    .split('\n')
    .map((s) => s.split('|'))
const posted = (rows) => rows.filter((r) => r[0] === 'posted')
const draft = (rows) => rows.filter((r) => r[0] === 'draft').length
const sum = (rows) => posted(rows).reduce(([a, b], r) => [a + Number(r[2]), b + Number(r[3])], [0, 0])
await suite('stocktrace', async ({ check, compare, blocked }) => {
  const start = state(),
    before = posted(start).length
  if (sum(start)[0] !== 950 || before < 6 || before > 8) throw Error('Fresh stockretry result required')
  compare('Sex bokförda lagerrörelser efter två omprov och grundprov', before, 6)
  compare(
    'Rörelser på 1460 efter de första fyra i nummerordning',
    posted(start)
      .slice(4)
      .map((r) => Number(r[2])),
    [-50, 50],
  )
  compare('Föregående utkast avslutade', draft(start), 0)
  compare('Netto före separat kontroll', sum(start), [950, -950])
  if (draft(start)) return blocked('Ny inventering', 'Tidigare lagerutkast behandlas')
  const send = (name, target) =>
    check(
      name,
      path,
      'POST',
      { counts: [{ account: '1460', cost: 1200, net_realizable_value: target, method: 'lowest_value' }] },
      (r) => [200, 201, 409].includes(r.http),
      true,
    )
  const pair = Promise.all([
    send('Första inventering till 920', 920),
    send('Likadan inventering till 920', 920),
  ])
  let s
  for (let i = 0; i < 30; i++) {
    await delay(250)
    s = state()
    if (posted(s).length > before) break
  }
  compare('Ny inventering har sänkt värdet till 920', sum(s), [920, -920])
  if (sum(s)[0] !== 920) {
    await pair
    return blocked('Separat återgång', 'Felaktigt utgångsvärde')
  }
  const latest = await send('En enda senare inventering till 950', 950)
  compare('Senare inventering bekräftades', latest?.http, 201)
  await pair
  for (let i = 0; i < 10 && draft(state()); i++) await delay(1000)
  const end = state()
  compare(
    'Två nya rörelser i SQL',
    posted(end)
      .slice(before)
      .map((r) => Number(r[2])),
    [-30, 30],
  )
  compare('Inga nya utkast vid återläsning', draft(end), 0)
  compare('Slutsaldo i SQL stämmer med senast bekräftad inventering', sum(end), [950, -950])
  await check(
    'Senast bekräftade värde i lagerkortets API',
    path,
    'GET',
    undefined,
    (r) => [r.http, r.json?.data?.accounts?.find((a) => a.account === '1460')?.booked_balance],
    [200, 950],
  )
})
