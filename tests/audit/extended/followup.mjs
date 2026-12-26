import { run, sql, fixture, uuid } from './local.mjs'
const { company, period, previous } = fixture
const base = '/api/bookkeeping'
const fiscal = base + '/fiscal-periods/' + period
const posted = uuid(
  sql(
    "select id from journal_entries where company_id='" + company + "' and description='Audit reference 125'",
  ),
)
await run('followup', async ({ check, record }) => {
  const checks = [
    base + '/account-balances?accounts=1930,2611,3001&as_of=2026-03-31',
    base + '/account-totals?from=1930&to=3001&date_from=2026-01-01&date_to=2026-12-31',
    base + '/account-totals?from=1930&to=1930&date_from=2025-01-01&date_to=2025-12-31',
    base + '/fiscal-periods/period-status?date=2026-01-01',
    '/api/documents/counts?journal_entry_ids=' + posted,
    '/api/reports/periodisk-sammanstallning?year=2026&period=1&periodType=quarterly',
    '/api/reports/periodisk-sammanstallning/csv?year=2026&period=1&periodType=quarterly',
    '/api/reconciliation/bank/status?account_number=1930&date_from=2026-01-01&date_to=2026-12-31',
    '/api/reports/balance-sheet/pdf?period_id=' + previous,
    '/api/reports/balance-sheet/pdf?period_id=' + period,
    fiscal + '/arsredovisning/ixbrl',
    fiscal + '/arsredovisning/ixbrl/validate',
    '/api/reports/audit-trail?record_id=' + posted + '&format=csv',
  ]
  for (const [i, path] of checks.entries()) {
    await check('read-' + (i + 1), path)
  }
  const j = base + '/journal-entries?period_id=' + period + '&series=B&limit=20'
  for (const related of [false, true])
    await check(
      'series-' + related,
      j + '&include_related=' + related,
      'GET',
      undefined,
      (r) => [r.json?.count, r.json?.data?.length],
      [60, 20],
    )
  for (const resource of ['customers', 'articles', 'suppliers']) {
    const n = Number(sql('select count(*) from ' + resource + " where company_id='" + company + "'"))
    await check(resource + '.total', '/api/' + resource, 'GET', undefined, (r) => r.json?.data?.length, n)
  }
  const c = uuid(sql("select id from customers where name='Kund 0001' and company_id='" + company + "'"))
  await check(
    'customer.save',
    '/api/customers',
    'POST',
    { name: 'Lab 2', customer_type: 'swedish_business' },
    (r) => r.json?.data?.name === 'Lab 2',
    true,
  )
  await check(
    'invoice.save',
    '/api/invoices',
    'POST',
    {
      customer_id: c,
      invoice_date: '2026-08-01',
      due_date: '2026-08-31',
      currency: 'SEK',
      save_as_draft: true,
      items: [{ description: 'Test 25%', quantity: 2, unit: 'st', unit_price: 50, vat_rate: 25 }],
    },
    (r) => r.json?.data?.status,
    'draft',
  )
  const n = sql("select count(*) from invoices where company_id='" + company + "'")
  record({ id: 'invoices.saved', status: n === '1' ? 'PASS' : 'FAIL', expected: 1, actual: Number(n) })
})
