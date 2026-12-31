import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const pct = (values, p) => {
  const sorted = values.slice().sort((a, b) => a - b)
  return sorted[Math.ceil(sorted.length * p) - 1]
}

// Match by both clock and sequence since login sessions are recreated
// between runs. Keep worker IDs, timestamps and individual traces local.
export function summarize(servers, samples, clients, callsByProfile = { A: 16, B: 16 }) {
  const pages = new Map(servers.map(row => [row.start + ':' + row.id, row]))
  const used = new Set()
  return clients.map((step, index) => {
    const workers = new Set()
    const rows = step.timings.map(t => {
      const key = t.start + ':' + t.id
      const s = pages.get(key)
      assert(s && !used.has(key) && s.status === 200 && Object.hasOwn(callsByProfile, step.profile) && s.calls === callsByProfile[step.profile] && !s.pending && !s.failed)
      used.add(key)
      assert(Number.isInteger(s.worker) && Number.isFinite(s.connection) && typeof s.reused === 'boolean')
      workers.add(s.worker)
      assert(t.start <= t.dispatch && t.dispatch <= s.received && s.connection <= s.received)
      assert(s.received <= s.lastDb && s.lastDb <= s.finish)
      return { reused: s.reused, dispatch: t.dispatch - t.start,
        accept: Math.max(s.connection - t.dispatch, 0), handler: s.received - Math.max(t.dispatch, s.connection),
        lastRead: s.lastDb - s.received, afterRead: s.finish - s.lastDb,
        before: s.received - t.dispatch, inside: s.finish - s.received, total: t.end - t.start }
    })
    const start = Math.min(...step.timings.map(t => t.start))
    const end = Math.max(...step.timings.map(t => t.end))
    let cpu = 0, active = 0, elapsed = 0, gap = 0
    for (const worker of workers) {
      const trace = samples.filter(row => row.worker === worker).sort((a, b) => a.at - b.at)
      const a = trace.findLastIndex(row => row.at <= start)
      const b = trace.findIndex(row => row.at >= end)
      assert(a >= 0 && b > a, 'Incomplete worker sample window')
      for (let i = a + 1; i <= b; i++) gap = Math.max(gap, trace[i].at - trace[i-1].at)
      const work = trace[b].active - trace[a].active
      cpu += trace[b].cpu - trace[a].cpu
      active += work
      elapsed += work + trace[b].idle - trace[a].idle
    }
    const fresh = rows.filter(r => !r.reused)
    return [index, step.profile, rows.length, workers.size, fresh.length, Math.round(cpu),
      Math.round(1000 * active / elapsed) / 10, gap,
      ...['dispatch','accept','handler','before','inside','total','lastRead','afterRead'].map(key => {
        const selected = key === 'accept' ? fresh : rows
        return selected.length ? pct(selected.map(row => row[key]), .95) : '-'
      })]
  })
}

// Aggregate only fixed labels from the local probe. Parallel reads overlap.
export function readTimings(servers, clients) {
  const pages = new Map(servers.map(row => [row.start + ':' + row.id, row]))
  return clients.flatMap((step, index) => {
    const groups = new Map()
    for (const t of step.timings) {
      const page = pages.get(t.start + ':' + t.id)
      assert(page.reads.length === page.calls)
      // Older probes sampled the clock twice around the same completion.
      const last = Math.max(...page.reads.map(r => r.done))
      assert(last + page.received <= page.lastDb)
      for (const read of page.reads) {
        const { kind, start, sent, headers, done } = read
        assert(0 <= start && start <= sent && sent <= headers && headers <= done)
        if (!groups.has(kind)) groups.set(kind, [])
        groups.get(kind).push([start, sent - start, headers - sent, done - headers, done - start,
          Number(done === last)])
      }
    }
    return [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([kind, rows]) => [
      index, step.profile, kind, rows.length,
      ...[0, 1, 2, 3, 4].map(i => pct(rows.map(row => row[i]), .95)),
      rows.reduce((sum, row) => sum + row[5], 0),
    ])
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const records = (file, label) => readFileSync(file, 'utf8').split('\n')
    .filter(line => line.startsWith(label + ' ')).map(line => JSON.parse(line.slice(label.length + 1)))
  const [, , app, driver, comparison] = process.argv
  const expected = {
    '--company-summary': { A: 16, B: 13 },
    '--membership': { A: 13, B: 13 },
    '--selection': { A: 13, B: 12 },
    '--navigation': { A: 12, B: 10 },
    '--context': { A: 10, B: 7 },
    '--snapshot': { A: 7, B: 6 },
  }[comparison]
  const pages = records(app, 'AGENCY')
  const steps = records(driver, 'AGENCY_CLIENT')
  const summary = summarize(pages, records(app, 'LOOP'), steps,
    expected)
  for (const row of process.argv.includes('--reads') ? readTimings(pages, steps) : summary) {
    console.log(row.join('\t'))
  }
}
