import { expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import AgencyPage from '@/app/(dashboard)/agency/page'
import * as membershipReads from '../memberships'

const from = vi.hoisted(() => vi.fn())
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'user' } } }) }, from }),
}))
vi.mock('@/lib/agency/commercial', () => ({ AGENCY_ADMIN_ROLES: [] }))
vi.mock('@/components/agency/InviteStaffDialog', () => ({}))
vi.mock('@/components/agency/PendingStaffInvites', () => ({}))

function mockDashboard(failingPage = -1, cap = 1000, duplicate = false) {
  const ranges: number[] = []
  const rows = Array.from({ length: 2001 }, (_, i) => ({
    agency_id: 'a',
    company_id: String(i),
    company_name: 'Klient ' + String(i).padStart(4, '0'),
    bank_status: 'connected',
    review_items_count: i < 11 ? 1 : 0,
    next_deadline_at: i === 2000 ? '2000-01-01' : null,
  }))
  from.mockImplementation((table: string) => {
    const overview = table === 'agency_client_overview_v'
    const query = {
      select: (columns: string) => {
        if (overview) expect(columns).not.toContain('bankgiro_status')
        return query
      },
      eq: () => query,
      neq: () => query,
      in: () => query,
      order: () => query,
      limit: (count: number) => ({ data: rows.slice(0, count) }),
      count: rows.length,
      data: overview ? rows.slice(0, 1000) : [{ agency_id: 'a', role: 'member' }],
      range: (start: number, end: number) => {
        if (table === 'agency_members') return { count: 2, data: [{ agency_id: String(start), role: 'member' }] }
        ranges.push(start)
        if (start === failingPage) return { data: null, error: { message: 'Sidan kunde inte läsas' } }
        const data = rows.slice(start, Math.min(end + 1, start + cap))
        if (duplicate && start === 1000) data[0] = rows[0]
        return { data, count: rows.length, error: null }
      },
    }
    return query
  })
  return ranges
}

it('F70 ranks all 2,001 clients before showing eight, counts the whole queue and reads each page once', async () => {
  const ranges = mockDashboard()
  const html = renderToStaticMarkup(await AgencyPage())
  expect(html).toContain('Klient 2000')
  expect(html).toContain('12 kunder behöver åtgärd')
  expect(html).not.toContain('Klient 0010')
  expect(ranges).toEqual([0, 1000, 2000])
})

it('F70 does not present an incomplete work queue after a failed page', async () => {
  mockDashboard(1000)
  await expect(AgencyPage()).rejects.toThrow('Sidan kunde inte läsas')
})

it('F70 continues after a lower PostgREST limit', async () => {
  const ranges = mockDashboard(-1, 350)
  expect(renderToStaticMarkup(await AgencyPage())).toContain('Klient 2000')
  expect(ranges).toEqual([0, 350, 700, 1050, 1400, 1750])
})

it('F70 refuses to rank a repeated agency and client pair', async () => {
  mockDashboard(-1, 1000, true)
  await expect(AgencyPage()).rejects.toThrow('upprepad')
})

it('F70 bounds UUID filters and merges company names across 201 agency memberships', async () => {
  const { agencyBatches, mergeAgencyClients } = await import('../batches')
  const ids = Array.from({ length: 201 }, (_, i) => String(i))
  const groups = await agencyBatches(ids, async group => group.map(id => ({
    agency_id: id, company_name: id === '200' ? 'A' : 'Å',
  })))
  expect(groups.map(group => group.length)).toEqual([100, 100, 1])
  const clients = mergeAgencyClients(groups)
  expect(clients[0].agency_id).toBe('200')
  expect(new Set(clients.map(client => client.agency_id))).toEqual(new Set(ids))
  await expect(agencyBatches(ids, async batch => {
    if (batch.includes('100')) throw new Error('Byrå saknas')
    return batch
  })).rejects.toThrow('Byrå saknas')
})

// The overview is a separate, paginated view. Its own exact row count can
// agree on every page while disagreeing with the active client links.
function mockGroupedOverview(groups: { active: number; total: number; visible: number }[]) {
  const starts: number[][] = groups.map(() => [])
  const agencies = Array.from({ length: 1 + 100 * (groups.length - 1) }, (_, i) =>
    ({ agency_id: String(i), role: 'member' }))
  from.mockImplementation((table: string) => {
    let group = 0
    let active = false
    const query = {
      select: () => query,
      in: (key: string, ids: string[]) => {
        if (key === 'agency_id') group = Number(ids[0]) / 100
        return query
      },
      eq: (key: string, status: string) => {
        if (key === 'status' && status === 'active') active = true
        return query
      },
      neq: () => query,
      order: () => query,
      get count() {
        if (table !== 'agency_clients') return 0
        return active ? groups[group].active : groups[group].total
      },
      range: (start: number, end: number) => {
        if (table === 'agency_members') return { count: agencies.length, data: agencies.slice(start, end + 1) }
        starts[group].push(start)
        const count = groups[group].visible
        return { count, data: Array.from({ length: Math.min(count - start, 350, end - start + 1) }, (_, i) => ({
          agency_id: String(group * 100), company_id: String(start + i), company_name: 'Klient ' + (start + i),
          bank_status: 'connected', review_items_count: 0,
        })) }
      },
    }
    return query
  })
  return starts
}

it.each([
  { issue: 'missing last client', groups: [{ active: 2001, total: 2001, visible: 2000 }] },
  { issue: 'more active links than total', groups: [{ active: 2001, total: 2000, visible: 2001 }] },
  { issue: 'opposing discrepancies', groups: [
    { active: 2001, total: 2001, visible: 2000 }, { active: 1, total: 2, visible: 2 },
  ] },
])('F70 does not declare the queue clear with $issue', async ({ groups }) => {
  mockGroupedOverview(groups)
  const html = renderToStaticMarkup(await AgencyPage())
  expect(html).toContain('role="alert"')
  expect(html).toContain('Försök igen')
  expect(html).toContain('href="/agency/clients"')
  expect(html).not.toMatch(/Allt är i fas|Inga kunder behöver åtgärd|Klient 0/)
})

it('F70 accepts 2,001 quiet clients and pending links across short pages', async () => {
  const starts = mockGroupedOverview([{ active: 2001, total: 2010, visible: 2001 }])
  const html = renderToStaticMarkup(await AgencyPage())
  expect(html).toContain('Allt är i fas')
  expect(starts).toEqual([[0, 350, 700, 1050, 1400, 1750]])
})

it('F70 shares the layout membership reader and stops on a failed membership lookup', async () => {
  const read = vi.spyOn(membershipReads, 'agencyMemberships').mockResolvedValueOnce(null)
  from.mockClear()
  try {
    const html = renderToStaticMarkup(await AgencyPage())
    expect(html).toContain('byråtillhörighet')
    expect(html).toContain('Försök igen')
    expect(read).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ from }), 'user')
    expect(from).not.toHaveBeenCalled()
  } finally {
    read.mockRestore()
  }
})
