import { createClient } from '@supabase/supabase-js'
import { expect, it, vi } from 'vitest'
import { listAccessibleCompanies, resolveCompanyAccess } from '../company'

const companyId = 'c636c7a6-6020-457c-a18c-c08449be5c35'
const row = { company_id: companyId, company_name: 'Kund', effective_role: 'accountant', access_source: 'agency', can_read: true }

it.each(['list_accessible_companies', 'resolve_company_access'])(
  'uses the SDK read retry for %s when a pooled connection closes',
  async name => {
    const attempts: { url: URL; method: string; retry: string | null }[] = []
    const client = createClient('http://127.0.0.1:58431', 'synthetic', {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        fetch: async (input, init) => {
          const headers = new Headers(init?.headers)
          attempts.push({ url: new URL(String(input)), method: init?.method ?? 'GET', retry: headers.get('X-Retry-Count') })
          if (attempts.length === 1) throw new TypeError('fetch failed', { cause: { code: 'UND_ERR_SOCKET' } })
          return Response.json([row], { headers: { 'Content-Range': '0-0/1' } })
        },
      },
    })
    const found = name === 'list_accessible_companies'
      ? (await listAccessibleCompanies(client))[0]
      : await resolveCompanyAccess(client, companyId)
    expect(attempts.map(({method, retry}) => [method, retry])).toEqual([['GET', null], ['GET', '1']])
    for (const { url } of attempts) {
      expect(url.pathname).toBe('/rest/v1/rpc/' + name)
      expect(url.searchParams.get('p_company_id')).toBe(name === 'resolve_company_access' ? companyId : null)
    }
    expect(found).toMatchObject({ companyId, canRead: true, accessSource: 'agency' })
  },
)
