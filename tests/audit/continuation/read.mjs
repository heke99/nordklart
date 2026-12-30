import { roundOre, sumOre } from '../../../lib/money.ts'
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { root, integration, item } from './client.mjs'
import { folder, template, fixture, sql } from './suite.mjs'
const { company, period } = fixture
const scopes = [
  'companies',
  'articles',
  'customers',
  'invoices',
  'suppliers',
  'transactions',
  'reports',
  'payroll',
  'documents',
  'events',
  'webhook_events',
  'bank',
  'audit',
  'compliance',
  'year_end',
  'tax',
  'bankgiro',
  'financing',
].map((s) => s + ':read')
scopes.push('webhooks:manage')
const path = (p) => (p.startsWith('/api/v1/') ? p : root + (p ? '/' + p : ''))
const checks = []
const bodies = []
const ids = {
  customers: item('customers', "name='Kund 0001'"),
  invoices: item('invoices', "notes='Lab sale control'"),
  suppliers: item('suppliers', "name='Audit suppliers'"),
  'supplier-invoices': item('supplier_invoices', "supplier_invoice_number='Audit-2026-01'"),
  articles: item('articles', "name='Audit articles'"),
  employees: item('employees', 'id in (select employee_id from salary_run_employees)'),
  'salary-runs': item('salary_runs', 'period_month=4 and period_year=2026'),
  'journal-entries': item('journal_entries', "description='Audit reference 125'"),
  transactions: item('transactions', 'amount=-75'),
}
const queries = {
  'journal-entries': { fiscal_period_id: period },
  'compliance/check': { type: 'voucher_gaps', fiscal_period_id: period },
  'reconciliation/bank/status': { date_from: '2026-01-01', date_to: '2026-12-26', account_number: '1930' },
  'reports/vat-declaration': { year: 2026, period_type: 'yearly', period: 1 },
  'reports/avgifter-basis': { year: 2026 },
  'reports/vacation-liability': { year: 2026 },
  'reports/salary-journal': { year: 2026, month_from: 4, month_to: 4 },
  'reports/general-ledger': { period_id: period, account_from: '3001', account_to: '3001' },
  'reports/ar-ledger': { as_of_date: '2026-12-26' },
  'reports/supplier-ledger': { as_of_date: '2026-12-26' },
}
const routeNames = [
  '/api/v1/health',
  '/api/v1/companies',
  '',
  'accounts',
  'articles',
  'audit-logs',
  'bank-connections',
  'bankgiro-applications',
  'compliance/check',
  'customers',
  'documents',
  'employees',
  'events',
  'fiscal-periods',
  'invoice-financing/applications',
  'invoices',
  'journal-entries',
  'reconciliation/bank/status',
  'salary-runs',
  'supplier-invoices',
  'suppliers',
  'tax-submissions',
  'transactions',
  'webhook-events',
  'webhooks',
  'year-end/projects',
]
const reports = [
  'ar-ledger',
  'avgifter-basis',
  'balance-sheet',
  'continuity-check',
  'general-ledger',
  'income-statement',
  'journal-register',
  'monthly-breakdown',
  'salary-journal',
  'sie-export',
  'supplier-ledger',
  'trial-balance',
  'vacation-liability',
  'vat-declaration',
]
await integration('read', scopes, async ({ call, compare }) => {
  const spec = await call(
    'Läs den lokala API-beskrivningen',
    '/api/v1/openapi.json',
    'GET',
    undefined,
    (r) => r.json?.openapi?.startsWith('3.1'),
    true,
  )
  async function get(name, predicate, expect = [200, true, true]) {
    const params = queries[name] ?? (name.startsWith('reports/') ? { period_id: period } : null)
    const url = path(name) + (params ? '?' + new URLSearchParams(params) : '')
    const route = template('GET', url)
    const r = await call(
      'Läs ' + route,
      url,
      'GET',
      undefined,
      predicate ?? ((r) => [r.http, r.meta, r.json?.data != null]),
      expect,
    )
    if (!r) return
    const doc = spec?.json?.paths?.[route.replaceAll('[', '{').replaceAll(']', '}')]?.get
    const response = doc?.responses?.[r.http]
    const schema = response?.content?.[r.type]?.schema
    checks.push({
      route,
      http: r.http,
      type: r.type,
      meta: r.meta,
      documented: !!response,
      content: !!response?.content?.[r.type],
      kind: Array.isArray(r.json?.data) ? 'lista' : r.json?.data ? 'objekt' : r.json ? 'fel' : 'fil',
    })
    bodies.push([schema ?? {}, r.json ?? {}])
    if (r.http !== 200) console.log('Avvikande svar', route, r.http, r.code)
    return r
  }
  for (const key of routeNames) {
    const r =
      key === 'bankgiro-applications'
        ? await get(key, (r) => [r.http, r.code], [403, 'FORBIDDEN'])
        : await get(key)
    if (!r?.json?.data) continue
    const d = r.json.data
    if (key === 'accounts')
      compare(
        'Aktiva konton mot SQL',
        d.accounts?.length,
        Number(sql(`select count(*) from chart_of_accounts where company_id='${company}' and is_active`)),
      )
    if (key === 'reconciliation/bank/status')
      compare(
        'Konto 1930 mot tidigare SQL-prov',
        [d.gl_1930_balance, d.gl_1930_period_movement],
        [-46000, -46125],
      )
    if (key === '') compare('Rätt syntetiskt bolag', d.id === company, true)
  }
  for (const [name, id] of Object.entries(ids)) {
    const r = await get(name + '/' + id)
    if (r?.http === 200) compare('Kontroll av vald post i ' + name, r.json?.data?.id === id, true)
  }
  await get(
    'invoices/' + ids.invoices + '/pdf',
    (r) => [r.http, r.type, r.bytes.subarray(0, 5).toString() === '%PDF-'],
    [200, 'application/pdf', true],
  )
  for (const report of reports) {
    const file = report === 'sie-export'
    const r = file
      ? await get('reports/' + report, (r) => [r.http, r.bytes.includes(Buffer.from('#VER '))], [200, true])
      : await get('reports/' + report)
    if (r?.http !== 200) continue
    const d = r.json?.data
    if (report === 'general-ledger')
      compare(
        'Konto 3001 mot SQL och Excel',
        [
          d.accounts?.length,
          d.accounts?.[0]?.account_number,
          d.accounts?.[0]?.lines?.length,
          d.accounts?.[0]?.total_debit,
          d.accounts?.[0]?.total_credit,
        ],
        [1, '3001', 127, 100, 12700],
      )
    if (report === 'trial-balance') {
      const sums = sql(
        `select l.account_number, sum(debit_amount), sum(credit_amount) from journal_entries e join journal_entry_lines l on e.id=l.journal_entry_id where e.fiscal_period_id='${period}' and e.company_id='${company}' and e.status in ('posted','reversed') group by 1 order by 1`,
      )
        .split('\n')
        .map((line) => line.split('|'))
      const rows = d.rows ?? []
      compare(
        'Saldobalansens periodrader mot SQL',
        [
          rows.length,
          rows.every(
            (r, i) =>
              r.account_number === sums[i]?.[0] &&
              r.period_debit === Number(sums[i][1]) &&
              r.period_credit === Number(sums[i][2]),
          ),
        ],
        [sums.length, true],
      )
      const periodTotal = (k) => sumOre(rows.map((r) => r['period_' + k]))
      compare('Perioden balanserar', [periodTotal('debit'), periodTotal('credit')], [218563.08, 218563.08])
      const prior = Number(
        sql(
          `select sum(l.debit_amount-l.credit_amount) from journal_entries e join journal_entry_lines l on e.id=l.journal_entry_id where e.entry_date<'2026-01-01' and e.company_id='${company}' and e.status in ('posted','reversed') and left(l.account_number,1) in ('1','2')`,
        ),
      )
      compare(
        'Utgående differens mot ingående i öppet år',
        [d.isBalanced, roundOre(d.totalDebit - d.totalCredit)],
        [prior === 0, prior],
      )
      compare(
        'Saldobalansen har dokumenterade fält per rad',
        rows.every((r) => ['account', 'opening_balance', 'closing_balance'].every((key) => key in r)),
        true,
      )
    }
  }
  // Raw response content is not persisted. An open schema cannot count as a pass.
  const status = JSON.parse(
    execFileSync('python3', [fileURLToPath(new URL('./schema.py', import.meta.url))], {
      input: JSON.stringify(bodies),
      encoding: 'utf8',
    }),
  )
  for (const [i, row] of checks.entries()) {
    const [outer, inner] = status[i]
    row.outer = row.http === 200 && row.kind !== 'fil' ? outer : 'N/A'
    row.inner = row.http === 200 && row.kind !== 'fil' ? inner : 'N/A'
  }
  writeFileSync(folder + '/schema.json', JSON.stringify(checks, null, 2) + '\n')
})
