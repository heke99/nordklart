import { agencyResponseIssue } from './agency-table.mjs'
// Requires the disposable agency fixture and the 250 provisioned consultants.
// Login and reference SQL are outside the timed interval. No retries on failure.
import assert from 'node:assert/strict'
import { fixture, login, save, sql, uuid } from './local.mjs'

const company = uuid(fixture.company)
const period = uuid(sql(`select id from fiscal_periods where company_id='${company}' and period_start='2026-01-01'`))
const choices = new Map(sql(`select c.id, c.name from public.agency_clients a join public.companies c on c.id=a.company_id
  join public.agencies g on g.id=a.agency_id where a.status='active' and g.company_id='${uuid(fixture.other)}'`).split('\n').map(line => line.split('|')))
const names = Array.from(choices.values())
assert.equal(names.length, 100)
assert.equal(new Set(names).size, 100)
assert(names.every(name => /^(Testbolag A|Testkund [1-9][0-9]?)$/.test(name)))
class AgencyReadError extends Error {}
const clientList = {
  label: 'Kundbolag', url: '/agency/clients',
  check(response) {
    const issue = agencyResponseIssue(response.bytes.toString(), choices)
    if (issue) throw new AgencyReadError(issue)
    return true
  },
}
function register(label, url, table, where = 'true', counted = false, firstTen = false) {
  const values = sql(`select id from public.${table} where company_id='${company}' and ${where}`)
  assert(values.length > 0, label)
  const expected = new Set(values.split('\n'))
  return {
    label, url,
    check(response) {
      const rows = response.json?.data
      const length = firstTen ? Math.min(10, expected.size) : expected.size
      return Array.isArray(rows) && rows.length === length && new Set(rows.map(r => r.id)).size === length &&
        rows.every(r => r.company_id === company && expected.has(r.id)) && (!counted || response.json.count === expected.size)
    },
  }
}
const mixed = [
  register('Kundfakturor', '/api/invoices?limit=1000', 'invoices', 'true', true),
  register('Leverantörsfakturor', '/api/supplier-invoices', 'supplier_invoices'),
  register('Kontoplan', '/api/bookkeeping/accounts', 'chart_of_accounts', 'is_active'),
  register('Verifikationer', '/api/bookkeeping/journal-entries?limit=10&include_related=false&period_id=' + period,
    'journal_entries', `fiscal_period_id='${period}' and status<>'cancelled'`, true, true),
  clientList,
]
function database() {
  // Cluster-wide counters include unrelated work. They are only indicative
  // on a quiet local fixture, and are not counts of individual app queries.
  return sql("select xact_commit, xact_rollback, temp_bytes from pg_stat_database where datname=current_database()")
    .split('|').map(Number)
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const sessions = []
const results = []
async function burst(profile, actions, n) {
  const before = database()
  const rows = await Promise.all(sessions.slice(0, n).map(async (session, i) => {
    const action = actions[i % actions.length]
    const start = performance.now()
    try {
      const response = await session.send(action.url)
      const ok = response.http === 200 && action.check(response)
      return { label: action.label, ms: response.ms, ok, outcome: ok ? 'ok' : response.redirect ? response.http + ' ' + response.redirect : String(response.http) }
    } catch (error) {
      return { label: action.label, ms: Math.round(performance.now() - start), ok: false,
        outcome: error.name === 'TimeoutError' ? 'timeout' : error instanceof AgencyReadError ? error.message : 'error' }
    }
  }))
  await sleep(1200)
  const delta = database().map((value, i) => value - before[i])
  for (const { label } of actions) {
    const group = rows.filter(r => r.label === label)
    const times = group.map(r => r.ms).sort((a,b) => a-b)
    const percentile = p => times[Math.ceil(times.length * p) - 1]
    const outcomes = Object.fromEntries(Object.entries(Object.groupBy(group, r => r.outcome)).map(([k,v]) => [k,v.length]))
    results.push({profile, n, label, total: group.length, pass: group.filter(r => r.ok).length, outcomes,
      p50: percentile(.5), p95: percentile(.95), max: times.at(-1), databaseDelta: delta})
  }
  save('agency-bursts', results)
  console.log(profile, n, results.slice(-actions.length).map(r => [r.label, r.outcomes, r.p95]))
  if (rows.some(row => !row.ok)) process.exitCode = 1
  await sleep(4000)
}
try {
  const peak = process.argv.includes('--peak')
  const switching = process.argv.includes('--switch')
  assert(!(peak && switching), 'Choose one load profile')
  // 47 readers, two actual browser switches and a full SIE download.
  const withExport = process.argv.includes('--sie')
  assert(!withExport || switching, '--sie requires --switch')
  const readers = withExport ? 47 : switching ? 248 : 250
  for (let i=0; i<readers; i+=5) {
    sessions.push(...await Promise.all(Array.from({length:Math.min(5, readers-i)}, (_, j) => login('labconsultant' + (i+j)))))
  }
  assert.equal(new Set(sessions.map(s => s.id)).size, readers)
  for (const action of mixed) {
    const response = await sessions[0].send(action.url)
    assert.equal(response.http, 200, action.label)
    assert(action.check(response), action.label)
  }
  await sleep(4000)
  if (switching) {
    const { runSwitchTest } = await import('./agency-switch.mjs')
    const both = process.env.AUDIT_BOTH_DIRECTIONS === '1'
    const read = index => burst(index === 0 ? 'kundbyte' : 'återbyte', mixed, readers)
    if (withExport) {
      const { exportPrevious } = await import('./sie-previous.mjs')
      const owner = await login()
      try {
        await runSwitchTest(async index => {
          const results = await Promise.allSettled([exportPrevious(owner,index+1),read(index)])
          for (const result of results) if (result.status === 'rejected') throw result.reason
        }, 0, true)
      } finally { await owner.close() }
    } else await runSwitchTest(read, 0, both)
  } else {
    for (const n of peak ? [250] : [1,10,50,100,250]) await burst('byrå', [clientList], n)
    for (const n of peak ? [250] : [5,10,50,100,250]) await burst('blandad', mixed, n)
  }
} finally {
  for (let i=0; i<sessions.length; i+=5) await Promise.all(sessions.slice(i,i+5).map(s => s.close()))
}
