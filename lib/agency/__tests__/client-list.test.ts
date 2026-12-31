import { it, expect, vi } from 'vitest'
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

function reads(overview: string[][], history: string[][], projection?: string[], legacy = false) {
  const calls = { overview: 0, history: 0 }
  from.mockImplementation((table: string) => {
    let fields = ''
    const query = {
      select: (columns: string) => {
        fields = columns
        if (table === 'agency_client_overview_v') projection?.push(columns)
        return query
      }, in: () => query, eq: () => query, order: () => query,
      range: () => {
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
        return { data, error: null, count: data.length }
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
