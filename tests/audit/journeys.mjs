import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { out, save } from './inventory.mjs'
const { PGHOST, PGPORT, PGDATABASE, PGUSER, NKPW } = process.env
if (
  PGHOST !== '127.0.0.1' ||
  PGPORT !== '58433' ||
  PGDATABASE !== 'postgres' ||
  PGUSER !== 'postgres' ||
  !NKPW
)
  throw Error('Local web fixture required')
const fixture = JSON.parse(readFileSync(out + '/fixture.json'))
const { company, period, previous } = fixture
const base = 'http://127.0.0.1:3420'
const sql = (query) =>
  execFileSync('psql', ['-X', '-Atq', '-v', 'ON_ERROR_STOP=1', '-c', query], { encoding: 'utf8' }).trim()
if (![company, period, previous].every((uuid) => /^[a-f0-9-]{36}$/i.test(uuid)))
  throw Error('Invalid test id')
if (sql(`select count(*) from companies where id='${company}' and name='Testbolag A'`) !== '1')
  throw Error('Synthetic fixture missing')
const records = []
const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {})
const ctx = await browser.newContext({ serviceWorkers: 'block' })
await ctx.route('**/*', (r) =>
  ['http://127.0.0.1:58431', base].includes(new URL(r.request().url()).origin) ? r.continue() : r.abort(),
)
const page = await ctx.newPage()
const phase = process.argv[2] || 'journeys'
if (!['journeys', 'correction', 'reports', 'purchase'].includes(phase)) throw Error('Unknown phase')
const write = () => save(phase + '.json', records)
async function check(id, path, expected, extract, body) {
  const row = {
    id,
    path: path.split('?')[0].replace(/[a-f0-9-]{36}/g, '[id]'),
    method: body ? 'POST' : 'GET',
    expected,
  }
  const start = Date.now()
  try {
    const response = await ctx.request.fetch(base + path, {
      method: row.method,
      data: body,
      maxRedirects: 0,
      timeout: 60000,
    })
    row.ms = Date.now() - start
    row.http = response.status()
    row.requestId = response.headers()['x-request-id']
    const parsed = (response.headers()['content-type'] || '').includes('json')
      ? await response.json()
      : await response.text()
    row.actual = extract(parsed)
    row.status =
      response.ok() && JSON.stringify(row.expected) === JSON.stringify(row.actual) ? 'PASS' : 'FAIL'
    if (!response.ok()) row.code = parsed?.error?.code
    return parsed.data
  } catch (e) {
    row.status = 'BLOCKED'
    row.reason = e.name
  } finally {
    records.push(row)
    write()
    console.log(id, row.http, row.status, row.actual)
  }
}
try {
  await page.goto(base + '/login')
  await page.locator('[name=email]').fill('owner@audit.example.org')
  await page.locator('[name=password]').fill(NKPW)
  await page.locator('form button[type=submit]').last().click()
  await page.waitForURL((u) => u.pathname !== '/login', { waitUntil: 'commit', timeout: 60000 })
  if (new URL(page.url()).pathname === '/villkor/godkann') {
    await page.getByRole('checkbox').first().click()
    await page
      .getByRole('button', { name: /godkänn|acceptera/i })
      .first()
      .click()
    await page.waitForURL((u) => u.pathname !== '/villkor/godkann', { waitUntil: 'commit' })
  }
  await page.close()
  if (phase === 'journeys') {
    for (const [table, prefix] of [
      ['customers', 'Kund'],
      ['suppliers', 'Leverantör'],
      ['articles', 'Artikel'],
    ]) {
      const count = Number(sql(`SELECT count(*) FROM ${table} WHERE company_id='${company}'`))
      await check(table + '.list', '/api/' + table, count, (p) => p.data?.length)
      await check(table + '.csv', '/api/export/' + table + '?format=csv', 1201, (p) =>
        typeof p === 'string' ? p.split(/\r?\n/).filter((s) => s.includes(prefix + ' ')).length : null,
      )
    }
    for (const [table, payload] of [
      ['suppliers', { supplier_type: 'swedish_business' }],
      ['articles', { price_excl_vat: 20 }],
    ]) {
      const name = 'Audit ' + table
      if (sql(`select count(*) from ${table} where company_id='${company}' and name='${name}'`) === '0')
        await check('create.' + table, '/api/' + table, name, (p) => p.data?.name, { ...payload, name })
      const count = sql(`select count(*) from ${table} where company_id='${company}' and name='${name}'`)
      records.push({
        id: table + '.persist',
        path: '/api/' + table,
        expected: 1,
        actual: Number(count),
        status: count === '1' ? 'PASS' : 'FAIL',
      })
    }
    const journal = '/api/bookkeeping/journal-entries'
    for (const related of [true, false]) {
      await check(
        'series.' + related,
        journal + '?period_id=' + period + '&series=B&limit=50&include_related=' + related,
        [60, 50],
        (p) => [p.count, p.data?.length],
      )
    }
    const lines = [
      { account_number: '1930', debit_amount: 125 },
      { account_number: '3001', credit_amount: 100 },
      { account_number: '2611', credit_amount: 25 },
    ]
    const label = 'Audit reference 125'
    const source = `from journal_entries where fiscal_period_id='${period}' and description='${label}'`
    if (sql('select count(*) ' + source) === '0') {
      await check('post', journal, 'posted', (p) => p.data?.status, {
        fiscal_period_id: period,
        entry_date: '2026-01-02',
        description: label,
        lines,
      })
    }
    const expected = sql(`select count(*) ${source} and status='posted'`)
    records.push({
      id: 'journal.persist',
      path: journal,
      expected: 1,
      actual: Number(expected),
      status: expected === '1' ? 'PASS' : 'FAIL',
    })
    for (const [id, n] of [
      [period, 121],
      [previous, 100000],
    ]) {
      if (!id || !/^[-a-f0-9]{36}$/.test(id)) continue
      for (const [report, field, amount] of [
        ['resultatrapport', 'net_result_current', 100],
        ['balansrapport', 'total_assets_ub', 125],
      ]) {
        const target = '/api/reports/' + report + '?period_id=' + id
        if (
          sql(`select count(*) from journal_entries where fiscal_period_id='${id}' and status='posted'`) !==
          String(n)
        ) {
          records.push({ id: report + n, path: target.split('?')[0], status: 'BLOCKED', reason: 'fixture' })
          continue
        }
        // The opening balance includes the previous year's cash when no explicit IB exists.
        const total = n === 121 && field === 'total_assets_ub' ? 100121 * 125 : amount * n
        await check(report + n, target, total, (p) => p.data?.[field])
      }
    }
    const name = 'Audit invoice customer'
    let customer = sql(`select id from customers where name='${name}' and company_id='${company}' limit 1`)
    if (!customer) {
      const c = await check('create.customer', '/api/customers', name, (p) => p.data?.name, {
        name,
        customer_type: 'swedish_business',
      })
      customer = c?.id
    }
    if (!customer) {
      records.push({
        id: 'new-customer-to-invoice',
        path: '/api/invoices',
        status: 'BLOCKED',
        reason: 'create.customer',
      })
      customer = sql(`select id from customers where name='Kund 0001' and company_id='${company}'`)
    }
    if (customer && /^[-a-f0-9]{36}$/.test(customer)) {
      let invoice = sql(
        `select id from invoices where customer_id='${customer}' and company_id='${company}' limit 1`,
      )
      if (!invoice) {
        const draft = await check('invoice.draft', '/api/invoices', 'draft', (p) => p.data?.status, {
          customer_id: customer,
          invoice_date: '2026-08-01',
          due_date: '2026-08-31',
          currency: 'SEK',
          save_as_draft: true,
          items: [{ description: 'Test 25%', quantity: 2, unit: 'st', unit_price: 50, vat_rate: 25 }],
        })
        invoice = draft?.id
      }
      if (invoice && /^[a-f0-9-]{36}$/.test(invoice)) {
        await check('invoice.read', '/api/invoices/' + invoice, ['draft', 125], (p) => [
          p.data?.status,
          Number(p.data?.total),
        ])
      }
    }
  } else if (phase === 'purchase') {
    const supplier_id = sql(
      `select id from suppliers where name='Audit suppliers' and company_id='${company}'`,
    )
    if (!/^[a-f0-9-]{36}$/.test(supplier_id)) throw Error('Missing supplier')
    const invoices = '/api/supplier-invoices'
    const number = 'Audit-2026-01'
    if (
      sql(
        `select count(*) from supplier_invoices where company_id='${company}' and supplier_invoice_number='${number}'`,
      ) !== '0'
    )
      throw Error('Purchase requires fresh fixture')
    sql(`INSERT INTO chart_of_accounts(user_id,company_id,account_number,account_name,account_class,account_type,normal_balance)
      select created_by,id,number,name_sv,class,kind,balance from companies cross join
      (values ('2440','Leverantörsskulder',2,'liability','credit'),('2641','Ingående moms',2,'liability','debit'),('6110','Kontorsmateriel',6,'expense','debit'))
      as data(number,name_sv,class,kind,balance) where id='${company}' ON CONFLICT(company_id,account_number) DO NOTHING`)
    const bill = await check(
      'purchase.register',
      invoices,
      ['registered', 125, 25],
      (p) => [p.data?.status, Number(p.data?.total), Number(p.data?.vat_amount)],
      {
        supplier_id,
        supplier_invoice_number: number,
        invoice_date: '2026-03-01',
        due_date: '2026-03-31',
        currency: 'SEK',
        items: [{ description: 'Kontorsmateriel', amount: 100, vat_rate: 0.25, account_number: '6110' }],
      },
    )
    if (bill?.id && /^[a-f0-9-]{36}$/.test(bill.id)) {
      const path = invoices + '/' + bill.id
      await check('purchase.approve', path + '/approve', 'approved', (p) => p.data?.status, {})
      const payments = [
        [50, '2026-03-10', 'partially_paid', 75],
        [75, '2026-03-15', 'paid', 0],
      ]
      for (const [amount, payment_date, status, remaining] of payments) {
        await check(
          'purchase.' + amount,
          path + '/mark-paid',
          [status, 125 - remaining, remaining],
          (p) => [p.status, Number(p.paid_amount), Number(p.remaining_amount)],
          { amount, payment_date, payment_account: '1930' },
        )
      }
      const actual =
        sql(`select count(distinct j.id),sum(l.debit_amount-l.credit_amount) filter(where account_number='1930'),
        sum(l.debit_amount-l.credit_amount) filter(where account_number='2440'),sum(l.debit_amount-l.credit_amount) filter(where account_number='2641'),
        sum(l.debit_amount-l.credit_amount) filter(where account_number='6110')
        from journal_entries j join journal_entry_lines l on l.journal_entry_id=j.id where j.company_id='${company}'
        and j.source_id='${bill.id}' and j.status='posted'`)
          .split('|')
          .map((v) => (v === '' ? null : Number(v)))
      records.push({
        id: 'purchase.sql',
        path: invoices,
        expected: [3, -125, 0, 25, 100],
        actual,
        status: JSON.stringify(actual) === '[3,-125,0,25,100]' ? 'PASS' : 'FAIL',
      })
      await check(
        'purchase.resultat',
        '/api/reports/resultatrapport?period_id=' + period,
        12200,
        (p) => p.data?.net_result_current,
      )
    }
  } else if (phase === 'reports') {
    for (let i = 1; i <= 3; i++) {
      await check(
        'resultat.' + i,
        '/api/reports/resultatrapport?period_id=' + period,
        12100,
        (p) => p.data?.net_result_current,
      )
      await check(
        'balans.' + i,
        '/api/reports/balansrapport?period_id=' + period,
        12515125,
        (p) => p.data?.total_assets_ub,
      )
      await check(
        'resultat.stor.' + i,
        '/api/reports/resultatrapport?period_id=' + previous,
        10000000,
        (p) => p.data?.net_result_current,
      )
      await check(
        'balans.stor.' + i,
        '/api/reports/balansrapport?period_id=' + previous,
        12500000,
        (p) => p.data?.total_assets_ub,
      )
    }
  } else if (phase === 'correction') {
    const journal = '/api/bookkeeping/journal-entries'
    const description = 'Audit storno 125 to 250'
    const lines = (n) => [
      { account_number: '1930', debit_amount: 125 * n },
      { account_number: '3001', credit_amount: 100 * n },
      { account_number: '2611', credit_amount: 25 * n },
    ]
    if (
      sql(
        `select count(*) from journal_entries where company_id='${company}' and description='${description}'`,
      ) !== '0'
    )
      throw Error('Correction requires fresh fixture')
    const entry = await check('create.original', journal, 'posted', (p) => p.data?.status, {
      description,
      entry_date: '2026-02-01',
      fiscal_period_id: period,
      lines: lines(1),
    })
    if (entry?.id && /^[a-f0-9-]{36}$/.test(entry.id)) {
      const path = journal + '/' + entry.id
      await check(
        'correction',
        path + '/correct',
        ['posted', 'posted'],
        (p) => [p.data?.reversal?.status, p.data?.corrected?.status],
        { lines: lines(2) },
      )
      await check('chain', path + '/chain', ['reversed', 2], (p) => [
        p.data?.entry?.status,
        p.data?.chain?.length,
      ])
      const query = `select count(distinct j.id), sum(l.debit_amount-l.credit_amount) filter(where account_number='1930'),
        sum(l.credit_amount-l.debit_amount) filter(where account_number='3001'),sum(l.credit_amount-l.debit_amount) filter(where account_number='2611')
        from journal_entries j join journal_entry_lines l on l.journal_entry_id=j.id where j.company_id='${company}'
        and (j.id='${entry.id}' or j.reverses_id='${entry.id}' or j.correction_of_id='${entry.id}')`
      const actual = sql(query).split('|').map(Number)
      records.push({
        id: 'storno.sql',
        path: journal + '/[id]',
        expected: [3, 250, 200, 50],
        actual,
        status: JSON.stringify(actual) === '[3,250,200,50]' ? 'PASS' : 'FAIL',
      })
      await check(
        'storno.resultat',
        '/api/reports/resultatrapport?period_id=' + period,
        12300,
        (p) => p.data?.net_result_current,
      )
      await check(
        'storno.balans',
        '/api/reports/balansrapport?period_id=' + period,
        12515375,
        (p) => p.data?.total_assets_ub,
      )
    }
  }
  await ctx.request.post(base + '/api/auth/logout', { maxRedirects: 0 })
} finally {
  write()
  await browser.close()
}
if (records.some((r) => r.status !== 'PASS')) process.exitCode = 1
