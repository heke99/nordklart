import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addFindings, register } from './findings.mjs'
test('finding links preserve priorities from headings, decisions and paragraphs', () => {
  const found = []
  const html = addFindings(
    '<h3 id="intro">F10 · Betalning</h3><strong>F33 · P1 att utreda · Tid.</strong><h3>F26 · Utred före deklarationsprov · SRU</h3>',
    'Översikt',
    found,
  )
  assert.match(html, /<h3 id="F10">F10 · Betalning/)
  assert.deepEqual(
    found.map((f) => [f.rank, f.title]),
    [
      ['P0', 'Betalning'],
      ['P1', 'Tid'],
      ['Utred', 'SRU'],
    ],
  )
  assert.throws(() => register(found), /Incomplete/)
  assert.throws(() => addFindings(html, 'Översikt', found), /Invalid/)
})
