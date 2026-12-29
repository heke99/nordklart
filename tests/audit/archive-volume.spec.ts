// Run node tests/audit/archive-volume-seed.mjs and set F69_SEED to the JSON on its first line.
// Start with the local PG test environment and LOCAL_POSTGREST_BIN=/path/to/postgrest
// node_modules/.bin/vitest run --config tests/audit/archive-volume.vitest.ts
import { spawn, type ChildProcess } from 'node:child_process'
import { createHmac, randomBytes } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import JSZip from 'jszip'
import { GET } from '@/app/api/reports/full-archive/route'
import { emptyRouteParams } from '@/tests/helpers'
import { createClient } from '@supabase/supabase-js'
import { getPool } from '@/tests/pg/setup'
const test = vi.hoisted(() => ({ ctx: {} }))
vi.mock('@/lib/api/with-route-context', () => ({
  withRouteContext:
    (_key: string, handler: (req: Request, ctx: object) => Promise<Response>) => (req: Request) =>
      handler(req, test.ctx),
}))
const seed = JSON.parse(process.env.F69_SEED ?? '{}') as {
  period: string
  owner: string
  company: string
  other: string
}
const requests: string[] = []
let server: ChildProcess | undefined
let companyId: string
beforeAll(async () => {
  const { PGHOST, PGPORT, PGUSER, PGDATABASE, LOCAL_POSTGREST_BIN } = process.env
  if (!PGHOST?.startsWith('/') || !PGPORT || !PGUSER || !PGDATABASE || !LOCAL_POSTGREST_BIN) {
    throw new Error('Disposable local Unix socket PostgreSQL and LOCAL_POSTGREST_BIN required.')
  }
  const {
    rows: [db],
  } = await getPool().query("select inet_server_addr() addr, current_setting('port') port")
  expect(db).toEqual({ addr: null, port: PGPORT })
  companyId = seed.company
  const entries = await getPool().query(
    "select count(*)::int as n from journal_entries where company_id=$1 and fiscal_period_id=$2 and status='posted'",
    [companyId, seed.period],
  )
  expect(entries.rows[0].n).toBe(100000)
  const secret = randomBytes(32).toString('hex')
  const base = 'http://127.0.0.1:50862'
  server = spawn(LOCAL_POSTGREST_BIN, [], {
    env: {
      NODE_ENV: 'test',
      PGHOST,
      PGPORT,
      PGUSER,
      PGDATABASE,
      GHCRTS: '-N1',
      PGRST_DB_URI: 'postgresql:///',
      PGRST_SERVER_HOST: '127.0.0.1',
      PGRST_SERVER_PORT: '50862',
      PGRST_JWT_SECRET: secret,
      PGRST_DB_POOL: '4',
      PGRST_DB_POOL_ACQUISITION_TIMEOUT: '60',
      PGRST_LOG_LEVEL: 'warn',
    },
    stdio: 'inherit',
  })
  const encode = (obj: object) => Buffer.from(JSON.stringify(obj)).toString('base64url')
  const clientFor = (role: 'authenticated' | 'service_role', sub = seed.owner) => {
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
          if (url.href.length > 1000) throw new Error('Unbounded request')
          requests.push((init?.method ?? 'GET') + ' ' + url.pathname)
          return fetch(url, { ...init, redirect: 'error' })
        },
      },
    })
  }

  const supabase = clientFor('authenticated')
  for (let i = 0; i < 30; i++) {
    const { data, error } = await supabase.from('companies').select('id').eq('id', companyId).single()
    if (data?.id === companyId) break
    if (i === 29) throw error ?? new Error('Local PostgREST did not start')
    await delay(150)
  }
  const log = { child: () => log, info: vi.fn(), warn: vi.fn(), error: vi.fn() }
  test.ctx = {
    requestId: 'rk-test',

    supabase,
    companyId,
    userId: seed.owner,
    user: { id: seed.owner },
    log,
  }
})
afterAll(() => {
  server?.kill()
})

it('F69 estimates a 100,000-voucher period repeatedly and rejects oversized downloads before generation', async () => {
  async function get(scope: string, docs = true, estimate = true) {
    const params = new URLSearchParams({
      scope,
      period_id: seed.period,
      include_documents: String(docs),
      estimate: estimate ? '1' : '0',
    })
    const started = performance.now()
    const res = await GET(
      new Request('http://localhost/api/reports/full-archive?' + params),
      emptyRouteParams(),
    )
    const body = await res.json()
    process.stdout.write(
      JSON.stringify({
        scope,
        docs,
        estimate,
        status: res.status,
        ms: Math.round(performance.now() - started),
        body,
      }) + '\n',
    )
    expect(res.status, JSON.stringify(body)).toBe(estimate ? 200 : 413)
    return body.data
  }
  requests.length = 0
  for (let i = 0; i < 3; i++) {
    const result = await get('period')
    expect(result).toMatchObject({
      document_count: 1001,
      document_bytes: 501501,
      within_limit: false,
      size_limit_bytes: 80 * 1024 * 1024,
    })
    expect(result.total_bytes).toBe(8 * 1024 * 1024 + 100000 * 1536 + 1001 * 1024 + 501501)
  }
  expect(requests.filter((path) => path === 'POST /rpc/archive_document_totals')).toHaveLength(3)
  expect(requests.filter((path) => path === 'HEAD /journal_entries')).toHaveLength(3)
  expect(requests).not.toContain('GET /journal_entries')
  expect(await get('period', false)).toMatchObject({
    total_bytes: 8 * 1024 * 1024 + 100000 * 1536,
    document_count: 0,
    document_bytes: 0,
    within_limit: false,
  })
  await get('period', true, false)
  await get('period', false, false)
  const all = await get('all')
  const history = await getPool().query('select count(*)::int n from audit_log where company_id=$1', [
    companyId,
  ])
  const n = (
    await getPool().query(
      "select count(*)::int n from journal_entries where company_id=$1 and status in ('posted','reversed')",
      [companyId],
    )
  ).rows[0].n
  expect(all.total_bytes).toBe(8 * 1024 * 1024 + n * 1536 + 1001 * 1024 + 501501 + history.rows[0].n * 2048)
})
it('F69 downloads a legitimate small period and compares the serialized line costs', async () => {
  const db = getPool()
  const small = await db.query(
    "select id from fiscal_periods where company_id=$1 and period_start='2024-01-01'",
    [companyId],
  )
  let id = small.rows[0]?.id
  if (!id) {
    id = (
      await db.query(
        "insert into fiscal_periods(company_id,user_id,name,period_start,period_end) values ($1,$2,'2024','2024-01-01','2024-12-31') returning id",
        [companyId, seed.owner],
      )
    ).rows[0].id
    await db.query(
      `with e as (
      insert into journal_entries(company_id,user_id,fiscal_period_id,entry_date,description,source_type,status,voucher_number,voucher_series)
      select $1,$2,$3,'2024-03-01','Arkivprov '||i,'manual','posted',i,'A' from generate_series(1,1000) i returning id
    ) insert into journal_entry_lines(journal_entry_id,account_number,debit_amount,credit_amount)
    select id,'1930',10.25,0 from e union all select id,'3001',0,10.25 from e`,
      [companyId, seed.owner, id],
    )
  }
  const url = 'http://localhost/api/reports/full-archive?scope=period&period_id=' + id
  const estimate = await GET(new Request(url + '&estimate=1'), emptyRouteParams())
  expect((await estimate.json()).data).toMatchObject({
    within_limit: true,
    document_count: 0,
    total_bytes: 8 * 1024 * 1024 + 1000 * 1536,
  })
  const res = await GET(new Request(url), emptyRouteParams())
  if (res.status !== 200) throw new Error(await res.text())
  const buf = await res.arrayBuffer()
  const zip = await JSZip.loadAsync(buf, { checkCRC32: true })
  const journal = await zip.file('rapporter/grundbok.json')!.async('string')
  const ledger = await zip.file('rapporter/huvudbok.json')!.async('string')
  const sie = await zip.file('bokforing.se')!.async('string')
  expect(JSON.parse(journal)).toMatchObject({ total_entries: 1000, total_debit: 10250, total_credit: 10250 })
  expect(sie.match(/^#VER /gm)).toHaveLength(1000)
  const reportBytes = Buffer.byteLength(journal + ledger + sie)
  process.stdout.write(JSON.stringify({ zipBytes: buf.byteLength, reportBytes }) + '\n')
  expect(reportBytes * 100).toBeGreaterThan(80 * 1024 * 1024)
  expect(buf.byteLength).toBeLessThan(8 * 1024 * 1024 + 1000 * 1536)
})
