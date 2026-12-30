// Isolate SQL behind two dashboard figures. Freeze the example end date.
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
  const period = fixture.period
  const dates = (
    await db.query(
      'select period_start::text as start,opening_balance_entry_id as opening from fiscal_periods where company_id=$1 and id=$2',
      [company, period],
    )
  ).rows
  assert.deepEqual(dates, [{ start: '2026-01-01', opening: null }])
  const sum =
    "select s.account_number,s.debit,s.credit from public.account_period_sums($1,$2,$3,$4,null,array['year_end','year_end_closing']) s"
  const prior =
    "select account_number,debit,credit from public.compute_prior_opening_balances($1,'2026-01-01')"
  const base =
    "select l.account_number, sum(l.debit_amount) as debit,sum(l.credit_amount) as credit from journal_entries j join journal_entry_lines l on l.journal_entry_id=j.id where j.company_id=$1 and j.fiscal_period_id=$2 and ($3::date is null or j.entry_date>=$3) and j.entry_date<=$4 and j.status in('posted','reversed') and (j.source_type is null or j.source_type::text not in ('year_end','year_end_closing')) group by l.account_number"
  const total =
    "select (coalesce(sum(credit-debit) filter(where account_number ~ '^[3-8]' and account_number<>'8999'),0)*100)::bigint as ore,count(*)::int as n from ("
  const end = '2026-12-27'
  for (const [title, start, until] of [
    ['Ingående balans', null, null],
    ['Fram till månad', '2026-01-01', '2026-11-30'],
    ['År', null, end],
    ['Månad', '2026-12-01', end],
  ]) {
    const query = until ? sum : prior,
      args = until ? [company, period, start, until] : [company]
    const values = await db.query(total + query + ') t', args)
    const { ore, n } = values.rows[0]
    if (until) {
      const independent = await db.query(total + base + ') t', args)
      assert.deepEqual(values.rows, independent.rows)
    } else assert.equal(Number(ore), 0)
    const measured = []
    for (let i = 0; i < 4; i++) {
      const facts = (await db.query('explain (analyze,buffers,format json,timing off) ' + query, args))
        .rows[0]['QUERY PLAN'][0]
      if (!i) continue
      measured.push(facts['Execution Time'])
    }
    output.push([
      title,
      until ? 1 : 2,
      n,
      Number(ore) / 100,
      ...measured,
      [...measured].sort((a, b) => a - b)[1],
    ])
  }
  await db.query('COMMIT')
} finally {
  await db.end()
}
console.log(output)
writeFileSync(folder + '/periodcost.json', JSON.stringify(output) + '\n', { mode: 0o600 })
