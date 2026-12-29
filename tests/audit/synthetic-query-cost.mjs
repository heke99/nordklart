// Local PostgreSQL only. No application tables, real company data or HTTP calls.
// PGHOST=/path/to/local/socket PGPORT=... node tests/audit/synthetic-query-cost.mjs
import assert from 'node:assert/strict'
import pg from 'pg'

assert.ok(process.env.PGHOST?.startsWith('/'), 'An explicit local PostgreSQL socket directory is required')
const client = new pg.Client({host: process.env.PGHOST, application_name: 'synthetic-query-cost'})
const samples = 21
const result = {}
const q = sql => client.query(sql)
const quantile = (values, p) => values.toSorted((x, y) => x - y)[Math.ceil(values.length * p) - 1]

async function compare(label, variants) {
  const values = variants.map(() => [])
  for (let n = -1; n < samples; n++) {
    // Alternate execution order to limit load or cache bias. Discard warm-up.
    for (let i = 0; i < variants.length; i++) {
      const index = (i + n + 1) % variants.length
      const {sql, rows} = variants[index]
      const plan = (await q('EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON) ' + sql)).rows[0]['QUERY PLAN'][0]
      assert.equal(plan.Plan['Actual Rows'], rows)
      if (n >= 0) values[index].push(plan)
    }
  }
  result[label] = variants.map(({name}, i) => {
    const times = values[i].map(plan => plan['Execution Time'])
    const max = key => Math.max(...values[i].map(plan => plan.Plan[key]))
    return {name, samples, p50_ms:quantile(times,0.5), p95_ms:quantile(times,0.95),
      max_temp_blocks_written:max('Temp Written Blocks'), max_local_blocks_hit:max('Local Hit Blocks')}
  })
}

await client.connect()
try {
  await q("BEGIN; SET LOCAL statement_timeout='10s'; SET LOCAL max_parallel_workers_per_gather=0")
  const config = (await q("select current_setting('server_version') as version, current_setting('work_mem') as work_mem, current_setting('block_size') as block_size")).rows[0]
  await q(`
    CREATE TEMP TABLE bench_periods ON COMMIT DROP AS SELECT i AS id FROM generate_series(1,100000) i;
    CREATE TEMP TABLE bench_history ON COMMIT DROP AS
      SELECT i AS id, i/100 AS stamp, 1 AS company, repeat('x', 192) AS payload FROM generate_series(1,20000) i;
    CREATE INDEX ON bench_history(stamp);
    CREATE INDEX ON bench_history(company);
    CREATE TEMP TABLE bench_lines ON COMMIT DROP AS
      SELECT i AS voucher, a AS account, CASE WHEN a=1930 THEN 125 ELSE 0 END AS debit,
        CASE a WHEN 3001 THEN 100 WHEN 2611 THEN 25 ELSE 0 END AS credit
      FROM generate_series(1,100000) i CROSS JOIN unnest(ARRAY[1930,2611,3001]) a;
    CREATE TEMP TABLE bench_agency ON COMMIT DROP AS SELECT i AS id, 'Kund '||i AS name FROM generate_series(1,100) i;
    CREATE TEMP TABLE bench_bankgiro ON COMMIT DROP AS SELECT i AS company, 'active' AS status FROM generate_series(1,100) i;
    ANALYZE bench_periods; ANALYZE bench_history; ANALYZE bench_lines; ANALYZE bench_agency; ANALYZE bench_bankgiro;
  `)
  await compare('F09_head', [
    {name:'exact_count',sql:'SELECT count(*) FROM bench_periods',rows:1},
    {name:'limited',sql:'SELECT id FROM bench_periods LIMIT 1',rows:1},
  ])
  const base = 'SELECT * FROM bench_history WHERE company=1'
  const order = ' ORDER BY stamp DESC,id DESC LIMIT 500'
  const before = base + order + ' OFFSET 15000'
  const after = base + ' AND stamp<=50 AND (stamp<50 OR (stamp=50 AND id<5001))' + order
  const expected = Array.from({length:500},(_,i)=>5000-i)
  for(const sql of [before,after]) assert.deepEqual((await q(sql)).rows.map(x=>x.id),expected)
  const audit = [
    {name:'offset_page31',sql:before,rows:500},
    {name:'cursor_page31',sql:after,rows:500},
  ]
  await compare('F17_R5_audit',audit)
  const sums = 'SELECT account,sum(debit)-sum(credit) AS amount FROM bench_lines GROUP BY account ORDER BY account'
  assert.deepEqual((await q(sums)).rows.map(x=>Number(x.amount)),[12500000,-2500000,-10000000])
  await compare('F17_R5_prior', [
    {name:'ordered_lines',sql:'SELECT * FROM bench_lines ORDER BY voucher',rows:300000},
    {name:'account_sums',sql:sums,rows:3},
  ])
  const agency = 'SELECT id,name,(SELECT max(status) FROM bench_bankgiro WHERE company=id) AS bankgiro_status FROM bench_agency'
  const lists = ['*','id,name'].map(cols=>'SELECT '+cols+' FROM ('+agency+') v ORDER BY name,id')
  const ids = await Promise.all(lists.map(async sql => (await q(sql)).rows.map(x=>x.id)))
  assert.deepEqual(ids[0], ids[1])
  assert.equal(new Set(ids[0]).size,100)
  await compare('F70_projection',lists.map((sql,i)=>({name:i?'visible_fields':'all_fields',sql,rows:100})))
  console.log(JSON.stringify({config,result},null,2))
} finally {
  await q('ROLLBACK')
  await client.end()
}
