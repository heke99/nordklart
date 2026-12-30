import { sql, run, fixture, uuid } from './local.mjs'
const { company } = fixture
const where = "company_id='" + company + "'"
const customer = uuid(sql('select id from customers where ' + where + " and name='Kund 0001'"))
await run('systems', async ({ check, record }) => {
  for (const [name, body] of [
    ['articles', { price_excl_vat: 125 }],
    ['suppliers', { supplier_type: 'swedish_business' }],
  ]) {
    const prefix = '/api/' + name
    const created = await check(
      name + '.create',
      prefix,
      'POST',
      { ...body, name: 'Lab record' },
      (r) => r.json?.data?.name,
      'Lab record',
    )
    const id = created.json?.data?.id
    if (!id) continue
    const path = prefix + '/' + uuid(id)
    await check(
      name + '.change',
      path,
      name === 'suppliers' ? 'PUT' : 'PATCH',
      { name: 'Lab updated' },
      (r) => r.json?.data?.name,
      'Lab updated',
    )
    await check(name + '.read', path, 'GET', undefined, (r) => r.json?.data?.name, 'Lab updated')
    await check(name + '.remove', path, 'DELETE', undefined, (r) => r.http < 300, true)
    const n = Number(
      sql(
        `select count(*) from ${name} where ${where} and id='${id}' ${name === 'articles' ? 'and active' : ''}`,
      ),
    )
    record({ id: name + '.removed.sql', actual: n, expected: 0, status: n === 0 ? 'PASS' : 'FAIL' })
  }
  const payload = {
    name: 'Lab maskin',
    category: 'equipment',
    acquisition_date: '2026-01-01',
    acquisition_cost: 60000,
    useful_life_months: 60,
    depreciation_method: 'linear',
  }
  await check('assets.zero', '/api/assets', 'POST', { ...payload, acquisition_cost: 0 }, (r) => r.http, 400)
  const asset = await check(
    'assets.save',
    '/api/assets',
    'POST',
    payload,
    (r) => Number(r.json?.data?.acquisition_cost),
    60000,
  )
  if (asset.json?.data?.id) {
    const path = '/api/assets/' + uuid(asset.json.data.id)
    await check('assets.get', path, 'GET', undefined, (r) => Number(r.json?.data?.useful_life_months), 60)
    await check(
      'assets.update',
      path,
      'PATCH',
      { name: 'Lab inventarie' },
      (r) => r.json?.data?.name,
      'Lab inventarie',
    )
  }
  const recur = '/api/invoices/recurring'
  const schedule = {
    name: 'Lab schema',
    customer_id: customer,
    day_of_month: 31,
    interval_months: 1,
    start_date: '2027-01-01',
    auto_send: false,
    items: [{ description: 'Test', quantity: 1, unit_price: 100, vat_rate: 25 }],
  }
  await check('recurring.day32', recur, 'POST', { ...schedule, day_of_month: 32 }, (r) => r.http, 400)
  const saved = await check('recurring.save', recur, 'POST', schedule, (r) => r.json?.data?.items?.length, 1)
  if (saved.json?.data?.id) {
    const path = recur + '/' + uuid(saved.json.data.id)
    await check(
      'recurring.edit',
      path,
      'PATCH',
      { name: 'Lab uppdaterat' },
      (r) => r.json?.data?.name,
      'Lab uppdaterat',
    )
    await check(
      'recurring.read',
      path,
      'GET',
      undefined,
      (r) => [r.json?.data?.name, r.json?.data?.auto_send],
      ['Lab uppdaterat', false],
    )
  }
  sql(`INSERT INTO cash_accounts(company_id,currency,ledger_account,name,is_primary,source) SELECT '${company}','SEK','1930','Lab bank',true,'manual'
  where not exists(select 1 from cash_accounts where ${where} and ledger_account='1930');`)
  await check(
    'bank.registered',
    '/api/reconciliation/bank/unmatched-entries?date_from=2026-01-01&date_to=2026-12-31',
    'GET',
    undefined,
    (r) => r.http,
    200,
  )
  const posting = {
    fiscal_period_id: fixture.period,
    entry_date: '2026-03-01',
    description: 'Lab imbalance',
    lines: [
      { account_number: '1930', debit_amount: 1 },
      { account_number: '3001', credit_amount: 2 },
    ],
  }
  await check(
    'journal.unbalanced',
    '/api/bookkeeping/journal-entries',
    'POST',
    posting,
    (r) => r.http >= 400 && r.http < 500,
    true,
  )
  const rows = Number(
    sql(
      `select count(*) from journal_entries where ${where} and description='Lab imbalance' and status='posted'`,
    ),
  )
  record({ id: 'journal.unbalanced.sql', actual: rows, expected: 0, status: rows === 0 ? 'PASS' : 'FAIL' })
})
