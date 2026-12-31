// Disposable lab only. Verify the complete JSON response against an independent
// SQL stream. No records are persisted to disk. Server RSS excludes this client.
import { createServerClient } from '@supabase/ssr'
import { strict as assert } from 'node:assert'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { once } from 'node:events'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fixture, origin, sql, uuid } from './local.mjs'

const company = uuid(fixture.company)
const pid = Number(process.argv[2])
assert(Number.isSafeInteger(pid) && pid > 1)
const rss = () => Number(readFileSync('/proc/'+pid+'/status','utf8').match(/^VmRSS:\s+(\d+)/m)[1])
assert.equal(origin, 'http://127.0.0.1:3420')
const url = process.env.NEXT_PUBLIC_SUPABASE_URL
assert(['http://127.0.0.1:58431','http://127.0.0.1:58488'].includes(url))
const jar = new Map()
const client = createServerClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { cookies: {
  getAll: () => [...jar].map(([name,value]) => ({name,value})),
  setAll: list => list.forEach(({name,value}) => jar.set(name,value)),
} })
const { error } = await client.auth.signInWithPassword({ email:'owner@audit.example.org', password:process.env.NKPW })
assert(!error)
const count = Number(sql(`select count(*) from audit_log where company_id='${company}'`))
assert(count > 100000)
const stats = () => sql(`select coalesce(sum(calls),0),coalesce(sum(total_exec_time),0),coalesce(sum(shared_blks_hit+shared_blks_read),0)
 from extensions.pg_stat_statements where query ilike 'with pgrst_source%' and query like '%"audit_log"%'`).split('|').map(Number)
try {
  const request = () => fetch(origin+'/api/reports/audit-trail', {
    headers: { cookie: [...jar].map(([k,v])=>k+'='+v).join('; ') },
    redirect: 'error', signal: AbortSignal.timeout(240000),
  })
  const interrupted = await request()
  assert.equal(interrupted.status,200)
  const reader = interrupted.body.getReader()
  assert(!(await reader.read()).done)
  await reader.cancel()
  await new Promise(resolve=>setTimeout(resolve,2000))
  const before = stats()
  const initial = rss()
  let peak = initial
  const sample = setInterval(()=>{ peak = Math.max(peak,rss()) },50).unref()
  const start = performance.now()
  const response = await request()
  const headers = Math.round(performance.now()-start)
  assert.equal(response.status,200)
  const file = Buffer.from(await response.arrayBuffer())
  const ms = Math.round(performance.now()-start)
  clearInterval(sample)
  const delta = stats().map((n,i)=>Math.round(n-before[i]))
  const body = JSON.parse(file)
  assert.equal(body.count,count)
  assert.equal(body.data.length,count)
  const hash = () => createHash('sha256')
  const actual = hash(), expected = hash()
  const add = (digest,row) => {
    assert.equal(row.company_id,company)
    digest.update(JSON.stringify(row)+'\n')
  }
  for(const row of body.data) add(actual,row)
  const query = `set timezone='Europe/Stockholm'; select row_to_json(a) from public.audit_log a
    where a.company_id='${company}' order by created_at desc,id desc`
  const child = spawn('psql',['-XAtq','-v','ON_ERROR_STOP=1','-c',query])
  const exit = once(child,'close')
  let rows = 0
  for await (const line of createInterface({input:child.stdout})) {
    const row = JSON.parse(line)
    add(expected,row)
    rows++
  }
  assert.equal((await exit)[0],0)
  assert.equal(rows,count)
  assert.equal(actual.digest('hex'),expected.digest('hex'))
  console.log([count,file.length,headers,ms,initial,peak,...delta].join('\t'))
} finally {
  await client.auth.signOut({scope:'local'})
}
