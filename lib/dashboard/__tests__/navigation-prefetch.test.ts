import { createElement, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import DashboardContent from '@/components/dashboard/DashboardContent'
import { WORKLIST_CATEGORIES, type WorklistCounts } from '@/lib/worklist/types'

const state = vi.hoisted(() => ({ canWrite: true, aiAvailable: false, isSandbox: false }))
vi.mock('@/contexts/CompanyContext', () => ({ useCompanyOptional: () => state }))
vi.mock('@/lib/hooks/use-can-write', () => ({ useCanWrite: () => state }))
vi.mock('@/lib/branding/service', () => ({ getBranding: () => ({ navDensity: 'slim' }) }))
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('next/link', async importOriginal => {
  const { default: Link } = await importOriginal<typeof import('next/link')>()
  return { default: (props: ComponentProps<typeof Link>) => {
    const marker = { 'data-auto-prefetch': String(props.prefetch !== false) }
    return createElement(Link, { ...props, ...marker })
  } }
})

it.each(['empty', 'viewer', 'worklist', 'setup', 'overdue'])('F70 keeps dashboard targets without automatic route fetches for %s', mode => {
  const busy = mode === 'worklist'
  state.canWrite = mode !== 'viewer'
  state.aiAvailable = mode === 'setup'
  const counts = Object.fromEntries(WORKLIST_CATEGORIES.map(key => [key, busy ? 1 : 0])) as WorklistCounts['counts']
  const result = { income: 0, expenses: 0, net: 0 }
  const html = renderToStaticMarkup(createElement(DashboardContent, {
    companyId: 'company', agentBuilt: false, isEmptyWorkspace: mode === 'empty' || mode === 'viewer',
    summary: {
      ytd: result, mtd: result, bankBalance: null, deadlines: [], staleUncategorizedCount: 0,
      overdueInvoicesCount: mode === 'overdue' ? 1 : 0, overdueInvoicesTotal: 47,
      unpaidInvoicesCount: mode === 'overdue' ? 2 : 0, unpaidInvoicesTotal: 123,
    },
    worklist: { counts, total: busy ? 7 : 0 },
    suggestedMatches: busy ? [{
      transaction_id: 'sample', transaction_description: 'Lokal', transaction_date: '2026-03-20',
      transaction_amount: 80, transaction_currency: 'SEK', kind: 'invoice',
      candidate_id: 'local', candidate_number: null, candidate_total: 80, counterparty_name: null,
    }] : [],
  }))
  const links = Array.from(html.matchAll(/<a [^>]*href="([^"]+)"/g), match => match[1])
  expect(links).toContain('/invoices?status=unpaid')
  expect(links).toContain('/bank-automation')
  if (mode === 'empty') {
    expect(links).toEqual(expect.arrayContaining(['/invoices/new', '/bookkeeping', '/import', '/import?mode=sie']))
  } else if (mode === 'viewer') {
    expect(links).toEqual(['/invoices?status=unpaid', '/bank-automation'])
  } else if (mode === 'overdue') {
    expect(html).toContain('1 st · 47')
    expect(html).not.toContain('1 st · 123')
  } else if (busy) {
    expect(links).toEqual(expect.arrayContaining(['/supplier-invoices', '/transactions?highlight=sample',
      '/transactions', '/pending', '/bookkeeping?missingUnderlag=true', '/deadlines', '/e/general/invoice-inbox']))
  } else expect(links).toContain('/onboarding/agent')
  expect(html.match(/data-auto-prefetch="false"/g) ?? []).toHaveLength(links.length)
})
