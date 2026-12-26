import { test } from 'node:test'
import assert from 'node:assert/strict'
import { summarize, overlay } from './ui/report.mjs'
const view = {
  role: 'owner',
  view: '/items',
  path: '/items',
  width: 390,
  errors: [],
  controls: [],
  state: 'BLOCKED',
}
const c = {
  idx: 0,
  type: 'button',
  label: 'Kund 123456',
  link: '',
  tab: 0,
  w: 40,
  h: 36,
  disabled: false,
  named: true,
  hit: true,
}
test('count control instances separately from equivalent rows, treat unidentified names as unknown', () => {
  const { summary, inventory } = summarize([
    {
      ...view,
      state: 'OPEN',
      controls: [
        c,
        { ...c, idx: 1 },
        { ...c, idx: 2, named: false, checked: 'TIMEOUT' },
        { ...c, idx: 3, named: null, w: 1, hit: false },
      ],
    },
  ])
  assert.equal(inventory.length, 3)
  assert.equal(inventory[0].at(-1), 2)
  assert.equal(summary.buttons, 4)
  assert.equal(summary.unnamed, 1)
  assert.equal(summary.unknown, 1)
  assert.equal(summary.hiddenCenter, 0)
  assert.deepEqual(summary.actions, { TIMEOUT: 1 })
  assert.ok(!JSON.stringify(inventory).includes('123456'))
})
test('repeat replaces only the exact role and width, even on regression', () => {
  const initial = [
    { ...view, role: 'viewer' },
    { ...view, width: 1440 },
    { ...view, state: 'OPEN', controls: [c] },
  ]
  const { latest, diff } = overlay(initial, [view])
  assert.equal(latest.length, 3)
  assert.equal(latest[2].state, 'BLOCKED')
  assert.equal(diff.length, 1)
  assert.equal(diff[0][4], 'OPEN')
  assert.throws(() => overlay(initial, [view, view]), /Repeated/)
  assert.throws(() => overlay(initial, [{ ...view, view: '/elsewhere' }]), /Missing/)
  assert.throws(() => summarize([view, view]), /Repeated/)
})
