import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  compareButtonViews,
  carryForward,
  mergeCoverage,
  matchTrial,
  remainingTests,
} from './continuation/report.mjs'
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
test('carry totals to another round without counting old responses twice', () => {
  const response = { path: '/a', method: 'GET', status: 'FAIL', group: 'suite', http: 500 }
  const first = mergeCoverage(previous, [response])
  const next = carryForward(first.map((row) => row.map(String)))
  const second = mergeCoverage(next, [{ ...response, http: 200, status: 'PASS', group: 'later' }])
  assert.deepEqual(second[0], ['/a', 'GET', 2, 1, 3, 2, 1, 'old, suite, later', 'a.ts'])
  assert.deepEqual(second[1].slice(2, 7), [0, 0, 0, 0, 0])
  assert.throws(() => carryForward(previous))
  assert.throws(() => carryForward([['/a', 'GET', 1, 1, 1, 0, 0, '', 'a.ts']]))
})
test('separate proposals for unmeasured methods from measured responses', () => {
  const rows = [0, 1, 2].map((n) => [
    '/api/team/invite',
    ['GET', 'POST', 'DELETE'][n],
    0,
    n,
    n,
    n === 2 ? 1 : 0,
    0,
    '',
    'a.ts',
  ])
  assert.deepEqual(
    remainingTests(rows).map((r) => r.slice(1, 4)),
    [
      ['GET', 'Saknar svar', 'Samarbete'],
      ['POST', 'Enbart svar', 'Samarbete'],
    ],
  )
  assert.throws(() => remainingTests([['/unknown', 'GET', 0, 0, 0, 0, 0, '', 'a.ts']]), /Missing acceptance/)
})
test('button comparison keeps multiplicity and separates retries, roles and widths', () => {
  const v = ['/test', 'viewer', '390', 'OPEN']
  const seen = [...v, 'button', '', '', 'nej', 'nej', 'ja', '0', '12', '12', '', 1, 3]
  const tried = [...v, 1, 'main', 'button', 'Test']
  const [r] = compareButtonViews(
    [v],
    [v],
    [seen],
    [
      [...tried, 'TIMEOUT', 1, 'READY'],
      [...tried, 'CHANGED', 1, ''],
    ],
  )
  assert.deepEqual(r.slice(5, 7), [3, 3])
  assert.deepEqual(r.slice(8, 13), [2, 0, 0, 1, 1])
  assert.throws(() => compareButtonViews([v], [['/test', 'admin', '390']], [], []), /Different view/)
  assert.throws(() => compareButtonViews([v], [v], [], [['/test', 'viewer', '1440']]), /Different view/)
})
