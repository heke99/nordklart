import { beforeEach, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import AgencyLayout from '@/app/(dashboard)/agency/layout'
import AgencyClientsPage from '@/app/(dashboard)/agency/clients/page'

const { from, directory, session } = vi.hoisted(() => ({ from: vi.fn(), directory: vi.fn(), session: vi.fn() }))
vi.mock('@/lib/supabase/dashboard-session', () => ({ dashboardSession: session, dashboardCompanies: directory }))
vi.mock('@/lib/agency/commercial', () => ({ AGENCY_ADMIN_ROLES: ['agency_owner'] }))
vi.mock('@/components/agency/AddClientDialog', () => ({ AddClientDialog: () => 'Koppla kundbolag' }))
vi.mock('next/navigation', () => ({ redirect(path: string) { throw new Error('redirect:' + path) } }))

function prepare(failure = '', mode = 'error') {
  const values: Record<string, unknown[]> = {
    agency_members: mode === 'empty' ? [] : [{ agency_id: 'a', role: mode === 'history' ? 'accountant' : 'agency_owner' }],
    agency_client_overview_v: [{ agency_id: 'a', company_id: 'c', company_name: 'Kund Ett', review_items_count: 0 }],
    agency_clients: [{ agency_id: 'a', company_id: 'c', id: 'l', status: 'active' }],
  }
  if (mode === 'history') values.agency_clients.push({ agency_id: 'a', company_id: 'old', id: 'm', status: 'ended' })
  from.mockImplementation((table: string) => {
    const directoryPage = table === 'agency_active_directory_v'
    if (directoryPage && failure !== table) table = 'agency_client_overview_v'
    const read = async (start = 0) => {
      // These recovery cases exercise the exact-count history fallback.
      if (table === 'agency_client_history_v') {
        return { data: null, error: { code: 'PGRST205', message: 'missing agency_client_history_v' } }
      }
      if (directoryPage && failure === 'agency_active_directory_v') {
        const row = values.agency_client_overview_v[0] as Record<string, unknown>
        if (mode === 'unavailable') return { data: null, error: { code: '57014', message: 'Unavailable' } }
        if (mode === 'empty-page' && start > 0) return { data: [], error: null }
        return { data: mode === 'mismatch'
          ? [{ ...row, agency_total: 2 }, { ...row, company_id: 'd', agency_total: 1 }]
          : [{ ...row, agency_total: mode === 'empty-page' ? 2 : null }], error: null }
      }
      const data = directoryPage ? values[table].map(row => ({ ...row as object, agency_total: mode === 'second-page' ? 2 : 1 })) : values[table]
      if (table !== failure) return { data, count: data.length, error: null }
      if (mode === 'second-page' && start === 0) return { data, count: 2, error: null }
      if (mode === 'throw') throw new TypeError('internal network detail')
      if (mode === 'nocount') return { data, count: null, error: null }
      return { data: null, count: null, error: { message: 'internal network detail' } }
    }
    const query = {
      select: () => query, in: () => query, eq: () => query, order: () => query, limit: () => query,
      range: read,
      async maybeSingle() { const result = await read(); return { ...result, data: result.data?.[0] ?? null } },
    }
    return query
  })
  directory.mockImplementation(async () => {
    if (failure === 'directory') throw new Error('internal network detail')
    return []
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  session.mockResolvedValue({ supabase: { from }, user: { id: 'consultant' } })
  prepare()
})

const layout = () => AgencyLayout({ children: 'Barnvy' })
const list = () => AgencyClientsPage()
function expectRecovery(html: string, label: string) {
  expect(html).toContain('role="alert"')
  expect(html).toContain(label)
  expect(html).toContain('Försök igen')
  expect(html).not.toMatch(/internal network detail|Öppna Kund|Koppla kundbolag|Inga byråkunder|Barnvy|<table/)
}

it.each(['error', 'throw', 'second-page', 'nocount'])('F70 recovers agency membership failure %s on layout and list', async mode => {
  prepare('agency_members', mode)
  const [outer, inner] = await Promise.all([layout(), list()])
  for (const result of [outer, inner]) expectRecovery(renderToStaticMarkup(result), 'byråtillhörighet')
  expect(from.mock.calls.every(([table]) => table === 'agency_members')).toBe(true)
  expect(directory).not.toHaveBeenCalled()
  prepare()
  expect(await layout()).toBe('Barnvy')
  expect(renderToStaticMarkup(await list())).toContain('Öppna Kund Ett')
})

it.each([
  ['agency_active_directory_v', 'mismatch'], ['agency_active_directory_v', 'empty-page'],
  ['agency_active_directory_v', 'unavailable'], ['agency_active_directory_v', 'nocount'],
  ['agency_client_overview_v', 'throw'], ['agency_clients', 'error'],
  ['agency_client_overview_v', 'second-page'], ['agency_clients', 'second-page'],
  ['directory', 'error'], ['directory', 'history'],
])('F70 recovers without partial counts after %s %s', async (table, mode) => {
  prepare(table, mode)
  expectRecovery(renderToStaticMarkup(await list()), 'kundlistan')
  prepare()
  expect(renderToStaticMarkup(await list())).toContain('Öppna Kund Ett')
})

it('F70 keeps a confirmed empty membership distinct from session loss and a lookup failure', async () => {
  prepare('', 'empty')
  for (const render of [layout, list]) await expect(render()).rejects.toThrow('redirect:/app')
  session.mockResolvedValue({ user: null })
  for (const render of [layout, list]) await expect(render()).rejects.toThrow('redirect:/login')
  session.mockResolvedValue({ user: null, unavailable: true })
  for (const render of [layout, list]) expect(renderToStaticMarkup(await render())).toContain('Inloggningstjänsten svarar inte')
})
