// Disposable local fixture. Compare the two read paths within the same snapshot.
import assert from 'node:assert/strict'
import pg from 'pg'

const db = new pg.Client({ host: '127.0.0.1', port: 58433, database: 'postgres', user: 'postgres', ssl: false })
await db.connect()
try {
  await db.query('begin isolation level repeatable read read only')
  await db.query("set local statement_timeout = '5s'")
  const { rows: actors } = await db.query(`select id, email from auth.users
    where email in ('labconsultant1@audit.example.org','owner@audit.example.org','viewer@audit.example.org') order by email`)
  assert.equal(actors.length, 3)
  await db.query('set local role authenticated')
  const queries = [
    'select public.user_company_ids() as id order by id',
    'select company_id as id from public.list_accessible_companies() where can_read order by id',
  ]
  console.log('profil\tserie\tvariant\tantal\tms\tcacheträffar\tlästa_block')
  for (const { id, email } of actors) {
    const profile = email.startsWith('lab') ? 'byrå' : email.startsWith('viewer') ? 'läsare' : 'ägare'
    await db.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",
      [id, JSON.stringify({ sub: id, role: 'authenticated' })])
    const { rows } = await db.query(queries[0])
    if (profile === 'byrå') assert.equal(rows.length, 100)
    assert(rows.length > 0)
    assert.deepEqual((await db.query(queries[1])).rows, rows)
    for (let i = 0; i < 20; i++) {
      for (const variant of i % 2 ? [1,0] : [0,1]) {
        const result = await db.query('explain (analyze,buffers,timing off,format json) ' + queries[variant])
        const report = result.rows[0]['QUERY PLAN'][0]
        const plan = report.Plan
        assert.equal(plan['Actual Rows'], rows.length)
        console.log([profile, i + 1, variant ? 'lista' : 'id', rows.length, report['Execution Time'],
          plan['Shared Hit Blocks'], plan['Shared Read Blocks']].join('\t'))
      }
    }
  }
} finally {
  await db.query('rollback')
  await db.end()
}
