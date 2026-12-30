import { createClient } from '@supabase/supabase-js'
import { expect, it, vi } from 'vitest'
import { getAuditLog } from './audit-service'

it('continues the same filtered audit export after a timestamp tie without another count or offset', async () => {
  const calls: Request[] = []
  const fetcher = vi.fn(async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    calls.push(new Request(input, init))
    return new Response('[]', { headers: { 'Content-Type': 'application/json', 'Content-Range': '*/0' } })
  })
  const supabase = createClient('https://unit.invalid', 'unit-test', {
    global: { fetch: fetcher },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  const filters = { pageSize: 500, table_name: 'journal_entries', from_date: '2025-01-01' }
  const stamp = '2025-12-31T23:59:59.999999+00:00'
  const id = '393469cb-a863-43f4-adae-a40957f4e595'
  await getAuditLog(supabase, 'company', filters)
  await getAuditLog(supabase, 'company', { ...filters, before: { created_at: stamp, id } })
  expect(calls).toHaveLength(2)
  expect(calls[0].headers.get('prefer')).toContain('count=exact')
  expect(calls[1].headers.get('prefer') ?? '').not.toContain('count=exact')
  for (const call of calls) {
    const params = new URL(call.url).searchParams
    expect(params.get('company_id')).toBe('eq.company')
    expect(params.get('order')).toBe('created_at.desc,id.desc')
    expect(params.get('limit')).toBe('500')
    expect(params.get('offset')).toBe('0')
    expect(params.get('table_name')).toBe('eq.journal_entries')
    expect(params.getAll('created_at')).toContain('gte.2025-01-01')
  }
  const next = new URL(calls[1].url).searchParams
  expect(next.getAll('created_at')).toContain('lte.' + stamp)
  expect(next.get('or')).toBe(`(created_at.lt.${stamp},and(created_at.eq.${stamp},id.lt.${id}))`)
})

it('rejects a missing total instead of reporting an empty archive', async () => {
  const supabase = createClient('https://unit.invalid', 'unit-test', {
    global: { fetch: async () => Response.json([]) },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  await expect(getAuditLog(supabase, 'company')).rejects.toThrow('behandlingshistorik')
})
