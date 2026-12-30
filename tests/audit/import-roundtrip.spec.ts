// Start with the local PG test environment and LOCAL_POSTGREST_BIN=/path/to/postgrest
// node_modules/.bin/vitest run --config tests/audit/import-roundtrip.vitest.ts
import { spawn, type ChildProcess } from 'node:child_process'
import { createHmac, randomBytes } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { POST as importBank } from '@/app/api/v1/companies/[companyId]/imports/bank/route'
import { eventBus } from '@/lib/events'
import { parseSIEFile } from '@/lib/import/sie-parser'
import { executeSIEImport } from '@/lib/import/sie-import'
import { validateBalanceContinuity } from '@/lib/reports/continuity-check'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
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

vi.mock('@/lib/api/v1/with-api-v1', () => ({
  withApiV1: (_name: string, handler: (req: Request, ctx: object) => Promise<Response>) => (req: Request) =>
    handler(req, { ...test.ctx, supabase: serviceClient() }),
}))
vi.mock('@/lib/transactions/ingest', async (orig) => {
  const actual = await orig<typeof import('@/lib/transactions/ingest')>()
  return {
    ...actual,
    ingestTransactions: (...[db, co, user, rows, opts]: Parameters<typeof actual.ingestTransactions>) =>
      actual.ingestTransactions(db, co, user, rows, { ...opts, rawInsertOnly: true }),
  }
})
let serviceClient: (userId?: string) => SupabaseClient
let simulateFinishFailure = false
let simulateArchiveFailure = false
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
  const clientFor = (role: 'authenticated' | 'service_role', sub = seed.userId) => {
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
          if (url.pathname.startsWith('/storage/v1/object/sie-files/')) {
            if (simulateArchiveFailure) {
              simulateArchiveFailure = false
              return Response.json({ message: 'Test archive unavailable' }, { status: 400 })
            }
            return Response.json({ Key: url.pathname })
          }
          if (
            simulateFinishFailure &&
            url.pathname.endsWith('/bank_file_imports') &&
            init?.method === 'PATCH' &&
            typeof init.body === 'string' &&
            JSON.parse(init.body).status === 'completed'
          ) {
            simulateFinishFailure = false
            return Response.json({ code: 'TEST', message: 'Simulated status error' }, { status: 409 })
          }
          expect(url.pathname.startsWith('/rest/v1/')).toBe(true)
          url.pathname = url.pathname.slice('/rest/v1'.length)
          return fetch(url, { ...init, redirect: 'error' })
        },
      },
    })
  }
  serviceClient = (userId) => clientFor('service_role', userId)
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
    userId: seed.userId,
    user: { id: seed.userId },
    log,
  }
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

it.each([
  [true, false],
  [false, false],
  [true, true],
])('F15 multi-year SIE with explicit UB %s and archive failure %s', async (explicit, archiveFailure) => {
  const { companyId, userId: localUserId, fiscalPeriodId: currentPeriod } = await seedCompany()
  async function run(account: string, closing: boolean) {
    const fileContent = `#FLAGGA 0
#PROGRAM "Test" 1
#FORMAT PC8
#GEN 20260101
#SIETYP 4
#ORGNR 5560000001
#FNAMN "Test AB"
#RAR 0 20250101 20251231
#KONTO 1930 "Bank"
#KONTO ${account} "Test"
${closing ? '#UB 0 1930 125.00\n#UB 0 2091 -125.00' : ''}
#VER "A" 1 20250305 "Test"
{
#TRANS 1930 {} 125.00
#TRANS ${account} {} -125.00
}
`
    const mappings = ['1930', account].map((n) => ({
      sourceAccount: n,
      targetAccount: n,
      sourceName: 'Test',
      targetName: 'Test',
      confidence: 1,
      matchType: 'exact' as const,
      isOverride: false,
    }))
    return executeSIEImport(
      serviceClient(localUserId),
      companyId,
      localUserId,
      parseSIEFile(fileContent),
      mappings,
      {
        filename: '2025.se',
        fileContent,
        createFiscalPeriod: true,
        importOpeningBalances: true,
        importTransactions: true,
        updateAccountNames: false,
      },
    )
  }
  const rejected = await run('3001', false)
  expect(rejected.errors, JSON.stringify(rejected)).toEqual(
    expect.arrayContaining([expect.stringContaining('SIE_CONTINUITY')]),
  )
  expect(
    (await getPool().query('select id from fiscal_periods where company_id=$1', [companyId])).rows,
  ).toEqual([{ id: currentPeriod }])
  simulateArchiveFailure = archiveFailure
  const result = await run('2091', explicit)
  expect(result.success, JSON.stringify(result)).toBe(!archiveFailure)
  if (archiveFailure) expect(result.errors.join(' ')).toContain('partial')
  expect((await run('2091', explicit)).success).toBe(false)
  // Both the 2025 voucher and the 2026 opening balance are posted.
  const persisted = await getPool().query(
    "select status,transactions_count from sie_imports where company_id=$1 and status in ('completed','partial')",
    [companyId],
  )
  expect(persisted.rows).toEqual([
    { status: archiveFailure ? 'partial' : 'completed', transactions_count: 2 },
  ])
  expect(await validateBalanceContinuity(serviceClient(localUserId), companyId, currentPeriod)).toMatchObject(
    {
      valid: true,
      checked_accounts: 2,
      discrepancies: [],
    },
  )
})

it('R1 retries a failed v1 bank import status write with no duplicate counters or missing events', async () => {
  async function send() {
    const body = new FormData()
    body.set(
      'file',
      new File(
        ['Reskontradatum;Transaktionsdatum;Text;Belopp;Saldo\n2026-04-01;2026-04-01;R1;125,45;125,45\n'],
        'test.csv',
      ),
    )
    return importBank(new Request('http://localhost/bank?format=handelsbanken', { method: 'POST', body }), {
      params: Promise.resolve({ companyId }),
    })
  }
  const stats = async () =>
    (
      await getPool().query(
        'select status, imported_count, duplicate_count from bank_file_imports where company_id=$1',
        [companyId],
      )
    ).rows
  simulateFinishFailure = true
  const failed = await send()
  expect(failed.status, await failed.text()).toBe(500)
  expect(simulateFinishFailure).toBe(false)
  expect(await stats()).toEqual([{ status: 'failed', imported_count: 1, duplicate_count: 0 }])
  const retries = await Promise.all([send(), send()])
  expect(retries.map((r) => r.status).sort()).toEqual([202, 409])
  expect(await stats()).toEqual([{ status: 'completed', imported_count: 1, duplicate_count: 0 }])
  expect(
    (await getPool().query('select id from transactions where company_id=$1 and amount=125.45', [companyId]))
      .rows,
  ).toHaveLength(1)
  expect(
    (
      await getPool().query("select result from operations where company_id=$1 and status='succeeded'", [
        companyId,
      ])
    ).rows,
  ).toMatchObject([{ result: { transactions_imported: 1, transactions_duplicates: 0 } }])
  expect(
    vi.mocked(eventBus.emit).mock.calls.filter(([event]) => event.type === 'transaction.synced'),
  ).toHaveLength(1)
})
