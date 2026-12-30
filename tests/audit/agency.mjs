// Database-only profile. Mirror tests/pg/setup.ts with synthetic agency staff on the local fixture.
import pg from 'pg'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { out, save } from './inventory.mjs'
const { PGHOST, PGPORT, PGDATABASE, PGUSER, PGPASSWORD } = process.env
if (
  PGHOST !== '127.0.0.1' ||
  PGPORT !== '58433' ||
  PGDATABASE !== 'postgres' ||
  PGUSER !== 'postgres' ||
  !PGPASSWORD
)
  throw Error('Local web fixture required')
const { company, owner, other } = JSON.parse(readFileSync(out + '/fixture.json'))
const pool = new pg.Pool({
  host: PGHOST,
  port: 58433,
  database: 'postgres',
  user: 'postgres',
  password: PGPASSWORD,
  max: 24,
  ssl: false,
})
const seed = await pool.connect()
let staff, agency
const name = 'Granskningsbyrån'
try {
  await seed.query('BEGIN')
  if (
    !(
      await seed.query("select id from companies where id=$1 and name='Testbolag A' and created_by=$2", [
        company,
        owner,
      ])
    ).rowCount
  )
    throw Error('Missing fixture')
  agency = (await seed.query('select id from agencies where company_id=$1 and name=$2', [other, name]))
    .rows[0]?.id
  if (!agency) {
    agency = randomUUID()
    await seed.query(
      "insert into agencies (id,name,status,created_by,company_id) values ($1,$2,'active',$3,$4)",
      [agency, name, owner, other],
    )
    await seed.query(
      "insert into agency_members (agency_id,user_id,role,status) values($1,$2,'agency_owner','active')",
      [agency, owner],
    )
    await seed.query(
      `with staff as (
        insert into auth.users (id,email,instance_id)
        select gen_random_uuid(),'audit-'||i||'@staff.invalid','00000000-0000-0000-0000-000000000000'
        from generate_series(1,250) i returning id
      ) insert into agency_members (agency_id,user_id,role,status) select $1,id,'accountant','active' from staff`,
      [agency],
    )
    await seed.query(
      `with clients as (
        insert into companies (id,name,entity_type,org_number,created_by)
        select gen_random_uuid(),'Testkund '||i,'aktiebolag',(5570000000+i)::text,$1 from generate_series(1,99) i returning id
      ) insert into agency_clients (agency_id,company_id,status) select $2,id,'active' from clients`,
      [owner, agency],
    )
    await seed.query("insert into agency_clients (agency_id,company_id,status) values ($1,$2,'active')", [
      agency,
      company,
    ])
  }
  staff = (
    await seed.query(
      "select user_id from agency_members where agency_id=$1 and role='accountant' order by user_id",
      [agency],
    )
  ).rows
  if (staff.length !== 250) throw Error('Expected 250 test accountants')
  await seed.query('COMMIT')
} catch (error) {
  await seed.query('ROLLBACK')
  throw error
} finally {
  seed.release()
}
async function read({ user_id: id }) {
  const t = performance.now()
  const db = await pool.connect()
  const start = performance.now()
  try {
    await db.query('BEGIN READ ONLY')
    await db.query("SET LOCAL statement_timeout = '20s'")
    await db.query(
      "select set_config('request.jwt.claims',$1,true),set_config('request.jwt.claim.sub',$2,true)",
      [JSON.stringify({ sub: id, role: 'authenticated' }), id],
    )
    await db.query('SET LOCAL ROLE authenticated')
    const { rows } = await db.query('select * from public.agency_client_overview_v order by company_name')
    return {
      ok:
        rows.length === 100 &&
        new Set(rows.map((r) => r.company_id)).size === 100 &&
        rows.every((r) => r.agency_id === agency) &&
        rows.some((r) => r.company_id === company),
      rows: rows.length,
      ms: performance.now() - t,
      dbMs: performance.now() - start,
    }
  } catch (e) {
    return { ok: false, code: e.code, ms: performance.now() - t, dbMs: performance.now() - start }
  } finally {
    await db.query('ROLLBACK')
    db.release()
  }
}
const results = []
try {
  for (const users of [1, 10, 50, 100, 250]) {
    const measures = await Promise.all(staff.slice(0, users).map(read))
    const quantile = (key, p) =>
      Math.round(measures.map((m) => m[key]).sort((a, b) => a - b)[Math.ceil(users * p) - 1])
    const row = {
      users,
      success: measures.filter((m) => m.ok).length,
      p50: quantile('ms', 0.5),
      p95: quantile('ms', 0.95),
      p99: quantile('ms', 0.99),
      dbP95: quantile('dbMs', 0.95),
      first: measures[0].rows,
      error: measures.find((m) => m.code)?.code,
    }
    console.log(row)
    results.push(row)
    save('agency.json', results)
    if (row.success !== users) {
      process.exitCode = 1
      break
    }
  }
} finally {
  await pool.end()
}
