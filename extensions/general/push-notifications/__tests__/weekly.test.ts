import type { SupabaseClient } from '@supabase/supabase-js'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const push = vi.hoisted(() => vi.fn())
vi.mock('web-push', () => ({ default: { sendNotification: push, setVapidDetails: vi.fn() } }))

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_VAPID_PUBLIC_KEY', 'local')
  vi.stubEnv('VAPID_PRIVATE_KEY', 'local')
  push.mockReset()
})
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks() })

function fixture(mode: string) {
  const logged: string[] = []
  const from = (table: string) => {
    let inserting = false
    return {
      select() { return this }, order() { return this }, eq() { return this },
      async range() {
        expect(table).toBe('missing_underlag_reminders')
        return { data: [{ user_id: 'u', missing_count: 7 }] }
      },
      async maybeSingle() {
        expect(table).toBe('notification_settings')
        return {
          data: { push_enabled: mode !== 'disabled', missing_underlag_enabled: mode !== 'opt-out',
            quiet_start: '00:00', quiet_end: '00:00' },
          error: mode === 'read-error' ? { message: 'unavailable' } : null,
        }
      },
      data: table === 'push_subscriptions' ? [{endpoint:'fake'}] : null,
      insert(row: Record<string, string>) {
        expect(row.reference_id).toBe('u')
        expect(row.notification_type).toBe('missing_underlag')
        inserting = true
        logged.push(row.delivery_status)
        return this
      },
      update(row: Record<string, string>) { logged.push(row.delivery_status); return this },
      async single() {
        return inserting && mode === 'duplicate' ? { error: { code:'23505' } } : { data: { id:'attempt' } }
      },
    }
  }
  return { db: { from } as unknown as SupabaseClient, logged }
}

it.each(['disabled','opt-out','read-error','duplicate','failed','success'])('weekly reminder %s', async mode => {
  const { sendMissingUnderlagNotifications } = await import('../notification-scheduler')
  const { db, logged } = fixture(mode)
  if (mode === 'failed' || mode === 'read-error') vi.spyOn(console,'error').mockImplementation(() => {})
  if (mode === 'failed') push.mockRejectedValueOnce(new Error('offline'))
  const result = await sendMissingUnderlagNotifications(db)
  const attempted = mode === 'failed' || mode === 'success'
  expect(result).toEqual(mode === 'success' ? { sent:1, skipped:0 } : { sent:0, skipped:1 })
  expect(push).toHaveBeenCalledTimes(attempted ? 1 : 0)
  expect(logged).toEqual(attempted ? ['pending', mode === 'failed' ? 'failed' : 'sent'] : mode === 'duplicate' ? ['pending'] : [])
  if (attempted) expect(JSON.parse(push.mock.calls[0][1]).body).toMatch(/7 verifikationer/)
})
