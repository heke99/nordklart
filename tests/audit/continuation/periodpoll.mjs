// Aggregate only simultaneous executions of the opening balance query while
// the local owner is switching workspaces. No query text or user IDs are stored.
import pg from 'pg'
import { writeFileSync } from 'node:fs'
import { sql, folder } from './suite.mjs'
if (process.env.AUDIT_FLOW_COPY !== 'pgflow10' || !sql('show data_directory').endsWith('/pgflow10'))
  throw Error('Requires disposable local copy')
const db = new pg.Client({
  host: '127.0.0.1',
  port: 58433,
  database: 'postgres',
  user: 'postgres',
  ssl: false,
})
await db.connect()
const samples = []
try {
  for (let i = 0; i < 320; i++) {
    const r = await db.query(
      "select count(*)::int as n from pg_stat_activity where datname='postgres' and pid<>pg_backend_pid() and state='active' and backend_type='client backend' and query like '%compute_prior_opening_balances%'",
    )
    samples.push(r.rows[0].n)
    await new Promise((resolve) => setTimeout(resolve, 125))
  }
} finally {
  await db.end()
}
const result = {
  count: samples.length,
  peak: Math.max(...samples),
  parallel: samples.filter((n) => n > 1).length,
  busy: samples.filter((n) => n > 0).length,
}
console.log(result)
writeFileSync(folder + '/periodpoll.json', JSON.stringify(result) + '\n', { mode: 0o600 })
