import { expect, it, vi } from 'vitest'
import { createQueuedMockSupabase } from '@/tests/helpers'
import { handleSkattekontoDriftDetected } from '../lib/skattekonto-drift-email'

const sendEmail = vi.hoisted(() => vi.fn(async () => ({ success: true })))
vi.mock('@/lib/email/service', () => ({ getEmailService: () => ({ isConfigured: () => true, sendEmail }) }))

it('F05 resolves the configured tax address only among active members', async () => {
  const { supabase, enqueueMany } = createQueuedMockSupabase()
  const ctx = { companyId: 'company', supabase } as never
  const event = { companyId: 'company', userId: 'inactive', fetchedAt: '2026-05-01' } as never
  for (const tax_contact_email of ['old@example.org', 'active@example.org']) {
    enqueueMany([
      { data: [{ user_id: 'active' }] },
      { data: [{ id: 'active', email: 'active@example.org' }] },
      { data: { tax_contact_email } },
    ])
    await handleSkattekontoDriftDetected(event, ctx)
  }
  expect(sendEmail).toHaveBeenCalledTimes(1)
  expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'active@example.org' }))
})
