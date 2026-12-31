// Run only against the synthetic 100-client fixture with migration 592.
// Keep the projections separate so PostgreSQL can prune unused subqueries.
import assert from 'node:assert/strict'
import pg from 'pg'

const db = new pg.Client({ host: '127.0.0.1', port: 58433, database: 'postgres', user: 'postgres', ssl: false })
await db.connect()
try {
  await db.query("begin isolation level repeatable read read only")
  await db.query("set local statement_timeout = '5s'")
  const { rows: actors } = await db.query("select id from auth.users where email='labconsultant1@audit.example.org'")
  const { rows: agencies } = await db.query('select id from public.agencies')
  assert.equal(actors.length, 1)
  assert.equal(agencies.length, 1)
  await db.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",
    [actors[0].id, JSON.stringify({ sub: actors[0].id, role: 'authenticated' })])
  await db.query('set local role authenticated')
  const args = [agencies[0].id]
  const source = "from public.agency_client_overview_v where agency_id=$1 and agency_client_status='active'"
  const query = cols => `select agency_id, company_id, company_name, org_number, primary_accountant_name,
    bank_status, review_items_count, vat_status, year_end_status, next_deadline_at, ${cols}
    ${source} order by company_name, agency_id, company_id limit 1000`
  const before = query('invoice_status, supplier_invoice_status')
  const after = query('has_overdue_invoice')
  const { rows } = await db.query(before, args)
  assert.equal(rows.length, 100)
  assert.deepEqual((await db.query(after, args)).rows, rows.map(({ invoice_status, supplier_invoice_status, ...row }) =>
    ({ ...row, has_overdue_invoice: invoice_status === 'overdue' || supplier_invoice_status === 'overdue' })))
  console.log('serie\tvariant\trader\tms\tcacheträffar\tlästa_block')
  for (let i = 0; i < 12; i++) {
    for (const sql of i % 2 ? [after, before] : [before, after]) {
      const result = await db.query('explain (analyze, buffers, timing off, format json) ' + sql, args)
      const report = result.rows[0]['QUERY PLAN'][0]
      const plan = report.Plan
      assert.equal(plan['Actual Rows'], 100)
      console.log([i + 1, sql === before ? 'före' : 'efter', plan['Actual Rows'], report['Execution Time'],
        plan['Shared Hit Blocks'], plan['Shared Read Blocks']].join('\t'))
    }
  }
} finally {
  await db.query('rollback')
  await db.end()
}
