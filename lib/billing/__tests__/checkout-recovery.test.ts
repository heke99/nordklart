import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reconcileCheckout } from '../stripe'

vi.mock('server-only', () => ({}))

const input = {
  customerId:'cus_local', checkoutId:'reserved', sessionId:null, companyId:'company',
  planVersionId:'version',kind:'one_time' as const,periodId:'period',priceId:'price_1',currency:'SEK',
}
const meta = {
  nordklart_checkout_id:'reserved', nordklart_company_id:'company', nordklart_checkout_kind:'one_time',
  nordklart_plan_version_id:'version', nordklart_fiscal_period_id:'period',
}
const session = {
  id:'cs_local', customer:'cus_local',client_reference_id:'reserved',mode:'payment',
  status:'open',payment_status:'unpaid',currency:'sek',url:'https://stripe.test/checkout',
  metadata:meta,line_items:{has_more:false,data:[{quantity:1,price:{id:'price_1'}}]},
}
const http = vi.fn()
function respond(data:unknown) { http.mockResolvedValueOnce(Response.json(data)) }

describe('KÖP-5 read-only Checkout reconciliation',()=>{
  beforeEach(()=>{
    http.mockReset()
    vi.stubEnv('STRIPE_SECRET_KEY','sk_test_fixture')
    vi.stubGlobal('fetch',http)
  })
  afterEach(()=>{
    for(const [,init] of http.mock.calls) expect(init.method).toBe('GET')
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('finds a lost reference across pages and re-reads current status and exact price',async()=>{
    respond({has_more:true,data:[{id:'cs_other',client_reference_id:'other'}]})
    respond({has_more:false,data:[session]})
    respond(session)
    expect(await reconcileCheckout(input)).toEqual({id:'cs_local',status:'open',url:session.url})
    expect(http.mock.calls[0][0]).toContain('customer=cus_local')
    expect(http.mock.calls[1][0]).toContain('starting_after=cs_other')
    expect(http.mock.calls[2][0]).toContain('/sessions/cs_local?expand[]=line_items')
  })

  it.each([[],[session,{...session,id:'cs_duplicate'}]])('does not infer a link from an absent or ambiguous list %#', async (...items)=>{
    respond({has_more:false,data:items})
    expect(await reconcileCheckout(input)).toBeNull()
    expect(http).toHaveBeenCalledTimes(1)
  })
  it('stops at the page bound without accepting a partial list',async()=>{
    for(const id of ['one','two','three']) respond({has_more:true,data:[{id}]})
    expect(await reconcileCheckout(input)).toBeNull()
    expect(http).toHaveBeenCalledTimes(3)
  })
  it.each([
    {customer:'other'},{id:'other'},{client_reference_id:'other'},{mode:'subscription'},
    {metadata:{...meta,nordklart_company_id:'other'}},{metadata:{...meta,nordklart_fiscal_period_id:'other'}},
    {metadata:{...meta,nordklart_plan_version_id:'other'}},{metadata:null},
    {line_items:{has_more:false,data:[{quantity:1,price:{id:'price_2'}}]}},
    {line_items:{has_more:true,data:session.line_items.data}},{currency:'eur'},
    {payment_status:'paid'},{status:'complete'},{status:'expired',payment_status:'paid'},{url:null},
  ])('refuses mismatched, paid or incomplete sessions %#',async override=>{
    respond({...session,...override})
    expect(await reconcileCheckout({...input,sessionId:session.id})).toBeNull()
    expect(http).toHaveBeenCalledTimes(1)
  })
  it('recognizes confirmed unpaid expiry and a subscription with no fiscal period',async()=>{
    respond({...session,status:'expired',url:null})
    expect(await reconcileCheckout({...input,sessionId:session.id})).toEqual({id:'cs_local',status:'expired'})
    respond({...session,mode:'subscription',metadata:{...meta,nordklart_fiscal_period_id:undefined,nordklart_checkout_kind:'subscription'}})
    expect(await reconcileCheckout({...input,kind:'subscription',periodId:null,sessionId:session.id})).toMatchObject({url:session.url})
  })
})
