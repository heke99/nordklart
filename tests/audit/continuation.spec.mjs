import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mergeCoverage, matchTrial } from './continuation/report.mjs'
const previous = [
  ['/a', 'GET', 'HTTP', 1, 0, 0, 'old', 'a.ts'],
  ['/a', 'POST', 'Ej belagd', 0, 0, 0, '', 'a.ts'],
  ['/b', 'GET', 'Ej belagd', 0, 0, 0, '', 'b.ts'],
]
test('count actual responses and explicit comparisons separately, preserving method and route', () => {
  const rows = mergeCoverage(previous, [
    { path: '/a', method: 'GET', status: 'PASS', group: 'new', http: 200 },
    { path: '/a', method: 'POST', status: 'FAIL', group: 'new', http: 500 },
    { path: '/a', method: 'POST', status: 'BLOCKED', group: 'new', http: 403 },
    { path: '/b', method: 'GET', status: 'BLOCKED', group: 'new' },
    { name: 'UI', status: 'PASS' },
  ])
  assert.deepEqual(
    rows.map((r) => r.slice(2, 8)),
    [
      [1, 1, 2, 1, 0, 'old, new'],
      [0, 2, 2, 1, 1, 'new'],
      [0, 0, 0, 0, 0, ''],
    ],
  )
  assert.throws(() => mergeCoverage(previous, [{ path: '/b', method: 'POST', http: 200 }]))
  assert.throws(() => mergeCoverage([...previous, previous[0]], []))
})
test('match actionability across renders without pairing duplicate labels or different users', () => {
  const c = { idx: 10, label: 'Visa', zone: 'main', type: 'button' }
  const r = { role: 'owner', view: '/items', width: 390, controls: [c] }
  const second = { ...c, idx: 1, trial: 'READY' }
  const repeat = { ...r, state: 'OPEN', controls: [second] }
  assert.equal(matchTrial(r, c, repeat), second)
  for (const change of [
    { role: 'viewer' },
    { view: '/other' },
    { width: 1440 },
    { state: 'REDIRECT' },
    { controls: [second, second] },
    { controls: [{ ...second, zone: 'navigation' }] },
  ])
    assert.equal(matchTrial(r, c, { ...repeat, ...change }), null)
  assert.equal(matchTrial({ ...r, controls: [c, c] }, c, repeat), null)
})
