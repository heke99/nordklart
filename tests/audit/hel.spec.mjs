import { test } from 'node:test'
import assert from 'node:assert/strict'
import { read } from './inventory.mjs'

const asset = name => read('docs/audits/system/underlag/' + name).trim()
const tsv = name => {
  const [heading, ...rows] = asset(name + '.tsv').split('\n').map(l => l.split('\t'))
  for (const row of rows) assert.equal(row.length, heading.length, row.join(' '))
  return rows
}
const sum = (rows, i) => rows.reduce((v, r) => v + Number(r[i]), 0)

test('Four bounded read-only aggregate checks and the original field set', () => {
  const queries = read('tests/audit/hel/recheck.sql')
  const checks = JSON.parse(asset('hel-drift.json'))
  assert.equal(checks.length, 4)
  assert.equal(queries.match(/BEGIN READ ONLY;\nSET LOCAL statement_timeout='5s';\nSET LOCAL lock_timeout='500ms';/g)?.length, 4)
  assert.equal(queries.match(/^COMMIT;$/gm)?.length, 4)
  for (const result of checks) {
    assert.equal(result.ro, 'on')
    assert.match(result.ts, /^2026-12-29 /)
    for (const [k,v] of Object.entries(result)) {
      if (!['ts','ro'].includes(k)) assert.match(String(v), /^\d+$/)
    }
  }
  const fields = tsv('tryck-schema')
  assert.equal(checks[0].fields_checked, fields.length)
  assert.equal(checks[0].fields_missing, fields.length)
  const pairs = [...queries.split('plans as (')[0].matchAll(/\('([a-z0-9_]+)','([a-z0-9_]+)'\)/g)].map(m => m[1]+'.'+m[2])
  assert.deepEqual(pairs.sort(), fields.map(r => r[1]+'.'+r[2]).sort())
  assert.equal(checks[0].missing_prices, 7)
  assert.equal(checks[0].missing_one_off, 1)
  assert.equal(checks[2].entries, 53)
  assert.equal(Number(checks[2].journal_lines), 147)
})

test('View, link, HTTP and action counts agree by role and width', () => {
  const views = tsv('hel-vyer')
  const baseline = tsv('fort-vyer').filter(r => r[2] === '390')
  const expected = baseline.flatMap(r => ['360','1280'].map(w => [r[0],r[1],w].join(' ')))
  const key = r => r.slice(0,3).join(' ')
  assert.deepEqual(views.map(key).sort(), expected.sort())
  assert.equal(new Set(expected).size,352)
  const actions = tsv('hel-tryck')
  const failed = tsv('hel-felsvar')
  assert.equal(sum(views,8), sum(tsv('hel-lankar'),5))
  assert.equal(sum(views,9), actions.length)
  assert.equal(sum(views,12), failed.length)
  for (const row of views) {
    const pressed = actions.filter(r => key(r) === key(row))
    assert.equal(Number(row[9]), pressed.length)
    assert.equal(Number(row[10]), pressed.filter(r => ['Öppnad','Vald'].includes(r[6])).length)
    assert.equal(Number(row[12]), failed.filter(r => key(r) === key(row)).length)
  }
  const paths = tsv('hel-kod')
  assert.equal(paths.length,720)
  assert.equal(paths.filter(r => r[5] === 'Kontrollera').length,3)
})

test('Deep-link outcomes reproduce for two viewport widths', () => {
  const rows = tsv('hel-direktprov')
  for (const w of ['360','1280']) {
    const result = Object.fromEntries(rows.filter(r => r[0] === w).map(r => [r[1], r[3]]))
    assert.equal(result['V1 flik'], 'Alla')
    assert.equal(result['V1 betald efter val'], '0')
    assert.equal(result['V1 efter omladdning'], 'Alla')
    assert.match(result['V2 fakturor'], /100 kr att få in/)
    assert.equal(result['V3 filter'], 'false')
    assert.match(result['V4 sida 1'], / 0$/)
    assert.match(result['V4 sida 2'], / 1$/)
    assert.match(result['V5 läsfel'], / 20$/)
    assert.equal(result['V6 exportformulär'], '0')
    assert.equal(result['V6 kontroll med katalogadress'], '1')
    assert.match(result['V7 periodfel'], /Skapa ett räkenskapsår/)
    assert.match(result['V8 efter sidfel'], /Sida 1 av 2/)
    assert.equal(result['V8 rad från sida 2'], '1')
  }
})

test('New observations have unique IDs and consistent severity', () => {
  const findings = ['kop','belopp','lon','webb'].flatMap(f =>
    [...read('docs/audits/system/hel-'+f+'.md').matchAll(/^### ([EMLV]\d+) · (P[012]) · /gm)])
  assert.equal(new Set(findings.map(m => m[1])).size,38)
  assert.deepEqual(['P0','P1','P2'].map(p => findings.filter(m => m[2] === p).length), [13,22,3])
})

test('Same PostgreSQL tests after direct installation and upgrade', () => {
  const cases = tsv('hel-postgres')
  assert.equal(new Set(cases.map(r => r[0])).size, 127)
  assert.deepEqual([1,2,3,4,5].map(i => sum(cases,i)), [903,901,2,903,0])
  for(const row of cases)assert.equal(Number(row[1]), Number(row[2])+Number(row[3]))
  const refs = tsv('hel-referenser')
  for (const row of refs)assert.equal(Number(row[2]),Number(row[4])+Number(row[5]))
})

test('Printed scope agrees with published web tables', () => {
  const views = tsv('hel-vyer')
  const links = tsv('hel-lankar')
  assert.deepEqual([5,6,8,9,10,12].map(i=>sum(views,i)), [15331,1582,13036,183,181,20])
  assert.equal(links.length,305)
  assert.equal(links.filter(r=>r[7].includes('samma adress')).length,209)
  assert.equal(links.filter(r=>r[7].includes('lokalt GET')).length,67)
  assert.equal(links.filter(r=>r[8]==='200').length,65)
  assert.equal(sum(tsv('hel-referenser'),4),9477)
  const tabs=tsv('hel-flikar')
  assert.equal(tabs.length,6)
  assert.ok(tabs.every(r=>r[3]==='Ja'&&r[4]==='Ja'))
  assert.equal(tabs.filter(r=>r[5]==='/salary').length,2)
})
