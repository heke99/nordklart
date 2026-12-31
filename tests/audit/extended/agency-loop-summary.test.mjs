import test from 'node:test'
import assert from 'node:assert/strict'
import { summarize, readTimings } from './agency-loop-summary.mjs'

const page = { id: 1, start: 5, connection: 12, received: 15, lastDb: 20, finish: 28,
  worker: 4, reused: false, calls: 16, pending: 0, failed: 0, status: 200 }
const sample = [
  { worker: 4, at: 1, cpu: 8, active: 3, idle: 5 },
  { worker: 4, at: 41, cpu: 33, active: 33, idle: 15 },
]
const step = { profile: 'A', timings: [{ id: 1, start: 5, dispatch: 7, end: 31 }] }

test('distinguishes socket handoff from waiting on an existing socket', () => {
  const fresh = summarize([page], sample, [step])
  assert.deepEqual(fresh, [[0, 'A', 1, 1, 1, 25, 75, 40, 2, 5, 3, 8, 13, 26, 5, 8]])
  const reused = summarize([{ ...page, reused: true, connection: 1 }], sample, [step])
  assert.deepEqual(reused, [[0, 'A', 1, 1, 0, 25, 75, 40, 2, '-', 8, 8, 13, 26, 5, 8]])
})

test('rejects duplicate or missing traces and incomplete worker windows', () => {
  assert.throws(() => summarize([page], sample, [step, step]))
  assert.throws(() => summarize([], sample, [step]))
  assert.throws(() => summarize([page], sample.slice(0, 1), [step]))
  assert.throws(() => summarize([{ ...page, failed: 1 }], sample, [step]))
})

test('checks the exact REST count of each summary variant', () => {
  const calls = { A: 16, B: 13 }
  const compact = { ...page, calls: 13 }
  const after = [{ ...step, profile: 'B' }]
  assert.throws(() => summarize([page], sample, after, calls))
  assert.throws(() => summarize([compact], sample, [step], calls))
  assert.equal(summarize([compact], sample, after, calls).length, 1)
})

test('attributes overlapping gateway reads and keeps ties for last response', () => {
  const read = { kind: 'directory', start: 0, sent: 1, headers: 3, done: 5 }
  const record = { ...page, calls: 2, reads: [read, { ...read, start: 1 }] }
  assert.deepEqual(readTimings([record], [step]), [[0, 'A', 'directory', 2, 1, 1, 2, 2, 5, 2]])
  assert.deepEqual(readTimings([{ ...record, lastDb: 21 }], [step]), readTimings([record], [step]))
  assert.throws(() => readTimings([{ ...record, calls: 3 }], [step]))
  assert.throws(() => readTimings([{ ...record, reads: [read, { ...read, headers: 6 }] }], [step]))
})
