import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buttonPlan } from './continuation/button-plan.mjs'
import { navCoverage } from './continuation/report.mjs'

test('link each menu visit by path, width, original index and role, including incomplete checks', () => {
  const button = ['/app', 'owner', '390', 'OPEN', '17', 'other', 'button', 'Öppna meny', 'READY', '90', '']
  const unrelated = [...button]
  unrelated[7] = 'Tillbaka'
  const visit = { view: '/app', width: 390, role: 'owner', index: 17, stage: 'open TimeoutError' }
  const proof = { step: 'NAVMATRIX-001', name: '390 owner /app', status: 'BLOCKED' }
  const rows = navCoverage([button, unrelated], [visit], [visit], [proof])
  assert.equal(rows[0][8], 'BLOCKED')
  assert.equal(rows[0][13], proof.step)
  assert.equal(rows[1][8], 'Utanför menyprovet')
  assert.equal(rows[0].length, rows[1].length)
  for (const change of [
    { role: 'viewer' },
    { width: 1440 },
    { index: 18 },
    { view: '/other' },
    { stage: 'klar' },
  ])
    assert.throws(() => navCoverage([button], [{ ...visit, ...change }], [visit], [proof]))
  assert.throws(() => navCoverage([button, button], [visit], [visit], [proof]))
  assert.throws(() => navCoverage([unrelated], [visit], [visit], [proof]))
  assert.throws(() => navCoverage([button], [visit], [visit], []))
})
test('published button evidence agrees with each step, method and open acceptance case', async () => {
  const { readFileSync } = await import('node:fs')
  const root = new URL('../../docs/audits/system/underlag/', import.meta.url)
  const read = (name) => readFileSync(new URL(name, root), 'utf8')
  const rows = (name) =>
    read(name + '.tsv')
      .trimEnd()
      .split('\n')
      .slice(1)
      .map((row) => row.split('\t'))
  const expected = JSON.parse(read('resultat.json')).buttons
  const trials = rows('knapp-prov')
  const methods = rows('knapp-metoder')
  const previous = rows('leverans-metoder')
  const open = rows('knapp-kvar')
  const trialKey = (r) => r[5] + ' ' + r[6]
  const methodKey = (r) => r[1] + ' ' + r[0]
  assert.equal(methods.length, 636)
  assert.equal(new Set(methods.map(methodKey)).size, methods.length)
  assert.equal(new Set(trials.map((r) => r[0])).size, trials.length)
  const counted = {}
  const blocks = {}
  for (const [step, status] of trials) {
    const [suite, number] = step.split('-')
    const block = (blocks[suite.toLowerCase()] ??= {})
    assert.equal(Number(number), Object.values(block).reduce((a, b) => a + b, 0) + 1)
    block[status] = (block[status] ?? 0) + 1
    counted[status] = (counted[status] ?? 0) + 1
  }
  assert.deepEqual(blocks, expected.groups)
  assert.deepEqual(counted, expected.steps)
  const measured = trials.filter((r) => r[7])
  assert.equal(measured.length, expected.responses)
  assert.equal(new Set(measured.map(trialKey)).size, expected.testedMethods)
  assert.equal(measured.filter((r) => Number(r[7]) >= 500).length, expected.errors)
  assert.equal(methods.filter((r) => Number(r[4]) > 0).length, expected.methods)
  assert.equal(methods.filter((r) => Number(r[5]) > 0).length, expected.compared)
  assert.equal(methods.filter((r) => r[2] === '0' && Number(r[3]) > 0).length, expected.newMethods)
  assert.deepEqual(
    open.map(methodKey).sort(),
    methods
      .filter((r) => r[5] === '0')
      .map(methodKey)
      .sort(),
  )
  for (const [i, r] of methods.entries()) {
    const subgroup = measured.filter((t) => trialKey(t) === methodKey(r))
    const prior = previous[i]
    assert.equal(methodKey(r), methodKey(prior))
    assert.equal(r[2], prior[4])
    assert.equal(Number(r[3]), subgroup.length)
    assert.equal(Number(r[4]), Number(prior[4]) + subgroup.length)
    assert.equal(
      Number(r[5]),
      Number(prior[5]) + subgroup.filter((t) => ['PASS', 'FAIL'].includes(t[1])).length,
    )
    assert.equal(Number(r[6]), Number(prior[6]) + subgroup.filter((t) => Number(t[7]) >= 500).length)
  }
})

test('published menu list covers each measured button once, with a matching pair of checks per visit', async () => {
  const { readFileSync } = await import('node:fs')
  const root = new URL('../../docs/audits/system/underlag/', import.meta.url)
  const rows = (name) =>
    readFileSync(new URL(name + '.tsv', root), 'utf8')
      .trimEnd()
      .split('\n')
      .slice(1)
      .map((l) => l.split('\t'))
  const source = rows('fort-reglage').filter((r) => r[6] === 'button')
  const matrix = rows('knapp-meny')
  const checks = new Map(rows('knapp-prov').map((row) => [row[0], row]))
  assert.equal(matrix.length, 1801)
  assert.equal(source.length, matrix.length)
  for (const [i, row] of matrix.entries()) {
    const orig = source[i]
    assert.equal(row.length, 16)
    assert.deepEqual(
      row.slice(0, 8),
      [0, 1, 2, 4, 5, 7, 8, 10].map((j) => orig[j]),
    )
    if (row[8] === 'Utanför menyprovet') {
      assert(row.slice(9, 15).every((x) => !x))
      assert.equal(row[15], '—')
      continue
    }
    const tests = row.slice(13, 15).map((n) => checks.get(n))
    assert(tests.every((r) => r[2].startsWith(row[2] + ' ' + row[1] + ' ' + row[0] + ' ')))
    assert.equal(row[8], tests.every((t) => t[1] === 'PASS') ? 'PASS' : 'FAIL')
  }
  assert.equal(matrix.filter((r) => r[8] === 'PASS').length, 214)
  assert.equal(matrix.filter((r) => r[8] === 'FAIL').length, 2)
  assert.equal(matrix.filter((r) => r[9]).length, 28)
  assert.equal(matrix.filter((r) => r[15] !== '—').length, 7)
})

test('every measured button has a next check and proof pointers resolve across the three rounds', async () => {
  const { readFileSync } = await import('node:fs')
  const root = new URL('../../docs/audits/system/underlag/', import.meta.url)
  const rows = (name) =>
    readFileSync(new URL(name + '.tsv', root), 'utf8')
      .trimEnd()
      .split('\n')
      .slice(1)
      .map((l) => l.split('\t'))
  const plan = rows('knapp-lage'),
    matrix = rows('knapp-meny')
  const evidence = ['extra-prov', 'fort-prov', 'knapp-prov'].flatMap(rows)
  assert.deepEqual(buttonPlan(matrix, evidence), plan)
  const counts = {}
  for (const [i, row] of plan.entries()) {
    assert.equal(row.length, 10)
    assert.deepEqual(row.slice(0, 6), matrix[i].slice(0, 6))
    assert.equal(row[7] === 'Utan koppling', !row[8])
    assert(row[9].length > 20)
    counts[row[7]] = (counts[row[7]] ?? 0) + 1
  }
  assert.deepEqual(counts, {
    Menyprov: 216,
    'Riktat prov': 108,
    Radgrupp: 177,
    'Annat urval': 683,
    'Utan koppling': 617,
  })
  assert.throws(() => buttonPlan(matrix, []))
})
