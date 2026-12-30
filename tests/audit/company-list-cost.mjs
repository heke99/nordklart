// Run only against migrated synthetic pg-real data on a local socket.
// PGHOST=/path/to/socket PGPORT=... node tests/audit/company-list-cost.mjs
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import pg from 'pg'

assert.ok(process.env.PGHOST?.startsWith('/'), 'Local PostgreSQL socket required')
const client = new pg.Client({host:process.env.PGHOST, application_name:'company-list-cost'})
const q = (sql,args)=>client.query(sql,args)
const uid = randomUUID()
const company = randomUUID()
const agency = randomUUID()
const samples = 21
const variants = [
  // Original SELECT from 20260811120000, using the same session and snapshot.
  'SELECT c.id FROM public.companies c WHERE c.archived_at IS NULL AND public.user_can_access_company_v2(c.id)',
  'SELECT public.user_company_ids() AS id',
]
async function compare(label,expected) {
  const values = [[],[]]
  for(const sql of variants) {
    const actual = (await q(sql)).rows.map(r=>r.id).sort()
    assert.deepEqual(actual, expected.slice().sort())
  }
  for(let n=-1;n<samples;n++) {
    for(const i of n%2 ? [0,1] : [1,0]) {
      const plan=(await q('EXPLAIN (ANALYZE, TIMING OFF, FORMAT JSON) '+variants[i])).rows[0]['QUERY PLAN'][0]
      assert.equal(plan.Plan['Actual Rows'], expected.length)
      if(n>=0) values[i].push(plan['Execution Time'])
    }
  }
  console.log(label,values.map((times,i)=>{
    times.sort((a,b)=>a-b)
    return {variant:i?'candidates':'original',samples,p50_ms:times[10],p95_ms:times[19]}
  }))
}
await client.connect()
try {
  await q('BEGIN ISOLATION LEVEL REPEATABLE READ')
  await q("INSERT INTO auth.users(id,email,instance_id) VALUES ($1,$2,'00000000-0000-0000-0000-000000000000')",[uid,uid+'@test.invalid'])
  await q("INSERT INTO public.companies(id,name,entity_type,created_by) VALUES($1,'Direct AB','aktiebolag',$2)",[company,uid])
  await q("INSERT INTO public.company_members(company_id,user_id,role) VALUES ($1,$2,'owner')",[company,uid])
  await q("SELECT set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",[uid,JSON.stringify({sub:uid,role:'authenticated'})])
  console.log('companies', (await q('SELECT count(*) AS n FROM public.companies')).rows[0].n)
  await compare('direct',[company])
  await q("SELECT set_config('request.jwt.claim.sub','',true),set_config('request.jwt.claims','{}',true)")
  await q("INSERT INTO public.agencies(id,name,status,created_by) VALUES ($1,'Agency AB','active',$2)",[agency,uid])
  await q("INSERT INTO public.agency_members(agency_id,user_id,role,status) VALUES ($1,$2,'accountant','active')",[agency,uid])
  const accounts=(await q(`INSERT INTO public.companies(name,entity_type,created_by)
    SELECT 'Company '||n,'aktiebolag',$1 FROM generate_series(1,99) n RETURNING id`,[uid])).rows.map(r=>r.id)
  const expected=[company,...accounts]
  await q("INSERT INTO public.agency_clients(agency_id,company_id,status) SELECT $1,id,'active' FROM unnest($2::uuid[]) id",[agency,expected])
  await q("SELECT set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",[uid,JSON.stringify({sub:uid,role:'authenticated'})])
  await compare('agency plus direct with one duplicate',expected)
} finally {
  await q('ROLLBACK')
  await client.end()
}
