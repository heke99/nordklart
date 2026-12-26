// Repeat against the exact four lab postings created by stock.mjs.
// A reduction followed by a restoration of the balance, no other periods change.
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
const state = () =>
  sql(`select count(distinct j.id) filter(where j.status='posted'),count(distinct j.id) filter(where j.status='draft'),coalesce(sum(l.debit_amount-l.credit_amount) filter(where account_number='1460' and j.status='posted'),0),coalesce(sum(l.debit_amount-l.credit_amount) filter(where account_number='4960' and j.status='posted'),0)
 from journal_entries j join journal_entry_lines l on l.journal_entry_id=j.id where j.company_id='${fixture.company}' and j.fiscal_period_id='${period}' and j.source_type='year_end_inventory'`)
    .split('|')
    .map(Number)
await suite('stockretry', async ({ check, compare, blocked }) => {
  const [n, drafts, dr, cr] = state()
  if (n !== 4 || dr !== 950 || cr !== -950) throw Error('Run after stock.mjs only')
  compare('Lagerutkast kvar vid separat omprov', drafts, 0)
  for (const [i, target] of [900, 950].entries()) {
    const atStart = state()
    const pair = await Promise.all(
      [1, 2].map((n) =>
        check(
          'Samtidigt försök ' + n + ' för lager ' + target,
          path,
          'POST',
          { counts: [{ account: '1460', cost: 1200, net_realizable_value: target, method: 'lowest_value' }] },
          (r) => [200, 201, 409].includes(r.http),
          true,
        ),
      ),
    )
    compare(
      'Ett nytt verifikat för lager ' + target,
      pair.filter((r) => r?.json?.data?.journal_entry?.id).length,
      1,
    )
    const [p, d, a, b] = state()
    compare('SQL ny justering, belopp 1460 och 4960', [p, a, b], [n + i + 1, target, -target])
    compare('Inga nya lagerutkast efter samtidiga försök', d - atStart[1], 0)
    await check(
      'Läs om lagervärde ' + target,
      path,
      'GET',
      undefined,
      (r) => [r.http, r.json?.data?.accounts?.find((a) => a.account === '1460')?.booked_balance],
      [200, target],
    )
    if (a !== target || b !== -target || p !== n + i + 1)
      return blocked('Nästa lagerjustering', 'Avvikande bokfört värde')
  }
})
