// Run in a disposable copy with the normal dev dependencies. No payment network.
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
const checkout = 'app/api/billing/checkout/__tests__/route.test.ts'
const sie = 'lib/import/__tests__/access.test.ts'
const probes = [checkout,sie].map(s => s.replace('test.ts','arskop.test.ts'))
const contents = [
readFileSync(checkout,'utf8').split("describe('POST")[0] + `
import React from 'react'
import { featureForDashboardPath } from '@/lib/navigation/feature-access-routing'
it('button destinations differ from annual-report entitlement', () => {
  expect(featureForDashboardPath('/reports')).toBe('reports.core')
  expect(featureForDashboardPath('/bookkeeping')).toBe('bookkeeping.core')
  expect(featureForDashboardPath('/bookkeeping/year-end/arsredovisning?period=2025')).toBe('year_end.projects')
})
import { renderToStaticMarkup } from 'react-dom/server'
import { BillingActions } from '@/components/billing/BillingActions'
import { isPurchaseActive } from '@/lib/year-end/period-access'
vi.mock('server-only', () => ({}))
function card(subscriber:boolean, purchased:boolean, periods=true,ready=true) {
  const html = renderToStaticMarkup(React.createElement(BillingActions,{
    companyId:COMPANY_ID,
    plans:[{id:VERSION_ID,name:'Bokslut',description:null,productType:'one_time',productCode:'year_end',planCode:'year_end_one_time',billingInterval:'one_time',price:2495,currency:'SEK',stripeReady:ready}],
    fiscalPeriods: periods ? [{id:PERIOD_ID,name:'2025',periodStart:'2025-01-01',periodEnd:'2025-12-31'}] : [],
    hasActiveBaseSubscription:subscriber,hasBaseCommercialAccess:subscriber,hasStripeCustomer:true,
    activeSubscriptionId:subscriber?'base':null,activePlanVersionId:subscriber?'company_start':null,
    changeRequests:[],companyName:'Provfirma',yearEndPurchasedPeriodIds:purchased?[PERIOD_ID]:[],
  }))
  return html.split('<article')[1]
}
beforeEach(() => {
  vi.clearAllMocks(); resetService()
  requireAuthMock.mockResolvedValue({user:{id:'user-1'},supabase:mockUserSupabase})
  canManageBillingMock.mockResolvedValue(true)
})
it('active subscriber sees enabled extra checkout and universal INK2 offer', () => {
  const html=card(true,false)
  expect(html).toContain('Köp bokslut')
  expect(html).toContain('INK2')
  expect(html).not.toContain(' disabled=')
})
for(const interval of ['one_time','month']){
  it('unpublished price blocks '+interval,async()=>{
    if(interval==='one_time') {
      const html=card(false,false,true,false)
      expect(html).toContain('Inte redo för betalning')
      expect(html).toContain(' disabled=')
    }
    enqueueService({data:{...version,billing_interval:interval,stripe_price_id:null},error:null})
    const res=await POST(checkoutRequest({planVersionId:VERSION_ID,fiscalPeriodId:PERIOD_ID}))
    expect(res.status).toBe(409)
    expect((await res.json()).error).toContain('saknar ett publicerat Stripe-pris')
  })
}
it('no selectable period disables the purchase', () => {
  const html=card(false,false,false)
  expect(html).toContain('Inget räkenskapsår tillgängligt')
  expect(html).toContain(' disabled=')
})
it('expired paid row: inactive but labelled active and checkout refused', async () => {
  const row={id:'old',status:'paid',permanent_access:false,fiscal_period_id:PERIOD_ID,access_starts_at:null,access_expires_at:'2025-10-01T00:00:00Z'}
  expect(isPurchaseActive(row,Date.parse('2026-01-01'))).toBe(false)
  const html=card(false,['paid','active','fulfilled'].includes(row.status))
  expect(html).toContain('Bokslutsåtkomst är redan aktiv')
  for(const data of [version,plan,product,{id:PERIOD_ID},{id:row.id}]) enqueueService({data,error:null})
  const res=await POST(checkoutRequest({planVersionId:VERSION_ID,fiscalPeriodId:PERIOD_ID}))
  expect(res.status).toBe(409)
})
it('second database write fails after acquiring session URL and results in HTTP 500', async () => {
  for(const data of [version,plan,product,{id:PERIOD_ID},null,{stripe_customer_id:'cus_1'},null,null]) enqueueService({data,error:null})
  enqueueService({data:null,error:{message:'simulated database timeout'}})
  const res=await POST(checkoutRequest({planVersionId:VERSION_ID,fiscalPeriodId:PERIOD_ID}))
  expect(res.status).toBe(500)
  expect((await res.json()).error).toContain('kunde inte sparas')
})
it('temporary database error looking up existing purchase still opens checkout', async () => {
  for(const data of [version,plan,product,{id:PERIOD_ID}]) enqueueService({data,error:null})
  enqueueService({data:null,error:{message:'simulated database timeout'}})
  for(const data of [{stripe_customer_id:'cus_1'},null,null,null]) enqueueService({data,error:null})
  const res=await POST(checkoutRequest({planVersionId:VERSION_ID,fiscalPeriodId:PERIOD_ID}))
  expect(res.status).toBe(200)
  expect((await res.json()).url).toBe('https://stripe.test/session')
})
`,
readFileSync(sie,'utf8').split("beforeEach(() =>")[0] + `
import { resolveFiscalPeriodAccess } from '@/lib/year-end/period-access'
it('caller without a plan or purchase cannot create missing year or import',async()=>{
  const db=mockDb()
  expect((await resolveFiscalPeriodAccess(db as never,'user-1','company-1')).canCreateFiscalYear).toBe(false)
  expect((await resolveSieImportAccess(db as never,'user-1','company-1')).allowed).toBe(false)
})
it('assigned purchase permits SIE for the assigned year but not creation of next year',async()=>{
  const db=mockDb({purchases:[{id:'one',status:'paid',fiscal_period_id:'2025'}]})
  expect((await resolveFiscalPeriodAccess(db as never,'user-1','company-1')).canCreateFiscalYear).toBe(false)
  expect((await resolveSieImportAccess(db as never,'user-1','company-1')).allowedPeriodIds).toEqual(['2025'])
})
it('year-end feature grants creation and SIE',async()=>{
  const db=mockDb({yearEndFeature:true})
  expect((await resolveFiscalPeriodAccess(db as never,'user-1','company-1')).canCreateFiscalYear).toBe(true)
  expect((await resolveSieImportAccess(db as never,'user-1','company-1')).allowed).toBe(true)
})
`]
const created=[]
try {
  probes.forEach((f,i)=>{writeFileSync(f,contents[i],{flag:'wx'});created.push(f)})
  execFileSync('node_modules/.bin/vitest',['run','--project','unit','--maxWorkers=1',...probes,checkout,sie,'app/api/stripe/webhook/__tests__/route.test.ts','lib/year-end/__tests__/access.test.ts'],{stdio:'inherit'})
} finally {
  for (const f of created) unlinkSync(f)
}
