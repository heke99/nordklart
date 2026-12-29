import { expect, it, vi } from 'vitest'
import { createElement, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { BillingActions } from '@/components/billing/BillingActions'
import Terms from '@/app/(public)/prisvillkor/page'

vi.mock('@/components/marketing/MarketingInfoPage', () => ({
  MarketingInfoPage: ({ sections }: { sections: unknown }) => JSON.stringify(sections),
}))

function offer(props: Partial<ComponentProps<typeof BillingActions>>) {
  return renderToStaticMarkup(createElement(BillingActions, {
    plans: [{id:'p', name:'Bokslut', description:null, productCode:'year_end', planCode:'year_end_one_time',
      price:2495, currency:'SEK', stripeReady:true, productType:'one_time', billingInterval:'one_time'}],
    fiscalPeriods:[], hasActiveBaseSubscription:false, hasBaseCommercialAccess:false, hasStripeCustomer:false,
    activeSubscriptionId:null, activePlanVersionId:null, changeRequests:[], ...props,
  }))
}
it('KÖP-1 hides duplicate offers and distinguishes an unavailable lookup', () => {
  expect(offer({ yearEndIncluded:true })).not.toContain('Köp bokslut')
  const failed = offer({ yearEndUnavailable:true })
  expect(failed).not.toContain('Köp bokslut')
  expect(failed).toContain('kunde inte kontrolleras')
})
it('KÖP-7 limits the document list to the selected entity and distinguishes drafts', () => {
  const ab=offer({companyEntity:'aktiebolag'})
  expect(ab).toContain('INK2')
  expect(ab).toContain('K3 är endast ett utkast')
  expect(ab).not.toContain('NE-bilaga')
  const ef=offer({companyEntity:'enskild_firma'})
  expect(ef).toContain('utkast till NE-bilaga')
  expect(ef).toContain('K1-utskrift')
  expect(ef).toContain('Ordinarie årsbokslut färdigställs externt')
  expect(ef).not.toContain('INK2')
  expect(offer({})).not.toMatch(/INK2|NE-bilaga/)
})
it('KÖP-8 aligns the timing of a plan change with published terms', () => {
  const ui=offer({hasActiveBaseSubscription:true,hasBaseCommercialAccess:true})
  const terms=renderToStaticMarkup(createElement(Terms))
  for (const text of [ui,terms]) {
    expect(text).toContain('nästa faktureringsperiod')
    expect(text).toMatch(/granskas?\b|granskar\b/)
    expect(text).not.toContain('aktiveras direkt')
  }
})
