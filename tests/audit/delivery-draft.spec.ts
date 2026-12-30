// Start with the local PG test environment and LOCAL_POSTGREST_BIN=/path/to/postgrest
// node_modules/.bin/vitest run --config tests/audit/delivery-draft.vitest.ts
import { spawn, type ChildProcess } from 'node:child_process'
import { createHmac, randomBytes } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import '@/app/api/v1/companies/[companyId]/invoices/[id]/send/route'
import { registerEmailService, type SendEmailOptions } from '@/lib/email/service'
import { bokforSkattekontoTransaction } from '@/extensions/general/skatteverket/lib/skattekonto-booking'
import { reverseEntry } from '@/lib/bookkeeping/engine'
import { voucherStatusLabel } from '@/lib/skatteverket/read-service'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { getPool } from '@/tests/pg/setup'
import { seedCompany, insertChartAccounts } from '@/tests/pg/fixtures'
const test = vi.hoisted(() => ({ ctx: {} }))
vi.mock('@/lib/init', () => ({ ensureInitialized: vi.fn() }))
vi.mock('@/lib/events', () => ({ eventBus: { emit: vi.fn() } }))

vi.mock('@/lib/supabase/server', () => ({
  createServiceClient: () => service,
  createServiceClientNoCookies: () => service,
}))
let installed = false
let service: SupabaseClient
type Handler = (request: Request, ctx: unknown, params: unknown) => Promise<Response>
const handlers = vi.hoisted(() => new Map<string, Handler>())
vi.mock('@/lib/api/v1/with-api-v1', () => ({
  withApiV1: (operation: string, handler: Handler) => {
    handlers.set(operation, handler)
    return handler
  },
}))

vi.mock('@/lib/core/documents/document-service', () => ({ uploadDocument: vi.fn() }))
let userClient: SupabaseClient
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
  await getPool().query(`create function public.audit_delivery_test_claims() returns void language sql as $$
    select set_config('request.jwt.claim.role',current_setting('request.jwt.claims')::json->>'role',true);
    select set_config('request.jwt.claim.sub',current_setting('request.jwt.claims')::json->>'sub',true);
    select null::void
  $$`)
  installed = true
  seed = await seedCompany()
  companyId = seed.companyId
  const secret = randomBytes(32).toString('hex')
  const base = 'http://127.0.0.1:50866'
  server = spawn(LOCAL_POSTGREST_BIN, [], {
    env: {
      NODE_ENV: 'test',
      PGHOST,
      PGPORT,
      PGUSER,
      PGDATABASE,
      GHCRTS: '-N1',
      PGRST_DB_PRE_REQUEST: 'public.audit_delivery_test_claims',
      PGRST_DB_URI: 'postgresql:///',
      PGRST_SERVER_HOST: '127.0.0.1',
      PGRST_SERVER_PORT: '50866',
      PGRST_JWT_SECRET: secret,
      PGRST_DB_POOL: '4',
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
    if (url.protocol !== 'data:' && url.hostname !== '127.0.0.1') throw new Error('Loopback only')
    return realFetch(input, { ...init, redirect: 'error' })
  })
  userClient = clientFor('authenticated')
  await insertChartAccounts({
    ...seed,
    accountNumbers: ['1510', '1630', '1930', '2611', '3001', '3041', '3010', '3740'],
  })
})
afterAll(async () => {
  server?.kill()
  vi.unstubAllGlobals()
  if (installed) await getPool().query('drop function public.audit_delivery_test_claims()')
})
it.each([null, 'c/o Test'])('F135 preview and concurrent delivery, address %s', async (address) => {
  const db = getPool()
  const {
    rows: [customer],
  } = await db.query(
    "insert into customers(company_id,user_id,name,email,address_line2) values ($1,$2,'Syntetisk','local@example.test',$3) returning id",
    [companyId, seed.userId, address],
  )
  const {
    rows: [{ id }],
  } = await db.query(
    "insert into invoices(company_id,user_id,customer_id,invoice_date,due_date,subtotal,vat_amount,total,vat_treatment,moms_ruta,vat_rate,ore_rounding) values ($1,$2,$3,'2026-03-01','2026-03-31',100,25,125,'standard_25','05',25,false) returning id",
    [companyId, seed.userId, customer.id],
  )
  await db.query(
    "insert into invoice_items(invoice_id,description,quantity,unit,unit_price,line_total,vat_rate,vat_amount,revenue_account) values ($1,'Prov',1,'st',100,100,25,25,'3001')",
    [id],
  )
  const deliveries: SendEmailOptions[] = []
  let rejectNext = Boolean(address)
  registerEmailService({
    isConfigured: () => true,
    sendEmail: async (options) => {
      if (rejectNext) {
        rejectNext = false
        return { success: false, error: 'Synthetic rejection' }
      }
      deliveries.push(options)
      await delay(200)
      return { success: true, messageId: id }
    },
  })
  const send = async (dryRun = false) => {
    const res = await handlers.get('invoices.send')!(
      new Request('http://127.0.0.1/', { method: 'POST' }),
      { ...test.ctx, dryRun, idempotencyKey: crypto.randomUUID() },
      { params: Promise.resolve({ id, companyId }) },
    )
    return { status: res.status, json: await res.json() }
  }
  const snapshot = async () => (await db.query('select * from invoices where id=$1', [id])).rows[0]
  const before = await snapshot()
  expect(await send(true)).toMatchObject({ status: 200, json: { data: { dry_run: true } } })
  expect(await snapshot()).toEqual(before)
  expect(deliveries).toHaveLength(0)
  if (address) {
    expect((await send()).status).toBe(502)
    expect((await snapshot()).status).toBe('draft')
    expect(
      (
        await db.query('select status from email_deliveries where company_id=$1 and dedupe_key=$2', [
          companyId,
          'v1.invoice.send:' + companyId + ':' + id,
        ])
      ).rows,
    ).toEqual([{ status: 'failed' }])
  }
  const results = await Promise.all([send(), send()])
  expect(results.map((r) => r.status).sort(), JSON.stringify(results)).toEqual([200, 409])
  expect(deliveries).toHaveLength(1)
  expect(deliveries[0].to).toBe('local@example.test')
  expect(deliveries[0].attachments![0].content.toString().slice(0, 5)).toBe('%PDF-')
  const invoice = await snapshot()
  expect(invoice.status).toBe('sent')
  expect(invoice.invoice_number).toBeTruthy()
  expect(invoice.journal_entry_id, JSON.stringify(results)).toBeTruthy()
  expect((await send()).status).toBe(409)
  expect(deliveries).toHaveLength(1)
  expect(
    (
      await db.query(
        "select id from journal_entries where company_id=$1 and source_id=$2 and status='posted'",
        [companyId, id],
      )
    ).rows,
  ).toEqual([{ id: invoice.journal_entry_id }])
  expect(
    (
      await db.query('select status from email_deliveries where company_id=$1 and provider_message_id=$2', [
        companyId,
        id,
      ])
    ).rows,
  ).toEqual([{ status: 'sent' }])
})
it('F167 links only one draft and reloads actual voucher state', async () => {
  const db = getPool()
  const {
    rows: [{ id }],
  } = await db.query(
    "insert into skattekonto_transactions(company_id,dedup_key,transaktionsdatum,transaktionstext,belopp_skatteverket,status) values($1,'example','2026-06-01','Inbetalning',14380.55,'booked') returning id",
    [companyId],
  )
  const read = async () => {
    const { data, error } = await userClient
      .from('skattekonto_transactions')
      .select('*, journal_entry:journal_entries!skattekonto_transactions_journal_entry_id_fkey(status)')
      .eq('company_id', companyId)
      .eq('id', id)
      .single()
    if (error) throw error
    return voucherStatusLabel(data)
  }
  const book = () => bokforSkattekontoTransaction(userClient, companyId, seed.userId, id)
  expect(await read()).toBe('Ej bokförd')
  const attempts = await Promise.allSettled([book(), book()])
  expect(
    attempts.filter((a) => a.status === 'fulfilled'),
    JSON.stringify(attempts),
  ).toHaveLength(1)
  const { rows } = await db.query('select id from journal_entries where company_id=$1 and source_id=$2', [
    companyId,
    id,
  ])
  expect(rows).toHaveLength(1)
  expect(await read()).toBe('Utkast')
  expect(
    (
      await db.query(
        'select account_number,(debit_amount-credit_amount)::text as amount from journal_entry_lines where journal_entry_id=$1 order by 1',
        [rows[0].id],
      )
    ).rows,
  ).toEqual([
    { account_number: '1630', amount: '14380.55' },
    { account_number: '1930', amount: '-14380.55' },
  ])
  await db.query('select commit_journal_entry($1,$2)', [companyId, rows[0].id])
  expect(await read()).toBe('Bokförd')
  await reverseEntry(userClient, companyId, seed.userId, rows[0].id, '2026-06-02')
  expect(await read()).toBe('Vänd')
  await db.query('update skattekonto_transactions set journal_entry_id=null where id=$1 and company_id=$2', [
    id,
    companyId,
  ])
  expect(await read()).toBe('Länk borttagen')
})
it('F167 rolls back both lines and header when the last update fails', async () => {
  const db = getPool()
  const {
    rows: [{ id }],
  } = await db.query(
    "insert into skattekonto_transactions(company_id,dedup_key,transaktionsdatum,transaktionstext,belopp_skatteverket,status) values($1,'rollback','2026-06-03','Utbetalning',-14380.55,'booked') returning id",
    [companyId],
  )
  const book = () => bokforSkattekontoTransaction(userClient, companyId, seed.userId, id)
  await db.query(`create function public.audit_skattekonto_stop() returns trigger language plpgsql as $$
begin raise exception 'Synthetic link failure'; end $$;
create trigger audit_skattekonto_stop before update of journal_entry_id on public.skattekonto_transactions for each row when (new.id='${id}'::uuid) execute function public.audit_skattekonto_stop()`)
  try {
    await expect(book()).rejects.toThrow('Utkastet kunde inte bekräftas')
    expect(
      (await db.query('select id from journal_entries where company_id=$1 and source_id=$2', [companyId, id]))
        .rows,
    ).toEqual([])
  } finally {
    await db.query(
      'drop trigger audit_skattekonto_stop on public.skattekonto_transactions; drop function public.audit_skattekonto_stop()',
    )
  }
  const entry = await book()
  expect(entry.status).toBe('draft')
  expect(entry.lines).toMatchObject([
    { account_number: '1930', debit_amount: 14380.55 },
    { account_number: '1630', credit_amount: 14380.55 },
  ])
})
