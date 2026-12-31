import { agencyResponseIssue } from './agency-table.mjs'
// Requires the disposable agency fixture and the 250 provisioned consultants.
// Login and reference SQL are outside the timed interval. No retries on failure.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { Worker } from 'node:worker_threads'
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
const journal = process.argv.includes('--journal')
const previousJournal = process.argv.includes('--previous-journal')
assert(!previousJournal || journal, '--previous-journal requires --journal')
const postingPeriod = previousJournal ? uuid(fixture.previous) : period
const added = { ids: new Set(), next: journal ? 1 + Number(sql(`select count(*) from journal_entries where company_id='${company}' and fiscal_period_id='${postingPeriod}' and voucher_series='Z'`)) : 0 }
function register(label, url, table, where = 'true', counted = false, firstTen = false) {
  const values = sql(`select id from public.${table} where company_id='${company}' and ${where}`)
  assert(values.length > 0, label)
  const expected = new Set(values.split('\n'))
  return {
    label, url,
    check(response, committedBefore = 0) {
      const rows = response.json?.data
      // A read can see either side of the current commit, never an older snapshot.
      const current = firstTen && journal ? [...added.ids] : []
      const visible = response.json?.count - expected.size
      if (current.length && (!Number.isInteger(visible) || visible < committedBefore || visible > current.length)) return false
      const length = firstTen ? Math.min(10, expected.size) : expected.size
      return Array.isArray(rows) && rows.length === length && new Set(rows.map(r => r.id)).size === length &&
        rows.every(r => r.company_id === company && (expected.has(r.id) || current.slice(0, visible).includes(r.id))) && (!counted || current.length > 0 || visible === 0)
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
      const committedBefore = added.ids.size
      const response = await session.send(action.url)
      const ok = response.http === 200 && action.check(response, committedBefore)
      return { label: action.label, timing: response.agencyTiming, ms: response.ms, ok, outcome: ok ? 'ok' : response.redirect ? response.http + ' ' + response.redirect : String(response.http) }
    } catch (error) {
      return { label: action.label, ms: Math.round(performance.now() - start), ok: false,
        outcome: error.name === 'TimeoutError' ? 'timeout' : error instanceof AgencyReadError ? error.message : 'error' }
    }
  }))
  if (process.env.AUDIT_AGENCY_TIMING === '1') {
    const timings = rows.filter(row => row.timing).map(row => row.timing)
    if (timings.length) console.log('AGENCY_CLIENT ' + JSON.stringify({ profile, n, timings }))
  }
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
// Five dedicated fixture accounts switch to distinct clients while the
// browser actors switch and the owner exports. Check the stored preferences
// outside the request timer. Never reset an unrelated user's selection.
function selectionWriters(writers) {
  const targets = Array.from({ length: 5 }, (_, i) =>
    uuid([...choices].find(([, name]) => name === 'Testkund ' + (i + 2))?.[0]))
  assert.equal(writers.length, targets.length)
  const ids = writers.map(s => uuid(s.id))
  const stored = () => sql(`select p.active_company_id from unnest(array[${ids.map(id => "'" + id + "'").join(',')}]::uuid[])
    with ordinality as users(id,n) join public.user_preferences p on p.user_id=users.id order by users.n`).split('\n')
  const original = writers.map(() => company)
  const matches = expected => {
    const actual = stored()
    return actual.length === expected.length && actual.every((id, i) => id === expected[i])
  }
  assert(matches(original), 'Unexpected starting selections')
  const select = async (session, companyId) => {
    const response = await session.send('/agency/clients/switch', 'POST', { companyId })
    assert(response.http === 200 && response.json?.companyId === companyId, 'Selection failed')
    return response.ms
  }
  return {
    async write(index) {
      const expected = index ? original : targets
      const outcomes = await Promise.allSettled(writers.map((session, i) => select(session, expected[i])))
      const times = outcomes.map(result => result.status === 'fulfilled' ? result.value : null)
      const committed = matches(expected)
      console.log(JSON.stringify({ leg: index, writesMs: times, committed }))
      assert(committed && !times.includes(null), 'Selection response or stored preference mismatch')
    },
    async restore() {
      const current = stored()
      assert.equal(current.length, original.length)
      await Promise.all(writers.map(async (session, i) => {
        if (current[i] === company) return
        assert(current[i] === targets[i], 'Unexpected selection during cleanup')
        await select(session, company)
      }))
      assert(matches(original), 'Incomplete selection cleanup')
    },
  }
}
try {
  const peak = process.argv.includes('--peak')
  const switching = process.argv.includes('--switch')
  const history = process.argv.includes('--compare-history')
  assert(!history || !process.argv.includes('--compare'), 'Choose a single projection to compare')
  const compare = history || process.argv.includes('--compare')
  assert([peak, switching, compare].filter(Boolean).length <= 1, 'Choose one load profile')
  // 47 readers, two actual browser switches and a full SIE download.
  const withExport = process.argv.includes('--sie')
  assert(!withExport || switching, '--sie requires --switch')
  const writes = process.argv.includes('--writes')
  assert(!writes || withExport, '--writes requires --switch --sie')
  assert(!journal || writes, '--journal requires --writes')
  const browserExport = process.argv.includes('--browser-export')
  assert(!browserExport || journal, '--browser-export requires --journal')
  const peakWrites = process.argv.includes('--peak-writes')
  assert(!peakWrites || writes, '--peak-writes requires --writes')
  const readers = writes ? (peakWrites ? 242 : 42) : withExport ? 47 : switching ? 248 : 250
  const users = readers + (writes ? 5 : 0)
  for (let i=0; i<users; i+=5) {
    sessions.push(...await Promise.all(Array.from({length:Math.min(5, users-i)}, (_, j) => login('labconsultant' + (i+j)))))
  }
  assert.equal(new Set(sessions.map(s => s.id)).size, users)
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
      const download = journal ? (await import('./agency-journal.mjs')).overlapJournal : exportPrevious
      const writers = writes ? selectionWriters(sessions.slice(readers)) : null
      const owner = await login()
      let exporter
      const probe = writes ? new Worker(new URL('./agency-health.mjs', import.meta.url)) : null
      async function measure(leg) {
        if (!probe) return
        const result = once(probe, 'message', { signal: AbortSignal.timeout(30000) })
        probe.postMessage({ leg, scheduled: performance.now() })
        const [row] = await result
        console.log(JSON.stringify(row))
        assert(row.leg === leg && row.health.length === 10 && row.health.every(sample => sample.ok && Number.isFinite(sample.lagMs)))
      }
      try {
        assert(sql(`select active_company_id from user_preferences where user_id='${uuid(owner.id)}'`) === company,
          'Select Testbolag A for the fixture owner before exporting')
        if (browserExport) exporter = await (await import('./agency-browser-export.mjs')).browserExport()
        await measure('alone')
        await runSwitchTest(async index => {
          const results = await Promise.allSettled([measure(index), download(exporter ?? owner,index+1,added), read(index), writers?.write(index)])
          for (const result of results) if (result.status === 'rejected') throw result.reason
        }, 0, true)
      } finally {
        await Promise.allSettled([probe?.terminate(), exporter?.close()])
        try { await writers?.restore() } finally { await owner.close() }
      }
    } else await runSwitchTest(read, 0, both)
  } else if (compare) {
    // Isolated lab build only. Both branches read this same marker before
    // choosing between the previous exact count and the new window count.
    const { writeFileSync } = await import('node:fs')
    const marker = history ? '/tmp/nordklart-155-mode' : '/tmp/nordklart-148-mode'
    const legacy = history ? '%agency_clients%approved_at%' : '%agency_client_overview_v%has_overdue_invoice%'
    const projected = history ? '%agency_client_history_v%' : '%agency_active_directory_v%'
    const counters = () => sql(`select coalesce(sum(calls) filter (where query ilike '${legacy}'),0),
      coalesce(sum(calls) filter (where query ilike '${projected}'),0),
      coalesce(sum(shared_blks_hit),0), coalesce(sum(total_exec_time),0)
      from extensions.pg_stat_statements where query ilike 'WITH pgrst_source%'
      and (query ilike '${projected}' or query ilike '${legacy}')`)
      .split('|').map(Number)
    const measurements = []
    async function measure(pair, mode, size) {
      writeFileSync(marker, mode)
      const before = counters()
      await burst(mode, [clientList], size)
      const [exact, windowCount, blocks, sqlMs] = counters().map((value, i) => value - before[i])
      const result = results.at(-1)
      const counts = [exact, windowCount]
      const expected = mode === 'window' ? [0, size] : [size, 0]
      measurements.push({ pair, ...result, exact, windowCount, blocks, sqlMs: Math.round(sqlMs) })
      save('agency-comparison', measurements)
      // Reject mixed modes, unexpected retries and silent schema fallbacks.
      assert.deepEqual(counts, expected)
      assert.equal(result.pass, size)
    }
    for (const mode of ['exact','window']) await measure(0, mode, 5)
    for (let pair = 1; pair <= 4; pair++) {
      for (const size of [50,250]) {
        for (const mode of pair % 2 ? ['exact','window'] : ['window','exact']) {
          await measure(pair, mode, size)
        }
      }
    }
  } else {
    for (const n of peak ? [250] : [1,10,50,100,250]) await burst('byrå', [clientList], n)
    for (const n of peak ? [250] : [5,10,50,100,250]) await burst('blandad', mixed, n)
  }
} finally {
  for (let i=0; i<sessions.length; i+=5) await Promise.all(sessions.slice(i,i+5).map(s => s.close()))
}
