import { run, sql, fixture } from './local.mjs'
if (!/^\/tmp\/nk-restore\.[a-zA-Z0-9]+\/pg$/.test(sql('show data_directory')))
  throw Error('Requires the restored lab on the local port')
const { company, period } = fixture
const profit = Number(
  sql(
    `select sum(l.credit_amount-l.debit_amount) from journal_entries e join journal_entry_lines l on e.id=l.journal_entry_id where e.company_id='${company}' and e.fiscal_period_id='${period}' and e.status in ('posted','reversed') and l.account_number >= '3000'`,
  ),
)
const count = Number(sql(`select count(*) from invoices where company_id='${company}' and status='paid'`))
if (count < 2) throw Error('Expected completed synthetic sales')
await run('recovery', async ({ check }) => {
  await check(
    'restored.company',
    '/api/company/current',
    'GET',
    undefined,
    (r) => r.json?.companyId === company,
    true,
  )
  await check(
    'restored.invoices',
    '/api/invoices',
    'GET',
    undefined,
    (r) => r.json.data.filter((x) => x.status === 'paid' && Number(x.remaining_amount) === 0).length,
    count,
  )
  await check(
    'restored.payroll',
    '/api/salary/runs',
    'GET',
    undefined,
    (r) => r.json.data.map((x) => x.status),
    ['booked'],
  )
  await check(
    'restored.assets',
    '/api/assets',
    'GET',
    undefined,
    (r) => [r.json.data.length, r.json.data.filter((x) => x.disposed_at).length],
    [2, 1],
  )
  await check(
    'restored.profit',
    '/api/reports/resultatrapport?period_id=' + period,
    'GET',
    undefined,
    (r) => r.json.data.net_result_current,
    profit,
  )
})
