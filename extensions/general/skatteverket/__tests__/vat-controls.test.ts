import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExtensionContext } from '@/lib/extensions/types'
import type { SkatteverketCommitServices } from '@/lib/pending-operations/skatteverket-commit'
import { parseVatControls } from '@/lib/skatteverket/vat-controls'
import { skatteverketExtension } from '../index'

const mocks = vi.hoisted(() => ({
  call: vi.fn(), transition: vi.fn(), set: vi.fn(), clear: vi.fn(), context: vi.fn(),
}))
vi.mock('../lib/api-client', async importOriginal => ({
  ...await importOriginal<typeof import('../lib/api-client')>(), skvRequest: mocks.call,
}))
vi.mock('../lib/audit', () => ({ writeSkatteverketAudit: vi.fn() }))
vi.mock('@/lib/extensions/context-factory', () => ({ createExtensionContext: mocks.context }))
vi.mock('@/lib/skatteverket/submission-pipeline', () => ({ transitionTaxSubmission: mocks.transition }))
vi.mock('@/lib/platform/entitlements', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/platform/entitlements')>(),
  checkFeatureAccess: async () => ({allowed:true}),
}))
vi.mock('../lib/declaration-prep', async importOriginal => ({
  ...await importOriginal<typeof import('../lib/declaration-prep')>(),
  // The actual fingerprint and control checks are exercised in vat-prep.test.ts.
  checkVatDeclarationLockBlockers: async () => [],
  buildMomsuppgift: async () => ({
    redovisare:'165560000167', redovisningsperiod:'202605', draftFingerprint:'draft',
    momsuppgift:{summaMoms:750},
  }),
}))

const warning = {kod:'10',status:'WARNING',beskrivning:'Kontrollera beloppet'}
const error = {kod:'49',status:'ERROR',beskrivning:'Beloppen stämmer inte'}
const key = 'submission_202605'
const context = {
  userId:'test', companyId:'company',
  supabase:{from:()=>({
    select(){return this},eq(){return this},maybeSingle:async()=>({data:{role:'owner'}}),
  })},
  settings:{set:mocks.set,clear:mocks.clear,get:vi.fn()},
} as unknown as ExtensionContext
const submit = () => (skatteverketExtension.services as unknown as SkatteverketCommitServices)
  .commitSubmitVatDeclaration(context.supabase,'test','company',{
    period_type:'monthly',year:2026,period:5,draft_fingerprint:'draft',redovisare:'165560000167',
  })
function call(path: string, method='POST'){
  const handler = skatteverketExtension.apiRoutes?.find(r=>r.path==='/declaration/'+path && r.method===method)?.handler
  if(!handler) throw Error(path)
  return handler(new Request(`https://local.test/declaration/${path}?redovisare=165560000167&redovisningsperiod=202605&period_type=monthly&year=2026&period=5`,{
    method,body:method==='POST'?JSON.stringify({periodType:'monthly',year:2026,period:5}):undefined,
  }),context)
}

beforeEach(()=>{
  vi.clearAllMocks()
  mocks.call.mockReset()
  mocks.context.mockReturnValue(context)
  vi.stubEnv('SKATTEVERKET_ENABLED','true')
})
afterEach(()=>{ vi.unstubAllEnvs() })

it.each([
  [{status:'OK'},'OK'], [{resultat:[]},'OK'], [{status:'WARNING'},'WARNING'],
  [{status:'OK',resultat:[warning]},'WARNING'], [{status:'ERROR',resultat:[]},'ERROR'],
  [{status:'WARNING',resultat:[warning,error]},'ERROR'],
] as const)('handles summary and details %j as %s', (kontrollResultat,status)=>{
  expect(parseVatControls({kontrollResultat})).toMatchObject({status})
})
it.each([{},null,{status:'UNKNOWN',resultat:[]},{resultat:null},{resultat:[null]},
  {status:'OK',resultat:[{...error,kod:''}]},{resultat:[{...warning,status:'SHORT'}]},
  {resultat:[{...warning,beskrivning:null}]}])('rejects invalid controls %j',kontrollResultat=>{
  expect(parseVatControls({kontrollResultat})).toBeNull()
})

describe.each(['validate','draft'])('POST /declaration/%s',path=>{
  it.each([
    [{status:'OK',resultat:[]},false],
    [{status:'WARNING',resultat:[warning]},false],
    [{status:'ERROR',resultat:[error]},true],
    [{status:'ERROR'},true],
  ] as const)('preserves the controls %j in history and saved drafts',async (kontrollResultat,failed)=>{
    mocks.call.mockResolvedValueOnce(Response.json({kontrollResultat}))
    const response=await call(path)
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({data:{kontrollResultat}})
    const stored={resultat:[],...kontrollResultat}
    expect(mocks.transition).toHaveBeenCalledWith(context.supabase,expect.objectContaining({
      periodKey:'202605',amount:750,status:failed?'failed':path==='draft'?'sent_to_skatteverket':'prepared',
      payload:{kontrollresultat:stored},
    }))
    if (path==='draft') {
      expect(mocks.set.mock.calls[0][0]).toBe(key)
      expect(JSON.parse(mocks.set.mock.calls[0][1])).toMatchObject({kontrollresultat:stored,draftFingerprint:'draft'})
    } else expect(mocks.set).not.toHaveBeenCalled()
  })
  it.each([{}, {kontrollResultat:{status:'UNKNOWN'}}, {kontrollResultat:{resultat:[{}]}}, null])(
    'does not confirm an incomplete response %j',async data=>{
      mocks.call.mockResolvedValueOnce(data===null?new Response(null,{status:204}):Response.json(data))
      const response=await call(path)
      expect(response.status).toBe(502)
      expect((await response.json()).error).toMatch(/ofullständigt/)
      expect(mocks.transition).not.toHaveBeenCalled()
      expect(mocks.set).not.toHaveBeenCalled()
      if (path==='draft')expect(mocks.clear).toHaveBeenCalledWith(key)
      else expect(mocks.clear).not.toHaveBeenCalled()
    })
})
it.each(['draft','lock'])('still accepts 204 when deleting %s',async path=>{
  mocks.call.mockResolvedValueOnce(new Response(null,{status:204}))
  const response=await call(path,'DELETE')
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({success:true})
})

it.each([[{},502],[{kontrollResultat:{status:'ERROR'}},422],[{kontrollResultat:{status:'OK',resultat:[error]}},422]] as const)(
  'stops before locking after %j in the commit route',async (data,http_status)=>{
    mocks.call.mockResolvedValueOnce(Response.json(data))
    expect(await submit()).toMatchObject({ok:false,http_status})
    expect(mocks.call).toHaveBeenCalledTimes(1)
  })
it('keeps a warning available to the caller after a successful lock',async ()=>{
  const kontrollResultat={status:'WARNING',resultat:[warning]}
  mocks.call.mockResolvedValueOnce(Response.json({kontrollResultat}))
    .mockResolvedValueOnce(Response.json({signeringsLank:'https://local.test/sign'}))
  expect(await submit()).toMatchObject({ok:true,kontrollresultat:kontrollResultat})
  expect(mocks.call).toHaveBeenCalledTimes(2)
})

const signingUrl = 'https://local.test/sign'
it.each([
  {}, {signeringsLank:' '}, {signeringsLank:signingUrl,locked:false},
  {signeringsLank:signingUrl,kontrollResultat:{status:'ERROR'}},
])('does not claim a lock with an incomplete or conflicting response %j',async data=>{
  mocks.call.mockResolvedValueOnce(Response.json(data))
  const response = await call('lock','PUT')
  expect(response.status).toBe(502)
  expect(mocks.set).not.toHaveBeenCalled()
  expect(mocks.transition).not.toHaveBeenCalled()
  mocks.call.mockResolvedValueOnce(Response.json({kontrollResultat:{status:'OK'}}))
    .mockResolvedValueOnce(Response.json(data))
  expect(await submit()).toMatchObject({ok:false,http_status:502})
  expect(mocks.transition.mock.calls.map(([,event])=>event.status)).toEqual(['sent_to_skatteverket'])
})
it('accepts a lock response with a signing link and no repeated control results',async ()=>{
  mocks.call.mockResolvedValueOnce(Response.json({signeringsLank:signingUrl}))
  const response = await call('lock','PUT')
  expect(response.status).toBe(200)
  expect(mocks.transition).toHaveBeenCalledWith(context.supabase,expect.objectContaining({status:'waiting_for_signature'}))
})
