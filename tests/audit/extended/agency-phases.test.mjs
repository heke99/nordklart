import { test } from 'node:test'
import assert from 'node:assert/strict'
import { phases } from './agency-phases.mjs'

const driver = 'AGENCY_CLIENT ' + JSON.stringify({ profile: 'exact', n: 2, timings: [
  { id: 1, start: 10, end: 50 }, { id: 2, start: 11, end: 90 },
] })
const sample = (id, extra) => 'AGENCY ' + JSON.stringify({
  id, start: 9 + id, received: 16, headers: 20, lastDb: 45, finish: 51, calls: 5,
  failed: 0, pending: 0, status: 200, ...extra,
}) + '\n'
test('joins reordered samples even when headers stream early or finish runs late', () => {
  const [row] = phases(driver, sample(2, { finish: 88 }) + sample(1))
  assert.equal(row.total_p95, 79)
  assert.equal(row.client_minus_finish_p50, -1)
  assert.equal(row.dispatch_p50, 5)
  assert.equal(row.last_rest_p95, 29)
  assert.equal(row.after_rest_p95, 43)
})
test('rejects incomplete, duplicated and mismatched timing records', () => {
  for (const extra of [{ start: 1 }, { pending: 1 }, { failed: 1 }, { lastDb: null }, { status: 500 }]) {
    assert.throws(() => phases(driver, sample(1) + sample(2, extra)))
  }
  assert.throws(() => phases(driver, sample(1)))
  assert.throws(() => phases(driver, sample(1) + sample(1) + sample(2)))
})

test('retains failed attempts only when each response has the requested count of successful reads', () => {
  const log = sample(1, { calls: 7, failed: 2 }) + sample(2)
  assert.throws(() => phases(driver, log))
  assert.throws(() => phases(driver, log, 4))
  const [row] = phases(driver, log, 5)
  assert.equal(row.failures, 2)
  assert.equal(row.affected, 1)
  assert.equal(row.calls_p95, 7)
})
