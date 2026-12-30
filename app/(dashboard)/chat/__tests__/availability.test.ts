import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import ChatLayout from '../layout'
import QuickStartPanel from '@/components/dashboard/QuickStartPanel'

const state = vi.hoisted(() => ({
  aiAvailable: false, isSandbox: false, canWrite: true, verified: false, error: false,
}))
vi.mock('@/lib/agent/availability', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/agent/availability')>(),
  isAiConfigured: () => state.aiAvailable,
}))
vi.mock('@/contexts/CompanyContext', () => ({ useCompanyOptional: () => state }))
vi.mock('@/lib/hooks/use-can-write', () => ({ useCanWrite: () => state }))
vi.mock('@/lib/company/context', () => ({ getActiveCompanyId: async () => 'local' }))
vi.mock('@/components/agent/ChatSidebar', () => ({ default: () => 'TEST SIDEBAR' }))
vi.mock('@/lib/sandbox/ensure-agent', () => ({ ensureSandboxAgentProfile: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'user' } } }) },
    from: (table: string) => ({
      select() { return this }, eq() { return this }, order() { return this },
      limit: async () => ({ data: [] }),
      maybeSingle: async () => table === 'company_settings'
        ? { data: { is_sandbox: state.isSandbox } }
        : { data: state.verified ? { verified_at: '2026-01-01' } : null, error: state.error ? {} : null },
    }),
  }),
}))

beforeEach(() => {
  Object.assign(state, { aiAvailable: false, isSandbox: false, canWrite: true, verified: false, error: false })
})

it.each([
  [false, false, true, false],
  [true, false, true, true],
  [true, true, true, false],
  [true, false, false, false],
])('quick start AI=%s sandbox=%s write=%s shows setup=%s', (aiAvailable, isSandbox, canWrite, shown) => {
  Object.assign(state, { aiAvailable, isSandbox, canWrite })
  const html = renderToStaticMarkup(createElement(QuickStartPanel, { companyId: 'local' }))
  expect(html.includes('href="/onboarding/agent"')).toBe(shown)
})

it.each([
  [false, false, true, false, 'inte aktiverad'],
  [true, false, false, false, 'behöver bekräftas'],
  [true, false, false, true, 'kunde inte läsas'],
  [true, false, true, false, 'TEST CONTENT'],
  [false, true, true, false, 'TEST CONTENT'],
] as const)('direct chat link AI=%s sandbox=%s verified=%s error=%s', async (aiAvailable, isSandbox, verified, error, expected) => {
  Object.assign(state, { aiAvailable, isSandbox, verified, error })
  const html = renderToStaticMarkup(await ChatLayout({ children: 'TEST CONTENT' }))
  expect(html).toContain(expected)
  if (expected !== 'TEST CONTENT') {
    expect(html).toContain('href="/app"')
    expect(html).not.toContain('TEST CONTENT')
  }
})
