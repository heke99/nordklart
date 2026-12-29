import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { daysUntilDeadline } from '@/lib/deadlines/status-engine'
import { POST as create } from '../route'
import { PUT as edit } from '../[id]/route'
import { POST as complete } from '../[id]/complete/route'
import { GET as list } from '@/app/api/settings/booking-templates/route'
import { generateCalendarFeed, type CalendarData } from '@/lib/calendar/ics-generator'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/api/with-route-context', () => ({
  withRouteContext: (_key: string, handler: (...args: unknown[]) => unknown) =>
    (req: Request, params: unknown) => handler(req, {
      supabase: db, companyId: '00000000-0000-4000-8000-000000000001', user: { id: 'user' },
    }, params),
}))

const db = {
  from: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
  single: vi.fn(), maybeSingle: vi.fn(), insert: vi.fn().mockReturnThis(), update: vi.fn().mockReturnThis(),
}
beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2031-12-31T23:15:00Z'))
})
afterEach(() => { vi.useRealTimers() })
const req = (body: unknown) => new Request('http://localhost', { method: 'POST', body: JSON.stringify(body) })
const none = { params: Promise.resolve({}) }
const params = { params: Promise.resolve({ id: 'd' }) }
const tax = { tax_deadline_type: 'moms_monthly', tax_period: '2032-01', linked_report_type: 'vat', linked_report_period: { year: 2032, month: 1 } }
const deadline = { title: 'Momsfrist', deadline_type: 'tax', due_date: '2032-02-29', due_time: '09:59', ...tax }

it.each([{ title: '   ' }, { due_date: '2031-02-29' }, { due_time: '09:60' }])('rejects %o for both create and edit', async invalid => {
  expect((await create(req({ ...deadline, ...invalid }), none)).status).toBe(400)
  expect((await edit(req(invalid), params)).status).toBe(400)
  expect(db.from).not.toHaveBeenCalled()
})

it('preserves all four tax fields across creation, edit and the filtered calendar', async () => {
  db.single.mockResolvedValue({ data: deadline })
  db.maybeSingle.mockResolvedValue({ data: deadline })
  expect((await (await create(req(deadline), none)).json()).data).toMatchObject(tax)
  expect(db.insert).toHaveBeenCalledWith(expect.objectContaining({ ...tax, source: 'user' }))
  expect((await (await edit(req(tax), params)).json()).data).toMatchObject(tax)
  expect(db.update).toHaveBeenCalledWith(tax)
  const feed = await generateCalendarFeed({
    deadlines: [{ id: 'a', ...deadline }, { id: 'b', ...deadline, title: 'Leverans', deadline_type: 'delivery' }],
    invoices: [{ id: 'c', invoice_number: null, status: 'draft' }],
  } as unknown as CalendarData, { includeTaxDeadlines: true, includeInvoices: true })
  const unfolded = feed.replace(/\r?\n[ \t]/g, '')
  for (const field of ['Momsfrist', 'Typ:', '2032-01', 'Rapport: vat', 'year: 2032']) expect(unfolded).toContain(field)
  expect(feed).not.toMatch(/Leverans|#null|Faktura/)
})

it('reopens confirmed, leaves a second undo alone and tolerates a competing completion', async () => {
  const closed = { ...deadline, status: 'confirmed', is_completed: true, completed_at: 'first', updated_at: 'stamp' }
  const open = { ...closed, status: 'upcoming', is_completed: false, completed_at: null }
  db.maybeSingle.mockResolvedValueOnce({ data: closed }).mockResolvedValueOnce({ data: open }).mockResolvedValueOnce({ data: open })
  const undo = () => complete(req({ is_completed: false }), params)
  expect((await undo()).status).toBe(200)
  expect((await undo()).status).toBe(200)
  expect(db.update).toHaveBeenCalledTimes(1)
  expect(db.update).toHaveBeenCalledWith(expect.objectContaining({ is_completed: false, status: 'upcoming', completed_at: null }))
  db.maybeSingle.mockResolvedValueOnce({ data: open }).mockResolvedValueOnce({ data: null }).mockResolvedValueOnce({ data: closed })
  expect((await (await complete(req({ is_completed: true }), params)).json()).data.completed_at).toBe('first')
  expect(db.update).toHaveBeenCalledTimes(2)
  expect(db.eq).toHaveBeenCalledWith('updated_at', 'stamp')
  expect((await complete(req({}), params)).status).toBe(400)
})

it('sorts templates by descending instant and keeps the SQL tie order', async () => {
  const library = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), or: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(), data: ['a','b','c','d'].map(id => ({ id })),
  }
  db.maybeSingle.mockResolvedValueOnce({ data: {} })
  db.from.mockReturnValueOnce(db).mockReturnValueOnce(library).mockReturnValueOnce({ ...library, data: [
    { template_id: 'a', last_used_at: '2032-01-05T13:00:00+02:00' },
    { template_id: 'b', last_used_at: '2032-01-05T12:00:00Z' },
    { template_id: 'd', last_used_at: '2032-01-05T12:00:00Z' },
  ] })
  expect((await (await list(req({}), none)).json()).data.map((r: { id: string }) => r.id)).toEqual(['b','d','a','c'])
  expect(library.order.mock.calls).toEqual([['category'],['name'],['id']])
})

it('uses Stockholm midnight for the due date even before midnight UTC', () => {
  expect(daysUntilDeadline('2032-01-01')).toBe(0)
})
