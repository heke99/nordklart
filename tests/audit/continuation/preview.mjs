// Only the validation-only branch of the synthetic local finance API. Never commit.
import { fixture, sql } from './suite.mjs'
import { root, integration, item } from './client.mjs'
const { company, period } = fixture
const posted = item(
  'journal_entries',
  `status='posted' and source_type='manual' and fiscal_period_id='${period}'`,
)
const sale = item('invoices', "status='sent' and remaining_amount=125 and invoice_number like 'TXLAB%'")
const bill = item(
  'supplier_invoices',
  "status='registered' and currency='SEK' and supplier_invoice_number like 'TXLAB%'",
)
const draft = item('invoices', "status='draft' and moms_ruta is null")
const tableNames = ['invoices', 'supplier_invoices', 'journal_entries', 'transactions', 'salary_runs']
const snapshot = () =>
  tableNames.map((table) =>
    sql(`select count(*),sum(xmin::text::bigint) from ${table} where company_id='${company}'`),
  )
const day = '2026-04-15'
const lines = [
  { account_number: '6110', debit_amount: 100, credit_amount: 0 },
  { account_number: '1930', debit_amount: 0, credit_amount: 100 },
]
const entry = { entry_date: day, fiscal_period_id: period, description: 'Lab journal', lines }
const dates = { invoice_date: day, due_date: '2026-05-15', currency: 'SEK' }
const invoice = {
  ...dates,
  customer_id: item('customers', "name='Kund 0001'"),
  items: [{ description: 'Lab', unit: 'tim', quantity: 1, unit_price: 100 }],
}
const supplier = {
  ...dates,
  supplier_id: item('suppliers', "name='Audit suppliers'"),
  supplier_invoice_number: 'LabPreview',
  items: [{ account_number: '6110', description: 'Lab', amount: 100, vat_rate: 0.25 }],
}
const payment = { payment_date: day, amount: 50 }
const tx = {
  date: day,
  amount: -42.39,
  currency: 'SEK',
  description: 'Lab import',
  external_id: 'preview-lab-1',
}
const scopes = ['bookkeeping', 'payroll', 'suppliers', 'invoices', 'transactions'].map((s) => s + ':write')
await integration('preview', scopes, async ({ call, compare }) => {
  const initial = snapshot()
  async function preview(title, route, body, extract = () => [], expected = [], method = 'POST') {
    const r = await call(
      title,
      root + '/' + route + '?dry_run=true',
      method,
      body,
      (r) => {
        const v = r.json?.data?.preview
        return [r.http, r.preview, !!v, ...(v ? extract(v) : [r.code])]
      },
      [200, true, true, ...expected],
    )
    return r?.json?.data?.preview
  }
  const rejected = (title, value) =>
    call(
      title,
      root + '/journal-entries?dry_run=true',
      'POST',
      value,
      (r) => r.http >= 400 && r.http < 500,
      true,
    )
  await preview(
    'Balanserad verifikation',
    'journal-entries',
    entry,
    (v) => [v.totals.debit, v.totals.credit],
    [100, 100],
  )
  await rejected('Obalans ska avvisas', { ...entry, lines: [lines[0], { ...lines[1], credit_amount: 90 }] })
  compare(
    'Kontot saknas i labbet',
    sql(`select count(*) from chart_of_accounts where company_id='${company}' and account_number='9998'`),
    '0',
  )
  await rejected('Konto utanför kontoplanen ska avvisas enligt kontrakt', {
    ...entry,
    lines: [{ ...lines[0], account_number: '9998' }, lines[1]],
  })
  await rejected('Datum utanför vald period ska avvisas', { ...entry, entry_date: '2025-12-01' })
  const summary = (v) => [v.summary.succeeded, v.summary.failed]
  await preview(
    'Två verifikationer',
    'journal-entries/batch-create',
    { journal_entries: [entry, { ...entry, description: 'Lab journal B' }] },
    summary,
    [2, 0],
  )
  await preview('Rättelse', 'journal-entries/' + posted + '/correct', { lines })
  await preview('Storno', 'journal-entries/' + posted + '/reverse', { reversal_date: '2026-12-26' })
  await preview('Kundfaktura', 'invoices', invoice, (v) => [v.status, v.subtotal], ['draft', 100])
  await preview(
    'Fakturor i grupp',
    'invoices/bulk-create',
    { invoices: [invoice, { ...invoice, notes: 'Lab B' }] },
    summary,
    [2, 0],
  )
  await preview(
    'Ändra utkast',
    'invoices/' + draft,
    { notes: 'Lab' },
    (v) => [v.notes === 'Lab'],
    [true],
    'PATCH',
  )
  await call(
    'Stoppa utkast utan momsruta',
    root + '/invoices/' + draft + '/mark-sent?dry_run=true',
    'POST',
    {},
    (r) => [r.http, r.code, r.json?.error?.details?.field],
    [400, 'VALIDATION_ERROR', 'moms_ruta'],
  )
  const partial = (v) => [v.status, v.paid_amount, v.remaining_amount]
  await preview('Delbetalning kund 50 av 125', 'invoices/' + sale + '/mark-paid', payment, partial, [
    'partially_paid',
    50,
    75,
  ])
  await preview('Kreditera kund', 'invoices/' + sale + '/credit', {})
  await preview(
    'Leverantörsfaktura',
    'supplier-invoices',
    supplier,
    (v) => [v.subtotal, v.vat_amount, v.total],
    [100, 25, 125],
  )
  await preview(
    'Ändra leverantörsfaktura',
    'supplier-invoices/' + bill,
    { payment_reference: 'TEST' },
    (v) => [v.payment_reference === 'TEST'],
    [true],
    'PATCH',
  )
  await preview('Attest', 'supplier-invoices/' + bill + '/approve', {})
  await preview(
    'Delbetalning inköp 50 av 125',
    'supplier-invoices/' + bill + '/mark-paid',
    payment,
    partial,
    ['partially_paid', 50, 75],
  )
  await preview('Kreditera inköp', 'supplier-invoices/' + bill + '/credit', {})
  await preview(
    'Ny lönekörning',
    'salary-runs',
    { period_year: 2026, period_month: 5, payment_date: '2026-05-25' },
    (v) => [v.status],
    ['draft'],
  )
  const totals = (v) => [v.would_import, v.would_skip_duplicates]
  await preview('En ny bankrad', 'transactions/ingest', { transactions: [tx] }, totals, [1, 0])
  await preview(
    'Upprepat bank-id i samma fil',
    'transactions/ingest',
    { transactions: [tx, tx] },
    totals,
    [1, 1],
  )
  const current = snapshot()
  compare(
    'Oförändrade antal och radversioner i fem tabeller',
    initial.map((v, i) => v === current[i]),
    initial.map(() => true),
  )
})
