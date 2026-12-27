// Fixed local sample. Test the Boolean consumed by resolveDashboardWorkspaceState.
// The local web fixture authenticates its own owner as in agency.mjs.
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
  await db.query("SET LOCAL statement_timeout='15s'")
  const small = (await db.query("select id from companies where name='Testkund 1'")).rows
  assert.equal(small.length, 1)
  await db.query(
    "select set_config('request.jwt.claims',$1,true),set_config('request.jwt.claim.sub',$2,true)",
    [JSON.stringify({ sub: owner, role: 'authenticated' }), owner],
  )
  await db.query('SET LOCAL ROLE authenticated')
  for (const [size, id] of [
    ['Stort', company],
    ['Litet', small[0].id],
  ]) {
    const args = [id]
    assert.equal((await db.query('select count(*)::int as n from companies where id=$1', args)).rows[0].n, 1)
    for (const [table, condition] of [
      ['journal_entries', " and status='posted'"],
      ['customers', ''],
      ['invoices', ''],
      ['receipts', ''],
      ['transactions', ''],
      ['sie_imports', " and status='completed'"],
    ]) {
      const where = ' from ' + table + ' where company_id=$1' + condition
      const exact = 'select count(*)::int as n' + where
      const any = 'select exists(select 1' + where + ') as found'
      const n = (await db.query(exact, args)).rows[0].n
      const found = (await db.query(any, args)).rows[0].found
      assert.equal(found, n > 0)
      const samples = [[], []],
        pages = [[], []]
      for (let i = 0; i < 8; i++) {
        for (const j of i % 2 ? [1, 0] : [0, 1]) {
          const measure = await db.query(
            'explain (analyze, buffers, format json, timing off) ' + [exact, any][j],
            args,
          )
          const facts = measure.rows[0]['QUERY PLAN'][0]
          if (!i) continue
          samples[j].push(facts['Execution Time'])
          pages[j].push(facts.Plan['Shared Hit Blocks'] + facts.Plan['Shared Read Blocks'])
        }
      }
      const median = (z) => z.map((set) => set.sort((a, b) => a - b)[3])
      output.push([size, table, n, found, ...median(samples), ...median(pages)])
    }
  }
  await db.query('COMMIT')
} finally {
  await db.end()
}
console.log(output)
writeFileSync(folder + '/dashcost.json', JSON.stringify(output) + '\n', { mode: 0o600 })
