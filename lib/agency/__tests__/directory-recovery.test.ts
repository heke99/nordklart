import { beforeEach, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import AgencyLayout from '@/app/(dashboard)/agency/layout'
import AgencyClientsPage from '@/app/(dashboard)/agency/clients/page'

const { from, directory, session, invitation } = vi.hoisted(() => ({
  from: vi.fn(), directory: vi.fn(), session: vi.fn(), invitation: vi.fn((_props: unknown) => 'Koppla kundbolag'),
}))
vi.mock('@/lib/supabase/dashboard-session', () => ({ dashboardSession: session, dashboardCompanies: directory }))
vi.mock('@/lib/agency/commercial', () => ({ AGENCY_ADMIN_ROLES: ['agency_owner'] }))
vi.mock('@/components/agency/AddClientDialog', () => ({ AddClientDialog: invitation }))
vi.mock('next/navigation', () => ({ redirect(path: string) { throw new Error('redirect:' + path) } }))

function prepare(failure = '', mode = 'error', membershipGate?: Promise<void>) {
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
      if (table === 'agency_members' && membershipGate) await membershipGate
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

const client = {
  agency_id: 'a', company_id: '6a7589c5-905c-4e9c-9b82-57e321a46b0a', company_name: 'Kund Direkt', org_number: null,
  primary_accountant_name: 'Testkonsult', bank_status: 'not_connected', review_items_count: 3,
  vat_status: 'ready', year_end_status: 'not_started', next_deadline_at: null, has_overdue_invoice: true,
}
const link = {
  id: '795ee368-7da1-45f1-b549-d3085ded1e85', agency_id: 'a', company_id: client.company_id, status: 'active',
  created_at: '2026-01-01T01:00:00Z', approved_at: '2026-01-02T01:00:00Z', ended_at: null,
}
const ended = {
  ...link, id: 'b651a72f-d1f1-4a02-8916-d45781cc542a', company_id: '2d106215-ca2c-4f6c-bc5f-effb9d4065eb',
  status: 'ended', ended_at: '2026-03-31T09:00:00Z',
}
const snapshot = { agency_id: 'a', clients: [client], history: [link] }

function withSnapshot(data: unknown, error: unknown = null) {
  const rpc = vi.fn().mockResolvedValue({ data, error })
  session.mockResolvedValue({ supabase: { from, rpc }, user: { id: 'consultant' } })
  return rpc
}

it('F17 reads the snapshot in parallel with membership and renders the confirmed list without separate queries', async () => {
  const membership = Promise.withResolvers<void>()
  const result = Promise.withResolvers<unknown>()
  prepare('', 'history', membership.promise)
  const rpc = withSnapshot([]).mockReturnValueOnce(result.promise)
  const rendering = list()
  await new Promise(resolve => setImmediate(resolve))
  const concurrent = from.mock.calls.some(([table]) => table === 'agency_members') && rpc.mock.calls.length === 1
  membership.resolve()
  result.resolve({ data: [snapshot], error: null })
  const html = renderToStaticMarkup(await rendering)
  expect(concurrent).toBe(true)
  expect(rpc).toHaveBeenCalledExactlyOnceWith('agency_client_snapshot', {}, { get: true })
  expect(from.mock.calls).toEqual([['agency_members']])
  expect(directory).not.toHaveBeenCalled()
  expect(html).toContain('Öppna Kund Direkt')
  expect(html).toContain('Testkonsult')
  expect(html).not.toMatch(/Koppla kundbolag|Kund Ett|ofullständig/)
})

it('F17 retains admin invitations for ended clients without inviting a current client again', async () => {
  const rpc = withSnapshot([{ ...snapshot, history: [link, ended] }])
  const direct = { accessSource: 'direct', canManageCompany: true, archivedAt: null, orgNumber: null }
  directory.mockResolvedValueOnce([
    { ...direct, companyId: client.company_id, name: client.company_name },
    { ...direct, companyId: ended.company_id, name: 'Tidigare Testbolag' },
  ])
  const html = renderToStaticMarkup(await list())
  expect(rpc).toHaveBeenCalledOnce()
  expect(from.mock.calls).toEqual([['agency_members']])
  expect(directory).toHaveBeenCalledOnce()
  expect(html).toContain('Öppna Kund Direkt')
  expect(html).toContain('Tidigare Testbolag')
  expect(html).toContain('2026-03-31')
  expect(invitation.mock.calls[0][0]).toMatchObject({
    agencyId: 'a', linkableCompanies: [{ id: ended.company_id, name: 'Tidigare Testbolag', requestApproval: true }],
  })
})

it('F17 distinguishes an empty agency from a missing snapshot', async () => {
  withSnapshot([{ agency_id: 'a', clients: [], history: [] }])
  const html = renderToStaticMarkup(await list())
  expect(html).toContain('Inga byråkunder')
  expect(html).toContain('Koppla kundbolag')
  expect(from.mock.calls).toEqual([['agency_members']])
})

it.each([
  ['no RPC', null, null],
  ['no row', [], null],
  ['missing RPC', null, { code: 'PGRST202' }],
  ['missing SQL function', null, { code: '42883' }],
  ['missing link', [{ ...snapshot, history: [] }], null],
  ['missing client', [{ ...snapshot, clients: [] }], null],
  ['different client', [{ ...snapshot, history: [{ ...link, company_id: ended.company_id }] }], null],
  ['ended link', [{ ...snapshot, history: [{ ...ended, company_id: client.company_id }] }], null],
])('F17 confirms the entire list on the paged path for %s', async (reason, data, error) => {
  const rpc = reason === 'no RPC' ? null : withSnapshot(data, error)
  const html = renderToStaticMarkup(await list())
  if (rpc) expect(rpc).toHaveBeenCalledExactlyOnceWith('agency_client_snapshot', {}, { get: true })
  expect(from).toHaveBeenCalledWith('agency_active_directory_v')
  expect(from).toHaveBeenCalledWith('agency_clients')
  expect(html).toContain('Öppna Kund Ett')
  expect(html).not.toMatch(/Kund Direkt|ofullständig/)
})

it('F17 does not display a mismatched snapshot when rechecking history fails', async () => {
  prepare('agency_clients')
  withSnapshot([{ ...snapshot, history: [] }])
  expectRecovery(renderToStaticMarkup(await list()), 'kundlistan')
  expect(from).toHaveBeenCalledWith('agency_clients')
  expect(invitation).not.toHaveBeenCalled()
})

it.each([200, 201])('F17 checks the snapshot size limit for %i unique companies and links', async count => {
  const companyIds = Array.from({ length: count }, (_, i) => '0232462d-a4f7-48e2-a446-' + String(i).padStart(12, '0'))
  const clients = companyIds.map((company_id, i) => ({ ...client, company_id, company_name: 'Kund Direkt ' + i }))
  const history = companyIds.map(company_id => ({ ...link, company_id, id: 'b' + company_id.slice(1) }))
  withSnapshot([{ agency_id: 'a', clients, history }])
  const html = renderToStaticMarkup(await list())
  if (count === 200) {
    expect(html.match(/aria-label="Öppna Kund Direkt /g)).toHaveLength(200)
    expect(html).toContain('Öppna Kund Direkt 199')
  } else {
    expectRecovery(html, 'kundlistan')
  }
  expect(from.mock.calls).toEqual([['agency_members']])
})

it.each([
  ['transport', null], ['database', [snapshot]], ['null', null], ['multiple rows', [snapshot, snapshot]],
  ['wrong agency', [{ ...snapshot, agency_id: 'b' }]],
  ['foreign client', [{ ...snapshot, clients: [{ ...client, agency_id: 'b' }] }]],
  ['foreign history', [{ ...snapshot, history: [link, { ...ended, agency_id: 'b' }] }]],
  ['duplicate company', [{ ...snapshot, clients: [client, client] }]],
  ['duplicate history id', [{ ...snapshot, history: [link, ended, ended] }]],
  ['missing client rows', [{ ...snapshot, clients: null }]],
  ['missing history rows', [{ ...snapshot, history: null }]],
])('F17 stops on an untrusted client snapshot (%s) without rendering partial totals', async (reason, data) => {
  const rpc = withSnapshot(data, reason === 'database' ? { code: '57014', message: 'internal network detail' } : null)
  if (reason === 'transport') rpc.mockRejectedValueOnce(new TypeError('internal network detail'))
  expectRecovery(renderToStaticMarkup(await list()), 'kundlistan')
  expect(rpc).toHaveBeenCalledOnce()
  expect(from.mock.calls).toEqual([['agency_members']])
  expect(invitation).not.toHaveBeenCalled()
})

it('F17 does not use a client snapshot when the membership lookup failed', async () => {
  prepare('agency_members')
  withSnapshot([snapshot])
  expectRecovery(renderToStaticMarkup(await list()), 'byråtillhörighet')
  expect(directory).not.toHaveBeenCalled()
})

it('F17 keeps a failed admin directory distinct from an empty invitation list', async () => {
  prepare('directory')
  const rpc = withSnapshot([snapshot])
  expectRecovery(renderToStaticMarkup(await list()), 'kundlistan')
  expect(rpc).toHaveBeenCalledOnce()
  expect(invitation).not.toHaveBeenCalled()
})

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
