import { expect, it, vi } from 'vitest'
import type { ExtensionContext } from '@/lib/extensions/types'
import { createClient } from '@/lib/supabase/server'
import { getSettings, pushNotificationsExtension } from '../index'

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }))
vi.mock('../notification-sender', () => ({ sendNotificationToUser: vi.fn(), getVapidPublicKey: vi.fn() }))

function fixture(failure = false) {
  const row = { user_id: 'user', missing_underlag_enabled: true, invoice_sent_enabled: true }
  const read = async () => failure ? { error: { message: 'unavailable' } } : { data: { ...row } }
  const chain = {
    upsert: vi.fn(),
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), single: read, maybeSingle: read,
  }
  chain.upsert.mockImplementation((changes: Record<string, unknown>) => {
    if (!failure) Object.assign(row, changes)
    return chain
  })
  const supabase = { from: vi.fn(() => chain) }
  vi.mocked(createClient).mockResolvedValue(supabase as never)
  const ctx = { userId: 'user', supabase, settings: { get: async () => ({ periodLockedEnabled: false }) } } as unknown as ExtensionContext
  const send = async (method: string, body?: unknown) => {
    const route = pushNotificationsExtension.apiRoutes!.find(r => r.method === method && r.path === '/settings')!
    return route.handler(new Request('http://localhost/settings', { method, body: JSON.stringify(body) }), ctx)
  }
  return { send, chain, supabase, ctx, row }
}

it('saves explicit false and only patches the requested column, retaining opt-outs on subsequent edits', async () => {
  const { send, chain, row, supabase, ctx } = fixture()
  const first = await send('PUT', { missingUnderlagEnabled: false })
  expect(first.status).toBe(200)
  expect(await first.json()).toMatchObject({ data: { missingUnderlagEnabled: false, invoiceSentEnabled: true } })
  expect(supabase.from).toHaveBeenCalledWith('notification_settings')
  expect(chain.upsert).toHaveBeenCalledWith(
    { user_id: 'user', missing_underlag_enabled: false }, { onConflict: 'user_id' },
  )
  expect((await send('PUT', { receiptMatchedEnabled: false })).status).toBe(200)
  expect(row.missing_underlag_enabled).toBe(false)
  expect(await (await send('GET')).json()).toMatchObject({ data: {
    missingUnderlagEnabled: false, receiptMatchedEnabled: false, invoiceSentEnabled: true,
  } })
  expect(chain.eq).toHaveBeenCalledWith('user_id', 'user')
  expect(await getSettings('user', ctx)).toMatchObject({ receiptMatchedEnabled: false, periodLockedEnabled: false })
})

it('does not claim persistence or apply defaults when a write or read fails', async () => {
  const { send } = fixture(true)
  expect((await send('PUT', { missingUnderlagEnabled: false })).status).toBe(500)
  expect((await send('GET')).status).toBe(500)
})

it('rejects unknown keys and string booleans without writes', async () => {
  const { send, chain } = fixture()
  for (const body of [null, { unknown: true }, { missingUnderlagEnabled: 'false' }]) {
    expect((await send('PUT', body)).status).toBe(400)
  }
  expect(chain.upsert).not.toHaveBeenCalled()
})

it.each([
  ['periodLockedEnabled','period_locked_enabled'],
  ['periodYearClosedEnabled','period_year_closed_enabled'],
  ['invoiceSentEnabled','invoice_sent_enabled'],
  ['receiptExtractedEnabled','receipt_extracted_enabled'],
  ['receiptMatchedEnabled','receipt_matched_enabled'],
  ['missingUnderlagEnabled','missing_underlag_enabled'],
])('F05 round-trips both values of %s through its own selected column',async(key,column)=>{
  const {send,chain}=fixture()
  for (const value of [false,true]) {
    const saved=await send('PUT',{[key]:value})
    expect(saved.status).toBe(200)
    expect(chain.upsert).toHaveBeenLastCalledWith({user_id:'user',[column]:value},{onConflict:'user_id'})
    const restored=await send('GET')
    expect(restored.status).toBe(200)
    expect((await restored.json()).data[key]).toBe(value)
    expect(chain.select.mock.lastCall?.[0].split(',')).toContain(column)
  }
})
