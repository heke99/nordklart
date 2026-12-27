import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { repo, here } from './inventory.mjs'

const read = file => readFileSync(resolve(repo, 'docs/audits/system/underlag', file), 'utf8').trim()
const results = JSON.parse(read('drift.json'))
const sql = readFileSync(resolve(here, 'produktion.sql'), 'utf8')
const checks = Object.fromEntries(sql.split(/^-- (\w+)\n/gm).slice(1).reduce((pairs, part, i, parts) => {
  if (i % 2 === 0) pairs.push([part, parts[i+1].trim()])
  return pairs
}, []))

test('Every measured check has a bounded read-only transaction', () => {
  assert.deepEqual(Object.keys(checks), Object.keys(results))
  for (const statement of Object.values(checks)) {
    assert.match(statement, /^BEGIN READ ONLY; SET LOCAL statement_timeout='5s'; SET LOCAL lock_timeout='500ms';\n(select|with)\b/i)
    assert.ok(statement.endsWith(';\nCOMMIT;'))
  }
  assert.equal(results.status[0].ro, 'on')
})

test('Six schema groups and 494 migration digests match the reviewed reference', () => {
  const snapshot = read('schema-web.txt').split('\n')
  assert.equal(results.schema.length, 6)
  for (const {kind,objects,kind_hash} of results.schema)
    assert.ok(snapshot.includes([kind,objects,kind_hash].join('|')))
  const files = read('migrationer.tsv').split('\n').slice(1)
  assert.equal(files.length, results.ledger[0].repo)
  for (const path of files) {
    const hash = createHash('sha256').update(readFileSync(resolve(repo,path))).digest('hex')
    const pair = "('" + path.split('/').pop() + "','" + hash + "')"
    assert.ok(checks.ledger.includes(pair) && checks.missing.includes(pair), path)
  }
})

test('Literal write locations and missing fields can be regenerated from the reviewed code', () => {
  const fields = JSON.parse(execFileSync(process.execPath,[resolve(here,'write-fields.mjs')], {encoding:'utf8'}))
  assert.equal(fields.length,3359)
  const pairs = new Set(fields.map(([t,c]) => "('" + t + "','" + c + "')"))
  assert.equal(pairs.size,1418)
  for (const pair of pairs) assert.ok(checks.writes.includes(pair))
  const missing = list => new Set(list.flatMap(r => r.missing.split(', ').map(c => r.relation + '.' + c)))
  const all = missing(results.fields)
  const writes = missing(results.writes)
  assert.equal(all.size,36)
  assert.equal(writes.size,9)
  assert.deepEqual(all,new Set(read('tryck-schema.tsv').split('\n').slice(1).map(row => row.split('\t').slice(1,3).join('.'))))
  for (const pair of writes) assert.ok(all.has(pair))
  const lines = fields.filter(([t,c]) => writes.has(t+'.'+c)).map(row => row.join('\t'))
  assert.deepEqual(lines,read('skrivningar.tsv').split('\n').slice(1))
})
