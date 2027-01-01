import { expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import PriserPage, { metadata } from '@/app/(public)/priser/page'
import BokslutPage from '@/app/(public)/bokslut/page'

vi.mock('@/components/marketing/MarketingInfoPage', () => ({
  MarketingInfoPage: (props: unknown) => JSON.stringify(props),
}))
vi.mock('@/lib/commercial/public-pricing', () => ({
  planLimitLabel: () => 'Ingår',
  listPublicPricePlans: async () => ['limited_company', 'sole_trader', 'company_all', 'agency', 'without', 'annual'].map(scope => ({
    public_name: scope, company_form_scope: scope, plan_id: scope, plan_version_id: scope,
    plan_code: scope, audience_type: ['agency', 'annual'].includes(scope) ? 'agency' : 'company',
    features_json: scope === 'without' ? [] : [{ code: 'year_end.projects', name: 'Bokslut' }],
    monthly_price_ex_vat: scope === 'annual' ? 100.02 : 199.5,
    currency: ['without', 'annual'].includes(scope) ? 'EUR' : 'SEK',
    billing_interval: scope === 'annual' ? 'year' : 'month', cta_label: 'Välj plan', cta_href: '/register',
  })),
}))

it('Å3 conditions public price claims on catalogue features and company form', async () => {
  const html = renderToStaticMarkup(await PriserPage())
  expect(metadata.description).not.toMatch(/Alla planer innehåller/)
  expect(html).not.toMatch(/Alla abonnemang innehåller|bokslut ingår i alla planer/i)
  const cards = html.match(/<article\b.*?<\/article>/g) ?? []
  expect(cards).toHaveLength(6)
  for (const card of cards) {
    if (card.includes('>without<')) {
      expect(card).not.toMatch(/K3|K1-utskrift|Bokslut/)
      continue
    }
    if (card.includes('>sole_trader<')) {
      expect(card).toContain('Ordinarie årsbokslut färdigställs externt')
      expect(card).not.toContain('K3')
    } else {
      expect(card).toContain('varje räkenskapsår')
      expect(card).toContain('K3 kan låsas som PDF för mindre fristående privata aktiebolag')
      expect(card).toContain('lämnas in utanför Nordklart')
      expect(card.indexOf('K3 kan låsas som PDF för mindre fristående privata aktiebolag')).toBeLessThan(card.indexOf('Välj plan'))
    }
  }
})

it('Å3 states the same limits on the public one-time purchase page', () => {
  expect(renderToStaticMarkup(BokslutPage())).toContain('K3 kan låsas som PDF för mindre fristående privata aktiebolag')
})

it('Å1 shows fractional prices and suppresses a monthly minimum across currencies', async () => {
  const html = renderToStaticMarkup(await PriserPage()).replace(/\s/g, ' ')
  expect(html).toContain('199,50 kr')
  expect(html).toContain('199,50 €')
  expect(html).not.toContain('Företag från')
  const text = html.replace(/<[^>]+>/g, '')
  expect(text).toContain('Byrå från 199,50 kr/mån exkl. moms')
  expect(text).toContain('100,02 €/årPriser visas exklusive moms')
  expect(html).toContain('plan_version_id=annual')
})
