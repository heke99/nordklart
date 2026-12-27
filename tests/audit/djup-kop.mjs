import { readFileSync, writeFileSync, unlinkSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
const f='app/api/stripe/webhook/__tests__/route.test.ts'
const test=f.replace('route.test','djup-kop.test')
const prefix=readFileSync(f,'utf8').split("  it('rejects requests")[0]
writeFileSync(test,prefix+`
  it('stops previous base subscription even when replacement payment is still unpaid', async()=>{
    liveBaseSubscriptions=[{external_subscription_id:'sub_old'}]
    const response=await POST(webhookRequest({...completedEvent,data:{object:{
      ...completedEvent.data.object,subscription:'sub_new',payment_status:'unpaid',
      metadata:{...completedEvent.data.object.metadata,nordklart_checkout_kind:'subscription'}
    }}}))
    expect(response.status).toBe(200)
    expect(rpcCalls[0].args.p_payment_status).toBe('unpaid')
    expect(cancelSubscriptionMock).toHaveBeenCalledWith(expect.objectContaining({subscriptionId:'sub_old'}))
  })
  it('marks event processed if cancellation at the provider fails',async()=>{
    liveBaseSubscriptions=[{external_subscription_id:'sub_old'}]
    cancelSubscriptionMock.mockRejectedValueOnce(new Error('synthetic timeout'))
    const response=await POST(webhookRequest({...completedEvent,data:{object:{
      ...completedEvent.data.object,subscription:'sub_new',
      metadata:{...completedEvent.data.object.metadata,nordklart_checkout_kind:'subscription'}
    }}}))
    expect(response.status).toBe(200)
    expect(cancelSubscriptionMock).toHaveBeenCalledOnce()
    expect(eventWrites.at(-1)?.status).toBe('processed')
  })
  it('sends dispute id in the charge field', async()=>{
    await POST(webhookRequest({id:'evt_disp',type:'charge.dispute.created',data:{object:{id:'dp_1',charge:'ch_1',payment_intent:'pi_1'}}}))
    expect(rpcCalls[0].args.p_charge_id).toBe('dp_1')
  })
  it('invoice with subtotal, total, total_taxes and credit applied uses due instead',async()=>{
    const res=await POST(webhookRequest({id:'evt_paid',type:'invoice.paid',data:{object:{
      id:'in_1',status:'paid',subtotal:10000,total:12500,total_taxes:[{amount:2500}],amount_due:7500,amount_paid:7500
    }}}))
    expect(res.status).toBe(200)
    expect(rpcCalls[0].args).toMatchObject({p_amount_total_minor:7500,p_amount_tax_minor:null,p_amount_subtotal_minor:null})
  })
  it('refund without one-time purchase is retried even for a recurring payment fixture',async()=>{
    rpcResult={applied:false,reason:'purchase_not_found'}
    const res=await POST(webhookRequest({id:'evt_refund',type:'refund.created',data:{object:{
      id:'re_1',status:'succeeded',charge:'ch_recurring',payment_intent:'pi_recurring',amount:2500
    }}}))
    expect(res.status).toBe(500)
    expect(eventWrites.at(-1)?.status).toBe('failed')
  })
})
`,{flag:'wx'})
try { execFileSync('node_modules/.bin/vitest',['run','--project','unit','--maxWorkers=1',test],{stdio:'inherit'}) }
finally {unlinkSync(test)}
