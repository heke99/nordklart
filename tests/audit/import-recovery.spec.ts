// Start with the local PG test environment and LOCAL_POSTGREST_BIN=/path/to/postgrest
// node_modules/.bin/vitest run --config tests/audit/import-recovery.vitest.ts
import { spawn, type ChildProcess } from 'node:child_process'
import { createHmac, randomBytes } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { POST as parse } from '@/app/api/import/sie/parse/route'
import { POST as execute } from '@/app/api/import/sie/execute/route'
import { emptyRouteParams } from '@/tests/helpers'
import { POST as categorize } from '@/app/api/transactions/[id]/categorize/route'
import { eventBus } from '@/lib/events'
import { recordFailedReversal } from '@/lib/api/v1/record-failed-reversal'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { getPool } from '@/tests/pg/setup'
import { seedCompany, insertTransaction, insertChartAccounts } from '@/tests/pg/fixtures'
const test = vi.hoisted(() => ({ ctx: {} }))
vi.mock('@/lib/init', () => ({ ensureInitialized: vi.fn() }))
vi.mock('@/lib/events', () => ({ eventBus: { emit: vi.fn() } }))
vi.mock('@/lib/api/with-route-context', () => ({
  withRouteContext:
    (_key: string, handler: (req: Request, ctx: object, params: unknown) => Promise<Response>) =>
    (req: Request, params: unknown) =>
      handler(req, _key.startsWith('sie_import.') ? { ...test.ctx, supabase: service } : test.ctx, params),
}))
vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => service }))
const originals = new Map<string, Uint8Array>()
let service: SupabaseClient
let readCount = 0
let release: () => void
const bothRead = new Promise<void>((resolve) => {
  release = resolve
})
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
  seed = await seedCompany()
  companyId = seed.companyId
  const secret = randomBytes(32).toString('hex')
  const base = 'http://127.0.0.1:50860'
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
      PGRST_SERVER_PORT: '50860',
      PGRST_JWT_SECRET: secret,
      PGRST_DB_POOL: '3',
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
            const key = url.pathname.slice('/storage/v1/object/sie-files/'.length)
            if (init?.method === 'POST') {
              if (!(init.body instanceof Uint8Array)) throw new Error('Expected unmodified SIE bytes')
              originals.set(key, new Uint8Array(init.body))
              return Response.json({ Key: key })
            }
            const bytes = originals.get(key)
            return bytes
              ? new Response(new Uint8Array(bytes))
              : Response.json({ message: 'Not found' }, { status: 404 })
          }
          expect(url.pathname.startsWith('/rest/v1/')).toBe(true)
          url.pathname = url.pathname.slice('/rest/v1'.length)
          const response = await fetch(url, { ...init, redirect: 'error' })
          if (
            url.pathname === '/transactions' &&
            url.searchParams.get('select')?.includes('transaction_voucher_links') &&
            readCount < 2
          ) {
            readCount++
            if (readCount === 2) release()
            await bothRead
          }
          return response
        },
      },
    })
  }

  service = clientFor('service_role')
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
    sieImportAccess: { allowed: true, canWrite: true, allowedPeriodIds: null },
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

it('R1 posts one voucher when two requests have both read the same uncategorized bank row', async () => {
  await insertChartAccounts({ ...seed, accountNumbers: ['1930', '6570'] })
  const id = await insertTransaction({ ...seed, amount: -125.45 })
  async function send() {
    const res = await categorize(
      new Request('http://localhost/categorize', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ is_business: true, category: 'expense_bank_fees' }),
      }),
      { params: Promise.resolve({ id }) },
    )
    return { status: res.status, ...(await res.json()) }
  }
  const results = await Promise.all([send(), send()])
  expect(readCount).toBe(2)
  const entries = await getPool().query(
    "select id, voucher_number, status from journal_entries where company_id=$1 and source_id=$2 and status='posted'",
    [companyId, id],
  )
  expect(entries.rows, JSON.stringify(results)).toHaveLength(1)
  const [entry] = entries.rows
  expect(entry.voucher_number).toBe(1)
  expect(
    (await getPool().query('select category,journal_entry_id from transactions where id=$1', [id])).rows,
  ).toEqual([{ category: 'expense_bank_fees', journal_entry_id: entry.id }])
  expect(
    (
      await getPool().query(
        'select account_number,round(debit_amount-credit_amount,2)::text net from journal_entry_lines where journal_entry_id=$1 order by account_number',
        [entry.id],
      )
    ).rows,
  ).toEqual([
    { account_number: '1930', net: '-125.45' },
    { account_number: '6570', net: '125.45' },
  ])
  expect(
    (
      await getPool().query(
        'select category,user_id,occurrence_count from categorization_templates where company_id=$1',
        [companyId],
      )
    ).rows,
  ).toEqual([{ category: 'expense_bank_fees', user_id: seed.userId, occurrence_count: 1 }])
  expect(
    vi.mocked(eventBus.emit).mock.calls.filter(([event]) => event.type === 'transaction.categorized'),
  ).toHaveLength(1)
  await recordFailedReversal(service, companyId, seed.userId, entry.id)
  expect(
    (
      await getPool().query(
        "select new_state from audit_log where company_id=$1 and record_id=$2 and action='INTEGRITY_FAILURE'",
        [companyId, entry.id],
      )
    ).rows,
  ).toMatchObject([
    {
      new_state: {
        reason: 'TX_CATEGORIZE_REVERSAL_FAILED',
        voucher_number: 1,
        fiscal_period_id: seed.fiscalPeriodId,
      },
    },
  ])
  expect(
    (await getPool().query('select id from voucher_gap_explanations where company_id=$1', [companyId])).rows,
  ).toEqual([])
  expect(results, JSON.stringify(results)).toContainEqual(
    expect.objectContaining({ status: 200, journal_entry_id: entry.id }),
  )
  for (const result of results)
    expect(result.status === 409 || result.journal_entry_id === entry.id, JSON.stringify(results)).toBe(true)
})
it('F15 restores the byte-identical SIE original from a fresh web session without reposting', async () => {
  const text = `#FLAGGA 0
#PROGRAM "Test" 1
#FORMAT PC8
#GEN 20260101
#SIETYP 4
#ORGNR 5560000001
#FNAMN "Test AB"
#RAR 0 20250101 20251231
#KONTO 1930 "Bank"
#KONTO 2091 "Balanserat resultat"
#UB 0 1930 125.00
#UB 0 2091 -125.00
#VER "A" 1 20250305 "År"
{
#TRANS 1930 {} 125.00
#TRANS 2091 {} -125.00
}
`
  const bytes = Buffer.from(text.replace('Å', '\x8f'), 'latin1')
  async function upload(file: Buffer) {
    const body = new FormData()
    body.set('file', new File([new Uint8Array(file)], 'bok.se'))
    const res = await parse(
      new Request('http://localhost/api/import/sie/parse', { method: 'POST', body }),
      emptyRouteParams(),
    )
    const data = await res.json()
    expect(res.status, JSON.stringify(data)).toBe(200)
    return data
  }
  async function submit(data: { parseSessionId: string; retryArchiveId?: string; mappings?: unknown }) {
    const body = new FormData()
    body.set('parseSessionId', data.parseSessionId)
    body.set('options', JSON.stringify({ retryArchiveId: data.retryArchiveId }))
    if (data.mappings) body.set('mappings', JSON.stringify(data.mappings))
    const res = await execute(
      new Request('http://localhost/api/import/sie/execute', { method: 'POST', body }),
      emptyRouteParams(),
    )
    return { status: res.status, ...(await res.json()) }
  }
  const first = await submit(await upload(bytes))
  expect(first, JSON.stringify(first)).toMatchObject({ status: 200, success: true })
  const id = first.result.importId
  const inspect = async () =>
    (
      await getPool().query('select status,file_storage_path,archive_error from sie_imports where id=$1', [
        id,
      ])
    ).rows[0]
  const entries = async () =>
    (await getPool().query('select id,status from journal_entries where sie_import_id=$1 order by id', [id]))
      .rows
  const posted = await entries()
  expect(posted).toHaveLength(2)
  const stored = await inspect()
  expect(stored.status).toBe('completed')
  expect(Buffer.from(originals.get(stored.file_storage_path)!)).toEqual(bytes)
  // Reproduce a legacy partial created after final voucher posting.
  await getPool().query(
    "update sie_imports set status='partial',file_storage_path=null,archived_at=null,archive_error='archive unavailable' where id=$1",
    [id],
  )
  originals.delete(stored.file_storage_path)
  const wrong = await upload(Buffer.from(text, 'utf8'))
  expect(wrong.retryArchiveId).toBe(id)
  const refused = await submit(wrong)
  expect(refused.status, JSON.stringify(refused)).toBeGreaterThanOrEqual(400)
  expect((await inspect()).status).toBe('partial')
  const retry = await upload(bytes)
  expect(retry.retryArchiveId).toBe(id)
  const recovered = await submit(retry)
  expect(recovered, JSON.stringify(recovered)).toMatchObject({
    status: 200,
    archiveRestored: true,
    importId: id,
  })
  const restored = await inspect()
  expect(restored).toMatchObject({ status: 'completed', archive_error: null })
  expect(Buffer.from(originals.get(restored.file_storage_path)!)).toEqual(bytes)
  expect((await submit(retry)).status).toBeGreaterThanOrEqual(400)
  expect(await entries()).toEqual(posted)
})
