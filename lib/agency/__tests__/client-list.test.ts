import { afterEach, it, expect, vi } from 'vitest'
import { createClient } from '@supabase/supabase-js'
import { renderToStaticMarkup } from 'react-dom/server'
import AgencyClientsPage from '@/app/(dashboard)/agency/clients/page'

const from = vi.hoisted(() => vi.fn())
vi.mock('@/lib/supabase/dashboard-session', () => ({
  dashboardSession: async () => ({ supabase: { from }, user: { id: 'consultant' } }),
  dashboardCompanies: async () => [],
}))
vi.mock('@/lib/company/actions', () => ({ switchCompany: vi.fn() }))
vi.mock('@/lib/agency/commercial', () => ({ AGENCY_ADMIN_ROLES: [] }))
vi.mock('@/components/agency/AddClientDialog', () => ({}))

function reads(overview: string[][], history: string[][], projection?: string[], legacy = false, cap = 1000) {
  const calls = { overview: 0, history: 0 }
  from.mockImplementation((table: string) => {
    const directory = table === 'agency_active_directory_v'
    const historyView = table === 'agency_client_history_v'
    if (directory) table = 'agency_client_overview_v'
    let fields = ''
    const query = {
      select: (columns: string) => {
        fields = columns
        if (table === 'agency_client_overview_v' && !(directory && legacy)) projection?.push(columns)
        return query
      }, in: () => query, eq: () => query, order: () => query,
      range: (start: number) => {
        if (legacy && directory) return { error: { code: 'PGRST205', message: 'missing agency_active_directory_v' } }
        if (legacy && fields.includes('has_overdue_invoice')) {
          return { data: null, error: { code: '42703', message: 'column has_overdue_invoice does not exist' } }
        }
        const data = table === 'agency_members' ? [{ agency_id: 'a', role: 'accountant' }]
          : table === 'agency_client_overview_v'
            ? overview[calls.overview++].map(id => ({
              agency_id: 'a', company_id: id, company_name: 'Kund ' + id, review_items_count: 0,
              ...(legacy
                ? { invoice_status: id === '1' ? 'overdue' : 'ok', supplier_invoice_status: id === '2' ? 'overdue' : 'ok' }
                : { has_overdue_invoice: id !== '3' }),
              bank_status: 'connected', vat_status: 'ready', year_end_status: 'locked',
            }))
            : history[calls.history++].map(id => ({
              id: 'link' + id, agency_id: 'a', company_id: id, status: 'active',
            }))
        const page = data.slice(start, start + cap)
        return directory || historyView
          ? { data: page.map(row => ({ ...row, agency_total: data.length })), error: null, count: null }
          : { data: page, error: null, count: data.length }
      },
    }
    return query
  })
  return calls
}

it('reads a consistent customer list once even if ordering differs', async () => {
  const calls = reads([['1','2']], [['2','1']])
  const html = renderToStaticMarkup(await AgencyClientsPage())
  expect(html.match(/aria-label="Öppna Kund/g)).toHaveLength(2)
  expect(calls).toEqual({ overview: 1, history: 1 })
})

it('reconciles an equal-sized client replacement between the overview and history reads', async () => {
  const calls = reads([['1','2'], ['1','3']], [['1','3'], ['1','3']])
  const html = renderToStaticMarkup(await AgencyClientsPage())
  expect(html).toContain('Öppna Kund 3')
  expect(html).not.toContain('Kund 2')
  expect(calls).toEqual({ overview: 2, history: 2 })
})

it('warns about a persistent mismatch and only offers confirmed client actions', async () => {
  const calls = reads([['1','2'], ['1','2']], [['1','3'], ['1','3']])
  const html = renderToStaticMarkup(await AgencyClientsPage())
  expect(html).toContain('Kundlistan kan vara ofullständig')
  expect(html).toContain('Öppna Kund 1')
  expect(html).not.toContain('Kund 2')
  expect(calls).toEqual({ overview: 2, history: 2 })
})

it.each([false, true])('counts overdue customers once with legacy view %s', async legacy => {
  const projection: string[] = []
  const ids = ['1','2','3']
  reads([ids], [ids], projection, legacy)
  const html = renderToStaticMarkup(await AgencyClientsPage())
  expect(html).toMatch(/Försenat<\/div><div[^>]*>2<\/div>/)
  expect(projection).toHaveLength(legacy ? 2 : 1)
  expect(projection[0]).toContain('has_overdue_invoice')
  expect(projection[0]).not.toContain('invoice_status')
  if (legacy) expect(projection[1]).toContain('invoice_status, supplier_invoice_status')
})

it('continues after a gateway-capped page with no HTTP total', async () => {
  const ids = Array.from({ length: 351 }, (_, i) => String(i))
  const calls = reads([ids, ids], [ids, ids], [], false, 350)
  const html = renderToStaticMarkup(await AgencyClientsPage())
  expect(html.match(/aria-label="Öppna Kund/g)).toHaveLength(351)
  expect(calls).toEqual({ overview: 2, history: 2 })
})

it('accepts an empty first page confirmed by history', async () => {
  const calls = reads([[]], [[]])
  const html = renderToStaticMarkup(await AgencyClientsPage())
  expect(html).toContain('Inga byråkunder hittades')
  expect(calls).toEqual({ overview: 1, history: 1 })
})

const historyFields = 'id,agency_id,company_id,status,created_at,approved_at,ended_at'

afterEach(() => { vi.unstubAllEnvs() })

async function historyPage(mode: string) {
  vi.stubEnv('AGENCY_HISTORY_WINDOW', mode === 'default' ? undefined : mode === 'disabled' ? 'false' : 'true')
  const reads: Record<string, string>[] = []
  const client = createClient('http://127.0.0.1', 'synthetic', {
    auth: { autoRefreshToken: false, persistSession: false },
    global: {
      fetch: async (input, init) => {
        const { pathname, searchParams } = new URL(String(input))
        const table = pathname.split('/').at(-1)!
        const exact = (new Headers(init?.headers).get('prefer') ?? '').includes('count=exact')
        const page = (rows: object[]) => Response.json(rows, {
          headers: { 'Content-Range': '0-' + (rows.length - 1) + '/' + rows.length },
        })
        if (table === 'agency_members') {
          return page((mode === 'multiple' ? ['a', 'b'] : ['a']).map(agency_id => ({ agency_id, role: 'accountant' })))
        }
        const company = { agency_id: 'a', company_id: 'current' }
        if (table === 'agency_active_directory_v' || table === 'agency_client_overview_v') {
          return page([{ ...company, company_name: 'Kund Ett', agency_total: 1, review_items_count: 0 }])
        }
        reads.push({ table, ...Object.fromEntries(searchParams), count: exact ? 'exact' : 'none' })
        const active = { ...company, id: '1', status: 'active' }
        const ended = { agency_id: 'a', company_id: 'previous', id: '2', status: 'ended' }
        if (table === 'agency_clients') return page([active, ended])
        if (mode === 'PGRST205' || mode === '42P01') {
          return Response.json({ code: mode, message: 'missing public.agency_client_history_v' }, { status: 404 })
        }
        if (mode === 'other-view') return Response.json({ code: '42P01', message: 'missing other' }, { status: 404 })
        if (mode === 'permission') return Response.json({ code: '42501', message: 'denied' }, { status: 403 })
        if (mode === 'wrong-agency') return Response.json([{ ...active, agency_id: 'b', agency_total: 1 }])
        if (mode === 'missing-count') return Response.json([active])
        if (mode === 'inconsistent') {
          return Response.json([{ ...active, agency_total: 2 }, { ...ended, agency_total: 1 }])
        }
        if (searchParams.get('offset') === '0') return Response.json([{ ...active, agency_total: 2 }])
        if (mode === 'empty-page') return Response.json([])
        return Response.json([{ ...ended, agency_total: mode === 'changed' ? 3 : 2 }])
      },
    },
  })
  from.mockImplementation((table: string) => client.from(table))
  const html = renderToStaticMarkup(await AgencyClientsPage())
  return { reads, html }
}

it('F70 pages all engagement history using the scoped window total and stable order', async () => {
  const { reads, html } = await historyPage('window')
  expect(reads).toEqual(['0', '1'].map(offset => ({
    table: 'agency_client_history_v', agency_id: 'eq.a', order: 'created_at.desc,id.asc',
    select: historyFields + ',agency_total', count: 'none', offset, limit: '1000',
  })))
  expect(html).toContain('Öppna Kund Ett')
  expect(html).toContain('Avslutad utan godkännande')
})

it.each(['PGRST205', '42P01', 'multiple', 'default', 'disabled'])('F70 keeps the exact history read for %s', async mode => {
  const { reads, html } = await historyPage(mode)
  expect(reads).toHaveLength(['PGRST205', '42P01'].includes(mode) ? 2 : 1)
  expect(reads.at(-1)).toEqual({
    table: 'agency_clients', agency_id: mode === 'multiple' ? 'in.(a,b)' : 'in.(a)', count: 'exact',
    select: historyFields, order: 'created_at.desc,id.asc', offset: '0', limit: '1000',
  })
  expect(html).toContain('Öppna Kund Ett')
  expect(html).toContain('Avslutad utan godkännande')
})

it.each(['other-view', 'permission', 'wrong-agency', 'missing-count', 'inconsistent', 'empty-page', 'changed'])(
  'F70 rejects a bad history page without substituting another query (%s)', async mode => {
    const { reads, html } = await historyPage(mode)
    expect(reads.map(row => row.table)).toEqual(
      Array(['empty-page', 'changed'].includes(mode) ? 2 : 1).fill('agency_client_history_v'),
    )
    expect(html).toContain('Försök igen')
    expect(html).not.toContain('Öppna Kund')
  },
)
