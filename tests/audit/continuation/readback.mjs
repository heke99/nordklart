// Fresh K2 fixture, two empty parties, exactly one sale. No filing or delivery.
import { suite, sql, uuid } from './suite.mjs'
import { makeK2 } from './k2lab.mjs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const { actor, owner, org, company, where } = await makeK2('labreadback', '556076')
const c = uuid(
  sql(
    "insert into customers(company_id,user_id,name,customer_type) values ('" +
      company +
      "','" +
      owner +
      "','Lab kund','swedish_business') returning id",
  ),
)
const s = uuid(
  sql(
    "insert into suppliers(company_id,user_id,name) values ('" +
      company +
      "','" +
      owner +
      "','Lab inköp') returning id",
  ),
)
await suite(
  'readback',
  async ({ check, compare, blocked }) => {
    const start = '2025-01-01',
      end = '2025-12-31'
    const f = await check(
      'Skapa ett separat år',
      '/api/bookkeeping/fiscal-periods',
      'POST',
      { name: 'Lab 2025', period_start: start, period_end: end },
      (r) => r.http,
      201,
    )
    if (!f?.json?.data?.id) return blocked('Rapportprov', 'Räkenskapsår saknas')
    const id = uuid(f.json.data.id)
    const line = (account_number, debit_amount, credit_amount) => ({
      account_number,
      debit_amount,
      credit_amount,
    })
    await check(
      'En försäljning med moms',
      '/api/bookkeeping/journal-entries',
      'POST',
      {
        fiscal_period_id: id,
        entry_date: '2025-03-01',
        voucher_series: 'L',
        description: 'Lab försäljning',
        source_type: 'manual',
        lines: [line('1930', 125, 0), line('3001', 0, 100), line('2611', 0, 25)],
      },
      (r) => r.http,
      200,
    )
    const balances = () =>
      sql(
        "select account_number||'='||round(sum(debit_amount-credit_amount)) from journal_entry_lines where journal_entry_id in(select id from journal_entries where " +
          where +
          " and status='posted') group by account_number order by account_number",
      ).split('\n')
    const expected = ['1930=125', '2611=-25', '3001=-100']
    compare('SQL belopp före alla läsningar', balances(), expected)
    const report = 'reports/'
    const fy = '?period_id=' + id + '&as_of_date=' + end
    const vat = '?fiscal_period_id=' + id + '&periodType=yearly&year=2025&period=1'
    const yr = '?year=2025'
    const roots = [
      'audit-trail',
      'bookkeeping/fiscal-periods/' + id + '/reopen',
      'bookkeeping/fix-cash-mismatch',
      'cash-accounts',
      'company/access-requests',
      'company/agency-links',
      'company/check-org-number?org_number=' + org,
      'company/members',
      'company',
      'documents/inbox-available',
      'events',
      'integrations/status',
      'invoices/next-number',
      'salary/tax-tables/status' + yr,
      'supplier-invoices',
      'team/members',
      'worklist/counts',
      ...[
        'ar-ledger/customer/' + c + '/invoices',
        'supplier-ledger/supplier/' + s + '/invoices',
        'audit-trail',
        'avgifter-basis' + yr,
        'periodisk-sammanstallning' + yr + '&periodType=quarterly&period=1',
        'salary-journal' + yr,
        'trial-balance/account/1930/sources?fiscal_period_id=' + id,
        'vacation-liability' + yr,
        'vat-declaration/rc-basis-gaps' + vat,
        'vat-declaration' + vat,
        'vat-declaration/ruta/10/sources' + vat,
        ...[
          'ar-ledger',
          'income-statement',
          'journal-register',
          'kassaflodesanalys',
          'kpi',
          'monthly-breakdown',
          'supplier-ledger',
        ].map((k) => k + fy),
        ...[
          'ar-ledger',
          'balance-sheet',
          'balansrapport',
          'general-ledger',
          'income-statement',
          'journal-register',
          'kpi',
          'monthly-breakdown',
          'resultatrapport',
          'supplier-ledger',
          'trial-balance',
        ].map((k) => k + '/xlsx' + fy),
        'salary-journal/xlsx' + yr,
        'vat-declaration/xlsx' + vat,
        ...['balansrapport', 'income-statement', 'kassaflodesanalys', 'resultatrapport'].map(
          (k) => k + '/pdf' + fy,
        ),
      ].map((p) => report + p),
    ]
    const auditCount = Number(sql('select count(*) from audit_log where ' + where))
    const noRows = (d) => [d.length]
    const ledger = (d) => [
      d.ledger.total_outstanding,
      d.reconciliation.difference,
      d.reconciliation.is_reconciled,
      d.reconciliation.as_of_date,
    ]
    const totals = (d) => [d.rows.length, Object.values(d.totals).every((v) => v === 0)]
    const tests = {
      'audit-trail': [(d) => [d.length, d.every((row) => row.company_id === company)], [auditCount, true]],
      'bookkeeping/fiscal-periods/ID/reopen': [noRows, [0]],
      'bookkeeping/fix-cash-mismatch': [(d) => [d.affected.length], [0]],
      'cash-accounts': [noRows, [0]],
      'company/access-requests': [noRows, [0]],
      'company/agency-links': [noRows, [0]],
      'company/check-org-number': [
        (d) => [d.exists, d.companies.length, d.accessRequestRequired],
        [true, 1, false],
      ],
      'company/members': [
        (d) => [d.members.length, d.members[0].role, d.canManage, d.invitations.length],
        [1, 'owner', true, 0],
      ],
      company: [(d) => [d.length, d[0].id === company, d[0].role], [1, true, 'owner']],
      'documents/inbox-available': [noRows, [0]],
      events: [
        (d) => [
          d.filter((x) => x.event_type === 'journal_entry.committed').length,
          d.find((x) => x.event_type === 'journal_entry.committed')?.data?.entry?.lines?.length,
        ],
        [1, 3],
      ],
      'integrations/status': [
        (d) => [
          d.bank.connections.length,
          d.skatteverket.connection_status,
          d.peppol.delivery_count,
          d.api.active_keys,
        ],
        [0, 'not_connected', 0, 0],
      ],
      'invoices/next-number': [(d) => [d.preview], ['001']],
      'salary/tax-tables/status': [
        (d) => [d.year, d.reachable === (d.source === 'api'), d.reachable || !!d.message],
        [2025, true, true],
      ],
      'supplier-invoices': [noRows, [0]],
      'team/members': [(d) => [d.hasTeam, d.ownsCompany, d.members.length], [false, true, 0]],
      'worklist/counts': [(d) => [d.total, d.counts.verifikat_missing_document], [1, 1]],
      'reports/ar-ledger/customer/ID/invoices': [(d) => [d.customer_id === c, d.lines.length], [true, 0]],
      'reports/supplier-ledger/supplier/ID/invoices': [
        (d) => [d.supplier_id === s, d.lines.length],
        [true, 0],
      ],
      'reports/audit-trail': [
        (d) => [d.length, d.every((row) => row.company_id === company)],
        [auditCount, true],
      ],
      'reports/avgifter-basis': [totals, [0, true]],
      'reports/periodisk-sammanstallning': [
        (d) => [d.period.end, d.rows.length, d.totals.grand],
        ['2025-03-31', 0, 0],
      ],
      'reports/salary-journal': [totals, [0, true]],
      'reports/trial-balance/account/1930/sources': [
        (d) => [d.lines.length, d.lines[0].debit, d.lines[0].credit],
        [1, 125, 0],
      ],
      'reports/vacation-liability': [totals, [0, true]],
      'reports/vat-declaration/rc-basis-gaps': [(d) => [d.gaps.length], [0]],
      'reports/vat-declaration': [(d) => [d.rutor.ruta05, d.rutor.ruta10, d.rutor.ruta49], [100, 25, 25]],
      'reports/vat-declaration/ruta/10/sources': [
        (d) => [d.ruta, d.lines.length, d.lines[0].credit],
        ['ruta10', 1, 25],
      ],
      'reports/ar-ledger': [ledger, [0, 0, true, end]],
      'reports/income-statement': [(d) => [d.total_revenue, d.total_expenses, d.net_result], [100, 0, 100]],
      'reports/journal-register': [
        (d) => [d.entries.length, d.entries[0].lines.length, d.total_debit, d.total_credit],
        [1, 3, 125, 125],
      ],
      'reports/kassaflodesanalys': [
        (d) => [d.total_cash_flow, d.reconciliation.closing_cash_1xxx, d.reconciliation.is_reconciled],
        [125, 125, true],
      ],
      'reports/kpi': [(d) => [d.netResult, d.cashPosition, d.vatLiability], [100, 125, 25]],
      'reports/monthly-breakdown': [
        (d) => [d.months.length, d.months[2].net, d.months.reduce((sum, m) => sum + m.net, 0)],
        [12, 100, 100],
      ],
      'reports/supplier-ledger': [ledger, [0, 0, true, end]],
    }
    const files = {
      'ar-ledger/xlsx': [2, 2, 'Kund'],
      'balance-sheet/xlsx': [125, 25, 125],
      'balansrapport/xlsx': [125, -25, 100],
      'general-ledger/xlsx': [125, -25, -100],
      'income-statement/xlsx': [100, 100],
      'journal-register/xlsx': [3, 125, 125],
      'kpi/xlsx': [100, 125, 25],
      'monthly-breakdown/xlsx': [12, 100, 100],
      'resultatrapport/xlsx': [100, 100],
      'supplier-ledger/xlsx': [1, 1, 'Leverantör'],
      'trial-balance/xlsx': [125, 125, 125, 125],
      'salary-journal/xlsx': [1, 1, 'Anställd'],
      'vat-declaration/xlsx': [100, 25, 25],
      'balansrapport/pdf': [125, -25, 100],
      'income-statement/pdf': [100, 100],
      'kassaflodesanalys/pdf': [125, 125],
      'resultatrapport/pdf': [100, 100],
    }
    for (const [path, expectedValues] of Object.entries(files)) {
      const key = report + path
      tests[key] = [
        (_, r) =>
          JSON.parse(
            execFileSync('python', [fileURLToPath(new URL('./readfile.py', import.meta.url)), key], {
              input: r.bytes,
            }),
          ),
        expectedValues,
      ]
    }
    for (const path of roots) {
      const key = path.replace(/[a-f0-9-]{36}/g, 'ID').split('?')[0]
      const [extract, expect] = tests[key]
      await check(
        'Återläsning ' + key,
        '/api/' + path,
        'GET',
        undefined,
        (r) => (r.http === 200 ? [200, ...extract(r.json?.data ?? r.json, r)] : [r.http]),
        [200, ...expect],
      )
    }
    compare('SQL saldon efter samtliga läsningar', balances(), expected)
  },
  actor,
)
