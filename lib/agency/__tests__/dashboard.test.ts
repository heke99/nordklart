import { expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import AgencyPage from '@/app/(dashboard)/agency/page'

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
