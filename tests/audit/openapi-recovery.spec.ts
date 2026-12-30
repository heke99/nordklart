// Start with the local PG test environment and LOCAL_POSTGREST_BIN=/path/to/postgrest
// node_modules/.bin/vitest run --config tests/audit/openapi-recovery.vitest.ts
import { spawn, type ChildProcess } from 'node:child_process'
import { createHmac, randomBytes } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import Ajv from 'ajv'
import { GET as openApi } from '@/app/api/v1/openapi.json/route'
import { journalSourcePage } from '@/lib/reports/journal-source-page'
import { generateARLedger } from '@/lib/reports/ar-ledger'
import { generateSupplierLedger, supplierOpenInvoices } from '@/lib/reports/supplier-ledger'
import {
  customerPlan, insertBankTransaction, insertCustomerInvoice, settleCustomerV2,
  insertSupplierInvoice, settleSupplierV2, supplierPlan,
} from '@/tests/pg/settlement-fixtures'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { getPool } from '@/tests/pg/setup'
import {
  insertAuthUser,
  seedCompany,
  insertChartAccounts,
  insertFiscalPeriod,
  insertDraftJournalEntry,
  satisfyManualCashReconciliation,
  insertTransaction,
} from '@/tests/pg/fixtures'
const test = vi.hoisted(() => ({ ctx: {} }))
vi.mock('@/lib/init', () => ({ ensureInitialized: vi.fn() }))
vi.mock('@/lib/events', () => ({ eventBus: { emit: vi.fn() } }))

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => service,
  createServiceClient: () => service,
  createServiceClientNoCookies: () => service,
}))
let installed = false
let actor: string
let actorClient: SupabaseClient
let service: SupabaseClient
type Handler = (request: Request, ctx: unknown, params: unknown) => Promise<Response>
// Internal handlers use the same local company, user and PostgREST connection.
// Never contact the VAT registry. Only the synthetic fixture has a positive reply.
vi.mock('@/lib/vat/vies-client', () => ({
  validateVatNumber: vi.fn(async (number: string) => ({ valid: number === 'DE000000001', vat_number: number })),
}))
vi.mock('@/lib/api/with-route-context', () => ({
  withRouteContext: (_name: string, handler: Handler) =>
    (req: Request, params: unknown) => handler(req, test.ctx, params),
}))
const handlers = vi.hoisted(() => new Map<string, Handler>())
vi.mock('@/lib/api/v1/with-api-v1', () => ({
  withApiV1: (operation: string, handler: Handler) => {
    handlers.set(operation, handler)
    return handler
  },
}))

interface Operation {
  operationId: string
  parameters: Array<{ name: string; in: string; required?: boolean }>
  responses: Record<string, { content: Record<string, { schema: object }> }>
}

const cases = readFileSync('docs/audits/system/underlag/fort-kontrakt.tsv', 'utf8')
  .trim()
  .split('\n')
  .map((line) => line.split('\t'))
  .filter((row) => row[7].startsWith('FAIL') || row[7] === 'OPEN')
  .map((row) => [row[0].replace(/\[(\w+)\]/g, '{$1}'), row[3]] as const)

let seed: Awaited<ReturnType<typeof seedCompany>>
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
  // The local PG fixture's auth.role() reads the pre-PostgREST 10 GUC.
  // Bridge only the claims PostgREST has already validated.
  await getPool().query(`create function public.audit_openapi_test_claims() returns void language sql as $$
    select set_config('request.jwt.claim.role',current_setting('request.jwt.claims')::json->>'role',true);
    select set_config('request.jwt.claim.sub',current_setting('request.jwt.claims')::json->>'sub',true);
    select null::void
  $$`)
  installed = true
  seed = await seedCompany()
  companyId = seed.companyId
  const secret = randomBytes(32).toString('hex')
  const base = 'http://127.0.0.1:50864'
  server = spawn(LOCAL_POSTGREST_BIN, [], {
    env: {
      NODE_ENV: 'test',
      PGHOST,
      PGPORT,
      PGUSER,
      PGDATABASE,
      GHCRTS: '-N1',
      PGRST_DB_PRE_REQUEST: 'public.audit_openapi_test_claims',
      PGRST_DB_URI: 'postgresql:///',
      PGRST_SERVER_HOST: '127.0.0.1',
      PGRST_SERVER_PORT: '50864',
      PGRST_JWT_SECRET: secret,
      PGRST_DB_POOL: '4',
      ...(process.env.AUDIT_SHORT_PAGES === '1' ? { PGRST_DB_MAX_ROWS: '350' } : {}),
      PGRST_DB_POOL_ACQUISITION_TIMEOUT: '60',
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
          expect(url.pathname.startsWith('/rest/v1/')).toBe(true)
          url.pathname = url.pathname.slice('/rest/v1'.length)
          return fetch(url, { ...init, redirect: 'error' })
        },
      },
    })
  }

  actor = await insertAuthUser()
  actorClient = clientFor('authenticated', actor)
  service = clientFor('service_role')
  const supabase = service
  for (let i = 0; i < 30; i++) {
    const { data, error } = await supabase.from('companies').select('id').eq('id', companyId).single()
    if (data?.id === companyId) break
    if (i === 29) throw error ?? new Error('Local PostgREST did not start')
    await delay(150)
  }
  const log = { child: () => log, info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
  test.ctx = {
    requestId: crypto.randomUUID(),
    supabase,
    companyId,
    userId: seed.userId,
    user: { id: seed.userId },
    log,
  }
  const realFetch = globalThis.fetch
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    if (url.hostname !== '127.0.0.1') throw new Error('Loopback only')
    return realFetch(input, { ...init, redirect: 'error' })
  })
  await getPool().query(
    "update fiscal_periods set period_start='2025-01-01',period_end='2025-12-31' where id=$1",
    [seed.fiscalPeriodId],
  )
  await insertChartAccounts({
    ...seed,
    accountNumbers: ['1930', '2611', '3001', '8999', '2099', '2098', '2091', '3960', '7960'],
  })
  entryId = await insertDraftJournalEntry({ ...seed, entryDate: '2025-06-02', description: 'Prov' })
  await getPool().query(
    "insert into journal_entry_lines(journal_entry_id,account_number,debit_amount,credit_amount) values ($1,'1930',125,0),($1,'2611',0,25),($1,'3001',0,100)",
    [entryId],
  )
  await getPool().query('select commit_journal_entry($1,$2)', [companyId, entryId])
  detailIds['journal-entries'] = entryId
  detailIds['transactions'] = await insertTransaction(seed)
  const fixtures = {
    suppliers: "insert into suppliers(company_id,user_id,name) values($1,$2,'Syntetisk leverantör')",
    'supplier-invoices':
      "insert into supplier_invoices(company_id,user_id,supplier_id,arrival_number,supplier_invoice_number,invoice_date,due_date) values ($1,$2,$3,1,'X','2026-01-03','2026-01-31')",
    articles: "insert into articles(company_id,user_id,name) values($1,$2,'Prov')",
    employees:
      "insert into employees(company_id,user_id,first_name,last_name,personnummer,personnummer_last4,employment_start) values($1,$2,'Test','Prov','190001010008','0008','2026-01-01')",
    'salary-runs':
      "insert into salary_runs(company_id,user_id,period_year,period_month,payment_date) values ($1,$2,2026,1,'2026-01-25')",
  }
  for (const [key, sql] of Object.entries(fixtures)) {
    const args = [companyId, seed.userId]
    if (key === 'supplier-invoices') args.push(detailIds.suppliers)
    detailIds[key] = (await getPool().query(sql + ' returning id', args)).rows[0].id
  }
  await new Promise<void>((r) => http.listen(0, '127.0.0.1', r))
  const addr = http.address()
  if (!addr || typeof addr === 'string') throw new Error('Missing local address')
  origin = 'http://127.0.0.1:' + addr.port
  const spec = await (await fetch(origin + '/api/v1/openapi.json')).json()
  paths = spec.paths
  errorSchema = spec.components.responses.Error.content['application/json'].schema
})
const detailIds: Record<string, string> = {}
let origin: string, entryId: string
let errorSchema: object
let paths: Record<string, Record<string, Operation>>
const http = createServer(async (req, res) => {
  try {
    const url = new URL(req.url!, origin)
    let response: Response
    if (url.pathname === '/api/v1/openapi.json') response = await openApi(new Request(url))
    else {
      // Next prioritizes /bulk-create over a sibling /{id}.
      const path = Object.keys(paths).sort((a,b) => a.split('{').length - b.split('{').length).find((p) =>
        new RegExp('^' + p.replace(/\{\w+\}/g, '[^/]+') + '$').test(url.pathname),
      )!
      const op = paths[path][req.method!.toLowerCase()]
      const params = Object.fromEntries(
        path
          .split('/')
          .flatMap((part, i) =>
            part.startsWith('{') ? [[part.slice(1, -1), url.pathname.split('/')[i]]] : [],
          ),
      )
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      const key = String(req.headers['idempotency-key'])
      response = await handlers.get(op.operationId)!(
        new Request(url, {
          method: req.method,
          headers: { 'Content-Type': req.headers['content-type'] ?? 'application/json', 'Idempotency-Key': key },
          body: chunks.length ? Buffer.concat(chunks) : undefined,
        }),
        { ...test.ctx, idempotencyKey: key, dryRun: url.searchParams.get('dry_run') === 'true' },
        { params: Promise.resolve(params) },
      )
    }
    res.writeHead(response.status, Object.fromEntries(response.headers))
    res.end(Buffer.from(await response.arrayBuffer()))
  } catch (e) {
    res.writeHead(500)
    res.end(String(e))
  }
})
afterAll(async () => {
  http.closeAllConnections()
  http.close()
  server?.kill()
  vi.unstubAllGlobals()
  if (installed) await getPool().query('drop function public.audit_openapi_test_claims()')
})
const ajv = new Ajv({ allErrors: true })
async function request(path: string, method = 'get', id = entryId, body?: object, status = 200, dryRun = false) {
  const op = paths[path.split('?')[0]][method]
  const url = new URL(path.replace('{companyId}', companyId).replace('{id}', id), origin)
  if (path.endsWith('/compliance/check'))
    url.search = 'type=voucher_gaps&fiscal_period_id=' + seed.fiscalPeriodId
  if (path.includes('/reports/') && !url.search) {
    if (path.endsWith('/vat-declaration')) url.search = 'period_type=yearly&year=2025&period=1'
    else if (/\/(salary-journal|vacation-liability|avgifter-basis)$/.test(path)) url.search = 'year=2026'
    else if (/\/(ar|supplier)-ledger$/.test(path)) url.search = 'as_of_date=2026-03-01'
    else url.search = 'period_id=' + seed.fiscalPeriodId
  }
  if (dryRun) url.searchParams.set('dry_run', 'true')
  const response = await fetch(url, {
    method: method.toUpperCase(),
    headers: body instanceof FormData
      ? { 'Idempotency-Key': crypto.randomUUID() }
      : { 'content-type': 'application/json', 'Idempotency-Key': crypto.randomUUID() },
    body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await response.text()
  expect(response.status, text.slice(0, 800)).toBe(status)
  if (status >= 400) {
    const json = JSON.parse(text)
    expect(op.responses[status]).toBeDefined()
    expect(ajv.validate(errorSchema, json), ajv.errorsText()).toBe(true)
    return json
  }
  if (dryRun) expect(response.headers.get('x-dry-run')).toBe('true')
  if (status === 204) {
    expect(op.responses[204]).toBeDefined()
    expect(text).toBe('')
    return
  }
  if (path.endsWith('/reports/sie-export')) {
    expect(op.responses[status].content['application/octet-stream']).toBeTruthy()
    expect(response.headers.get('content-type')).toContain('application/octet-stream')
    expect(text).toContain('#VER')
    return
  }
  const json = JSON.parse(text)
  const schema = op.responses[status]?.content['application/json']?.schema
  expect.soft(schema, JSON.stringify(op.responses).slice(0, 350)).toBeDefined()
  if (schema) {
    const validate = ajv.compile(schema)
    expect.soft(validate(json), ajv.errorsText(validate.errors)).toBe(true)
  }
  if (op.operationId === 'salary-runs.book' && !dryRun) {
    const { rows } = await getPool().query(
      `select e.voucher_number::text from journal_entries e join salary_runs r on r.salary_entry_id=e.id
       where r.id=$1 and e.company_id=$2 and r.company_id=e.company_id and e.status='posted'`,
      [id, companyId],
    )
    expect(rows).toHaveLength(1)
    expect.soft(json.meta.audit.voucher_number).toBeTypeOf('string')
    expect.soft(json.meta.audit.voucher_number).toBe(rows[0].voucher_number)
  }
  return json.data
}
const prefix = '/api/v1/companies/{companyId}/'
it('F108 previews, closes and polls an open period', async () => {
  const path = prefix + 'fiscal-periods/{id}/year-end'
  await request(path + '/preview', 'post', seed.fiscalPeriodId, undefined, 403)
  await getPool().query(
    "insert into one_time_purchases(company_id,product_id,purchase_type,status,fiscal_period_id,permanent_access,access_starts_at,paid_at,created_by) select $1,product_id,'year_end','active',$2,true,now(),now(),$3 from platform_price_plans where code='year_end_one_time' limit 1",
    [companyId, seed.fiscalPeriodId, seed.userId],
  )
  const blocked = await request(path + '/preview', 'post', seed.fiscalPeriodId, undefined, 409)
  expect(blocked.error.details.errors).toContain('manual_cash_reconciliation_missing')
  await satisfyManualCashReconciliation(seed)
  const preview = await request(path + '/preview', 'post', seed.fiscalPeriodId)
  expect(preview.validation.ready).toBe(true)
  const ack = await request(path, 'post', seed.fiscalPeriodId, { preview_id: preview.preview_id }, 202)
  expect(ack.poll_url).toBe('/api/v1/operations/' + ack.operation_id)
  const op = await request('/api/v1/operations/{id}', 'get', ack.operation_id)
  expect(op.status, JSON.stringify(op)).toBe('succeeded')
  expect(op.result.opening_balances_created).toBe(true)
  const {
    rows: [period],
  } = await getPool().query('select is_closed, locked_at, closing_entry_id,period_end::text from fiscal_periods where id=$1', [
    seed.fiscalPeriodId,
  ])
  expect(period).toMatchObject({ is_closed: true, closing_entry_id: op.result.closing_entry_id })
  // Compare the closing-line reader against SQL, including the period
  // and company restrictions. This AB fixture tests the read, not K1 eligibility.
  const { readK1ClosingLines } = await import('@/lib/reports/ne-bilaga/k1')
  const closing = await readK1ClosingLines(service, companyId, seed.fiscalPeriodId, period.closing_entry_id, period.period_end)
  const expected = await getPool().query(
    'select id from journal_entry_lines where journal_entry_id=$1 order by id', [period.closing_entry_id])
  expect(closing.length).toBeGreaterThan(0)
  expect(closing.map(row => row.id)).toEqual(expected.rows.map(row => row.id))
  expect(await readK1ClosingLines(service, companyId, seed.fiscalPeriodId, period.closing_entry_id, '1900-01-01')).toEqual([])
  expect(period.locked_at).toBeTruthy()
  const { rows } = await getPool().query(
    'select account_number,(debit_amount-credit_amount)::integer as amount from journal_entry_lines where journal_entry_id=$1 order by 1',
    [op.result.opening_balance_entry_id],
  )
  expect(rows).toEqual([
    { account_number: '1930', amount: 125 },
    { account_number: '2099', amount: -100 },
    { account_number: '2611', amount: -25 },
  ])
  await request(path + '/preview', 'post', seed.fiscalPeriodId, undefined, 409)
})
// Produce a method per operation from the served contract. No path or query
// interpolation is shared with the hand-written request helper above.
it('F45 generates clients for all 31 rejected responses and calls them over HTTP', async () => {
  const specification = await (await fetch(origin + '/api/v1/openapi.json')).json()
  const rejected = readFileSync('docs/audits/system/underlag/fort-kontrakt.tsv', 'utf8')
    .trim().split('\n').map(line => line.split('\t')).filter(row => row[7].startsWith('FAIL'))
  const generated = new Map<string, () => Promise<void>>()
  for (const [source] of rejected) {
    const template = source.replace(/\[(\w+)\]/g, '{$1}')
    const operation: Operation = specification.paths[template].get
    const validate = ajv.compile(operation.responses['200'].content['application/json'].schema)
    generated.set(operation.operationId, async () => {
      const inputs: Record<string, string> = {
        companyId, id: detailIds[template.split('/').at(-2)!],
        period_id: seed.fiscalPeriodId, fiscal_period_id: seed.fiscalPeriodId, type: 'voucher_gaps',
      }
      const query = new URLSearchParams()
      let path = template
      for (const parameter of operation.parameters.filter(p => p.required)) {
        const value = inputs[parameter.name]
        expect(value, template + ' ' + parameter.name).toBeTruthy()
        if (parameter.in === 'path') path = path.replace('{' + parameter.name + '}', encodeURIComponent(value))
        if (parameter.in === 'query') query.set(parameter.name, value)
      }
      expect(path).not.toContain('{')
      const url = new URL(path, origin)
      url.search = query.toString()
      const response = await fetch(url)
      expect(response.status, template).toBe(200)
      const json = await response.json()
      expect(validate(json), template + ' ' + ajv.errorsText(validate.errors)).toBe(true)
      expect(validate(json.data), template).toBe(false)
      expect(validate({ data: json.data }), template).toBe(false)
    })
  }
  expect(generated.size).toBe(31)
  for (const get of generated.values()) await get()
}, 90000)

it.each(cases)('F45 %s', async (path, shape) => {
  const data = await request(path, 'get', detailIds[path.split('/').at(-2)!])
  expect(Array.isArray(data)).toBe(shape === 'lista')
  if (path.endsWith('/reports/general-ledger')) expect(data.accounts.length).toBeGreaterThan(0)
  if (path.endsWith('/reports/vat-declaration')) expect(data.rutor.ruta49).toBe(25)
})

it('F45 downloads SIE', async () => {
  await request(prefix + 'reports/sie-export')
})

it.each([
  ['customers', { customer_type: 'swedish_business' }],
  ['suppliers', { supplier_type: 'swedish_business' }],
  ['articles', { price_excl_vat: 125.25 }],
] as const)('F05 F45 creates, updates, reads and archives %s twice', async (resource, fields) => {
  const path = prefix + resource
  const created = await request(path, 'post', entryId, { ...fields, name: 'Syntetisk provrad' }, 201)
  expect(created.id).toBeTruthy()
  const detail = path + '/{id}'
  const name = 'Ändrad provrad'
  const updated = await request(detail, 'patch', created.id, { name })
  expect(updated.name).toBe(name)
  const read = await request(detail, 'get', created.id)
  expect(read.name).toBe(name)
  if (resource === 'articles') expect(read.price_excl_vat).toBe(125.25)
  else expect(read.default_payment_terms).toBe(30)
  const snapshot = async () => {
    await request(detail, 'delete', created.id, undefined, 204)
    const { rows } = await getPool().query(
      'select to_jsonb(t) as state from public.' + resource + ' t where company_id=$1 and id=$2',
      [companyId, created.id],
    )
    expect(rows).toHaveLength(1)
    return rows[0].state
  }
  const first = await snapshot()
  if (resource === 'articles') expect(first.active).toBe(false)
  else expect(first.archived_at).toBeTruthy()
  if (resource === 'suppliers') expect(first.is_active).toBe(false)
  const second = await snapshot()
  expect(second.archived_at).toEqual(first.archived_at)
  expect(second.updated_at).toEqual(first.updated_at)
  if (resource !== "articles") {
    await request(detail, "patch", created.id, { archived_at: null })
    const restored = await request(detail, "get", created.id)
    expect(restored.archived_at).toBeNull()
    if (resource === "suppliers") {
      const active = await getPool().query("select is_active from suppliers where company_id=$1 and id=$2", [companyId, created.id])
      expect(active.rows[0].is_active).toBe(true)
    }
  }
})

it.each([
  ['customers/bulk-create', { customers: [{ name: 'Kund', customer_type: 'swedish_business', default_payment_terms: 0 }] }],
  ['suppliers/bulk-create', { suppliers: [{ name: 'Leverantör', supplier_type: 'swedish_business', default_payment_terms: 0 }] }],
] as const)('F45 compares preview and committed batch for %s', async (resource, body) => {
  const path = prefix + resource
  expect((await request(path, 'post', entryId, body, 200, true)).dry_run).toBe(true)
  const data = await request(path, 'post', entryId, body)
  expect(data.results[0].ok).toBe(true)
  expect(data.results[0].data.default_payment_terms).toBe(0)
})

it('F45 creates, edits, previews deletion and deletes an unposted payroll', async () => {
  const path = prefix + 'salary-runs'
  const body = { period_year: 2026, period_month: 2, payment_date: '2026-02-25' }
  const denied = await request(path, 'post', entryId, body, 403, true)
  expect(denied.error.code).toBe('FEATURE_NOT_ENABLED')
  await getPool().query(
    "insert into company_entitlements(company_id,feature_code,source,enabled) values($1,'salary.runs','manual_override',true)",
    [companyId],
  )
  const limited = await request(path, 'post', entryId, body, 402, true)
  expect(limited.error.code).toBe('PLAN_LIMIT_REACHED')
  await getPool().query(
    "insert into company_entitlements(company_id,feature_code,source,enabled,limit_value) values($1,'payroll.employees','manual_override',true,3)",
    [companyId],
  )
  expect((await request(path, 'post', entryId, body, 200, true)).dry_run).toBe(true)
  const run = await request(path, 'post', entryId, body, 201)
  expect(run.status).toBe('draft')
  const detail = path + '/{id}'
  const update = { payment_date: '2026-02-26' }
  await request(detail, 'patch', run.id, update, 200, true)
  expect((await request(detail, 'patch', run.id, update)).payment_date).toBe(update.payment_date)
  await request(detail, 'delete', run.id, undefined, 200, true)
  expect((await request(detail, 'get', run.id)).payment_date).toBe(update.payment_date)
  await request(detail, 'delete', run.id, undefined, 204)
  await request(detail, 'get', run.id, undefined, 404)
})

it('F45 previews legacy creation responses without filing anything', async () => {
  for (const [resource, body] of [
    ['tax-submissions', { submission_type: 'vat_return', period_key: '2025-12' }],
    ['year-end/projects', { fiscal_period_id: seed.fiscalPeriodId }],
  ] as const) {
    const data = await request(prefix + resource, 'post', entryId, body, 201, true)
    expect(data.id).toBe('dry_run')
  }
})

it('F45 rejects a Bankgiro application preview without the extension', async () => {
  await request(prefix + 'bankgiro-applications', 'post', entryId, { status: 'submitted' }, 403, true)
})

it('F216 F45 compares a non-calendar VAT year with the calendar year and preserves EU warnings', async () => {
  const fiscalPeriodId = await insertFiscalPeriod({
    ...seed, name: '2027/28', periodStart: '2027-07-01', periodEnd: '2028-06-30',
  })
  await insertChartAccounts({ ...seed, accountNumbers: ['3107', '3109'] })
  const voucher = await insertDraftJournalEntry({ ...seed, fiscalPeriodId, entryDate: '2027-07-01' })
  await getPool().query(
    `insert into journal_entry_lines(journal_entry_id,account_number,debit_amount,credit_amount) values
      ($1,'1930',155,0), ($1,'3001',0,100), ($1,'2611',0,25), ($1,'3107',0,10), ($1,'3109',0,20)`,
    [voucher],
  )
  await getPool().query('select commit_journal_entry($1,$2)', [companyId, voucher])
  const path = prefix + 'reports/vat-declaration?period_type=yearly&year=2028&period=1'
  const selected = path + '&fiscal_period_id=' + fiscalPeriodId
  const fiscal = await request(selected)
  expect(fiscal.period).toEqual({ type: 'yearly', year: 2028, period: 1, start: '2027-07-01', end: '2028-06-30' })
  expect(fiscal.rutor).toMatchObject({ ruta05: 100, ruta10: 25, ruta38: 0, ruta49: 25 })
  expect(fiscal.reconciliation).toMatchObject({ eu_accounts_to_review: ['3107', '3109'], rutor_match_gl: false })
  const calendar = await request(path)
  expect(calendar.period).toMatchObject({ start: '2028-01-01', end: '2028-12-31' })
  expect(calendar.rutor.ruta49).toBe(0)
  await request(selected.replace('year=2028', 'year=2027'), 'get', entryId, undefined, 400)
  await request(path + '&fiscal_period_id=' + crypto.randomUUID(), 'get', entryId, undefined, 404)
})

it('F216 reads every VAT and trial balance line when a single voucher spans three pages', async () => {
  const start = '2029-01-01'
  const end = '2029-12-31'
  const fiscalPeriodId = await insertFiscalPeriod({ ...seed, name: '2029', periodStart: start, periodEnd: end })
  const id = await insertDraftJournalEntry({ ...seed, fiscalPeriodId, entryDate: start })
  const db = getPool()
  await db.query(
    `insert into journal_entry_lines(journal_entry_id,account_number,debit_amount,credit_amount)
     select $1::uuid, '2611', 0, 1 from generate_series(1,1003)
     union all select $1::uuid, '1930', 1003, 0`,
    [id],
  )
  await db.query('select commit_journal_entry($1,$2)', [companyId, id])
  const { rows } = await db.query(
    "select id from journal_entry_lines where journal_entry_id=$1 and account_number='2611' order by id",
    [id],
  )
  expect(rows).toHaveLength(1003)
  for (const filter of [{ accountNumber: '2611', fiscalPeriodId }, { accounts: ['2611'], start, end }]) {
    const ids: string[] = []
    let cursor: string | null = null
    // The local short-page profile caps the requested 500 rows at 350.
    const expectedSizes = process.env.AUDIT_SHORT_PAGES === '1' ? [350, 350, 303] : [500, 500, 3]
    for (const size of expectedSizes) {
      const page = await journalSourcePage(service, companyId, filter, cursor)
      expect(page.lines).toHaveLength(size)
      const remaining = rows.length - ids.length - size
      expect(page.remaining).toBe(remaining)
      expect(page.next_cursor).toBe(remaining ? page.lines.at(-1)?.journal_entry_line_id : null)
      expect(page.lines.every(line => line.journal_entry_id === id && line.credit === 1)).toBe(true)
      ids.push(...page.lines.map(line => line.journal_entry_line_id))
      cursor = page.next_cursor
    }
    expect(cursor).toBeNull()
    expect(ids).toEqual(rows.map(row => row.id))
  }
})

async function settlementPeriod(): Promise<string> {
  const periods = await getPool().query<{ id: string }>(
    "select id from fiscal_periods where company_id=$1 and period_start='2026-01-01'",
    [companyId],
  )
  return periods.rows[0]?.id ?? insertFiscalPeriod(seed)
}

it('reconciles supplier ageing and invoice details before and after the April settlement', async () => {
  const db = getPool()
  const fiscalPeriodId = await settlementPeriod()
  await insertChartAccounts({ ...seed, accountNumbers: ['2440', '4000'] })
  const amount = 1250.25
  const invoiceId = await insertSupplierInvoice({ ...seed, total: amount })
  const registration = await insertDraftJournalEntry({ ...seed, fiscalPeriodId, entryDate: '2026-03-01' })
  await db.query(
    `insert into journal_entry_lines(journal_entry_id,account_number,debit_amount,credit_amount)
     values ($1,'4000',$2,0), ($1,'2440',0,$2)`,
    [registration, amount],
  )
  await db.query('select commit_journal_entry($1,$2)', [companyId, registration])
  const { rows: [invoice] } = await db.query(
    `update supplier_invoices set registration_journal_entry_id=$1, due_date='2026-03-20'
     where company_id=$2 and id=$3 returning supplier_id`,
    [registration, companyId, invoiceId],
  )
  await settleSupplierV2({
    companyId, userId: seed.userId, invoiceId, amount, expectedRemaining: amount,
    idempotencyKey: crypto.randomUUID(), plan: supplierPlan({ fiscalPeriodId, invoiceId, amount }),
  })

  for (const [cutoff, expected] of [['2026-03-31', amount], ['2026-04-01', 0]] as const) {
    const { rows: [sql] } = await db.query(
      `select i.status, i.remaining_amount::float8 as current_open,
        (i.total - coalesce(sum(p.amount) filter (where p.payment_date <= $3),0))::float8 as historical_open,
        (select sum(l.credit_amount-l.debit_amount)::float8 from journal_entry_lines l
          join journal_entries j on j.id=l.journal_entry_id
          where j.company_id=$1 and l.account_number='2440' and j.status='posted'
            and j.entry_date <= $3 and (j.id=i.registration_journal_entry_id or j.source_id=i.id)) as ledger
       from supplier_invoices i left join supplier_invoice_payments p
         on p.supplier_invoice_id=i.id and p.company_id=i.company_id
       where i.company_id=$1 and i.id=$2 group by i.id`,
      [companyId, invoiceId, cutoff],
    )
    expect(sql).toEqual({ status: 'paid', current_open: 0, historical_open: expected, ledger: expected })
    const report = await generateSupplierLedger(service, companyId, cutoff)
    const details = await supplierOpenInvoices(service, companyId, cutoff, invoice.supplier_id)
    expect(report.total_outstanding).toBe(sql.ledger)
    expect(report.total_overdue).toBe(sql.ledger)
    expect(report.unpaid_count).toBe(expected ? 1 : 0)
    expect(details).toHaveLength(report.unpaid_count)
    if (expected) {
      expect(report.entries[0]).toMatchObject({ supplier_id: invoice.supplier_id, days_1_30: expected })
      expect(details[0]).toMatchObject({
        id: invoiceId, remaining_amount: expected, registration_journal_entry_id: registration,
      })
    }
  }
})

it('reconciles historical customer balances with payments and 1510 across month-end', async () => {
  const db = getPool()
  const fiscalPeriodId = await settlementPeriod()
  await insertChartAccounts({ ...seed, accountNumbers: ['1510'] })
  const total = 1750.50
  const invoiceId = await insertCustomerInvoice({ ...seed, total })
  const registration = await insertDraftJournalEntry({ ...seed, fiscalPeriodId, entryDate: '2026-03-01' })
  await db.query(
    `insert into journal_entry_lines(journal_entry_id,account_number,debit_amount,credit_amount)
     values ($1,'1510',$2,0), ($1,'3001',0,$2)`,
    [registration, total],
  )
  await db.query('select commit_journal_entry($1,$2)', [companyId, registration])
  await db.query('update invoices set journal_entry_id=$1 where company_id=$2 and id=$3',
    [registration, companyId, invoiceId])
  for (const [paymentDate, amount, expectedRemaining] of [
    ['2026-03-25', 425.15, total],
    ['2026-04-04', 1325.35, 1325.35],
  ] as const) {
    await settleCustomerV2({
      companyId, userId: seed.userId, invoiceId, amount, paymentDate, expectedRemaining,
      idempotencyKey: crypto.randomUUID(), plan: customerPlan({ fiscalPeriodId, invoiceId, amount, paymentDate }),
    })
  }

  // Both payments have committed. Historical results cannot rely on today's paid status.
  for (const [cutoff, outstanding, paid, overdue] of [
    ['2026-03-24', total, 0, 0],
    ['2026-03-25', 1325.35, 425.15, 0],
    ['2026-03-31', 1325.35, 425.15, 0],
    ['2026-04-01', 1325.35, 425.15, 1],
    ['2026-04-04', 0, total, 0],
  ] as const) {
    const { rows: [sql] } = await db.query(
      `select i.status, i.remaining_amount::float8 as current_open,
        (i.total - coalesce(sum(p.amount) filter (where p.payment_date <= $3),0))::float8 as historical_open,
        (select sum(l.debit_amount-l.credit_amount)::float8 from journal_entry_lines l
          join journal_entries j on j.id=l.journal_entry_id
          where j.company_id=$1 and l.account_number='1510' and j.status='posted'
            and j.entry_date <= $3 and (j.id=i.journal_entry_id or j.source_id=i.id)) as ledger
       from invoices i left join invoice_payments p on p.invoice_id=i.id and p.company_id=i.company_id
       where i.company_id=$1 and i.id=$2 group by i.id`,
      [companyId, invoiceId, cutoff],
    )
    expect(sql).toEqual({ status: 'paid', current_open: 0, historical_open: outstanding, ledger: outstanding })
    const report = await generateARLedger(service, companyId, cutoff)
    expect(report.total_outstanding).toBe(sql.ledger)
    expect(report.total_current).toBe(overdue ? 0 : outstanding)
    expect(report.total_overdue).toBe(overdue ? outstanding : 0)
    expect(report.unpaid_count).toBe(outstanding ? 1 : 0)
    expect(report.entries).toHaveLength(report.unpaid_count)
    if (outstanding) {
      expect(report.entries[0].days_1_30).toBe(overdue ? outstanding : 0)
      expect(report.entries[0].invoices).toMatchObject([{
        invoice_id: invoiceId, total, paid_amount: paid, outstanding, outstanding_sek: outstanding, days_overdue: overdue,
      }])
    }
    expect(await request(prefix + 'reports/ar-ledger?as_of_date=' + cutoff)).toEqual(report)
  }
})

it('F45 books payroll with and without fees and reconciles populated payroll reports to the posted ledger', async () => {
  const db = getPool()
  await settlementPeriod()
  const { rows: [standard] } = await db.query(
    `insert into employees(company_id,user_id,first_name,last_name,personnummer,personnummer_last4,employment_start)
     values($1,$2,'Asta','Prov','199001019802','9802','2026-01-01') returning id`,
    [companyId, seed.userId],
  )
  const exempt = detailIds.employees
  const book = prefix + 'salary-runs/{id}/book'
  // The SQL fixture starts at paid. Only the local application posts the vouchers.
  for (const month of [6, 7]) {
    const mixed = month === 6
    const { rows: [run] } = await db.query(
      `insert into salary_runs(company_id,user_id,period_year,period_month,payment_date,status,voucher_series,
         total_gross,total_tax,total_net,total_avgifter,total_vacation_accrual,total_employer_cost)
       values ($1,$2,2026,$3,make_date(2026,$3,25),'paid','L',$4,$5,$6,$7,$8,$9) returning id`,
      [companyId, seed.userId, month, ...(mixed
        ? [30000, 9000, 21000, 6284, 3600, 40638.08]
        : [10000, 3000, 7000, 0, 1200, 11200])],
    )
    await db.query(
      `insert into salary_run_employees(company_id,salary_run_id,employee_id,employment_degree,monthly_salary,salary_type,
         gross_salary,taxable_income,tax_withheld,net_salary,avgifter_category,avgifter_rate,avgifter_basis,
         avgifter_amount,vacation_accrual,vacation_accrual_avgifter,vacation_days_taken)
       select $1,$2,id,100,gross,'monthly',gross,gross,tax,gross-tax,category,rate,gross,
         gross*rate,gross*0.12,round(gross*rate*0.12,2),days
       from (values ($3::uuid,10000,3000,'exempt',0,1),($4::uuid,20000,6000,'standard',0.3142,2))
         as e(id,gross,tax,category,rate,days) where id is not null`,
      [companyId, run.id, exempt, mixed ? standard.id : null],
    )
    const preview = await request(book, 'post', run.id, undefined, 200, true)
    expect(preview.dry_run).toBe(true)
    const vouchers = async () => (await db.query(
      'select id from journal_entries where company_id=$1 and source_id=$2 order by id',
      [companyId, run.id],
    )).rows.map(row => row.id)
    expect(await vouchers()).toEqual([])
    const booked = await request(book, 'post', run.id)
    expect(booked.status).toBe('booked')
    expect(booked.entry_ids).toHaveLength(mixed ? 3 : 2)
    expect.soft(preview.preview.would_post_entries).toHaveLength(booked.entry_ids.length)
    if (mixed) expect(booked.entry_ids).toContain(booked.avgifter_entry_id)
    else expect(booked.avgifter_entry_id).toBeNull()
    const retry = await request(book, 'post', run.id, undefined, 400)
    expect(retry.error.code).toBe('SALARY_RUN_BOOK_NOT_PAID')
    expect(await vouchers()).toEqual([...booked.entry_ids].sort())
    const detail = await request(prefix + 'salary-runs/{id}', 'get', run.id)
    expect(detail).toMatchObject({ status: 'booked', total_gross: mixed ? 30000 : 10000, salary_entry_id: booked.salary_entry_id })
  }
  const runs = await request(prefix + 'salary-runs?period_year=2026&status=booked')
  expect(runs).toHaveLength(2)
  const { rows } = await db.query(
    `select l.account_number, sum(l.credit_amount-l.debit_amount)::float8 as balance
     from journal_entries e join journal_entry_lines l on l.journal_entry_id=e.id
     join salary_runs r on r.id=e.source_id and r.company_id=e.company_id
     where e.company_id=$1 and e.status='posted' and e.source_type='salary_payment'
       and r.status='booked' and r.period_year=2026 group by l.account_number`,
    [companyId],
  )
  const gl = Object.fromEntries(rows.map(row => [row.account_number, row.balance]))
  expect(gl).toMatchObject({ '7210': -40000, '1930': 28000, '2710': 12000, '2731': 6284, '2920': 4800, '2940': 754.08 })

  const reports = prefix + 'reports/'
  const journal = await request(reports + 'salary-journal?year=2026')
  const fees = await request(reports + 'avgifter-basis?year=2026')
  const vacation = await request(reports + 'vacation-liability?year=2026')
  expect(journal.rows).toHaveLength(3)
  expect(journal.totals).toEqual({
    grossSalary: -gl['7210'], taxWithheld: gl['2710'], netSalary: gl['1930'], avgifterAmount: gl['2731'],
    vacationAccrual: gl['2920'], vacationAccrualAvgifter: gl['2940'], totalEmployerCost: 51838.08,
  })
  const july = await request(reports + 'salary-journal?year=2026&month_from=7&month_to=7')
  expect(july.rows).toMatchObject([{ employeeId: exempt, grossSalary: 10000, periodMonth: 7, avgifterRate: 0 }])
  expect(fees.totals).toEqual({ totalBasis: 40000, totalAmount: gl['2731'] })
  expect(fees.rows).toMatchObject([
    { periodMonth: 6, category: 'exempt', rate: 0, amount: 0 },
    { periodMonth: 6, category: 'standard', rate: 0.3142, amount: 6284 },
    { periodMonth: 7, category: 'exempt', rate: 0, amount: 0 },
  ])
  expect(vacation.totals).toEqual({ accruedAmount: gl['2920'], accruedAvgifter: gl['2940'], totalLiability: 5554.08 })
  expect(vacation.rows).toEqual(expect.arrayContaining([
    expect.objectContaining({ employeeId: standard.id, vacationDaysTaken: 2, avgifterRate: 0.3142, totalLiability: 3154.08 }),
    expect.objectContaining({ employeeId: exempt, vacationDaysTaken: 2, avgifterRate: 0, totalLiability: 2400 }),
  ]))
})

it('F45 journals preview, commit, correction and reversal preserve voucher numbers and posted amounts', async () => {
  const db = getPool()
  const fiscalPeriodId = await settlementPeriod()
  const list = prefix + 'journal-entries'
  const detail = list + '/{id}'
  const lines = (amount: number) => [
    { account_number: '1930', debit_amount: amount, credit_amount: 0, line_description: 'Bank' },
    { account_number: '3001', debit_amount: 0, credit_amount: amount, line_description: 'Försäljning' },
  ]
  const input = {
    fiscal_period_id: fiscalPeriodId, voucher_series: 'X', entry_date: '2026-03-19',
    description: 'Verifikationsprov', lines: lines(100.25),
  }
  const sequence = async () => (await db.query(
    "select last_number from voucher_sequences where company_id=$1 and fiscal_period_id=$2 and voucher_series='X'",
    [companyId, fiscalPeriodId],
  )).rows[0]?.last_number ?? 0
  const headers = async () => (await db.query(
    `select id, voucher_number, status, reversed_by_id, reverses_id, correction_of_id from journal_entries
     where company_id=$1 and fiscal_period_id=$2 and voucher_series='X' order by voucher_number`,
    [companyId, fiscalPeriodId],
  )).rows
  const bank = async () => (await db.query(
    `select sum(l.debit_amount-l.credit_amount)::float8 as net from journal_entries e
     join journal_entry_lines l on l.journal_entry_id=e.id where company_id=$1 and fiscal_period_id=$2
     and voucher_series='X' and e.status in ('posted','reversed') and l.account_number='1930'`,
    [companyId, fiscalPeriodId],
  )).rows[0].net
  const preview = await request(list, 'post', entryId, input, 200, true)
  expect(preview.preview).toMatchObject({ ...input, status: 'draft', voucher_number: 0, totals: { debit: 100.25, credit: 100.25 } })
  expect(await headers()).toEqual([])
  const draft = await request(list, 'post', entryId, input, 201)
  expect(draft).toMatchObject({ ...input, status: 'draft', voucher_number: 0 })
  expect(draft.lines).toMatchObject(preview.preview.lines)
  expect(await request(detail, 'get', draft.id)).toEqual(draft)
  const commit = detail + '/commit'
  for (let i = 0; i < 2; i++) {
    const next = await request(commit, 'post', draft.id, undefined, 200, true)
    expect.soft(next.preview.voucher_number_assigned_on_commit).toBe(1)
    expect.soft(await sequence()).toBe(0)
  }
  expect(await headers()).toMatchObject([{ id: draft.id, status: 'draft', voucher_number: 0 }])
  const posted = await request(commit, 'post', draft.id)
  expect.soft(posted).toMatchObject({ status: 'posted', id: draft.id, voucher_series: 'X', voucher_number: 1 })
  expect.soft(await sequence()).toBe(1)
  expect(await bank()).toBe(100.25)

  const correct = detail + '/correct'
  const changed = { lines: lines(80.75) }
  for (const [invalid, code] of [
    [input.lines, 'MEANINGLESS_CORRECTION'],
    [[input.lines[0], { ...input.lines[1], account_number: '1930' }], 'MEANINGLESS_CORRECTION'],
    [[input.lines[0], { ...input.lines[1], account_number: '9999' }], 'ACCOUNTS_NOT_IN_CHART'],
    [[input.lines[0], changed.lines[1]], 'JOURNAL_ENTRY_NOT_BALANCED'],
  ] as const) {
    for (const dryRun of [false, true]) {
      const result = await request(correct, 'post', draft.id, { lines: invalid }, 400, dryRun)
      expect(result.error.code).toBe(code)
    }
  }
  const correctionPreview = await request(correct, 'post', draft.id, changed, 200, true)
  expect(correctionPreview.preview.new_lines_balance).toEqual({ debit: 80.75, credit: 80.75 })
  expect(await headers()).toHaveLength(1)
  const correction = await request(correct, 'post', draft.id, changed)
  expect.soft(correction).toMatchObject({ original_id: draft.id, reversal_voucher_number: 2, corrected_voucher_number: 3 })
  expect(await bank()).toBe(80.75)
  const reverse = detail + '/reverse'
  const date = { reversal_date: '2026-03-20' }
  for (const dryRun of [true, false]) {
    const invalid = await request(reverse, 'post', correction.corrected_id, { reversal_date: '2026-02-31' }, 400, dryRun)
    expect(invalid.error.code).toBe('VALIDATION_ERROR')
    const outside = await request(reverse, 'post', correction.corrected_id, { reversal_date: '2027-09-10' }, 400, dryRun)
    expect(outside.error.code).toBe('ENTRY_DATE_OUTSIDE_FISCAL_PERIOD')
  }
  const revPreview = await request(reverse, 'post', correction.corrected_id, date, 200, true)
  expect(revPreview.preview).toMatchObject(date)
  expect(await headers()).toHaveLength(3)
  const storno = await request(reverse, 'post', correction.corrected_id, date)
  expect.soft(storno).toMatchObject({ entry_date: date.reversal_date, status: 'posted', voucher_number: 4 })
  expect(await headers()).toMatchObject([
    { id: draft.id, status: 'reversed', reversed_by_id: correction.reversal_id },
    { id: correction.reversal_id, status: 'posted', reverses_id: draft.id },
    { id: correction.corrected_id, status: 'reversed', correction_of_id: draft.id, reversed_by_id: storno.reversal_id },
    { id: storno.reversal_id, status: 'posted', reverses_id: correction.corrected_id },
  ])
  const repeat = await request(reverse, 'post', correction.corrected_id, date, 409)
  expect(repeat.error.code).toBe('ENTRY_ALREADY_REVERSED')
  expect(await bank()).toBe(0)
  expect.soft(await sequence()).toBe(4)

  // A read against an established series must see last_number, not default to 1.
  const second = await request(list, 'post', entryId, { ...input, description: 'Nästa verifikation' }, 201)
  const next = await request(commit, 'post', second.id, undefined, 200, true)
  expect(next.preview.voucher_number_assigned_on_commit).toBe(5)
  expect(await sequence()).toBe(4)
  expect((await request(commit, 'post', second.id)).voucher_number).toBe(5)
  expect((await request(commit, 'post', second.id, undefined, 400)).error.code).toBe('VALIDATION_ERROR')
  expect(await sequence()).toBe(5)
  expect(await bank()).toBe(100.25)
})

it('F45 journals batch preview rejects the same individual errors as insertion', async () => {
  const fiscalPeriodId = await settlementPeriod()
  const draft = {
    fiscal_period_id: fiscalPeriodId, voucher_series: 'Z', entry_date: '2026-03-19',
    description: 'Batchprov', lines: [{ account_number: '1930', debit_amount: 20 }, { account_number: '3001', credit_amount: 20 }],
  }
  const body = { journal_entries: [
    draft,
    { ...draft, lines: [draft.lines[0], { account_number: '3001', credit_amount: 21 }] },
    { ...draft, lines: [draft.lines[0], { account_number: '9999', credit_amount: 20 }] },
    { ...draft, entry_date: '2027-03-19' },
  ] }
  const url = prefix + 'journal-entries/batch-create'
  const saved = async () => (await getPool().query(
    "select id, status, voucher_number from journal_entries where company_id=$1 and fiscal_period_id=$2 and voucher_series='Z'",
    [companyId, fiscalPeriodId],
  )).rows
  const { preview } = await request(url, 'post', entryId, body, 200, true)
  expect(await saved()).toEqual([])
  const created = await request(url, 'post', entryId, body)
  expect(created.summary).toEqual({ total: 4, succeeded: 1, failed: 3 })
  expect(await saved()).toEqual([{ id: created.results[0].data.id, status: 'draft', voucher_number: 0 }])
  const singlePreview = await request(prefix + 'journal-entries', 'post', entryId, draft, 200, true)
  expect(preview.results[0].data).toEqual({ preview: singlePreview.preview })
  expect.soft(preview.summary).toEqual(created.summary)
  for (const result of [created, preview]) {
    expect.soft(result.results).toMatchObject([
      { ok: true, request_index: 0 },
      { ok: false, request_index: 1, error: { code: 'JOURNAL_ENTRY_NOT_BALANCED' } },
      { ok: false, request_index: 2, error: { code: 'ACCOUNTS_NOT_IN_CHART' } },
      { ok: false, request_index: 3, error: { code: 'ENTRY_DATE_OUTSIDE_FISCAL_PERIOD' } },
    ])
  }
})

it('F45 journals respect closed years for single and batch drafts', async () => {
  const db = getPool()
  const fiscalPeriodId = await insertFiscalPeriod({
    ...seed, name: '2030', isClosed: true, periodStart: '2030-01-01', periodEnd: '2030-12-31',
  })
  const input = {
    fiscal_period_id: fiscalPeriodId, entry_date: '2030-05-01', description: 'Periodlås',
    lines: [{ account_number: '1930', debit_amount: 10 }, { account_number: '3001', credit_amount: 10 }],
  }
  const base = prefix + 'journal-entries'
  for (const dryRun of [true, false]) {
    const single = await request(base, 'post', entryId, input, 400, dryRun)
    const batch = await request(base + '/batch-create', 'post', entryId, { journal_entries: [input] }, 200, dryRun)
    expect(single.error.code).toBe('PERIOD_LOCKED')
    expect((dryRun ? batch.preview : batch).results[0].error.code).toBe('PERIOD_LOCKED')
  }
  const { rows } = await db.query(
    'select id, status, voucher_number from journal_entries where company_id=$1 and fiscal_period_id=$2',
    [companyId, fiscalPeriodId],
  )
  expect(rows).toEqual([])
  expect((await db.query('select 1 from voucher_sequences where company_id=$1 and fiscal_period_id=$2',
    [companyId, fiscalPeriodId])).rows).toEqual([])
})

it('F05 reads back the bank import counters and categorizes both CSV rows without reserving gap numbers', async () => {
  const db = getPool()
  const fiscalPeriodId = await settlementPeriod()
  await insertChartAccounts({ ...seed, accountNumbers: ['6570'] })
  const file = new FormData()
  file.set('file', new File([
    'Datum,Text,Belopp\n2026-03-16,F05 avgift A,-42.25\n2026-03-17,F05 avgift B,-87.50\n',
  ], 'prov-f05.csv', { type: 'text/csv' }))
  file.set('settlement_account', '1930')
  const path = prefix + 'imports/bank?format=generic_csv'
  const accepted = await request(path, 'post', entryId, file, 202)
  const op = await request('/api/v1/operations/{id}', 'get', accepted.operation_id)
  expect(op).toMatchObject({
    status: 'succeeded', result: { transactions_imported: 2, transactions_duplicates: 0, transactions_errors: 0 },
  })
  const duplicate = await request(path, 'post', entryId, file, 409)
  expect(duplicate.error.code).toBe('BANK_FILE_DUPLICATE')
  const imports = await db.query(
    `select status, imported_count, imported_rows, total_rows, duplicate_count, failed_rows,
            settlement_account, updated_at is not null as has_update
     from bank_file_imports where company_id=$1 and filename='prov-f05.csv'`, [companyId],
  )
  expect(imports.rows).toEqual([{ status: 'completed', imported_count: 2, imported_rows: 2,
    total_rows: 2, duplicate_count: 0, failed_rows: 0, settlement_account: '1930', has_update: true }])
  const transactions = async () => (await db.query(
    `select id, amount::float8, category, journal_entry_id from transactions
     where company_id=$1 and description like 'F05 avgift %' order by date`, [companyId],
  )).rows
  const tx = await transactions()
  expect(tx).toMatchObject([{ amount: -42.25, journal_entry_id: null }, { amount: -87.50, journal_entry_id: null }])
  const categorization = { category: 'expense_bank_fees', is_business: true }
  const single = prefix + 'transactions/{id}/categorize'
  const batch = prefix + 'transactions/batch-categorize'
  const items = [{ transaction_id: tx[1].id, categorization }]
  await request(single, 'post', tx[0].id, categorization, 200, true)
  await request(batch, 'post', entryId, { items }, 200, true)
  expect(await transactions()).toEqual(tx)
  const first = await request(single, 'post', tx[0].id, categorization)
  const second = await request(batch, 'post', entryId, { items })
  expect(first.journal_entry_created).toBe(true)
  expect(second.summary).toEqual({ total: 1, succeeded: 1, failed: 0 })
  const ids = [first.journal_entry_id, second.results[0].data.journal_entry_id]
  expect(await transactions()).toMatchObject(ids.map(journal_entry_id => ({ category: categorization.category, journal_entry_id })))
  const posted = await db.query(
    `select l.account_number, sum(l.debit_amount-l.credit_amount)::float8 as net from journal_entries e
       join journal_entry_lines l on l.journal_entry_id=e.id where e.company_id=$1 and e.id=any($2)
       and e.fiscal_period_id=$3 and e.status='posted' group by 1 order by 1`, [companyId, ids, fiscalPeriodId],
  )
  expect(posted.rows).toEqual([{ account_number: '1930', net: -129.75 }, { account_number: '6570', net: 129.75 }])
  const gaps = await db.query('select 1 from voucher_gap_explanations where company_id=$1 and fiscal_period_id=$2',
    [companyId, fiscalPeriodId])
  expect(gaps.rows).toEqual([])
})

it('F05 supplier payment reversal restores the exact remaining balance and permits a rematch', async () => {
  const db = getPool()
  const fiscalPeriodId = await settlementPeriod()
  await insertChartAccounts({ ...seed, accountNumbers: ['2440'] })
  const amount = 1130.75
  const invoiceId = await insertSupplierInvoice({ ...seed, total: amount })
  const bankTransactionId = await insertBankTransaction({ ...seed, amount: -amount })
  const settle = () => settleSupplierV2({
    companyId, userId: seed.userId, invoiceId, amount, expectedRemaining: amount, bankTransactionId,
    idempotencyKey: crypto.randomUUID(), plan: supplierPlan({ fiscalPeriodId, invoiceId, amount }),
  })
  const state = async () => (await db.query(
    `select i.total::float8, i.paid_amount::float8 as paid, i.remaining_amount::float8 as remaining,
       i.payment_journal_entry_id, t.journal_entry_id, t.supplier_invoice_id,
       (select count(*)::int from supplier_invoice_payments p
        where p.company_id=i.company_id and p.supplier_invoice_id=i.id) as payments,
       (select sum(l.debit_amount-l.credit_amount)::float8 from journal_entries e
        join journal_entry_lines l on l.journal_entry_id=e.id
        where e.company_id=i.company_id and e.source_id=i.id and e.status in ('posted','reversed')
          and l.account_number='2440') as ledger
     from supplier_invoices i join transactions t on t.company_id=i.company_id
      where i.company_id=$1 and i.id=$2 and t.id=$3`, [companyId, invoiceId, bankTransactionId],
  )).rows[0]
  await settle()
  const paid = await state()
  expect(paid).toMatchObject({ total: amount, paid: amount, remaining: 0, payments: 1, ledger: amount,
    supplier_invoice_id: invoiceId, journal_entry_id: paid.payment_journal_entry_id })
  await request(prefix + 'journal-entries/{id}/reverse', 'post', paid.journal_entry_id, { reversal_date: '2026-04-02' })
  expect(await state()).toEqual({ total: amount, paid: 0, remaining: amount, payments: 0, ledger: 0,
    supplier_invoice_id: null, payment_journal_entry_id: null, journal_entry_id: null })
  await settle()
  const matched = await state()
  expect(matched).toMatchObject({ total: amount, paid: amount, remaining: 0, payments: 1, ledger: amount,
    supplier_invoice_id: invoiceId, journal_entry_id: matched.payment_journal_entry_id })
  expect(matched.journal_entry_id).not.toBe(paid.journal_entry_id)
})

it('F05 preserves the second address, VAT validation and explicit zero terms across customer editors and file merges', async () => {
  const customers = await import('@/app/api/customers/route')
  const customer = await import('@/app/api/customers/[id]/route')
  const imports = await import('@/app/api/import/customers/execute/route')
  const post = (body: object, method = 'POST') => new Request(origin, { method, body: JSON.stringify(body) })
  const params = { params: Promise.resolve({}) }
  const input = {
    name: 'F05 prov', email: 'f05-fore@audit.example.org', customer_type: 'eu_business',
    org_number: '5560000101', country: 'DE', address_line2: 'Plan 1', default_payment_terms: 0,
    vat_number: 'DE000000001',
  }
  const response = await customers.POST(post(input), params)
  expect(response.status).toBe(200)
  const { data: created } = await response.json()
  expect(created).toMatchObject({ ...input, vat_number_validated: true })
  const id = created.id
  const byId = { params: Promise.resolve({ id }) }
  const patch = await customer.PATCH(post({ address_line2: 'Plan 2' }, 'PATCH'), byId)
  expect(patch.status).toBe(200)
  const detail = prefix + 'customers/{id}'
  expect(await request(detail, 'get', id)).toMatchObject({ ...input, vat_number_validated: true, address_line2: 'Plan 2' })
  const changed = await request(detail, 'patch', id, { vat_number: 'DE000000002' })
  expect(changed.vat_number_validated).toBe(false)
  const restored = await customer.PATCH(post({ vat_number: input.vat_number }, 'PATCH'), byId)
  expect((await restored.json()).data.vat_number_validated).toBe(true)
  const row = {
    row_index: 1, name: input.name, org_number: input.org_number, email: 'f05-efter@audit.example.org',
    customer_type: 'swedish_business', country: 'Sweden', default_payment_terms: 30,
    phone: null, address_line1: null, address_line2: null, postal_code: null, city: null, vat_number: null, notes: null,
    defaulted_fields: ['customer_type', 'country', 'default_payment_terms'],
  }
  const merged = await imports.POST(post({
    rows: [row, { ...row, row_index: 2, org_number: null, notes: 'Andra raden' }],
    update_duplicates: true,
  }), params)
  expect(merged.status).toBe(200)
  expect.soft((await merged.json()).data).toMatchObject({ created: 0, updated: 2, failed: 0 })
  const expected = { ...input, address_line2: 'Plan 2', email: row.email, notes: 'Andra raden', vat_number_validated: true }
  expect.soft((await (await customer.GET(new Request(origin), byId)).json()).data).toMatchObject(expected)
  const sql = await getPool().query(
    `select id,name,email,org_number,customer_type,country,vat_number,address_line2,default_payment_terms,
            notes,vat_number_validated,vat_number_validated_at is not null as validated
       from customers where company_id=$1 and email=$2`, [companyId, row.email],
  )
  expect(sql.rows).toEqual([{ ...expected, id, validated: true }])
})

it('F05 stores customer proposals and v1 individual and batch inserts with zero terms', async () => {
  const { commitPendingOperation } = await import('@/lib/pending-operations/commit')
  const db = getPool()
  const input = { name: 'F05', customer_type: 'eu_business', vat_number: 'DE000000001' }
  const { rows: [proposal] } = await db.query(
    `insert into pending_operations(user_id,company_id,title,params,preview_data,operation_type)
     values ($1,$2,'Syntetisk kund',$3,'{}','create_customer') returning *`,
    [seed.userId, companyId, { ...input, payment_terms: 0 }],
  )
  const result = await commitPendingOperation(service, seed.userId, companyId, proposal)
  expect(result.status).toBe('committed')
  const duplicate = await commitPendingOperation(service, seed.userId, companyId, proposal)
  expect(duplicate.http_status).toBe(409)
  const payload = { ...input, address_line2: 'Plan 3', default_payment_terms: 0 }
  const single = await request(prefix + 'customers', 'post', entryId, payload, 201)
  const batch = await request(prefix + 'customers/bulk-create', 'post', entryId, { customers: [payload] })
  expect(batch.results[0].ok).toBe(true)
  for (const id of [result.data?.customer_id, single.id, batch.results[0].data.id]) {
    const expected = { ...input, default_payment_terms: 0, vat_number_validated: true,
      address_line2: id === result.data?.customer_id ? null : 'Plan 3' }
    expect(await request(prefix + 'customers/{id}', 'get', id)).toMatchObject(expected)
    const sql = await db.query(
      `select name,customer_type,vat_number,address_line2,default_payment_terms,vat_number_validated
       from customers where company_id=$1 and id=$2`, [companyId, id],
    )
    expect(sql.rows).toEqual([expected])
  }
})

it('F05 installs push settings and persists independent concurrent choices without resetting either', async () => {
  const { pushNotificationsExtension: push, getSettings } = await import('@/extensions/general/push-notifications')
  const { createExtensionContext } = await import('@/lib/extensions/context-factory')
  const ctx = createExtensionContext(service, seed.userId, companyId, push.id)
  await getPool().query(
    `insert into extension_toggles (user_id,sector_slug,extension_slug,enabled)
     values ($1,'general',$2,true) on conflict (user_id,sector_slug,extension_slug) do update set enabled=true`,
    [seed.userId, push.id],
  )
  await push.onInstall!(ctx)
  expect(await ctx.settings.get()).toMatchObject({ missingUnderlagEnabled: true })
  const settings = async (choice?: object) => {
    const method = choice ? 'PUT' : 'GET'
    const route = push.apiRoutes!.find(r => r.method === method && r.path === '/settings')!
    const response = await route.handler(new Request(origin, { method, body: JSON.stringify(choice) }), ctx)
    expect(response.status).toBe(200)
    return (await response.json()).data
  }
  await Promise.all([settings({ missingUnderlagEnabled: false }), settings({ receiptMatchedEnabled: false })])
  await settings({ receiptExtractedEnabled: false })
  const expected = { missingUnderlagEnabled: false, receiptMatchedEnabled: false, receiptExtractedEnabled: false }
  expect(await settings()).toMatchObject(expected)
  expect(await getSettings(seed.userId, ctx)).toMatchObject(expected)
  const sql = await getPool().query(
    `select missing_underlag_enabled,receipt_matched_enabled,receipt_extracted_enabled
     from notification_settings where user_id=$1`, [seed.userId],
  )
  expect(sql.rows).toEqual([{ missing_underlag_enabled: false, receipt_matched_enabled: false, receipt_extracted_enabled: false }])
})

it('F05 reads back invoice defaults and recent activity from the installed schema', async () => {
  const settings = await import('@/app/api/settings/route')
  const { companyCurrentResource } = await import('@/extensions/general/mcp-server/resources/company-current')
  const { recentActivityResource } = await import('@/extensions/general/mcp-server/resources/recent-activity')
  const fields = {
    invoice_default_days: 0, invoice_default_notes: 'F05 standardtext', default_our_reference: 'F05 referens',
    clearing_number: '0000', account_number: '00000000', ore_rounding: false, accounting_method: 'accrual',
  }
  const params = { params: Promise.resolve({}) }
  const updated = await settings.PUT(new Request(origin, { method: 'PUT', body: JSON.stringify(fields) }), params)
  expect(updated.status).toBe(200)
  expect.soft((await updated.json()).data).toMatchObject(fields)
  const stored = await settings.GET(new Request(origin), params)
  expect.soft((await stored.json()).data).toMatchObject(fields)
  const sql = await getPool().query(
    `select invoice_default_days,invoice_default_notes,default_our_reference,clearing_number,account_number,
            ore_rounding,accounting_method from company_settings where company_id=$1`, [companyId],
  )
  expect.soft(sql.rows).toEqual([fields])
  const { readInvoiceDefaults } = await import('@/components/invoices/useInvoiceDefaults')
  expect(await readInvoiceDefaults(service, companyId, new AbortController().signal)).toMatchObject(fields)
  const invoice = await insertCustomerInvoice({ ...seed, total: 1450.25 })
  const at = '2026-03-15T12:00:00.000Z'
  await getPool().query(
    `insert into event_log(user_id,company_id,event_type,entity_id,created_at)
     values ($1,$2,'invoice.sent',$3,$4)`, [seed.userId, companyId, invoice, at],
  )
  const ctx = { userId: seed.userId, companyId, supabase: service, scopes: [] }
  const current = await companyCurrentResource.read(ctx) as { recent: { last_invoice_sent_at: string } }
  expect(current).toMatchObject({ settings: { invoice_default_days: 0 } })
  expect(new Date(current.recent.last_invoice_sent_at).toISOString()).toBe(at)
  expect(await recentActivityResource.read(ctx)).toMatchObject({
    invoices: expect.arrayContaining([expect.objectContaining({ id: invoice, total_amount: 1450.25 })]),
  })
})

it('F05 preserves a newer VIES check and clears only a definitive negative for the saved number', async () => {
  const { POST } = await import('@/app/api/vat/validate/route')
  const { validateVatNumber } = await import('@/lib/vat/vies-client')
  const db = getPool()
  const number = 'DE000000001'
  const { rows: [{ id }] } = await db.query(
    `insert into customers(user_id,company_id,name,customer_type,vat_number,vat_number_validated_at)
     values ($1,$2,'F05 VIES','eu_business',$3,now()) returning id`, [seed.userId,companyId,number])
  const read = async () => (await db.query(
    'select vat_number,vat_number_validated from customers where id=$1', [id])).rows[0]
  const check = (vat_number = number) => POST(new Request(origin, {
    method:'POST', body:JSON.stringify({customer_id:id,vat_number}),
  }), { params: Promise.resolve({}) })
  vi.mocked(validateVatNumber).mockResolvedValueOnce({valid:false,error:'offline',vat_number:number})
  expect((await check()).status).toBe(200)
  expect((await check('DE000000002')).status).toBe(200)
  expect(await read()).toEqual({vat_number:number,vat_number_validated:true})
  vi.mocked(validateVatNumber).mockImplementationOnce(async () => {
    await db.query("update customers set vat_number_validated_at=vat_number_validated_at+interval '1 second' where id=$1",[id])
    return {valid:false,vat_number:number}
  })
  expect((await check()).status).toBe(409)
  expect((await read()).vat_number_validated).toBe(true)
  vi.mocked(validateVatNumber).mockResolvedValueOnce({valid:false,vat_number:number})
  expect((await check()).status).toBe(200)
  expect(await read()).toEqual({vat_number:number,vat_number_validated:false})
  expect((await check()).status).toBe(200)
  expect((await read()).vat_number_validated).toBe(true)
})

it('F70 lists every accessible company in default order across PostgREST pages', async () => {
  const { listAccessibleCompanies } = await import('@/lib/access/company')
  const { rows } = await getPool().query(`
    with c as (
      insert into companies(name, entity_type, created_by, created_at)
      select 'F70 ' || n, 'aktiebolag', $1, now() - n * interval '1 minute'
      from generate_series(1,351) n returning id
    )
    insert into company_members(company_id, user_id, role)
    select id, $1, 'owner' from c returning company_id`, [actor])
  const companies = await listAccessibleCompanies(actorClient)
  expect(companies.map(row => row.companyId).sort()).toEqual(rows.map(row => row.company_id).sort())
  expect(companies[0].name).toBe('F70 351')
})

it('F17 reads every customer with an identical name despite a low PostgREST limit', async () => {
  const { registerList, registerExportRows } = await import('@/lib/api/register-list')
  const name = 'F17 paged fixture'
  const { rows } = await getPool().query<{ id: string }>(
    `insert into customers(user_id,company_id,name,customer_type)
     select $1,$2,$3,'swedish_business' from generate_series(1,1001) returning id`,
    [seed.userId,companyId,name])
  const expected = rows.map(r => r.id).sort()
  if (process.env.AUDIT_SHORT_PAGES === '1') {
    const { data } = await service.from('customers').select('id').eq('company_id',companyId).eq('name',name).range(0,999)
    expect(data).toHaveLength(350)
  }
  const list = await registerList<{ id: string }>(service,companyId,'customers',new URLSearchParams({ q:name }))
  expect(list.map(row=>row.id)).toEqual(expected)
  const exported = await registerExportRows<{ id:string; name:string }>(service,companyId,'customers')
  expect(exported.filter(row=>row.name===name).map(row=>row.id)).toEqual(expected)
  const { generateFullArchive } = await import('@/lib/reports/full-archive-export')
  const { default: JSZip } = await import('jszip')
  const { rows: transactions } = await getPool().query<{ id:string }>(
    `insert into transactions(company_id,user_id,currency,amount,date,description,external_id,category)
     select $1,$2,'SEK',-5,'2025-11-03',$3,'F17-'||i,'uncategorized' from generate_series(1,1001) i returning id`,
    [companyId,seed.userId,name])
  const zip = await JSZip.loadAsync(await generateFullArchive(service,companyId,{scope:'all',include_documents:false}))
  const customers = JSON.parse(await zip.file('data/customers.json')!.async('string')) as { id:string; name:string }[]
  const bank = JSON.parse(await zip.file('data/transactions.json')!.async('string')) as { id:string; description:string }[]
  expect(customers.filter(row=>row.name===name).map(row=>row.id).sort()).toEqual(expected)
  expect(bank.filter(row=>row.description===name).map(row=>row.id).sort()).toEqual(transactions.map(r=>r.id).sort())
})

it('F17 exports all 352 lines of a balanced voucher through the SIE download', async () => {
  const db = getPool()
  const fiscalPeriodId = await insertFiscalPeriod({
    ...seed, name: '2031', periodStart: '2031-01-01', periodEnd: '2031-12-31',
  })
  const id = await insertDraftJournalEntry({ ...seed, fiscalPeriodId, entryDate: '2031-06-02' })
  await db.query(
    `insert into journal_entry_lines(journal_entry_id,account_number,debit_amount,credit_amount,sort_order,line_description)
     select $1,case when i%2=1 then '1930' else '3001' end,i%2,1-i%2,i,'F17-L'||i
     from generate_series(1,352) i`, [id])
  await db.query('select commit_journal_entry($1,$2)', [companyId,id])
  const { rows } = await db.query<{ label:string; amount:string }>(
    `select line_description as label,(debit_amount-credit_amount)::numeric(10,2)::text as amount
     from journal_entry_lines where journal_entry_id=$1 order by sort_order`, [id])
  expect(rows).toHaveLength(352)
  expect(rows.slice(0,350).reduce((sum,row) => sum + Number(row.amount),0)).toBe(0)
  const { data, error } = await service.from('journal_entries')
    .select('lines:journal_entry_lines(id), line_count:journal_entry_lines(count)')
    .eq('company_id',companyId).eq('id',id).single()
  expect(error).toBeNull()
  expect(data?.line_count).toEqual([{ count: 352 }])
  expect(data?.lines.length).toBe(process.env.AUDIT_SHORT_PAGES === '1' ? 350 : 352)
  const url = new URL(prefix.replace('{companyId}',companyId) + 'reports/sie-export?period_id=' + fiscalPeriodId, origin)
  const response = await fetch(url)
  const sie = await response.text()
  expect(response.status,sie.slice(0,500)).toBe(200)
  expect(sie.match(/#VER /g)).toHaveLength(1)
  expect(sie.match(/#TRANS /g)).toHaveLength(352)
  const actual = [...sie.matchAll(/#TRANS \d+ \{\} ([-\d.]+) \d+ "(F17-L\d+)"/g)]
    .map(([,amount,label]) => ({label,amount})).sort((a,b) => a.label.localeCompare(b.label))
  expect(actual).toEqual(rows.sort((a,b) => a.label.localeCompare(b.label)))
  expect(sie).toContain('#RES 0 3001 -176.00')
})

it('F06 reconciles every tax account transaction and candidate on short pages', async () => {
  const { skatteverketExtension } = await import('@/extensions/general/skatteverket')
  const entitlements = await import('@/lib/platform/entitlements')
  const db = getPool()
  const tax = await seedCompany()
  const date = '2026-03-01'
  await insertChartAccounts({ ...tax, accountNumbers: ['1630', '1930'] })
  const voucher = await insertDraftJournalEntry({ ...tax, entryDate: date })
  const other = await insertDraftJournalEntry({ ...tax, entryDate: date })
  await db.query(
    `insert into journal_entry_lines(journal_entry_id,account_number,debit_amount,credit_amount)
     select $1::uuid, '1630', i, 0 from generate_series(1,350) i
     union all select $1::uuid, '1930', 0, 61425
     union all select $2::uuid, '1630', 1, 0
     union all select $2::uuid, '1930', 0, 1`, [voucher,other])
  await db.query(
    `insert into skattekonto_transactions(company_id,dedup_key,transaktionsdatum,forfallodatum,transaktionstext,belopp_skatteverket,status)
     select $1::uuid, 'F06-'||i, $2::date, null::date, 'Test', i, 'booked' from generate_series(1,351) i
     union all select $1::uuid,'overdue',$2::date,'2020-01-01'::date,'Test',25,'upcoming'
     union all select $1::uuid,'future',$2::date,'2099-12-01'::date,'Test',50,'upcoming'
     union all select $1::uuid,'excluded',$2::date - 1,null::date,'Test',75,'booked'`, [tax.companyId,date])
  const { rows } = await db.query(
    "select id from skattekonto_transactions where company_id=$1 and transaktionsdatum >= $2 and status='booked' order by id",
    [tax.companyId,date])
  expect(rows).toHaveLength(351)
  const route = skatteverketExtension.apiRoutes!.find(r => r.path === '/skattekonto/transaktioner')!
  const access = vi.spyOn(entitlements,'checkFeatureAccess').mockResolvedValueOnce({allowed:true})
  try {
    const response = await route.handler(new Request(origin + '/skattekonto/transaktioner?from=' + date),
      { ...tax, supabase:service } as unknown as import('@/lib/extensions/types').ExtensionContext)
    expect(response.status).toBe(200)
    const { data } = await response.json()
    expect(data.booked.map((r:{ id:string }) => r.id)).toEqual(rows.map(row => row.id))
    expect(data.overdue).toMatchObject([{ dedup_key:'overdue' }])
    expect(data.upcoming).toMatchObject([{ dedup_key:'future' }])
    const suggestion = (n:number) => data.booked.find((r:{ belopp_skatteverket:number }) =>
      r.belopp_skatteverket === n).match_suggestion
    expect(suggestion(1)).toBeNull()
    expect(suggestion(350)).toMatchObject({ journal_entry_id:voucher })
    expect(suggestion(351)).toBeNull()
    const { findMatchCandidates, matchSkattekontoToEntry } =
      await import('@/extensions/general/skatteverket/lib/skattekonto-match')
    const transaction = (amount: number) => data.booked.find(
      (row: { belopp_skatteverket: number }) => row.belopp_skatteverket === amount,
    ).id
    const candidates = async () => (await findMatchCandidates(service, tax.companyId, transaction(1)))
      .candidates.map(row => row.journal_entry_id).sort()
    expect(await candidates()).toEqual([voucher, other].sort())
    await matchSkattekontoToEntry(service, tax.companyId, transaction(350), voucher)
    expect(await candidates()).toEqual([other])
    await expect(matchSkattekontoToEntry(service, tax.companyId, transaction(1), voucher))
      .rejects.toMatchObject({ code: 'ENTRY_ALREADY_LINKED' })
  } finally {
    access.mockRestore()
  }
})

it('Å1 verifies plan, product and price joins before a scheduled change', async () => {
  const { readChangeTarget } = await import('@/lib/billing/change-target')
  const { rows } = await getPool().query(
    `select p.code, v.id, v.price_excl_vat, v.vat_rate, v.currency, v.billing_interval, v.stripe_price_id,
            v.stripe_product_id, v.stripe_tax_behavior, product.stripe_tax_code
       from platform_plan_versions v
       join platform_price_plans p on p.id=v.plan_id
       join platform_products product on product.id=p.product_id
      where v.status='active' and p.code in
       ('company_start','company_plus','company_pro','agency_start','agency_plus','agency_pro','year_end_one_time')`)
  expect(rows).toHaveLength(7)
  for (const row of rows) {
    if (row.code === 'year_end_one_time') {
      await expect(readChangeTarget(service, row.id)).rejects.toThrow('aktivt abonnemangspris')
    } else {
      const target = await readChangeTarget(service, row.id)
      expect(target).toEqual({
        versionId: row.id, priceId: row.stripe_price_id, productId: row.stripe_product_id,
        amount: Number(row.price_excl_vat), vatRate: Number(row.vat_rate), currency: row.currency, interval: row.billing_interval,
        taxBehavior: row.stripe_tax_behavior, taxCode: row.stripe_tax_code,
      })
    }
  }
})

it('F17 F70 reads a full audit stream, account list and supplier invoice list in parallel', async () => {
  const { GET: accounts } = await import('@/app/api/bookkeeping/accounts/route')
  const { GET: invoices } = await import('@/app/api/supplier-invoices/route')
  const { GET: history } = await import('@/app/api/reports/audit-trail/route')
  const db = getPool()
  await db.query(
    `insert into chart_of_accounts(company_id,user_id,account_number,account_name,account_class,account_type,normal_balance,sort_order)
     select $1,$2,(5000+i)::text,'F70',5,'expense','debit',5000 from generate_series(1,351) i
     on conflict (company_id,account_number) do nothing`, [companyId,seed.userId])
  await db.query(
    `insert into supplier_invoices(company_id,user_id,supplier_id,arrival_number,supplier_invoice_number,invoice_date,due_date)
     select $1,$2,$3,100000+i,'F70-'||i,'2026-03-01','2026-03-31' from generate_series(1,351) i`,
    [companyId,seed.userId,detailIds.suppliers])
  await db.query(
    `insert into audit_log(company_id,user_id,action,table_name,record_id,created_at)
     select $1,$2,'INSERT','f17_ties',gen_random_uuid(),'2026-03-01' from generate_series(1,700)`,
    [companyId,seed.userId])
  const params = { params: Promise.resolve({}) }
  const responses = await Promise.all([
    accounts(new Request(origin + '/api/bookkeeping/accounts?active=false'), params),
    invoices(new Request(origin + '/api/supplier-invoices'), params),
    history(new Request(origin + '/api/reports/audit-trail?table_name=f17_ties'), params),
  ])
  const sql = [
    'select id from chart_of_accounts where company_id=$1 order by sort_order,id',
    'select id from supplier_invoices where company_id=$1 order by due_date,id',
    "select id from audit_log where company_id=$1 and table_name='f17_ties' order by created_at desc,id desc",
  ]
  for (const [i,response] of responses.entries()) {
    expect(response.status).toBe(200)
    const { rows } = await db.query(sql[i], [companyId])
    expect(rows.length).toBeGreaterThan(350)
    const body = await response.json()
    expect(body.data.map((r:{ id:string }) => r.id)).toEqual(rows.map(row => row.id))
    if (i===2) expect(body.count).toBe(700)
  }
})

it.each(['web', 'v1'])('F05 %s PATCH preserves the latest VAT result in PostgREST', async channel => {
  const { PATCH } = await import('@/app/api/customers/[id]/route')
  const { validateVatNumber } = await import('@/lib/vat/vies-client')
  const db = getPool()
  const number = 'DE000000001'
  const other = 'DE000000002'
  const path = prefix + 'customers/{id}'
  const { rows: [{ id }] } = await db.query(
    `INSERT INTO customers(user_id,company_id,name,customer_type,vat_number,vat_number_validated_at)
     VALUES ($1,$2,'F05 PATCH','eu_business',$3,now()) RETURNING id`, [seed.userId,companyId,number])
  const read = async () => (await db.query(
    `SELECT name,vat_number,vat_number_validated FROM customers WHERE company_id=$1 AND id=$2`,
    [companyId,id])).rows[0]
  const patch = async (vat_number: string, name: string, status = 200) => {
    const body = { vat_number, name }
    if (channel === 'v1') return request(path, 'patch', id, body, status)
    const result = await PATCH(new Request(origin, { method:'PATCH', body:JSON.stringify(body) }),
      {params:Promise.resolve({id})})
    expect(result.status).toBe(status)
    return (await result.json()).data
  }
  const offline = (vat_number: string) => vi.mocked(validateVatNumber)
    .mockResolvedValueOnce({valid:false,error:'offline',vat_number})
  offline(number)
  expect(await patch(number,'Oförändrat')).toMatchObject({vat_number_validated:true})
  vi.mocked(validateVatNumber).mockImplementationOnce(async () => {
    await db.query(`UPDATE customers SET vat_number_validated_at=vat_number_validated_at+interval '1 second'
       WHERE company_id=$1 AND id=$2`, [companyId,id])
    return {valid:false,vat_number:number}
  })
  await patch(number,'För sent',409)
  expect(await read()).toEqual({name:'Oförändrat',vat_number:number,vat_number_validated:true})
  offline(other)
  expect(await patch(other,'Nytt')).toMatchObject({vat_number_validated:false})
  expect(await read()).toEqual({name:'Nytt',vat_number:other,vat_number_validated:false})
  expect(await patch(number,'Återställt')).toMatchObject({vat_number_validated:true})
  expect(await request(path,'get',id)).toMatchObject({name:'Återställt',vat_number:number,vat_number_validated:true})
})
