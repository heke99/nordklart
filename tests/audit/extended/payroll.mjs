import { read } from '../inventory.mjs'
import { run, sql, fixture, uuid } from './local.mjs'
const { company } = fixture
// Use the application's own synthetic, checksum-valid test example. Do not retain it in evidence.
const personnummer = read('lib/salary/__tests__/personnummer.test.ts').match(
  /validatePersonnummer\('(\d{12})'\)/,
)?.[1]
if (!personnummer || !process.env.PERSONNUMMER_ENCRYPTION_KEY) throw Error('Missing local payroll fixture')
await run('payroll', async ({ check, record }) => {
  const people = '/api/salary/employees',
    runs = '/api/salary/runs'
  const body = {
    first_name: 'Lab',
    last_name: 'Lön',
    personnummer,
    employment_start: '2026-01-01',
    monthly_salary: 20000,
    is_sidoinkomst: true,
    clearing_number: '0000',
    bank_account_number: '0000000000',
    email: 'labpayroll@audit.example.org',
  }
  await check('employee.validation', people, 'POST', { ...body, monthly_salary: 0 }, (r) => r.http, 400)
  const employee = await check('employee.create', people, 'POST', body, (r) => r.http, 201)
  const emp = employee.json?.data?.id
  if (!emp) return
  uuid(emp)
  await check(
    'employee.read',
    people + '/' + emp,
    'GET',
    undefined,
    (r) => [Number(r.json?.data?.monthly_salary), r.json?.data?.personnummer !== personnummer],
    [20000, true],
  )
  await check('employee.duplicate', people, 'POST', body, (r) => r.http, 409)
  const payload = { period_year: 2026, period_month: 4, payment_date: '2026-04-24' }
  const created = await check('run.create', runs, 'POST', payload, (r) => r.json?.data?.status, 'draft')
  if (!created.json?.data?.id) return
  const id = uuid(created.json.data.id),
    path = runs + '/' + id
  await check('run.duplicate', runs, 'POST', payload, (r) => r.http, 409)
  await check('run.add', path + '/employees', 'POST', { employee_id: emp }, (r) => r.http, 201)
  await check('run.add.again', path + '/employees', 'POST', { employee_id: emp }, (r) => r.http, 409)
  const salary = (r) => ['total_gross', 'total_tax', 'total_net'].map((k) => Number(r.json?.data?.[k]))
  const calc = await check('run.calculate', path + '/calculate', 'POST', {}, salary, [20000, 6000, 14000])
  if (!calc.json?.data) return
  await check('run.repeat', path + '/calculate', 'POST', {}, salary, [20000, 6000, 14000])
  for (const [step, expected] of [
    ['review', 'review'],
    ['approve', 'approved'],
    ['paid', 'paid'],
    ['book', 'booked'],
  ]) {
    const x = await check('run.' + step, path + '/' + step, 'POST', {}, (r) => r.json?.data?.status, expected)
    if (!x.http || x.http >= 400) break
  }
  await check('run.detail', path + '/employees/' + emp, 'GET', undefined, (r) => r.http, 200)
  await check(
    'run.pdf',
    path + '/payslips/' + emp + '/pdf',
    'GET',
    undefined,
    (r) => r.bytes.subarray(0, 5).toString(),
    '%PDF-',
  )
  await check('run.agi', path + '/agi/xml', 'GET', undefined, (r) => [r.http, r.code], [
    400,
    'AGI_INCOMPLETE_DATA',
  ])
  const values = sql(
    `select total_gross,total_tax,total_net,(select count(*) from salary_run_employees where salary_run_id='${id}'),salary_entry_id is not null from salary_runs where company_id='${company}' and id='${id}'`,
  ).split('|')
  const actual = [...values.slice(0, 4).map(Number), values[4] === 't']
  record({
    id: 'payroll.sql',
    actual,
    expected: [20000, 6000, 14000, 1, true],
    status: JSON.stringify(actual) === '[20000,6000,14000,1,true]' ? 'PASS' : 'FAIL',
  })
})
