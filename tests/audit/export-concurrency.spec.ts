// Start with the local PG test environment and LOCAL_POSTGREST_BIN=/path/to/postgrest
// node_modules/.bin/vitest run --config tests/audit/export-concurrency.vitest.ts
import { spawn, type ChildProcess } from 'node:child_process'
import { createHmac, randomBytes } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { GET } from '@/app/api/reports/audit-trail/route'
import { AsyncLocalStorage } from 'node:async_hooks'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { getPool } from '@/tests/pg/setup'
import { seedCompany, insertCompanyMember, insertAuthUser } from '@/tests/pg/fixtures'
type Actor = { user: { id: string }; supabase: SupabaseClient }
const session = new AsyncLocalStorage<Actor>()
// Stand in for session cookies only. The actual history query runs through
// PostgREST with a locally validated per-user JWT and PostgreSQL RLS.
vi.mock('@/lib/auth/require-auth', () => ({ requireAuth: async () => session.getStore() }))
let installed = false
let owner: Actor
let colleague: Actor
let seed: Awaited<ReturnType<typeof seedCompany>>
let server: ChildProcess | undefined
let companyId: string
beforeAll(async () => {
  const { PGHOST, PGPORT, PGUSER, PGDATABASE, LOCAL_POSTGREST_BIN } = process.env
  if (!PGHOST?.startsWith('/') || !PGPORT || !PGUSER || !PGDATABASE || !LOCAL_POSTGREST_BIN) {
    throw new Error('Disposable local Unix socket PostgreSQL and LOCAL_POSTGREST_BIN required.')
  }
  const connection = new URL(process.env.DATABASE_URL ?? '')
  expect(connection.hostname).toBe('localhost')
  expect(connection.port).toBe(PGPORT)
  expect(connection.searchParams.getAll('host')).toEqual([PGHOST])
  const {
    rows: [db],
  } = await getPool().query("select inet_server_addr() addr, current_setting('port') port")
  expect(db).toEqual({ addr: null, port: PGPORT })
  // The local PG fixture's auth.role() reads the pre-PostgREST 10 GUC.
  // Bridge only the claims PostgREST has already validated.
  await getPool().query(`create function public.audit_export_test_claims() returns void language sql as $$
    select set_config('request.jwt.claim.role',current_setting('request.jwt.claims')::json->>'role',true);
    select set_config('request.jwt.claim.sub',current_setting('request.jwt.claims')::json->>'sub',true);
    select null::void
  $$`)
  installed = true
  seed = await seedCompany()
  companyId = seed.companyId
  await getPool().query(
    "insert into company_entitlements(company_id,feature_code,source,enabled) values ($1,'reports.core','manual_override',true)",
    [companyId],
  )
  const secret = randomBytes(32).toString('hex')
  const base = 'http://127.0.0.1:50868'
  server = spawn(LOCAL_POSTGREST_BIN, [], {
    env: {
      NODE_ENV: 'test',
      PGHOST,
      PGPORT,
      PGUSER,
      PGDATABASE,
      GHCRTS: '-N1',
      PGRST_DB_PRE_REQUEST: 'public.audit_export_test_claims',
      PGRST_DB_URI: 'postgresql:///',
      PGRST_SERVER_HOST: '127.0.0.1',
      PGRST_SERVER_PORT: '50868',
      PGRST_JWT_SECRET: secret,
      PGRST_DB_POOL: '4',
      PGRST_DB_MAX_ROWS: '500',
      PGRST_DB_POOL_ACQUISITION_TIMEOUT: '60',
      PGRST_LOG_LEVEL: 'warn',
    },
    stdio: 'inherit',
  })
  const encode = (obj: object) => Buffer.from(JSON.stringify(obj)).toString('base64url')
  const clientFor = (role: 'authenticated', sub = seed.userId) => {
    const claims =
      encode({ alg: 'HS256', typ: 'JWT' }) +
      '.' +
      encode({ sub, role, exp: Math.floor(Date.now() / 1000) + 600 })
    const token = claims + '.' + createHmac('sha256', secret).update(claims).digest('base64url')
    return createClient(base, token, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: {
        fetch: async (input, init) => {
          const url = new URL(String(input))
          expect(url.origin).toBe(base)
          expect(url.pathname.startsWith('/rest/v1/')).toBe(true)
          url.pathname = url.pathname.slice('/rest/v1'.length)
          return fetch(url, { ...init, redirect: 'error' })
        },
      },
    })
  }

  const supabase = clientFor('authenticated')
  const id = await insertAuthUser()
  await insertCompanyMember({ companyId, userId: id, role: 'member' })
  await getPool().query(
    `insert into user_preferences(user_id,active_company_id) values ($1,$3),($2,$3)
    on conflict (user_id) do update set active_company_id=excluded.active_company_id`,
    [seed.userId, id, companyId],
  )
  owner = { supabase, user: { id: seed.userId } }
  colleague = { supabase: clientFor('authenticated', id), user: { id } }

  for (let i = 0; i < 30; i++) {
    const { data, error } = await supabase.from('companies').select('id').eq('id', companyId).single()
    if (data?.id === companyId) break
    if (i === 29) throw error ?? new Error('Local PostgREST did not start')
    await delay(150)
  }
  const realFetch = globalThis.fetch
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    if (url.protocol !== 'data:' && url.hostname !== '127.0.0.1') throw new Error('Loopback only')
    return realFetch(input, { ...init, redirect: 'error' })
  })
  const outsider = await seedCompany()
  const { data, error } = await supabase.from('companies').select('id').eq('id', outsider.companyId)
  expect(error).toBeNull()
  expect(data).toEqual([])
})
afterAll(async () => {
  server?.kill()
  vi.unstubAllGlobals()
  if (installed) await getPool().query('drop function public.audit_export_test_claims()')
})
function download(actor: Actor, table: string, format = 'json') {
  return session.run(actor, () =>
    GET(new Request('http://127.0.0.1/api/reports/audit-trail?table_name=' + table + '&format=' + format), {
      params: Promise.resolve({}),
    }),
  )
}

async function populate(table: string, n: number, padding = 10) {
  await getPool().query(
    `insert into audit_log(company_id,user_id,action,table_name,record_id,created_at,description)
  select $1,$2,'INSERT',$3,md5(i::text)::uuid,'2026-03-01'::timestamptz+floor(i/700)*interval '1 second',repeat('x',$5)
  from generate_series(1,$4::integer) i`,
    [companyId, seed.userId, table, n, padding],
  )
}
async function ids(table: string): Promise<string[]> {
  const result = await getPool().query(
    'select record_id from audit_log where company_id=$1 and table_name=$2 order by created_at desc,id desc',
    [companyId, table],
  )
  return result.rows.map((row) => row.record_id)
}

it('does not silently displace a row if an older transaction commits after the first page', async () => {
  const table = 'audit_boundary'
  await populate(table, 999)
  await getPool().query(
    `insert into audit_log(company_id,user_id,action,table_name,record_id,created_at) values($1,$2,'INSERT',$3,gen_random_uuid(),'2026-02-27')`,
    [companyId, seed.userId, table],
  )
  const tx = await getPool().connect()
  try {
    await tx.query('begin')
    // 300 rows in the newest group, then 699 tied rows. The new row must
    // sort below the page cursor but above the oldest existing entry.
    await tx.query(
      `insert into audit_log(company_id,user_id,action,table_name,record_id,created_at)
  values($1,$2,'INSERT',$3,gen_random_uuid(),'2026-02-28')`,
      [companyId, seed.userId, table],
    )
    const response = await download(owner, table)
    expect(response.status).toBe(200)
    await tx.query('commit')
    await expect(response.text().then(() => undefined)).rejects.toThrow(/Antalet poster/)
  } finally {
    await tx.query('rollback')
    tx.release()
  }
  const interrupted = await download(owner, table)
  const reader = interrupted.body!.getReader()
  expect((await reader.read()).done).toBe(false)
  await reader.cancel()
  const retry = await download(owner, table)
  const body = await retry.json()
  expect(body.count).toBe(1001)
  expect(body.data.map((r: { record_id: string }) => r.record_id)).toEqual(await ids(table))
})

it('streams simultaneous reports with stable ties, excludes newer rows and checks every id', async () => {
  const table = 'audit_parallel'
  const size = 25000
  await populate(table, size, 5100)
  const ordered = await ids(table)
  expect(ordered).toHaveLength(size)
  const start = performance.now()
  const baseline = process.memoryUsage().rss
  let peak = baseline
  const sample = () => {
    peak = Math.max(peak, process.memoryUsage().rss)
  }
  const timer = setInterval(sample, 20)
  try {
    const responses = await Promise.all([download(owner, table), download(colleague, table, 'csv')])
    const firstMs = Math.round(performance.now() - start)
    await getPool().query(
      `insert into audit_log(company_id,user_id,action,table_name,record_id,created_at)
  values($1,$2,'INSERT',$3,gen_random_uuid(),'2026-03-02')`,
      [companyId, seed.userId, table],
    )
    const metrics = await Promise.all(
      responses.map(async (response, index) => {
        expect(response.status).toBe(200)
        const reader = response.body!.getReader()
        let total = 0
        let bytes = 0
        let chunks = 0
        const decoder = new TextDecoder()
        let ending = ''
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          const part = decoder.decode(value)
          bytes += value.byteLength
          if (!chunks) {
            const header = index
              ? 'timestamp,action,table_name,record_id,description,old_state,new_state\n'
              : '{"data":['
            expect(part.startsWith(header)).toBe(true)
          }
          ending = part.slice(-32)
          // Read the handler's individual page chunks, without buffering a file in
          // the client. This fixture has no embedded newlines or quotes.
          const pattern =
            index === 0 ? /"record_id":"([a-f0-9-]+)"/g : /,INSERT,audit_parallel,([a-f0-9-]+),/g
          for (const match of part.matchAll(pattern)) {
            if (match[1] !== ordered[total]) throw new Error('Wrong record at ' + total)
            total++
          }
          chunks++
          sample()
        }
        if (!index) expect(ending.endsWith(`],"count":${size}}`)).toBe(true)
        expect(total).toBe(size)
        expect(bytes).toBeGreaterThan(size * 5100)
        return {
          format: index ? 'csv' : 'json',
          total,
          chunks,
          bytes,
          milliseconds: Math.round(performance.now() - start),
        }
      }),
    )
    process.stdout.write(
      'F17 local handler metrics ' + JSON.stringify({ metrics, firstMs, baseline, peak }) + '\n',
    )
    expect((await ids(table)).length).toBe(size + 1)
  } finally {
    clearInterval(timer)
  }
})
