// Fixed local synthetic data only. Compare the first list response with a read-only
// keyset prototype. Do not write plans, record values or cursor keys to disk.
import pg from 'pg'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { fixture, sql, folder } from './suite.mjs'
if (process.env.AUDIT_FLOW_COPY !== 'pgflow10' || !sql('show data_directory').endsWith('/pgflow10'))
  throw Error('Requires disposable local copy')
const { company, owner } = fixture
const db = new pg.Client({
  host: '127.0.0.1',
  port: 58433,
  database: 'postgres',
  user: 'postgres',
  ssl: false,
})
await db.connect()
const output = []
try {
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
  await db.query("SET LOCAL statement_timeout='5s'")
  assert.equal(
    (
      await db.query(
        "select count(*)::int as n from companies where id=$1 and name='Testbolag A' and created_by=$2",
        [company, owner],
      )
    ).rows[0].n,
    1,
  )
  await db.query(
    "select set_config('request.jwt.claims',$1,true),set_config('request.jwt.claim.sub',$2,true)",
    [JSON.stringify({ sub: owner, role: 'authenticated' }), owner],
  )
  await db.query('SET LOCAL ROLE authenticated')
  for (const [table, cols] of [
    ['customers', 'id,name,customer_type,org_number,email,city,created_at,archived_at'],
    ['articles', 'id,name,article_number,type,unit,price_excl_vat,vat_rate'],
    ['suppliers', 'id,name,supplier_type,org_number,email,city,created_at,archived_at'],
  ]) {
    const where = ' from ' + table + ' where company_id=$1' + (table === 'articles' ? ' and active=true' : '')
    const reference = (await db.query('select id,name' + where + ' order by name,id', [company])).rows
    assert(reference.length > 1000)
    const original = 'select *' + where + ' order by name limit 1000'
    const first = 'select ' + cols + where + ' order by name,id limit 50'
    const more = 'select ' + cols + where + ' and (name,id)>($2,$3) order by name,id limit 50'
    const bytes = async (q, args) =>
      Number(
        (await db.query('select octet_length(json_agg(r)::text) as b from (' + q + ') r', args)).rows[0].b,
      )
    const args = [company]
    const size = [await bytes(original, args), await bytes(first, args)]
    const samples = [[], []],
      types = [new Set(), new Set()]
    for (let i = 0; i < 8; i++) {
      for (const j of i % 2 ? [1, 0] : [0, 1]) {
        const measure = await db.query(
          'explain (analyze, buffers, format json, timing off) ' + [original, first][j],
          args,
        )
        const facts = measure.rows[0]['QUERY PLAN'][0]
        assert.equal(facts.Plan['Actual Rows'], j === 0 ? 1000 : 50)
        if (i) samples[j].push(facts['Execution Time'])
        const visit = (n) => {
          types[j].add(n['Node Type'])
          for (const child of n.Plans ?? []) visit(child)
        }
        visit(facts.Plan)
      }
    }
    let end,
      requests = 0
    const actual = []
    do {
      const rows = (await db.query(end ? more : first, end ? [company, end.name, end.id] : args)).rows
      requests++
      actual.push(...rows.map((r) => r.id))
      end = rows.at(-1)
      if (rows.length < 50) break
      assert(requests <= Math.ceil(reference.length / 50))
    } while (end)
    assert.deepEqual(
      actual,
      reference.map((r) => r.id),
    )
    assert.equal(new Set(actual).size, actual.length)
    const measurements = samples.map((set) => set.sort((a, b) => a - b)[3])
    output.push([
      table,
      reference.length,
      1000,
      50,
      ...size,
      ...measurements,
      ...types.map((t) => [...t].join(', ')),
      requests,
      actual.length,
      new Set(actual).size,
    ])
  }
  await db.query('COMMIT')
} finally {
  await db.end()
}
console.log(output)
writeFileSync(folder + '/listcost.json', JSON.stringify(output) + '\n', { mode: 0o600 })
