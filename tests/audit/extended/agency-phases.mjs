// Read only opt-in timing records. Emit aggregate timings, never session or user data.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

function records(source, prefix) {
  return source.split('\n').filter(line => line.startsWith(prefix)).map(line => JSON.parse(line.slice(prefix.length)))
}

export function phases(driver, server, expectedSuccesses) {
  const samples = new Map()
  for (const row of records(server, 'AGENCY ')) {
    assert(!samples.has(row.id), 'Duplicate server sample')
    samples.set(row.id, row)
  }
  const groups = records(driver, 'AGENCY_CLIENT ')
  assert(groups.length, 'No driver timings')
  return groups.map(({ profile, n, timings }, index) => {
    assert(['window', 'exact'].includes(profile) && n === timings.length && n > 0)
    let affected = 0
    let failures = 0
    const rows = timings.map(({ id, start, end }) => {
      const trace = samples.get(id)
      assert(trace && trace.start === start, 'Unmatched timing')
      samples.delete(id)
      const { received, headers, lastDb, finish, calls, failed, pending, status } = trace
      assert([start, received, headers, lastDb, finish, end].every(Number.isSafeInteger))
      assert(status === 200 && calls > 0 && pending === 0, 'Incomplete gateway response')
      assert(Number.isSafeInteger(failed) && failed >= 0 && failed < calls)
      if (expectedSuccesses === undefined) assert.equal(failed, 0)
      else assert.equal(calls - failed, expectedSuccesses, 'Unexpected number of completed reads')
      if (failed > 0) affected++
      failures += failed
      assert(start <= received && received <= headers && headers <= finish)
      assert(received <= lastDb && lastDb <= finish && received <= end)
      // Node can emit finish after the client has already received the body.
      return [received - start, headers - received, lastDb - received, finish - lastDb,
        finish - received, end - finish, end - start, calls]
    })
    const result = { series: index + 1, profile, n, affected, failures }
    const labels = ['dispatch', 'headers', 'last_rest', 'after_rest', 'node', 'client_minus_finish', 'total', 'calls']
    for (const [i, label] of labels.entries()) {
      const values = rows.map(row => row[i]).sort((a,b) => a-b)
      for (const p of [50,95]) result[label + '_p' + p] = values[Math.ceil(p * values.length / 100) - 1]
    }
    return result
  })
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const rows = phases(readFileSync(process.argv[2], 'utf8'), readFileSync(process.argv[3], 'utf8'),
    process.argv[4] === undefined ? undefined : Number(process.argv[4]))
  console.log(Object.keys(rows[0]).join('\t'))
  for (const row of rows) console.log(Object.values(row).join('\t'))
}
