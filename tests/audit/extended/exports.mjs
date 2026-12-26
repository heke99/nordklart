import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { run, folder, fixture, sql, uuid } from './local.mjs'
import { out } from '../inventory.mjs'
const { company, period } = fixture
const { routes } = JSON.parse(readFileSync(out + '/inventory.json'))
const dir = folder + '/formats'
mkdirSync(dir, { recursive: true })
const one = (table, where) =>
  uuid(sql(`select id from ${table} where company_id='${company}' and ${where} limit 1`))
const cust = one('customers', "name='Kund 0001'"),
  supp = one('suppliers', "name='Audit suppliers'")
const ids = {
  customers: cust,
  suppliers: supp,
  articles: one('articles', "name='Audit articles'"),
  'supplier-invoices': one('supplier_invoices', "supplier_invoice_number='Audit-2026-01'"),
  'fiscal-periods': period,
  'journal-entries': one('journal_entries', "description='Audit storno 125 to 250'"),
}
const allow =
  /^(reports|company|settings|bookkeeping|articles|assets|suppliers|customers|supplier-invoices|transactions|team|salary|worklist|payment-initiations|pending-operations|reconciliation|cash-accounts|export|import|invoices|audit-trail|deadlines|documents|kpi|automation|events|integrations|agent|webhooks)(\/|$)/
const skip =
  /\/cron$|\/tax-tables\/(kommuner|lookup)|full-archive|agent\/conversations\/|settings\/(api-keys|oauth-clients)|team\/accept|documents\/[[]|invoices\/reminders|invoices\/recurring\/|reopen\/[[]|salary\/(employees|runs)\/|^invoices\/\[id\]|assets\/\[id\]|webhooks\/manage|\/manual-cash-reconciliation\/|invoices\/booking-proposal/
const params = new URLSearchParams({
  period_id: period,
  fiscal_period_id: period,
  company_id: company,
  year: '2026',
  periodType: 'yearly',
  period: '1',
  month_from: '1',
  month_to: '12',
  date_from: '2026-01-01',
  date_to: '2026-12-31',
  as_of_date: '2026-12-31',
  account_number: '1930',
  series: 'A',
  limit: '50',
})
await run('endpoints', async ({ check }) => {
  for (const r of routes) {
    const k = r.path.replace(/^\/api\//, '')
    if (!r.methods.includes('GET') || !allow.test(k) || skip.test(k)) continue
    let url = r.path
      .replace('[year]', '2026')
      .replace('[customerId]', cust)
      .replace('[supplierId]', supp)
      .replace('[accountNumber]', '1930')
      .replace('[ruta]', '10')
    for (const [table, id] of Object.entries(ids))
      url = url.replace('/' + table + '/[id]', '/' + table + '/' + id)
    if (url.includes('[')) continue
    const p = new URLSearchParams(params)
    if (!k.startsWith('reports/')) {
      for (const key of ['series', 'period', 'month_from', 'month_to', 'date_from', 'date_to']) p.delete(key)
    }
    if (k.startsWith('export/')) p.set('format', 'csv')
    if (k === 'bookkeeping/journal-entries') p.set('include_related', 'false')
    if (k === 'company/check-org-number') p.set('org_number', '5560000001')
    const id = k.replaceAll('/', '.')
    const x = await check(id, url + '?' + p)
    if (!x.http) continue
    if (x.http === 200 && k.startsWith('reports/') && k !== 'reports/audit-trail') {
      writeFileSync(dir + '/' + id + (x.json ? '.json' : '.bin'), x.bytes)
    }
  }
})
