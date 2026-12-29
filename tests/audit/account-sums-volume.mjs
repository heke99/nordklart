// Disposable, fully migrated pg-real cluster with cron disabled. Each run commits
// four synthetic vouchers for a NEW company so the separate RPC connection can see them.
// From the project root, with PGHOST (Unix socket), PGPORT, PGUSER and PGDATABASE set:
// NODE_ENV=test VITEST_PG_REAL=1 AUDIT_PGDATA=/path/to/lab/data LOCAL_POSTGREST_BIN=/path/to/postgrest node --import tsx tests/audit/account-sums-volume.mjs
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { once } from 'node:events'
import pg from 'pg'
import { createClient } from '@supabase/supabase-js'
import { fetchAccountSums } from '../../lib/reports/account-sums.ts'

const { PGHOST, PGPORT, PGUSER, PGDATABASE, LOCAL_POSTGREST_BIN, AUDIT_PGDATA } = process.env
assert.equal(process.env.NODE_ENV, 'test')
assert.equal(process.env.VITEST_PG_REAL, '1')
assert.ok(PGHOST?.startsWith('/') && PGPORT && PGUSER && PGDATABASE)
assert.ok(AUDIT_PGDATA?.startsWith('/') && LOCAL_POSTGREST_BIN?.startsWith('/'))
const maxRows = 1000
const sub = randomUUID()
const companyId = randomUUID()
const fiscalPeriodId = randomUUID()
const db = new pg.Client({
  host: PGHOST,
  port: Number(PGPORT),
  user: PGUSER,
  database: PGDATABASE,
  ssl: false,
})

async function seed() {
  const {
    rows: [dbInfo],
  } = await db.query(`select inet_server_addr() addr, current_setting('port') port,
    current_setting('data_directory') dir, current_setting('cron.launch_active_jobs',true) cron`)
  assert.deepEqual(dbInfo, { addr: null, port: PGPORT, dir: AUDIT_PGDATA, cron: 'off' })
  await db.query('begin')
  try {
    await db.query(
      "insert into auth.users(id,email,instance_id) values($1,$2,'00000000-0000-0000-0000-000000000000')",
      [sub, sub + '@test.invalid'],
    )
    await db.query(
      "insert into companies(id,name,entity_type,org_number,created_by) values ($1,'Test volym','aktiebolag','5560000001',$2)",
      [companyId, sub],
    )
    await db.query("insert into company_members(company_id,user_id,role) values($1,$2,'owner')", [
      companyId,
      sub,
    ])
    await db.query(
      "insert into company_settings(company_id,accounting_method) values($1,'accrual') on conflict(company_id) do nothing",
      [companyId],
    )
    await db.query(
      "insert into fiscal_periods(id,user_id,company_id,name,period_start,period_end,is_closed) values ($1,$2,$3,'2026','2026-01-01','2026-12-31',false)",
      [fiscalPeriodId, sub, companyId],
    )
    await db.query(
      `insert into chart_of_accounts(user_id,company_id,account_number,account_name,account_class,account_type,normal_balance)
    select $1,$2,n::text,'Testkonto '||n,n/1000,
      case when n<4000 then 'revenue' else 'expense' end,
      case when n<4000 then 'credit' else 'debit' end
    from generate_series(3000,5001)n on conflict(company_id,account_number) do nothing`,
      [sub, companyId],
    )
    // Integer division pairs each debit with an equal credit. The last voucher
    // repeats two accounts, testing aggregation across entries as well as pagination.
    for (const [date, start, end] of [
      ['2026-06-01', 3000, 3999],
      ['2026-06-02', 4000, 4999],
      ['2026-06-03', 5000, 5001],
      ['2026-06-04', 3000, 3001],
    ]) {
      const id = randomUUID()
      await db.query(
        `insert into journal_entries(id,user_id,company_id,fiscal_period_id,voucher_number,voucher_series,entry_date,description,source_type,status)
       values($1,$2,$3,$4,0,'A',$5,'Volymprov','manual','draft')`,
        [id, sub, companyId, fiscalPeriodId, date],
      )
      await db.query(
        `insert into journal_entry_lines(journal_entry_id,account_number,debit_amount,credit_amount)
      select $1,n::text,case when n%2=0 then (n/2)::numeric/100 else 0 end,
      case when n%2=1 then (n/2)::numeric/100 else 0 end
      from generate_series($2::int,$3::int)n`,
        [id, start, end],
      )
      await db.query('select commit_journal_entry($1,$2)', [companyId, id])
    }
    await db.query('commit')
  } catch (error) {
    await db.query('rollback')
    throw error
  }
}

async function verify() {
  const secret = randomBytes(32).toString('hex')
  const base = 'http://127.0.0.1:50865'
  const server = spawn(LOCAL_POSTGREST_BIN, [], {
    env: {
      PGHOST,
      PGPORT,
      PGUSER,
      PGDATABASE,
      GHCRTS: '-N1',
      PGRST_DB_URI: 'postgresql:///',
      PGRST_SERVER_HOST: '127.0.0.1',
      PGRST_SERVER_PORT: '50865',
      PGRST_JWT_SECRET: secret,
      PGRST_DB_POOL: '2',
      PGRST_DB_MAX_ROWS: String(maxRows),
      PGRST_LOG_LEVEL: 'crit',
    },
    stdio: 'ignore',
  })
  try {
    const encode = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url')
    const claims =
      encode({ alg: 'HS256', typ: 'JWT' }) +
      '.' +
      encode({ sub, role: 'service_role', exp: Math.floor(Date.now() / 1000) + 180 })
    const token = claims + '.' + createHmac('sha256', secret).update(claims).digest('base64url')
    const trace = []
    const supabase = createClient(base, token, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: {
        fetch: async (input, init) => {
          const url = new URL(String(input))
          assert.equal(url.origin, base)
          assert.equal(url.pathname, '/rest/v1/rpc/account_period_sums')
          url.pathname = url.pathname.slice('/rest/v1'.length)
          const result = await fetch(url, { ...init, redirect: 'error' })
          trace.push({
            status: result.status,
            range: result.headers.get('content-range'),
            order: url.searchParams.get('order'),
          })
          return result
        },
      },
    })

    for (const [toDate, expected] of [
      ['2026-06-01', 1000],
      ['2026-06-02', 2000],
      ['2026-06-04', 2002],
    ]) {
      const { rows } = await db.query(
        `select jl.account_number,sum(jl.debit_amount)::float8 as debit,sum(jl.credit_amount)::float8 as credit
     from journal_entries je join journal_entry_lines jl on jl.journal_entry_id=je.id
     where je.company_id=$1 and je.fiscal_period_id=$2 and je.status in ('posted','reversed') and je.entry_date<=$3
     group by 1 order by 1`,
        [companyId, fiscalPeriodId, toDate],
      )
      assert.equal(rows.length, expected)
      const ore = (key) => rows.reduce((total, row) => total + Math.round(row[key] * 100), 0)
      assert.equal(ore('debit'), ore('credit'))
      assert.equal(ore('debit'), { 1000: 874750, 2000: 1999500, 2002: 2003500 }[expected])
      const args = {
        p_company_id: companyId,
        p_fiscal_period_id: fiscalPeriodId,
        p_from_date: null,
        p_to_date: toDate,
        p_exclude_entry_id: null,
        p_exclude_source_types: null,
      }
      let initial
      for (let tries = 0; tries < 50; tries++) {
        initial = await supabase.rpc('account_period_sums', args, { count: 'exact' })
        if (!initial.error) break
        await wait(150)
      }
      if (initial.error) throw new Error('RPC failed ' + initial.status + ' ' + initial.error.code)
      assert.equal(initial.count, rows.length)
      assert.equal(initial.data.length, Math.min(rows.length, maxRows))
      trace.length = 0
      const report = await fetchAccountSums(supabase, { companyId, fiscalPeriodId, toDate }, () => {
        throw new Error('unexpected fallback')
      })
      const ordered = [...report].sort().map(([account_number, amounts]) => ({ account_number, ...amounts }))
      assert.deepEqual(ordered, rows)
      assert.equal(trace.length, maxRows >= rows.length ? 1 : 1 + Math.ceil(rows.length / maxRows))

      assert.equal(trace[0].range, '0-999/' + expected)
      for (const [index, page] of trace.slice(1).entries()) {
        assert.equal(page.order, 'account_number.asc')
        assert.equal(
          page.range,
          index * maxRows + '-' + (Math.min(expected, (index + 1) * maxRows) - 1) + '/' + expected,
        )
      }
      console.log(
        JSON.stringify({
          toDate,
          maxRows,
          count: initial.count,
          received: initial.data.length,
          totalAccounts: report.size,
          totalDebitOre: ore('debit'),
          totalCreditOre: ore('credit'),
          trace,
          sqlMatch: true,
        }),
      )
    }
  } finally {
    if (server.exitCode === null && server.signalCode === null) {
      const exited = once(server, 'exit')
      server.kill()
      await exited
    }
  }
}

await db.connect()
try {
  await seed()
  await verify()
} finally {
  await db.end()
}
