import { createServerClient } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { out } from '../inventory.mjs'
const {
  PGHOST,
  PGPORT,
  PGDATABASE,
  PGUSER,
  NKPW,
  NEXT_PUBLIC_SUPABASE_URL: url,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: anon,
  SUPABASE_SERVICE_ROLE_KEY: service,
} = process.env
if (
  PGHOST !== '127.0.0.1' ||
  PGPORT !== '58433' ||
  PGDATABASE !== 'postgres' ||
  PGUSER !== 'postgres' ||
  url !== 'http://127.0.0.1:58431' ||
  !anon ||
  !service ||
  !NKPW ||
  process.env.PGHOSTADDR ||
  process.env.PGSERVICE ||
  process.env.PGSERVICEFILE
)
  throw Error('Disposable lab required')
export const fixture = JSON.parse(readFileSync(out + '/fixture.json'))
export const folder = out + '/extended'
mkdirSync(folder, { recursive: true })
export const save = (name, r) =>
  writeFileSync(folder + '/' + name + '.json', JSON.stringify(r, null, 2) + '\n')
export const data = (name) => JSON.parse(readFileSync(folder + '/' + name + '.json'))
export function sql(input) {
  return execFileSync('psql', ['-XAtq', '-v', 'ON_ERROR_STOP=1'], { input, encoding: 'utf8' }).trim()
}
export function uuid(s) {
  if (!/^[a-f0-9-]{36}$/.test(s)) throw Error('Missing local ID')
  return s
}
for (const v of Object.values(fixture)) uuid(v)
if (sql(`select count(*) from companies where id='${fixture.company}' and name='Testbolag A'`) !== '1')
  throw Error('Missing synthetic data')
export const origin = 'http://127.0.0.1:3420'
const auth = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } })
export async function provision(name) {
  if (!/^lab[a-z0-9]+$/.test(name)) throw Error('Expected local test name')
  const email = name + '@audit.example.org'
  const existing = sql("select id from auth.users where email='" + email + "'")
  if (existing) return uuid(existing)
  const { data, error } = await auth.auth.admin.createUser({ email, password: NKPW, email_confirm: true })
  if (error) throw Error('Local test account creation failed ' + error.status)
  return uuid(data.user.id)
}
const dispatch = process.env.AUDIT_AGENCY_TIMING === '1'
  ? (await import('./agency-dispatch.mjs')).observeDispatch(origin) : null
let agencySequence = 0

export async function login(name = 'owner') {
  const jar = new Map()
  const client = createServerClient(url, anon, {
    cookies: {
      getAll() {
        return [...jar].map(([name, value]) => ({ name, value }))
      },
      setAll(list) {
        for (const { name, value } of list) jar.set(name, value)
      },
    },
  })
  const { data, error } = await client.auth.signInWithPassword({
    email: name + '@audit.example.org',
    password: NKPW,
  })
  if (error) throw Error('Cannot sign in local fixture ' + error.status)
  async function send(path, method = 'GET', body, companyHint) {
    if (!path.startsWith('/') || new URL(path, origin).origin !== origin) throw Error('Local path required')
    const headers = { origin, cookie: [...jar].map(([k, v]) => k + '=' + v).join('; ') }
    if (companyHint) headers.cookie += '; nordklart-company-id=' + uuid(companyHint)
    if (path === '/agency/clients/switch') headers['sec-fetch-site'] = 'same-origin'
    const form = body instanceof FormData
    if (body && !form) headers['content-type'] = 'application/json'
    const start = performance.now()
    const timed = process.env.AUDIT_AGENCY_TIMING === '1' && method === 'GET' && path === '/agency/clients'
    if (timed) {
      headers['x-audit-agency-id'] = String(++agencySequence)
      headers['x-audit-start'] = String(Date.now())
    }
    const trace = {}
    const request = () => fetch(origin + path, {
      method,
      headers,
      body: form ? body : JSON.stringify(body),
      redirect: 'manual',
      signal: AbortSignal.timeout(path.startsWith('/api/reports/sie-export?') ? 240000 : 90000),
    })
    const response = timed ? await dispatch(trace, request) : await request()
    const bytes = Buffer.from(await response.arrayBuffer())
    const ms = Math.round(performance.now() - start)
    const agencyTiming = timed ? {
      id: Number(headers['x-audit-agency-id']), ...trace, start: Number(headers['x-audit-start']), end: Date.now(),
    } : undefined
    if (timed && response.headers.get('x-audit-agency-id') !== headers['x-audit-agency-id']) {
      throw Error('Missing agency timing confirmation')
    }
    const type = response.headers.get('content-type')?.split(';')[0]
    const json = type?.includes('json') ? JSON.parse(bytes.toString('utf8')) : null
    const target = response.headers.get('location')
    const redirect = target ? new URL(target, origin).pathname.replace(/[0-9a-f-]{36}/g, '[id]') : undefined
    return {
      bytes,
      agencyTiming,
      ms,
      type,
      json,
      redirect,
      http: response.status,
      requestId: response.headers.get('x-request-id'),
      status: response.ok ? 'HTTP_OK' : 'HTTP_OTHER',
      code: json?.error?.code,
    }
  }
  return {
    send,
    id: uuid(data.user.id),
    client,
    async close() {
      await client.auth.signOut({ scope: 'local' })
    },
  }
}
export async function run(name, fn, actor = 'owner') {
  const ctx = await login(actor)
  const rows = []
  function record(row) {
    rows.push(row)
    save(name, rows)
    console.log(row.id, row.status, row.http ?? '', row.code ?? '')
  }
  async function check(id, path, method = 'GET', body, assertion, expected) {
    const info = { id, method, path: path.split('?')[0].replace(/[a-f0-9-]{36}/g, '[id]'), expected }
    try {
      const r = await ctx.send(path, method, body)
      const { ms, type, http, requestId, code, status } = r
      const actual = assertion ? assertion(r) : undefined
      const match = assertion ? JSON.stringify(actual) === JSON.stringify(expected) : null
      record({
        ...info,
        ms,
        size: r.bytes.length,
        type,
        http,
        requestId,
        code,
        actual,
        status: match === null ? status : match ? 'PASS' : 'FAIL',
      })
      return r
    } catch (e) {
      record({ ...info, status: 'BLOCKED', reason: e.name })
      return {}
    }
  }
  try {
    await fn({ ctx, check, record, rows })
  } finally {
    await ctx.close()
  }
  if (rows.some((r) => ['FAIL', 'BLOCKED', 'HTTP_OTHER'].includes(r.status))) process.exitCode = 1
}
