// Start with the local PG test environment and LOCAL_POSTGREST_BIN=/path/to/postgrest
// node_modules/.bin/vitest run --config tests/audit/import-roundtrip.vitest.ts
import { spawn, type ChildProcess } from 'node:child_process'
import { createHmac, randomBytes } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { createClient } from '@supabase/supabase-js'
import { getPool } from '@/tests/pg/setup'
import { seedCompany } from '@/tests/pg/fixtures'
import { emptyRouteParams } from '@/tests/helpers'
import { POST as parseCustomers } from '@/app/api/import/customers/parse/route'
import { POST as importCustomers } from '@/app/api/import/customers/execute/route'
import { POST as parseSuppliers } from '@/app/api/import/suppliers/parse/route'
import { POST as importSuppliers } from '@/app/api/import/suppliers/execute/route'
import { skatteverketExtension } from '@/extensions/general/skatteverket'
import type { ExtensionContext } from '@/lib/extensions/types'

const test = vi.hoisted(() => ({ ctx: {} }))
vi.mock('@/lib/init', () => ({ ensureInitialized: vi.fn() }))
vi.mock('@/lib/events', () => ({ eventBus: { emit: vi.fn() } }))
vi.mock('@/lib/api/with-route-context', () => ({
  withRouteContext:
    (_key: string, handler: (req: Request, ctx: object) => Promise<Response>) => (req: Request) =>
      handler(req, test.ctx),
}))
vi.mock('@/lib/platform/entitlements', async (original) => ({
  ...(await original<typeof import('@/lib/platform/entitlements')>()),
  checkFeatureAccess: async () => ({ allowed: true }),
}))
vi.mock('@/extensions/general/skatteverket/lib/audit', () => ({ writeSkatteverketAudit: vi.fn() }))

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
  const seed = await seedCompany()
  companyId = seed.companyId
  const secret = randomBytes(32).toString('hex')
  const base = 'http://127.0.0.1:50859'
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
      PGRST_SERVER_PORT: '50859',
      PGRST_JWT_SECRET: secret,
      PGRST_DB_POOL: '1',
      PGRST_LOG_LEVEL: 'warn',
    },
    stdio: 'inherit',
  })
  const encode = (obj: object) => Buffer.from(JSON.stringify(obj)).toString('base64url')
  const claims =
    encode({ alg: 'HS256', typ: 'JWT' }) +
    '.' +
    encode({ sub: seed.userId, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 600 })
  const token = claims + '.' + createHmac('sha256', secret).update(claims).digest('base64url')
  const supabase = createClient(base, token, {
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
  for (let i = 0; i < 30; i++) {
    const { data, error } = await supabase.from('companies').select('id').eq('id', companyId).single()
    if (data?.id === companyId) break
    if (i === 29) throw error ?? new Error('Local PostgREST did not start')
    await delay(150)
  }
  const log = { child: () => log, info: vi.fn(), warn: vi.fn(), error: vi.fn() }
  test.ctx = { supabase, companyId, userId: seed.userId, user: { id: seed.userId }, log }
})
afterAll(() => {
  server?.kill()
})

it.each(['customers', 'suppliers'] as const)(
  'F55/F57 imports, skips and updates CSV %s after preview',
  async (table) => {
    const [parse, execute] =
      table === 'customers' ? [parseCustomers, importCustomers] : [parseSuppliers, importSuppliers]
    const url = 'http://localhost/api/import/' + table
    async function preview() {
      const data = new FormData()
      data.append(
        'file',
        new File(
          [
            'Namn;E-post;Adress;Adressrad 2;Ort;Betalningsvillkor\nÅkeri AB;test@example.org;Gatan 1, bv;Plan 2;Malmö;0',
          ],
          'import.csv',
        ),
      )
      const res = await parse(new Request(url + '/parse', { method: 'POST', body: data }), emptyRouteParams())
      const body = await res.json()
      expect(res.status, JSON.stringify(body)).toBe(200)
      return body.data
    }
    async function save(row: object, update_duplicates = false) {
      const res = await execute(
        new Request(url + '/execute', {
          method: 'POST',
          body: JSON.stringify({ rows: [row], update_duplicates }),
        }),
        emptyRouteParams(),
      )
      return { status: res.status, ...(await res.json()) }
    }
    const initial = await preview()
    expect(initial.rows[0]).toMatchObject({
      is_valid: true,
      city: 'Malmö',
      address_line1: 'Gatan 1, bv',
      address_line2: 'Plan 2',
      default_payment_terms: 0,
    })
    expect((await save({ ...initial.rows[0], name: '   ' })).status).toBe(400)
    expect(await save(initial.rows[0])).toMatchObject({ status: 200, data: { created: 1, failed: 0 } })
    const next = await preview()
    expect(next.duplicate_count).toBe(1)
    expect(await save(next.rows[0])).toMatchObject({ status: 200, data: { created: 0, skipped: 1 } })
    expect(await save({ ...next.rows[0], name: 'Nytt namn' }, true)).toMatchObject({
      status: 200,
      data: { updated: 1 },
    })
    const stored = await getPool().query(
      `select name,address_line1,address_line2,city,default_payment_terms from ${table} where company_id=$1`,
      [companyId],
    )
    expect(stored.rows).toEqual([
      {
        name: 'Nytt namn',
        address_line1: 'Gatan 1, bv',
        address_line2: 'Plan 2',
        city: 'Malmö',
        default_payment_terms: 0,
      },
    ])
  },
)

it('F168 counts actual inserts on identical and mixed statements', async () => {
  const route = skatteverketExtension.apiRoutes!.find(
    (r) => r.path === '/skattekonto/import' && r.method === 'POST',
  )!
  async function send(content: string) {
    const res = await route.handler(
      new Request('http://localhost/api/skattekonto/import', {
        method: 'POST',
        body: JSON.stringify({ content }),
      }),
      test.ctx as ExtensionContext,
    )
    return { status: res.status, ...(await res.json()) }
  }
  const valid = '2026-02-01;Betalning;14 380,00\n2026-02-02;Moms;-1 249,70'
  const invalid = '2026-02-31;Intäkt;12'
  expect(await send(invalid)).toMatchObject({ status: 400 })
  expect(await send(valid)).toMatchObject({ status: 200, data: { imported: 2, duplicates: 0 } })
  expect(await send(valid)).toMatchObject({ status: 200, data: { imported: 0, duplicates: 2 } })
  const mixed = await send(valid + '\n' + invalid + '\n2026-03-01;Ränta;-40,01')
  expect(mixed).toMatchObject({ status: 200, data: { imported: 1, duplicates: 2 } })
  expect(mixed.data.issues).toHaveLength(1)
  const stored = await getPool().query(
    'select count(*)::int n,sum(belopp_skatteverket)::text total from skattekonto_transactions where company_id=$1',
    [companyId],
  )
  expect(stored.rows[0]).toEqual({ n: 3, total: '13090.29' })
})
