import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import AngerrattPage from '@/app/(public)/angerratt/page'
import PrisvillkorPage from '@/app/(public)/prisvillkor/page'

vi.mock('@/components/marketing/MarketingChrome', () => ({
  MarketingChrome: ({ children }: { children: React.ReactNode }) => children,
  marketingPrimaryCta: '', marketingSecondaryCta: '', marketingSectionLabel: '',
  NORDKLART_LEGAL_NAME: 'Testbolag', NORDKLART_ORG_NUMBER: 'Testnummer',
}))

it.each([AngerrattPage, PrisvillkorPage])('%s preserves mandatory rights', page => {
  const html = renderToStaticMarkup(page())
  expect(html).not.toMatch(/version[^.]*gäller alltid/i)
  expect(html).toMatch(/tvingande lag/i)
  expect(html).toContain('href="/kontakt"')
})

it('distinguishes business purchases from consumer distance contracts', () => {
  const html = renderToStaticMarkup(AngerrattPage())
  expect(html).toContain('näringsverksamhet')
  expect(html).toMatch(/konsument.*14 dagar/i)
  expect(html).toContain('undantag')
})
