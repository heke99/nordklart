// Exercise the real health route and Supabase client over local HTTP.
// The synthetic HEAD server stalls once. No external credentials or traffic.
import { createServer } from 'node:http'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { createRequire } from 'node:module'
import { build } from 'esbuild'
import assert from 'node:assert/strict'

let probes = 0
let aborted = false
const db = createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1')
  assert.equal(req.method, 'HEAD')
  assert.equal(url.pathname, '/rest/v1/fiscal_periods')
  assert.equal(url.searchParams.get('limit'), '1')
  if (++probes === 1) {
    res.on('close', () => { aborted = !res.writableEnded })
    return
  }
  res.writeHead(200).end()
})
const listen = async server => {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return 'http://127.0.0.1:' + server.address().port
}
const {outputFiles} = await build({
  entryPoints:['app/api/health/route.ts'],platform:'node',bundle:true,format:'cjs',write:false,
  external:['@supabase/supabase-js','next/server'],
  plugins:[{name:'quiet',setup(b){
    b.onResolve({filter:/^@\/lib\/logger$/},()=>({path:'quiet',namespace:'audit'}))
    b.onLoad({filter:/.*/,namespace:'audit'},()=>({contents:'export const createLogger=()=>({error(){}})'}))
  }}],
})
const mod = {exports:{}}
new Function('module','require',outputFiles[0].text)(mod,createRequire(import.meta.url))
const server = createServer(async (_req,res)=>{
  const reply=await mod.exports.GET()
  res.writeHead(reply.status).end(await reply.text())
})
try {
  process.env.NEXT_PUBLIC_SUPABASE_URL = await listen(db)
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-fixture'
  const origin=await listen(server)
  async function burst(n,status){
    const times=await Promise.all(Array.from({length:n},async()=>{
      const start=performance.now()
      const response=await fetch(origin+'/api/health',{signal:AbortSignal.timeout(4900)})
      assert.equal(response.status,status)
      assert.equal((await response.json()).status,status===200?'healthy':'unhealthy')
      return performance.now()-start
    }))
    times.sort((a,b)=>a-b)
    console.log(JSON.stringify({n,status,probes,p95:Math.round(times[Math.ceil(n*0.95)-1]),max:Math.round(times.at(-1))}))
  }
  await burst(50,503)
  await burst(1,503)
  assert.equal(probes,1)
  await delay(5100)
  assert(aborted)
  await burst(50,200)
  await burst(1,200)
  assert.equal(probes,2)
} finally {
  for(const instance of [server,db]){
    instance.closeAllConnections()
    instance.close()
  }
}
