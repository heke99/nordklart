import { test } from 'node:test'
import assert from 'node:assert/strict'
import { switchReport } from './switch-summary.mjs'

const lines = []
for (const round of [1, 2, 3]) {
  for (const width of [390, 1440]) {
    const names = Array.from({ length: 99 }, (_, i) => 'Testkund ' + (i + 1))
    const rotation = 31 * (round - 1)
    names.push(...names.splice(0, rotation))
    if (width === 390) names.reverse()
    names.push('Testbolag A')
    for (const [i, name] of names.entries()) {
      lines.push(JSON.stringify({
        round, width, name, navigations: 1, switchStatus: 200,
        elapsed: 240, returnMs: i ? 200 : null,
        beforeNavigationMs: 100, headersMs: 90, domMs: 30, visibleMs: 20,
        stages: { selection: { received: 3, headers: 60, gateway: 'ignored' }, destination: { received: 122, headers: 166 } },
      }))
    }
  }
}

test('keeps the complete rotated schedule, without gateway details', () => {
  const report = switchReport(lines.join('\n'))
  assert.equal(report.trim().split('\n').length, 601)
  assert(report.includes('1\t390\tTestkund 99\t240\t\t1\t100\t90\t30\t20\t57\t44'))
  assert(!report.includes('ignored'))
})
test('rejects missing, duplicated, misdirected and failed switches', () => {
  assert.throws(() => switchReport(lines.slice(1).join('\n')))
  assert.throws(() => switchReport([...lines, lines[0]].join('\n')))
  for (const change of [{ name: 'Testkund 3' }, { navigations: 2 }, { elapsed: 10 }, { switchStatus: 503 }, { failedSwitch: true }]) {
    assert.throws(() => switchReport([JSON.stringify({ ...JSON.parse(lines[0]), ...change }), ...lines.slice(1)].join('\n')))
  }
})
