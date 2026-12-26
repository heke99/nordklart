// Independent authenticated reads on the isolated agency installation.
// This is a burst, not five consecutive actions by one user or a production SLA.
import { writeFileSync } from 'node:fs'
import { login, fixture, sql, uuid } from '../extended/local.mjs'
import { folder } from './suite.mjs'
const { company } = fixture
const base = "company_id='" + company + "'"
const period = uuid(sql('select id from fiscal_periods where ' + base + " and period_start='2026-01-01'"))
const clients = [],
  totals = []
const ids = (table, where = 'true') =>
  new Set(
    sql('select id from ' + table + ' where ' + base + ' and ' + where)
      .split('\n')
      .filter(Boolean),
  )
const tasks = [
  ['Kundfakturor', '/api/invoices?limit=1000', 'invoices'],
  ['Leverantörsfakturor', '/api/supplier-invoices', 'supplier_invoices'],
  ['Kontoplan', '/api/bookkeeping/accounts', 'chart_of_accounts', 'is_active'],
  [
    'Verifikationer',
    '/api/bookkeeping/journal-entries?limit=10&include_related=false&period_id=' + period,
    'journal_entries',
    "fiscal_period_id='" + period + "' and status<>'cancelled'",
  ],
  ['Kundbolag', '/agency/clients'],
]
const fullList = (r) => {
  const html = r.bytes.toString()
  const count = (html.match(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/)?.[1]?.match(/<tr\b/g) || []).length
  return (
    count === 100 &&
    html.includes('Testbolag A') &&
    html.includes('Testkund 99') &&
    html.includes('Kundbolag och status')
  )
}
function validate(r, k, expected) {
  if (r.http !== 200) return false
  if (k === 4) return fullList(r)
  const rows = r.json?.data
  const n = k === 3 ? Math.min(expected.size, 10) : expected.size
  return (
    n > 0 &&
    Array.isArray(rows) &&
    rows.length === n &&
    new Set(rows.map((x) => x.id)).size === n &&
    rows.every((x) => x.company_id === company && expected.has(x.id)) &&
    (![0, 3].includes(k) || r.json.count === expected.size)
  )
}
try {
  for (const n of [5, 10, 50, 100, 250]) {
    while (clients.length < n) {
      const offset = clients.length
      const batch = await Promise.allSettled(
        Array.from({ length: Math.min(5, n - offset) }, (_, i) => login('labconsultant' + (offset + i))),
      )
      for (const r of batch) if (r.status === 'fulfilled') clients.push(r.value)
      if (batch.some((r) => r.status === 'rejected')) throw Error('Missing local lab account')
    }
    const expected = tasks.map(([, , table, where]) => (table ? ids(table, where) : null))
    const rows = await Promise.all(
      clients.map(async (c, i) => {
        const k = i % tasks.length
        const t = performance.now()
        try {
          const r = await c.send(tasks[k][1])
          return { k, ok: validate(r, k, expected[k]), ms: r.ms, http: r.http }
        } catch {
          return { k, ok: false, ms: Math.round(performance.now() - t), http: 0 }
        }
      }),
    )
    for (const [k, [name]] of tasks.entries()) {
      const sample = rows.filter((r) => r.k === k)
      const times = sample.map((r) => r.ms).sort((a, b) => a - b)
      const quant = (p) => times[Math.ceil(p * times.length) - 1]
      const pass = sample.filter((r) => r.ok).length
      totals.push([
        n,
        name,
        sample.length,
        pass,
        sample.filter((r) => r.http === 200).length,
        sample.filter((r) => !r.http).length,
        quant(0.5),
        quant(0.95),
        quant(1),
      ])
    }
    console.log(
      n,
      totals.slice(-5).map((r) => [r[1], r[3], r[7]]),
    )
    writeFileSync(folder + '/mixed.json', JSON.stringify(totals, null, 2) + '\n')
    if (rows.some((r) => !r.ok)) process.exitCode = 1
    if (rows.filter((r) => !r.ok).length > n / 3) break
  }
} finally {
  for (let i = 0; i < clients.length; i += 6) await Promise.all(clients.slice(i, i + 6).map((c) => c.close()))
}
