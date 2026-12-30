// Follow-up to synthetic-query-cost.mjs. Linux only, a single local PostgreSQL
// session and temp tables. Read only the scheduler counters of our own backend.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import pg from 'pg'

assert.ok(process.env.PGHOST?.startsWith('/'), 'Set the local PostgreSQL socket directory')
const db = new pg.Client({host: process.env.PGHOST, application_name: 'sie-query-cost'})
const samples = 31
const query = sql => db.query(sql)
const percentile = (values, p) => +values.toSorted((a, b) => a - b)[Math.ceil(values.length * p) - 1].toFixed(3)
const timed = sql => 'EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON) ' + sql
function scheduler() {
  const [cpu, wait] = readFileSync('/proc/' + db.processID + '/schedstat', 'utf8').split(' ').map(Number)
  const throttled = Number(readFileSync('/sys/fs/cgroup/cpu.stat', 'utf8').match(/^nr_throttled (\d+)/m)?.[1])
  return {cpu,wait,throttled}
}

async function measure(name, variants) {
  const results = variants.map(() => [])
  for (let i = -1; i < samples; i++) {
    for (let j = 0; j < variants.length; j++) {
      const n = (i + j + 1) % variants.length
      const {sql, rows} = variants[n]
      const start = scheduler()
      const res = await query(timed(sql))
      const end = scheduler()
      const plan = res.rows[0]['QUERY PLAN'][0]
      assert.equal(plan.Plan['Actual Rows'], rows)
      assert.equal(plan.JIT, undefined)
      if (i !== -1) results[n].push({
        ms:plan['Execution Time'], cpu:(end.cpu - start.cpu)/1e6, wait:(end.wait - start.wait)/1e6,
        throttled:end.throttled - start.throttled, temp:plan.Plan['Temp Written Blocks'],
      })
    }
  }
  for(const [n, data] of results.entries()) {
    const metrics = {}
    for(const key of ['ms','cpu','wait']) {
      const values = data.map(row => row[key])
      metrics[key] = {p50:percentile(values,0.5),p95:percentile(values,0.95)}
    }
    const p95Sample = data.toSorted((a,b)=>a.ms-b.ms)[Math.ceil(0.95 * data.length)-1]
    console.log(JSON.stringify({name,variant:variants[n].name,samples,metrics,p95Sample,
      max_temp:Math.max(...data.map(x=>x.temp)),throttled_queries:data.filter(x=>x.throttled).length}))
  }
}

await db.connect()
try {
  await query("BEGIN; SET LOCAL statement_timeout='5s'; SET LOCAL max_parallel_workers_per_gather=0")
  console.log((await query("select current_setting('jit') as jit,pg_jit_available() as jit_available,current_setting('work_mem') as work_mem")).rows)
  await query(`
    CREATE TEMP TABLE bench_lines ON COMMIT DROP AS
      SELECT i AS voucher, a AS account, CASE WHEN a=1930 THEN 125 ELSE 0 END AS debit,
        CASE a WHEN 3001 THEN 100 WHEN 2611 THEN 25 ELSE 0 END AS credit
      FROM generate_series(1,100000) i CROSS JOIN unnest(ARRAY[1930,2611,3001]) a;
    ANALYZE bench_lines;
  `)
  const totals = 'SELECT account,sum(debit)-sum(credit) AS amount FROM bench_lines GROUP BY account ORDER BY account'
  const output = sql => `SELECT jsonb_build_object('row_count',count(*),'movements',coalesce(jsonb_object_agg(account,amount::text),'{}'::jsonb)) AS value FROM (${sql}) s WHERE left(account::text,1) IN ('3','4','5','6','7','8','9') AND amount<>0`
  const compact = output(totals)
  assert.deepEqual((await query(compact)).rows[0].value,{row_count:1,movements:{3001:'-10000000'}})
  await measure('same_300k',[
    {name:'ordered_lines',sql:'SELECT * FROM bench_lines ORDER BY voucher',rows:300000},
    {name:'account_sums',sql:totals,rows:3},
    {name:'one_json',sql:compact,rows:1},
  ])
  // 7,000 four-digit P&L accounts, 100,000 vouchers. Numeric as in the ledger.
  const broad = output(`SELECT (3000+voucher%7000)::text AS account,sum(debit::numeric)-sum(credit::numeric) AS amount
    FROM bench_lines WHERE account=3001 GROUP BY 1`)
  const {value} = (await query(broad)).rows[0]
  assert.equal(value.row_count,7000)
  assert.equal(Object.keys(value.movements).length,7000)
  assert.equal(Object.values(value.movements).reduce((a,b)=>a+Number(b),0),-10000000)
  console.log('Compact JSON bytes:',Buffer.byteLength(JSON.stringify(value)))
  await measure('broad_chart',[{name:'one_json',sql:broad,rows:1}])
} finally {
  await query('ROLLBACK')
  await db.end()
}
