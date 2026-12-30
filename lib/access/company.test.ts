import { createClient } from '@supabase/supabase-js'
import { expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import { listAccessibleCompanies } from './company'

function client(mode: 'ok' | 'duplicate' | 'failure') {
  const starts: number[] = []
  const rows = Array.from({ length: 1001 }, (_, i) => ({
    company_id: String(1001 - i), company_name: 'Test', access_source: 'direct', can_read: true,
  }))
  const supabase = createClient('https://unit.invalid', 'unit-test', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async input => {
      const url = new URL(String(input))
      const start = Number(url.searchParams.get('offset') ?? 0)
      starts.push(start)
      if (mode === 'failure' && start) return Response.json({message:'Sidan saknas'},{status:400})
      const page = rows.slice(start, start + 350)
      if (mode === 'duplicate' && start) page[0] = rows[0]
      return Response.json(page, { status: 206, headers: { 'Content-Range': start+'-'+(start+page.length-1)+'/1001' } })
    } },
  })
  return { supabase, starts, rows }
}

it('F70 preserves the database default company and retrieves 1,001 distinct companies', async () => {
  const { supabase, starts, rows } = client('ok')
  const companies = await listAccessibleCompanies(supabase)
  expect(companies.map(c => c.companyId)).toEqual(rows.map(row => row.company_id))
  expect(starts).toEqual([0,350,700])
})

it.each(['failure','duplicate'] as const)('F70 rejects a partial company list after %s', async mode => {
  await expect(listAccessibleCompanies(client(mode).supabase)).rejects.toThrow()
})

it('F70 pages direct memberships and bounded company filters when the RPC is unavailable', async () => {
  const members = Array.from({ length: 205 }, (_, i) => ({
    company_id: String(1000 - i), role: 'owner', status: 'active',
  }))
  const batchSizes = new Set<number>()
  const supabase = createClient('https://unit.invalid', 'unit-test', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async input => {
      const url = new URL(String(input))
      const params = url.searchParams
      if (url.pathname.includes('/rpc/')) return Response.json({ message: 'Unavailable' }, { status: 404 })
      const start = Number(params.get('offset'))
      const membership = url.pathname.endsWith('/company_members')
      const ids = params.get('id')?.slice(4, -1).split(',') ?? []
      if (membership) {
        expect(params.get('user_id')).toBe('eq.actor')
        expect(params.get('status')).toBe('in.(active,active_limited)')
      } else {
        expect(params.get('archived_at')).toBe('is.null')
        batchSizes.add(ids.length)
      }
      const rows = membership ? members : ids.reverse().filter(id => id !== '999').map(id => ({ id }))
      const page = rows.slice(start, start + 35)
      return Response.json(page, {
        status: 206, headers: { 'Content-Range': `${start}-${start + page.length - 1}/${rows.length}` },
      })
    } },
  })
  vi.spyOn(supabase.auth, 'getUser').mockResolvedValue({
    data: { user: { id: 'actor' } as import('@supabase/supabase-js').User }, error: null,
  })
  const companies = await listAccessibleCompanies(supabase)
  expect(companies.map(c => c.companyId)).toEqual(members.map(m => m.company_id).filter(id => id !== '999'))
  expect(batchSizes).toEqual(new Set([100, 5]))
})
