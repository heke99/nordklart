import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactNode } from 'react'
import * as React from 'react'
import { createQueuedMockSupabase } from '@/tests/helpers'

const { supabase, enqueueFor, reset } = createQueuedMockSupabase()
const access = vi.fn()
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => supabase }))
vi.mock('@/lib/company/context', () => ({ getActiveCompanyId: async () => 'company-1' }))
vi.mock('@/lib/auth/platform', () => ({ PLATFORM_ROLES: ['admin'] }))
vi.mock('@/lib/platform/entitlements', () => ({
  checkFeatureAccess: () => access(),
  NORDKLART_FEATURES: { bankgiroApplication: 'bankgiro' },
}))
vi.mock('@/app/(dashboard)/payments/bankgiro/actions', () => ({ requestBankgiroApplicationAction: vi.fn() }))
vi.mock('@/components/settings/SettingsModal', () => ({
  SettingsModal: ({ children, sectionId }: { children: ReactNode; sectionId?: string }) => children ?? sectionId ?? 'company',
}))
vi.mock('@/app/(dashboard)/settings/billing/page', () => ({ default: () => 'billing' }))
vi.mock('@/components/ui/page-header', () => ({ PageHeader: ({ action }: { action: ReactNode }) => action }))
vi.mock('next/link', () => ({ default: 'a' }))

beforeEach(() => {
  vi.stubGlobal('React', React)
  reset()
  supabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'user-1' } } })
  enqueueFor('payment_providers', { data: [{ id: 'p', name: 'Test', code: 'test' }] })
})
afterEach(() => {
  vi.unstubAllGlobals()
})

it('F19 routes receipt upload and private expenses without exposing the platform link to a company owner', async () => {
  const { default: Page } = await import('@/app/(dashboard)/receipts/page')
  const html = renderToStaticMarkup(await Page())
  expect(html).toContain('href="/e/general/invoice-inbox#upload-receipt"')
  expect(html).toContain('href="/expenses/new"')
  expect(html).not.toContain('href="/platform/companies"')
})

it('F22 sends the activation link to billing, including the intercepted route', async () => {
  access.mockResolvedValue({ allowed: false })
  const { default: Page } = await import('@/app/(dashboard)/payments/bankgiro/page')
  expect(renderToStaticMarkup(await Page({}))).toContain('href="/settings/billing"')
  const { default: Modal } = await import('@/app/(dashboard)/@settingsModal/(.)settings/billing/page')
  const modal = await Modal({
    searchParams: Promise.resolve({}),
  })
  expect(renderToStaticMarkup(modal)).toBe('billing')
})

it.each([false, true])('F136 renders the enabled Bankgiro form (resuming %s)', async (resume) => {
  access.mockResolvedValue({ allowed: true })
  enqueueFor('bankgiro_applications', {
    data: resume
      ? [
          {
            id: 'draft-id',
            status: 'draft',
            provider_id: 'p',
            expected_monthly_volume: 12345.67,
            updated_at: '2026-03-20T13:00:00Z',
          },
        ]
      : [],
  })
  const { default: Page } = await import('@/app/(dashboard)/payments/bankgiro/page')
  const html = renderToStaticMarkup(await Page({}))
  expect(html).toContain('name="expected_monthly_volume"')
  expect(html).toContain('value="submitted"')
  expect(html).not.toMatch(/<button[^>]+ disabled=[^>]*>Spara utkast/)
  expect(html.includes('name="draft_id"')).toBe(resume)
  if (resume) expect(html).toContain('value="12345.67"')
})

it('opens the modal for the same section as its canonical settings page', async () => {
  const { default: Account } = await import('@/app/(dashboard)/@settingsModal/(.)settings/account/page')
  const { default: Settings } = await import('@/app/(dashboard)/@settingsModal/(.)settings/page')
  expect(renderToStaticMarkup(Account())).toBe('account')
  expect(renderToStaticMarkup(Settings())).toBe('company')
})
