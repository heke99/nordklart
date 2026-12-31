// Disposable synthetic fixture only. Compare statement-local work memory
// inside a read-only transaction using the same account and access rules.
import pg from 'pg'
import assert from 'node:assert/strict'
import {fixture} from './local.mjs'
const db=new pg.Client({host:'127.0.0.1',port:58433,database:'postgres',user:'postgres',ssl:false})
await db.connect()
const {company,previous,owner}=fixture
try {
 const query=async sql=>(await db.query(sql)).rows[0]
 assert.equal((await query("select current_setting('nordklart.agency_write',true) as x")).x,'mixed_journal')
 await db.query('BEGIN READ ONLY')
 await db.query("select set_config('request.jwt.claims',$1,true),set_config('request.jwt.claim.sub',$2,true),set_config('request.jwt.claim.role','authenticated',true)",[JSON.stringify({sub:owner,role:'authenticated'}),owner])
 await db.query("set local role authenticated")
 const expected={}
 for(const [n,mb] of [4,16,16,4,4,16,16,4].entries()){
  await db.query("set local work_mem='"+mb+"MB'")
  for(const [key,expr] of Object.entries({previous:"sie_comparative_result('"+company+"','"+previous+"')",opening:"compute_prior_opening_balances_snapshot('"+company+"','2026-01-01')"})){
   const sql='select public.'+expr+' as result'
   const value=(await query(sql)).result
   if(key==='previous')assert.equal(Number(value.movements['3001']),-10000000)
   else assert.equal(value.length,2)
   expected[key]??=value
   assert.deepEqual(value,expected[key])
   const p=(await query('explain(analyze,buffers,format json) '+sql))['QUERY PLAN'][0]
   console.log([n,mb,key,p['Execution Time'],p.Plan['Temp Read Blocks'],p.Plan['Temp Written Blocks'],p.Plan['Shared Hit Blocks'],p.Plan['Shared Read Blocks']].join('\t'))
  }
 }
}finally{await db.query('rollback');await db.end()}
