import { describe, it, expect, vi } from 'vitest'
import { POST } from '../route'
import { emptyRouteParams, createMockRequest } from '@/tests/helpers'

const { insert } = vi.hoisted(() => ({ insert: vi.fn() }))
vi.mock('@/lib/auth/require-write', () => ({ requireWritePermission: async () => ({ ok:true }) }))
vi.mock('@/lib/api/with-route-context', () => ({
  withRouteContext: (_key: string, handler: (request: Request,ctx: unknown)=>Promise<Response>) =>
    (request:Request) => handler(request, {
      companyId:'company',user:{id:'user'},supabase:{from:()=>({ insert })},
    }),
}))

describe('mapping rule thresholds', () => {
  const base = { rule_name:'Test',rule_type:'merchant_name',merchant_pattern:'demo',debit_account:'5010',credit_account:'1930' }
  const submit = (limits: object) => POST(createMockRequest('/api/bookkeeping/mapping-rules',
    { method:'POST', body:{...base,...limits} }),emptyRouteParams())

  it.each([
    [{ priority:0,confidence_score:0,amount_min:0,amount_max:0 },{ priority:0,confidence_score:0,amount_min:0,amount_max:0 }],
    [{},{ priority:10,confidence_score:0.9,amount_min:null,amount_max:null }],
  ])('preserves explicit zero and defaults only missing values',async (limits,expected) => {
    insert.mockImplementation((row: unknown) => ({select:()=>({single:()=>({data:row})})}))
    const response = await submit(limits)
    expect(response.status).toBe(200)
    expect(insert).toHaveBeenLastCalledWith(expect.objectContaining(expected))
  })

  it.each([{amount_min:-1},{amount_max:-1},{amount_min:1,amount_max:0}])('rejects invalid absolute limits',async limits=>{
    expect((await submit(limits)).status).toBe(400)
  })
})
