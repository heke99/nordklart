import { run, sql, fixture, uuid } from './local.mjs'
const { company, period, owner } = fixture
const base = '/api/bookkeeping/fiscal-periods/' + period
const where = "company_id='" + company + "'"
const asset = uuid(sql('select id from assets where ' + where + " and name='Lab inventarie'"))
sql(`insert into chart_of_accounts(user_id,company_id,account_number,account_name,account_class,account_type,normal_balance)
 values ('${owner}','${company}','1220','Inventarier',1,'asset','debit'),('${owner}','${company}','1229','Ack avskrivning',1,'asset','credit'),('${owner}','${company}','7832','Avskrivning',7,'expense','debit'),('${owner}','${company}','2990','Upplupet',2,'liability','credit')
 on conflict(company_id,account_number) do nothing;`)
await run('closing', async ({ check, record }) => {
  const journal = '/api/bookkeeping/journal-entries'
  const post = (name, date, amount) =>
    check(
      name,
      journal,
      'POST',
      {
        entry_date: date,
        fiscal_period_id: period,
        description: name,
        lines: [
          { account_number: '1220', debit_amount: amount },
          { account_number: '1930', credit_amount: amount },
        ],
      },
      (r) => r.json?.data?.status,
      'posted',
    )
  await post('Lab purchase 1', '2026-01-01', 60000)
  const before = Number(sql('select count(*) from journal_entries where ' + where))
  const staged = (r) => r.json?.data?.staged?.count
  const accrual = {
    items: [
      {
        kind: 'manual_accrued_expense',
        amount: 1200.25,
        expense_account: '6110',
        accrued_account: '2990',
        description: 'Lab upplupen kostnad',
      },
    ],
  }
  for (const [id, payload] of [
    ['depreciation', { asset_ids: [asset] }],
    ['accruals', accrual],
  ]) {
    const path = base + '/' + id
    for (const step of ['stage', 'repeat']) await check(id + '.' + step, path, 'POST', payload, staged, 1)
    await check(
      id + '.read',
      path,
      'GET',
      undefined,
      (r) => r.json?.data?.stagedAssetIds?.length ?? r.json?.data?.stagedAdjustments?.length,
      1,
    )
  }
  const after = Number(sql('select count(*) from journal_entries where ' + where))
  record({
    id: 'staged.not.posted',
    expected: 0,
    actual: after - before,
    status: before === after ? 'PASS' : 'FAIL',
  })
  const actual = sql(
    `select adjustment_group,count(*),sum((journal_lines->0->>'debit_amount')::numeric) from year_end_staged_adjustments where ${where} and fiscal_period_id='${period}' and status in ('approved','included_in_preview') group by 1 order by 1`,
  )
    .split('\n')
    .map((line) => line.split('|').slice(1).map(Number))
  const expected = [
    [1, 1200.25],
    [1, 12000],
  ]
  record({
    id: 'staged.amounts',
    actual,
    expected,
    status: JSON.stringify(actual) === JSON.stringify(expected) ? 'PASS' : 'FAIL',
  })
  const a = await check(
    'dispose.create',
    '/api/assets',
    'POST',
    {
      name: 'Lab avyttring',
      category: 'equipment',
      acquisition_date: '2026-05-01',
      acquisition_cost: 50000,
      useful_life_months: 60,
      depreciation_method: 'linear',
    },
    (r) => r.http,
    200,
  )
  if (!a.json?.data?.id) return
  const path = '/api/assets/' + uuid(a.json.data.id) + '/dispose'
  await post('Lab purchase 2', '2026-05-01', 50000)
  const body = {
    disposed_at: '2026-05-12',
    disposed_proceeds: 62500,
    proceeds_account: '1930',
    fiscal_period_id: period,
    proceeds_vat: 12500,
    vat_treatment: 'standard_25',
  }
  await check('dispose.wrong-vat', path, 'POST', { ...body, proceeds_vat: 10 }, (r) => r.http, 400)
  const sold = await check(
    'dispose.sell',
    path,
    'POST',
    body,
    (r) => [r.json?.data?.gain_or_loss, r.json?.data?.asset?.disposed_at],
    [0, '2026-05-12'],
  )
  if (sold.json?.data?.disposal_entry?.id) {
    const lines = sql(
      `select account_number,(debit_amount-credit_amount)::integer from journal_entry_lines where journal_entry_id='${uuid(sold.json.data.disposal_entry.id)}' order by 1`,
    ).split('\n')
    const target = ['1220|-50000', '1930|62500', '2611|-12500']
    record({
      id: 'dispose.sql',
      expected: target,
      actual: lines,
      status: JSON.stringify(lines) === JSON.stringify(target) ? 'PASS' : 'FAIL',
    })
    await check('dispose.again', path, 'POST', body, (r) => r.http >= 400 && r.http < 500, true)
  }
})
