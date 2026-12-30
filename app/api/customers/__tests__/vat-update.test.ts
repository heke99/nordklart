import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PATCH as webPatch, GET as webGet } from '../[id]/route'
import { PATCH as apiPatch, GET as apiGet } from '@/app/api/v1/companies/[companyId]/customers/[id]/route'
import { validateVatNumber } from '@/lib/vat/vies-client'

vi.mock('@/lib/api/with-route-context', () => ({withRouteContext: (_key: string, handler: unknown) => handler}))
vi.mock('@/lib/api/v1/with-api-v1', () => ({withApiV1: (_key: string, handler: unknown) => handler}))
vi.mock('@/lib/vat/vies-client', () => ({validateVatNumber: vi.fn()}))

const id = '11111111-1111-4111-8111-111111111111'
const first = 'DE000000001'
const second = 'DE000000002'
const checked = '2026-03-01T10:00:00Z'
const later = '2026-04-01T10:00:00Z'
const log = {child: () => log, info:vi.fn(), warn:vi.fn(), error:vi.fn()}
type Row = Record<string,unknown>
type Handler = (...args:unknown[])=>Promise<Response>
const vies = vi.mocked(validateVatNumber)
beforeEach(()=>{vies.mockReset()})

// Simulate the VAT reset trigger and generated column from 20261229110000.
// The API writes and GETs run with their own projections over the same row.
function fixture(version:'web'|'v1') {
  const row:Row = {id,company_id:'company',customer_type:'eu_business',vat_number:first,vat_number_validated_at:checked,
    name:'Test',address_line2:'Plan 1',default_payment_terms:30}
  const writes:Row[] = []
  const supabase = {from(table:string) {
    const filters:Row = {}
    let columns='*'
    let patch:Row|undefined
    const query = {
      select(fields='*'){columns=fields;return this},
      update(values:Row){patch=values;return this},
      eq(key:string,value:unknown){filters[key]=value;return this},
      is(key:string,value:null){filters[key]=value;return this},
      order(){return {data:[]}},
      async single(){return query.maybeSingle()},
      async maybeSingle(){
        expect(table).toBe('customers')
        expect(filters).toMatchObject({id,company_id:'company'})
        if (Object.entries(filters).some(([k,v])=>row[k]!==v)) return {data:null,error:null}
        if (patch) {
          expect(patch).not.toHaveProperty('vat_number_validated')
          writes.push(patch)
          const next = {...row,...patch}
          if (next.vat_number!==row.vat_number && next.vat_number_validated_at===row.vat_number_validated_at) {
            next.vat_number_validated_at=null
          }
          Object.assign(row,next)
        }
        const data:Row={...row,vat_number_validated:Boolean(row.vat_number&&row.vat_number_validated_at)}
        return {data:columns==='*'?data:Object.fromEntries(columns.split(',').map(k=>[k.trim(),data[k.trim()]])),error:null}
      },
    }
    return query
  }}
  const ctx = {supabase,companyId:'company',log,requestId:'test'}
  const params={params:Promise.resolve({id,companyId:'company'})}
  const patch = (body:Row,dryRun=false)=>
    ((version==='web'?webPatch:apiPatch) as unknown as Handler)(
      new Request('https://example.invalid/',{method:'PATCH',body:JSON.stringify(body)}),{...ctx,dryRun},params)
  const read = async()=>{
    const res=await ((version==='web'?webGet:apiGet) as unknown as Handler)(new Request('https://example.invalid/'),ctx,params)
    expect(res.status).toBe(200)
    return (await res.json()).data
  }
  return {patch,read,row,writes}
}

describe.each(['web','v1'] as const)('F05 customer fields via %s',version=>{
  it.each([first,second])('distinguishes a VIES outage from a rejected number for %s',async vat_number=>{
    const f=fixture(version)
    vies.mockResolvedValueOnce({valid:false,error:'Otillgänglig'})
    const changes={vat_number,address_line2:'Plan 2',default_payment_terms:0}
    const result=await f.patch(changes)
    expect(result.status).toBe(200)
    const expected={...changes,vat_number_validated:vat_number===first}
    expect((await result.json()).data).toMatchObject(expected)
    expect(await f.read()).toMatchObject(expected)
    expect(f.row.vat_number_validated_at).toBe(vat_number===first?checked:null)
  })

  it('revokes an invalid number and reads a new confirmation back',async()=>{
    const f=fixture(version)
    vies.mockResolvedValueOnce({valid:false,vat_number:first})
    expect((await f.patch({vat_number:first})).status).toBe(200)
    expect((await f.read()).vat_number_validated).toBe(false)
    vies.mockResolvedValueOnce({valid:true,vat_number:second})
    expect((await f.patch({vat_number:second})).status).toBe(200)
    expect(await f.read()).toMatchObject({vat_number:second,vat_number_validated:true})
  })

  it.each([first,second])('rejects stale VIES results after newer verification of %s',async current=>{
    const f=fixture(version)
    vies.mockImplementationOnce(async()=>{
      Object.assign(f.row,{vat_number:current,vat_number_validated_at:later})
      return {valid:false,vat_number:first}
    })
    expect((await f.patch({vat_number:first,address_line2:'Stale'})).status).toBe(409)
    expect(await f.read()).toMatchObject({vat_number:current,vat_number_validated:true,address_line2:'Plan 1'})
    expect(f.row.vat_number_validated_at).toBe(later)
  })
})

it.each([first,second,''])('F05 dry-run previews the status of %s without writing or calling VIES',async vat_number=>{
  const f=fixture('v1')
  const result=await f.patch({vat_number,default_payment_terms:0},true)
  expect((await result.json()).data.preview).toMatchObject({vat_number,default_payment_terms:0,vat_number_validated:vat_number===first})
  expect(f.writes).toEqual([])
  expect(vies).not.toHaveBeenCalled()
  expect(await f.read()).toMatchObject({vat_number:first,default_payment_terms:30,vat_number_validated:true})
})

describe.each(['web','v1'] as const)('F05 secondary customer changes via %s',version=>{
  it('keeps the previous verdict when the lookup throws, and clears it on removal',async()=>{
    const f=fixture(version)
    vies.mockRejectedValueOnce(new Error('offline'))
    expect((await f.patch({vat_number:first})).status).toBe(200)
    expect(f.row.vat_number_validated_at).toBe(checked)
    expect((await f.patch({vat_number:''})).status).toBe(200)
    expect(await f.read()).toMatchObject({vat_number:'',vat_number_validated:false})
    expect(vies).toHaveBeenCalledTimes(1)
  })
  it('accepts a first number where both the previous number and timestamp are null',async()=>{
    const f=fixture(version)
    Object.assign(f.row,{vat_number:null,vat_number_validated_at:null})
    vies.mockResolvedValueOnce({valid:true,vat_number:first})
    expect((await f.patch({vat_number:first})).status).toBe(200)
    expect(await f.read()).toMatchObject({vat_number:first,vat_number_validated:true})
  })
  it('preserves omitted fields on a partial PATCH and skips VIES',async()=>{
    const f=fixture(version)
    expect((await f.patch({default_payment_terms:0,address_line2:'Plan 2'})).status).toBe(200)
    expect(await f.read()).toMatchObject({default_payment_terms:0,address_line2:'Plan 2',vat_number:first,vat_number_validated:true})
    expect(vies).not.toHaveBeenCalled()
  })
})
