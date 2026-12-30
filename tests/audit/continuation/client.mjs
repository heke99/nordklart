import { randomUUID } from 'node:crypto'
import { origin, fixture, sql, uuid, suite } from './suite.mjs'
export const root = '/api/v1/companies/' + fixture.company
export const item = (table, where = 'true') =>
  uuid(sql(`select id from ${table} where company_id='${fixture.company}' and ${where} order by id limit 1`))
export async function integration(name, scopes, run, { actor = 'owner', company = fixture.company } = {}) {
  await suite(
    name,
    async (api) => {
      const { check, compare, blocked } = api
      const path = '/api/settings/api-keys'
      const created = await check(
        'Aktivera tillfällig integration i labbet',
        path,
        'POST',
        { name: 'Lab ' + name + ' ' + randomUUID().slice(0, 8), scopes },
        (r) => [r.http, !!r.json?.data?.key],
        [200, true],
      )
      const local = created?.json?.data
      if (!local?.key || !local.id) {
        blocked('Anslutning', 'Lokalt integrationsprov saknar klient')
        return
      }
      const id = uuid(local.id)
      async function send(path, method = 'GET', body, ref = randomUUID()) {
        if (!path.startsWith('/api/v1/') || new URL(path, origin).origin !== origin)
          throw Error('Local v1 only')
        const start = performance.now()
        const headers = { authorization: 'Bearer ' + local.key }
        if (method !== 'GET') headers['Idempotency-Key'] = ref
        if (body && !(body instanceof FormData)) headers['Content-Type'] = 'application/json'
        const response = await fetch(origin + path, {
          method,
          headers,
          body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
          redirect: 'manual',
          signal: AbortSignal.timeout(180000),
        })
        const bytes = Buffer.from(await response.arrayBuffer())
        const type = response.headers.get('content-type')?.split(';')[0]
        const json = type?.includes('json') ? JSON.parse(bytes.toString('utf8')) : null
        return {
          http: response.status,
          ms: Math.round(performance.now() - start),
          type,
          json,
          bytes,
          code: json?.error?.code,
          replayed: response.headers.get('idempotent-replayed') === 'true',
          preview: response.headers.get('x-dry-run') === 'true',
          meta:
            !!json?.meta?.request_id &&
            response.headers.get('x-request-id') === json.meta.request_id &&
            response.headers.get('nordklart-version') === json.meta.api_version,
        }
      }
      const call = (title, path, method, body, extract, expected, ref) =>
        check(title, path, method, body, extract, expected, (p, m, b) => send(p, m, b, ref))
      try {
        await check(
          'Kontrollera att labbklienten listas',
          path,
          'GET',
          undefined,
          (r) => r.json?.data?.some((a) => a.id === id && !a.revoked_at),
          true,
        )
        await run({ ...api, call, send })
      } finally {
        await check(
          'Avsluta den egna labbklienten',
          path + '/' + id,
          'DELETE',
          undefined,
          (r) => r.json?.success,
          true,
        )
        compare(
          'SQL visar avslutad labbklient',
          sql(
            `select count(*) from api_keys where id='${id}' and company_id='${uuid(company)}' and revoked_at is not null`,
          ),
          '1',
        )
      }
    },
    actor,
  )
}
