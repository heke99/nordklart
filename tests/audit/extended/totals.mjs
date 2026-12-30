import { run, sql, fixture } from './local.mjs'
const { company, period } = fixture
const base = '/api/bookkeeping/account-totals?from=1930&to=1930&group_by=month'
await run('totals', async ({ check }) => {
  for (const year of ['2025', '2026']) {
    const [debit, credit] = sql(
      `select sum(l.debit_amount),sum(l.credit_amount) from journal_entries e join journal_entry_lines l on e.id=l.journal_entry_id where e.company_id='${company}' and e.status='posted' and l.account_number='1930' and e.entry_date between '${year}-01-01' and '${year}-12-31'`,
    )
      .split('|')
      .map(Number)
    await check(
      'account.' + year,
      base + '&date_from=' + year + '-01-01&date_to=' + year + '-12-31',
      'GET',
      undefined,
      (r) => [
        r.json.totals[0].debit,
        r.json.totals[0].credit,
        r.json.monthly.reduce((n, x) => n + x.debit, 0),
      ],
      [debit, credit, debit],
    )
  }
  const counts = sql(
    `select count(distinct e.id),count(*) from journal_entries e join journal_entry_lines l on e.id=l.journal_entry_id where e.company_id='${company}' and e.fiscal_period_id='${period}' and e.status in ('posted','reversed')`,
  )
    .split('|')
    .map(Number)
  const x = await check(
    'export.sie.large-previous',
    '/api/reports/sie-export?period_id=' + period,
    'GET',
    undefined,
    (r) =>
      ['VER', 'TRANS'].map(
        (s) => [...r.bytes.toString('latin1').matchAll(new RegExp('^\\s*#' + s + '\\s', 'gm'))].length,
      ),
    counts,
  )
  console.log(x.ms)
})
