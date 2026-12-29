import { expect, it, vi } from 'vitest'
import { isReminderResponsePath } from '@/lib/auth/route-access'
import { GET, POST } from '@/app/api/invoices/reminders/action/route'

const client = vi.hoisted(() => vi.fn())
vi.mock('@supabase/ssr', () => ({ createServerClient: client }))
vi.mock('@/lib/auth/rate-limit-durable', () => ({ checkDurableRateLimit: async () => ({ ok: true }) }))

const token = 'a'.repeat(64)
const url = 'http://localhost/api/invoices/reminders/action?token=' + token

it('F131 uses current principal after each payment and stops quoting a closed invoice', async () => {
  const invoice = { company_id: 'co', total: 125, status: 'partially_paid', paid_amount: 50, remaining_amount: 75 }
  const data = { company_id: 'co', interest_amount: 0.41, reminder_fee: 60, sent_at: new Date().toISOString(), invoice }
  client.mockReturnValue({ from() { return this }, select() { return this }, eq() { return this }, async single() { return { data } } })
  const read = async () => (await GET(new Request(url))).json()
  expect(await read()).toMatchObject({ total: 125, remainingAmount: 75, paidAmount: 50, totalDue: 135.41 })
  Object.assign(invoice, { paid_amount: 100, remaining_amount: 25 })
  expect((await read()).totalDue).toBe(85.41)
  Object.assign(invoice, { paid_amount: 125, remaining_amount: 0, status: 'paid' })
  expect((await read()).totalDue).toBe(0)
})

it('F133 only generated link paths are public, and repeat actions are rejected', async () => {
  expect(isReminderResponsePath('/invoice-action/' + token)).toBe(true)
  expect(isReminderResponsePath('/invoice-action/' + token + '/other')).toBe(false)
  expect(isReminderResponsePath('/invoices/' + token)).toBe(false)
  const rpc = vi.fn().mockResolvedValueOnce({ data: 'saved' }).mockResolvedValue({ data: 'used' })
  client.mockReturnValue({ rpc })
  const send = () => POST(new Request(url, { method: 'POST', body: JSON.stringify({ token, action: 'marked_paid' }) }))
  expect((await send()).status).toBe(200)
  expect((await send()).status).toBe(409)
  expect(rpc).toHaveBeenCalledWith('answer_invoice_reminder', { p_token: token, p_action: 'marked_paid' })
})
