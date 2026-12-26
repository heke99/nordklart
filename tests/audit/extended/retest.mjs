import { run, sql, fixture, uuid } from './local.mjs'
const where = "company_id='" + fixture.company + "'"
await run('retest', async ({ check, record }) => {
  const s = '/api/suppliers'
  const sup = await check(
    'supplier.new',
    s,
    'POST',
    { supplier_type: 'swedish_business', name: 'Lab supplier' },
    (r) => r.http,
    200,
  )
  if (sup.json?.data?.id) {
    const c = s + '/' + uuid(sup.json.data.id)
    await check(
      'supplier.edit',
      c,
      'PUT',
      { name: 'Lab change', supplier_type: 'swedish_business' },
      (r) => r.json?.data?.name,
      'Lab change',
    )
    await check('supplier.get', c, 'GET', undefined, (r) => r.json?.data?.name, 'Lab change')
    await check('supplier.delete', c, 'DELETE', undefined, (r) => r.http < 300, true)
  }
  const inactive = sql(
    'select count(*) from articles where ' + where + " and not active and name='Lab updated'",
  )
  record({
    id: 'article.inactive',
    expected: 1,
    actual: Number(inactive),
    status: inactive === '1' ? 'PASS' : 'FAIL',
  })
  const count = sql('select count(*) from employees where ' + where + " and is_active and first_name='Lab'")
  record({
    id: 'employee.active',
    expected: 1,
    actual: Number(count),
    status: count === '1' ? 'PASS' : 'FAIL',
  })
  sql("update company_settings set phone='0000000000' where " + where)
  const id = uuid(sql('select id from salary_runs where ' + where + ' and period_month=4'))
  await check(
    'agi.complete',
    '/api/salary/runs/' + id + '/agi/xml',
    'GET',
    undefined,
    (r) => [r.http, /xml/.test(r.type), r.bytes.includes('20000'), r.bytes.includes('6000')],
    [200, true, true, true],
  )
})
