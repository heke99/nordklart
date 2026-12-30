import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pressCoverage, fieldCoverage } from './continuation/report.mjs'
test('round ten evidence agrees with each step, method and open acceptance case', async () => {
  const { readFileSync } = await import('node:fs')
  const root = new URL('../../docs/audits/system/underlag/', import.meta.url)
  const read = (name) => readFileSync(new URL(name, root), 'utf8')
  const rows = (name) =>
    read(name + '.tsv')
      .trimEnd()
      .split('\n')
      .slice(1)
      .map((row) => row.split('\t'))
  const expected = JSON.parse(read('resultat.json')).press
  const trials = rows('tryck-prov')
  const methods = rows('tryck-metoder')
  const previous = rows('knapp-metoder')
  const open = rows('tryck-kvar')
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

test('button results keep the first attempt and reject broken evidence', () => {
  const source = [['/app', 'owner', '390', '1', 'main', 'A', 'READY', 'Utan koppling', '', 'Följ upp']]
  const step = {
    name: 'K0001 Hinder 390 owner /app stopp',
    step: 'FIRST-001',
    group: 'first',
    status: 'BLOCKED',
  }
  const retry = { name: 'K0001 Klick 390 owner /app omprov', step: 'NEXT-001', group: 'next', status: 'PASS' }
  const [trial] = pressCoverage(source, [step, retry])
  assert.deepEqual(trial.slice(10, 13), ['Klick', 'PASS', 'FIRST-001, NEXT-001'])
  for (const name of ['K0002', 'Mobil', '1440', 'viewer', '/else']) {
    const index = ['K0002', 'Mobil', '1440', 'viewer', '/else'].indexOf(name)
    const parts = retry.name.split(' ')
    parts[index] = name
    assert.throws(() => pressCoverage(source, [{ ...retry, name: parts.join(' ') }]))
  }
  assert.throws(() => pressCoverage(source, []))
  assert.throws(() => pressCoverage(source, [step, step]))
  assert.throws(() => pressCoverage(source, [{ ...retry, status: 'BLOCKED' }]))
})
test('every republished control and timing is traceable to one source', async () => {
  const { readFileSync } = await import('node:fs')
  const root = new URL('../../docs/audits/system/underlag/', import.meta.url)
  const get = (name) => readFileSync(new URL(name, root), 'utf8')
  const read = (name) =>
    get(name + '.tsv')
      .trimEnd()
      .split('\n')
      .slice(1)
      .map((l) => l.split('\t'))
  const prior = read('knapp-lage'),
    matrix = read('tryck-lage'),
    timing = read('tryck-tider')
  const rows = read('tryck-prov').map(([step, status, name]) => ({
    step,
    status,
    name,
    group: step.split('-')[0],
  }))
  const { press } = JSON.parse(get('resultat.json'))
  assert.equal(prior.length, 1801)
  assert.deepEqual(pressCoverage(prior, rows), matrix)
  const tagged = rows.filter((r) => /^K\d{4} /.test(r.name))
  assert.equal(new Set(tagged.map((r) => r.name.slice(0, 5))).size, 1300)
  assert.equal(
    tagged.length,
    matrix.reduce((n, r) => n + (r[12] ? r[12].split(', ').length : 0), 0),
  )
  assert(
    matrix.every(
      (r) => r.length === 14 && r[13] && Boolean(r[12]) === ['Utan koppling', 'Annat urval'].includes(r[8]),
    ),
  )
  const totals = (field) =>
    matrix.reduce((t, r) => {
      if (r[field]) t[r[field]] = (t[r[field]] ?? 0) + 1
      return t
    }, {})
  assert.deepEqual(totals(10), press.modes)
  assert.deepEqual(totals(11), press.last)
  assert.equal(matrix.filter((r) => r[12].includes(',')).length, press.repeated)
  for (const width of ['390', '1440']) {
    const subset = timing.filter((r) => r[0] === width)
    assert.equal(subset.length, 100)
    assert.equal(new Set(subset.map((r) => r[2])).size, 100)
    for (const [i, r] of subset.entries()) {
      assert.equal(Number(r[1]), i + 1)
      assert.equal(i === 0, !r[3])
      assert(Number(r[4]) > 0)
      const trial = tagged.find((t) =>
        t.name.includes('Klick ' + width + ' owner /agency/clients Centrerad rad ' + r[2] + ' '),
      )
      assert(trial)
      assert.equal(matrix[Number(trial.name.slice(1, 5)) - 1][12], trial.step)
    }
  }
})
test('register comparison checks every row on a fixed sample', async () => {
  const { readFileSync } = await import('node:fs')
  const data = readFileSync(
    new URL('../../docs/audits/system/underlag/tryck-register.tsv', import.meta.url),
    'utf8',
  )
    .trimEnd()
    .split('\n')
    .slice(1)
    .map((l) => l.split('\t'))
  assert.deepEqual(
    data.map((r) => r[0]),
    ['customers', 'articles', 'suppliers'],
  )
  for (const r of data) {
    assert.equal(r.length, 13)
    assert.deepEqual(r.slice(2, 4), ['1000', '50'])
    assert(Number(r[4]) > Number(r[5]))
    assert(Number(r[6]) > 0 && Number(r[7]) > 0)
    assert.equal(Number(r[10]), Math.ceil(Number(r[1]) / 50))
    assert.deepEqual(r.slice(11), [r[1], r[1]])
  }
})
test('dashboard existence checks always agree with exact counts in both companies', async () => {
  const { readFileSync } = await import('node:fs')
  const data = readFileSync(
    new URL('../../docs/audits/system/underlag/tryck-oversikt.tsv', import.meta.url),
    'utf8',
  )
    .trimEnd()
    .split('\n')
    .slice(1)
    .map((l) => l.split('\t'))
  assert.equal(data.length, 12)
  for (const name of ['Stort', 'Litet']) {
    const rows = data.filter((r) => r[0] === name)
    assert.equal(new Set(rows.map((r) => r[1])).size, 6)
    for (const r of rows) {
      assert.equal(r.length, 8)
      assert.equal(r[3], String(Number(r[2]) > 0))
      assert(r.slice(4).every((n) => Number(n) >= 0))
    }
  }
})
test('the 306 other controls align to the previous inventory and to actual steps', async () => {
  const { readFileSync } = await import('node:fs')
  const root = new URL('../../docs/audits/system/underlag/', import.meta.url)
  const get = (name) => readFileSync(new URL(name, root), 'utf8')
  const read = (name) =>
    get(name + '.tsv')
      .trimEnd()
      .split('\n')
      .slice(1)
      .map((l) => l.split('\t'))
  const prior = read('fort-reglage').filter((r) => r[6] !== 'button')
  const checks = read('tryck-prov').map(([step, status, name]) => ({
    step,
    status,
    name,
    group: step.split('-')[0],
  }))
  const fields = read('tryck-falt')
  assert.deepEqual(fieldCoverage(prior, checks), fields)
  assert.equal(fields.length, 306)
  assert.equal(fields.length + read('tryck-lage').length, read('fort-reglage').length)
  assert(fields.every((r) => r.length === 12 && r[10] && r[11]))
  const totals = (i) =>
    fields.reduce((a, r) => {
      a[r[i]] = (a[r[i]] ?? 0) + 1
      return a
    }, {})
  const { press } = JSON.parse(get('resultat.json'))
  assert.deepEqual(totals(6), { combobox: 180, tab: 78, switch: 38, checkbox: 10 })
  assert.deepEqual(totals(9), press.fields)
  assert.deepEqual(totals(10), press.fieldStatus)
  assert.throws(() => fieldCoverage(prior, []))
  assert.throws(() => fieldCoverage(prior, checks.concat(checks)))
})
test('cost medians describe queries, not total browser time', async () => {
  const { readFileSync } = await import('node:fs')
  const root = new URL('../../docs/audits/system/underlag/', import.meta.url)
  const get = (name) => readFileSync(new URL(name, root), 'utf8')
  const periods = get('tryck-period.tsv')
    .trimEnd()
    .split('\n')
    .slice(1)
    .map((l) => l.split('\t'))
  assert.equal(periods.length, 4)
  for (const row of periods) {
    assert.equal(
      Number(row[7]),
      row
        .slice(4, 7)
        .map(Number)
        .sort((a, b) => a - b)[1],
    )
  }
  const { count, peak, parallel, busy } = JSON.parse(get('resultat.json')).press.periodPoll
  assert.equal(count, 320)
  assert(peak > 1 && parallel > 0 && parallel <= busy && busy <= count)
})
test('field follow-up retains all prior schema references and six indirect writes', async () => {
  const { readFileSync } = await import('node:fs')
  const root = new URL('../../docs/audits/system/underlag/', import.meta.url)
  const get = (name) =>
    readFileSync(new URL(name + '.tsv', root), 'utf8')
      .trimEnd()
      .split('\n')
      .slice(1)
      .map((l) => l.split('\t'))
  const prior = get('schemaavvikelser'),
    result = get('tryck-schema')
  const grouped = new Map(result.map((r) => [r[1] + '.' + r[2], r]))
  assert.equal(grouped.size, 36)
  assert.equal(
    result.reduce((n, r) => n + Number(r[4]), 0),
    prior.length + 6,
  )
  assert(result.every((r) => r[3] === 'Saknas' && r[8].length > 20))
  for (const [table, column, , file, line] of prior) {
    const row = grouped.get(table + '.' + column)
    assert(row[5].split(', ').includes(file + ':' + line))
  }
})
test('the two captured inventories count occurrences, including repeated links and names', async () => {
  const { readFileSync } = await import('node:fs')
  const { compareSamples, linkTargets } = await import('./continuation/inventory-follow.mjs')
  const root = new URL('../../docs/audits/system/underlag/', import.meta.url)
  const read = (name) =>
    readFileSync(new URL(name + '.tsv', root), 'utf8')
      .trimEnd()
      .split('\n')
      .slice(1)
      .map((l) => l.split('\t'))
  const full = read('ui-reglage'),
    more = read('fort-reglage')
  const { diff, matched, extra } = compareSamples(full, more)
  assert.deepEqual({ matched, extra }, { matched: 1847, extra: 260 })
  assert.deepEqual(
    { matched, extra },
    JSON.parse(readFileSync(new URL('resultat.json', root), 'utf8')).press.overlap,
  )
  assert.equal(matched + extra, more.length)
  assert.equal(
    diff.reduce((n, r) => n + r[6], 0),
    12,
  )
  assert.deepEqual(
    diff.map((r) => r.map(String)),
    read('tryck-skillnad'),
  )
  const first = ['/x', 'owner', '390', 'main', 'button', 'Test']
  const next = [...first.slice(0, 3), 'OPEN', '1', ...first.slice(3)]
  const repeated = compareSamples([[...first, ...Array(9), '3']], [next, next])
  assert.equal(repeated.matched, 2)
  assert.equal(repeated.diff[0][6], 1)
  const links = linkTargets(full, read('sidprov'), read('tryck-metoder'))
  assert.deepEqual(
    links.map((r) => r.map(String)),
    read('tryck-lankar'),
  )
  assert.equal(links.length, 144)
  assert.equal(
    links.reduce((n, r) => n + r[1], 0),
    14381,
  )
  assert.equal(
    links.reduce((n, r) => n + r[4], 0),
    6,
  )
  assert.equal(
    links.filter((r) => r[7].startsWith('Utan tidigare')).reduce((n, r) => n + r[1], 0),
    269,
  )
  assert(!links.some((r) => r[5] === 'Utred'))
})
test('the native Tab sweep covers each earlier input, select and textarea occurrence once', async () => {
  const { readFileSync } = await import('node:fs')
  const root = new URL('../../docs/audits/system/underlag/', import.meta.url)
  const tab = (name) =>
    readFileSync(new URL(name + '.tsv', root), 'utf8')
      .trimEnd()
      .split('\n')
      .slice(1)
      .map((l) => l.split('\t'))
  const first = tab('ui-reglage').filter((r) => ['input', 'select', 'textarea'].includes(r[4]))
  const expected = first.flatMap((r) => Array(Number(r[15])).fill([...r.slice(0, 6), r[8]].join('|')))
  const actual = tab('tryck-tab')
  assert.deepEqual(actual.map((r) => [...r.slice(0, 6), r[7]].join('|')).sort(), expected.sort())
  assert.equal(actual.length, 456)
  const visited = new Set(),
    modes = {}
  for (const r of actual) {
    assert.equal(r.length, 13)
    visited.add([...r.slice(0, 3), r[6]].join('|'))
    modes[r[10]] = (modes[r[10]] ?? 0) + 1
    assert.equal(r[10] === 'Fokus', Number(r[9]) > 0)
    assert.equal(r[10] === 'Fokus', ['ja', 'nej'].includes(r[11]))
  }
  assert.equal(visited.size, actual.length)
  assert.equal(new Set(actual.map((r) => r.slice(0, 3).join('|'))).size, 85)
  assert.deepEqual(modes, JSON.parse(readFileSync(new URL('resultat.json', root), 'utf8')).press.keyboard)
})
test('the frozen payroll and disposal findings agree with the database and UI observations', async () => {
  const { readFileSync } = await import('node:fs')
  const root = new URL('../../docs/audits/system/underlag/', import.meta.url)
  const read = (file) => readFileSync(new URL(file, root), 'utf8')
  const items = read('tryck-prov.tsv')
    .trimEnd()
    .split('\n')
    .slice(1)
    .map((l) => l.split('\t'))
  const steps = new Map(items.map((r) => [r[0], r]))
  const actual = (name, n) => JSON.parse(steps.get(name + '-' + String(n).padStart(3, '0'))[4])
  for (const delta of [0, 44]) {
    assert.deepEqual(actual('PAYPRESS', 37 + delta), [true, true, true])
    assert.deepEqual(actual('PAYPRESS', 38 + delta), [0, 0])
    assert.deepEqual(actual('PAYPRESS', 41 + delta), [true, 14000])
    assert.deepEqual(actual('PAYPRESS', 45 + delta), [true, 14000])
  }
  for (const delta of [0, 42]) {
    assert.deepEqual(actual('PAYFOLLOW', 31 + delta), [
      ['DELETE', 200, null],
      ['PATCH', 200, 24700],
    ])
    assert.deepEqual(actual('PAYFOLLOW', 33 + delta), [0, 24700])
    assert.deepEqual(actual('PAYFOLLOW', 35 + delta), 24000)
  }
  for (const offset of [0, 32]) {
    for (const [n, price, vat, adjust, loss] of [
      [8, 60000, 12000, 9800, 0],
      [16, 0, 0, 9800, 48000],
      [24, 60000, 12000, 0, 0],
      [32, 0, 0, 0, 48000],
    ]) {
      const step = n + offset
      assert.equal(actual('ASSETDECIMAL', step - 3), 200)
      assert.deepEqual(actual('ASSETDECIMAL', step - 2), [price, vat, adjust, true, true])
      assert.deepEqual(actual('ASSETDECIMAL', step - 1), [1, price, vat, adjust])
      assert.deepEqual(
        actual('ASSETDECIMAL', step),
        [1, price, vat, adjust, adjust, loss, -48000, 0].map((x, i) => ([2, 3].includes(i) && x ? -x : x)),
      )
      assert.equal(actual('ASSETDECIMAL', step + 1), true)
    }
  }
  const lines = read('tryck-kontroll.txt').split('\n')
  const totals = lines.filter((r) => r.startsWith('posted-and-reversed|'))
  assert.equal(totals.length, 2)
  assert.equal(totals[0], totals[1])
  const [, , n, unbalanced, d, c] = totals[0].split('|')
  assert.equal(unbalanced, '0')
  assert.equal(d, c)
  assert(lines.includes(['direct-lines', n, d, c].join('|')))
  assert(lines.includes('asset-postings|7973|4|192000|0'))
  assert(lines.includes('asset-postings|1930|4|240000|0'))
  assert(lines.includes('asset-postings|2641|4|0|39200'))
})
test('name observations are deduplicated and retain source trials', async () => {
  const { readFileSync } = await import('node:fs')
  const root = new URL('../../docs/audits/system/underlag/', import.meta.url)
  const table = (file) =>
    readFileSync(new URL(file + '.tsv', root), 'utf8')
      .trimEnd()
      .split('\n')
      .slice(1)
      .map((l) => l.split('\t'))
  const rows = table('tryck-namn')
  const fields = new Map(table('tryck-falt').map((r) => [r[0], r]))
  assert.equal(rows.length, 110)
  assert.equal(new Set(rows.map((r) => r[0])).size, 110)
  assert.equal(rows.filter((r) => r[5] === 'combobox').length, 96)
  assert.equal(rows.filter((r) => r[5] === 'switch').length, 14)
  assert.equal(new Set(rows.map((r) => r[1])).size, 30)
  for (const r of rows) {
    const src = fields.get(r[0])
    assert.deepEqual(r.slice(0, 7), [...src.slice(0, 4), ...src.slice(5, 8)])
    assert(r[7].split(', ').every((k) => src[11].split(', ').includes(k)))
  }
})
