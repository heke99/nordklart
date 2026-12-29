import { createMockRouteParams } from '@/tests/helpers'
import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockFrom = vi.fn()
const mockAuth = vi.fn()

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn().mockResolvedValue({
    from: (...args: unknown[]) => mockFrom(...args),
    auth: { getUser: () => mockAuth() },
  }),
  createServiceClient: vi.fn(),
}))

vi.mock('@/lib/company/context', () => ({
  requireCompanyId: vi.fn().mockResolvedValue('company-1'),
  getActiveCompanyId: vi.fn().mockResolvedValue('company-1'),
}))

const mockRequireWrite = vi.fn()
vi.mock('@/lib/auth/require-write', () => ({
  requireWritePermission: (...args: unknown[]) => mockRequireWrite(...args),
}))

const mockCheckFeatureAccess = vi.fn()
vi.mock('@/lib/platform/entitlements', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/platform/entitlements')>()
  return {
    ...actual,
    checkFeatureAccess: (...args: unknown[]) => mockCheckFeatureAccess(...args),
  }
})

import { GET } from '../route'
import { GET as download } from '../payment-file/route'
import { POST } from '../mark-paid/route'

function mockChain(result: { data?: unknown; error?: unknown; count?: number }) {
  const chain: Record<string, unknown> = {}
  for (const m of ['select', 'is', 'eq', 'in', 'gte', 'lte', 'limit', 'update', 'single', 'maybeSingle']) {
    chain[m] = vi.fn().mockReturnValue(chain)
  }
  chain.single = vi.fn().mockResolvedValue(result)
  chain.maybeSingle = vi.fn().mockResolvedValue(result)
  chain.then = (resolve: (v: unknown) => void) => resolve(result)
  return chain
}

const url = 'http://localhost/api/skatteverket/tax-payments/2026-04'

beforeEach(() => {
  vi.clearAllMocks()
  mockFrom.mockReset()
  mockRequireWrite.mockResolvedValue({ ok: true })
  mockCheckFeatureAccess.mockResolvedValue({ allowed: true })
})

describe('GET /api/skatteverket/tax-payments/[period]', () => {
  it('returns 401 when not authenticated', async () => {
    mockAuth.mockResolvedValue({ data: { user: null } })

    const response = await GET(new Request(url), createMockRouteParams({ period: '2026-04' }))

    expect(response.status).toBe(401)
  })

  // The gate this route enforced by hand before it moved to withRouteContext.
  // The wrapper must resolve the SAME feature — bookkeeping.core — or the
  // conversion silently opened a paid surface.
  it('returns the feature error when bookkeeping.core is not entitled', async () => {
    mockAuth.mockResolvedValue({ data: { user: { id: 'user-1' } } })
    mockCheckFeatureAccess.mockResolvedValue({ allowed: false, reason: 'not_included' })

    const response = await GET(new Request(url), createMockRouteParams({ period: '2026-04' }))

    expect(response.status).toBeGreaterThanOrEqual(400)
    expect(mockCheckFeatureAccess).toHaveBeenCalledWith(
      expect.anything(),
      'company-1',
      'bookkeeping.core',
    )
  })

  it('rejects a malformed period', async () => {
    mockAuth.mockResolvedValue({ data: { user: { id: 'user-1' } } })

    const response = await GET(new Request(url), createMockRouteParams({ period: 'april' }))

    expect(response.status).toBe(400)
  })

  it('returns null data when the period has no AGI', async () => {
    mockAuth.mockResolvedValue({ data: { user: { id: 'user-1' } } })
    mockFrom.mockReturnValue(mockChain({ data: null, error: null }))

    const response = await GET(new Request(url), createMockRouteParams({ period: '2026-04' }))
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body.data).toBeNull()
  })

  it('distinguishes a read failure from a missing declaration', async () => {
    mockAuth.mockResolvedValue({ data: { user: { id: 'user-1' } } })
    mockFrom.mockReturnValue(mockChain({ data: null, error: { message: 'failed' } }))
    const response = await GET(new Request(url), createMockRouteParams({ period: '2026-04' }))
    expect(response.status).toBe(500)
  })

  it.each([[1, 1000, 200], [2, 1000, 409], [1, 900, 409]])('checks %i payrolls and tax %i before showing payment fields', async (runs, tax, status) => {
    mockAuth.mockResolvedValue({ data: { user: { id: 'user-1' } } })
    mockFrom.mockReset()
      .mockReturnValueOnce(mockChain({data:{salary_run_id:'run', total_tax:1000, total_avgifter:314, tax_paid_at:null,
        employee_count:1, xml_content:paymentXml('202604',1000,314)}}))
      .mockReturnValueOnce(mockChain({count:1,data:[{line_items:[],line_count:[{count:0}],employee:{specification_number:1},tax_withheld:tax,avgifter_rate:0.3142,avgifter_amount:314}]}))
      .mockReturnValueOnce(mockChain({count:1,data:[{id:'run'},{id:'other'}].slice(0,runs)}))
      .mockReturnValueOnce(mockChain({data:{vat_base_over_40m:false}}))

    const response = await GET(new Request(url), createMockRouteParams({ period: '2026-04' }))
    const body = await response.json()

    expect(response.status).toBe(status)
    expect(body.data?.xml_content).toBeUndefined()
    if (status === 200) expect(body.data.total_tax).toBe(1000)
    else expect(body.data).toBeUndefined()
  })
})

describe('POST /api/skatteverket/tax-payments/[period]/mark-paid', () => {
  it('rejects a viewer', async () => {
    mockAuth.mockResolvedValue({ data: { user: { id: 'user-1' } } })
    mockRequireWrite.mockResolvedValue({
      ok: false,
      response: new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403 }),
    })

    const response = await POST(
      new Request(`${url}/mark-paid`, { method: 'POST' }),
      createMockRouteParams({ period: '2026-04' }),
    )

    expect(response.status).toBe(403)
  })

  it('returns 404 when the period has no AGI', async () => {
    mockAuth.mockResolvedValue({ data: { user: { id: 'user-1' } } })
    mockFrom.mockReturnValue(mockChain({ data: null, error: null }))

    const response = await POST(
      new Request(`${url}/mark-paid`, { method: 'POST' }),
      createMockRouteParams({ period: '2026-04' }),
    )

    expect(response.status).toBe(404)
  })

  it.each([
    ['review', 314, false, 409],
    ['booked', 0, false, 409],
    ['booked', 314, true, 500],
  ] as const)('rejects %s, amount %d, read failure %s', async (status, total_avgifter, failed, expected) => {
    mockAuth.mockResolvedValue({ data: { user: { id: 'user-1' } } })
    mockFrom.mockReset().mockReturnValueOnce(mockChain({
      data: failed ? null : { total_tax: 0, total_avgifter, salary_runs: { status, payment_date: '2026-04-25' } },
      error: failed ? { message: 'read failed' } : null,
    }))
    const response = await POST(new Request(url, { method: 'POST' }), createMockRouteParams({ period: '2026-04' }))
    expect(response.status).toBe(expected)
    expect(mockFrom).toHaveBeenCalledTimes(1)
  })

  it.each([[1,true,200],[2,true,409],[1,false,409]])('checks %i runs and unchanged=%s', async (runs, unchanged, status) => {
    mockAuth.mockResolvedValue({ data: { user: { id: 'user-1' } } })
    const stamp = mockChain({data: unchanged ? {id:'agi'} : null})
    mockFrom.mockReset()
      .mockReturnValueOnce(mockChain({data:{id:'agi',total_tax:0,total_avgifter:314,salary_run_id:'run',employee_count:1,
        salary_runs:{status:'booked',payment_date:'2026-04-25'},updated_at:'version',xml_content:paymentXml('202604',0,314)}}))
      .mockReturnValueOnce(mockChain({count:1,data:[{line_items:[],line_count:[{count:0}],employee:{specification_number:1},tax_withheld:0,avgifter_rate:0.3142,avgifter_amount:314}]}))
      .mockReturnValueOnce(mockChain({count:1,data:[{id:'run'},{id:'other'}].slice(0,runs)}))
      .mockReturnValueOnce(stamp)

    const response = await POST(
      new Request(`${url}/mark-paid`, { method: 'POST' }),
      createMockRouteParams({ period: '2026-04' }),
    )
    const body = await response.json()

    expect(response.status).toBe(status)
    if (runs === 2) expect(stamp.update).not.toHaveBeenCalled()
    else expect(stamp.eq).toHaveBeenCalledWith('updated_at','version')
    if (status === 200) expect(body.data.ok).toBe(true)
  })
})

describe('AGI Bankgiro file', () => {
  it.each([
    [6100,'2026-11-01','2026-10','556012-3456',200,'standard'],
    [6100,'2026-11-01','2026-10','556012-3456',200,'absence'],
    [6100,'2026-11-01','2026-10','556012-3456',409,'different'],
    [6300,'2026-11-01','2026-10','556012-3456',409,'standard'],
    [6100,'2026-11-01','2026-10','556123-4567',409,'standard'],
    [6100,'2026-11-12','2026-10','556012-3456',409,'standard'],
    [6100,'2026-12-01','2026-11','556012-3456',409,'standard'],
    [6100,'2026-12-04','2026-11','556012-3456',409,'standard'],
  ] as const)(
    'compares tax %d on %s for %s and %s', async (tax, date, period, org, expected, variant) => {
    mockAuth.mockResolvedValue({ data: { user: { id: 'user-1' } } })
    let xml_content = paymentXml(period.replace('-',''),6100,6500)
    if (variant === 'absence') {
      xml_content += '<gem:Franvarouppgift><gem:AgRegistreradId faltkod="201">165560123456</gem:AgRegistreradId>' +
        '<gem:RedovisningsPeriod faltkod="006">202610</gem:RedovisningsPeriod></gem:Franvarouppgift>'
    }
    if (variant === 'different') xml_content = xml_content
      .replace('<gem:IU><gem:AgRegistreradId faltkod="201">165560123456', '<gem:IU><gem:AgRegistreradId faltkod="201">165561234567')
    const stamp = mockChain({data:{id:'agi'}})
    mockFrom.mockReset()
      .mockReturnValueOnce(mockChain({data:{id:'agi',total_tax:tax,total_avgifter:6500,xml_content,
        salary_run_id:'run',employee_count:1,salary_runs:{status:'booked',payment_date:period+'-25'}}}))
      .mockReturnValueOnce(mockChain({count:1,data:[{line_items:[],line_count:[{count:0}],employee:{specification_number:1},tax_withheld:6300,tax_withheld_override:6100,avgifter_rate:0.3142,
        avgifter_amount:6598.2,avgifter_amount_override:6500}]}))
      .mockReturnValueOnce(mockChain({count:1,data:[{id:'run'}]}))
      .mockReturnValueOnce(mockChain({data:{name:'AB',org_number:org}}))
      .mockReturnValueOnce(mockChain({data:{bankgiro:'991-2346',vat_base_over_40m:false}}))
      .mockReturnValueOnce(stamp)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(date))
    const response = await download(new Request(url), createMockRouteParams({period}))
      .finally(() => vi.useRealTimers())
    if (expected===409) {
      expect(response.status).toBe(409)
      expect(stamp.update).not.toHaveBeenCalled()
      return
    }
    expect(response.status).toBe(200)
    const [,payment,end] = (await response.text()).split(/\r?\n/)
    expect(payment.slice(37,49)).toBe('000001260000')
    expect(payment.slice(12,37)).toBe('0000000000001655601234560')
    expect(payment.slice(49,55)).toBe('261111')
    expect(end).toContain('000001260000')
  })
})

function paymentXml(month:string,tax:number,fees:number) {
  const period = `<gem:RedovisningsPeriod faltkod="006">${month}</gem:RedovisningsPeriod>`
  const employer = '<gem:AgRegistreradId faltkod="201">165560123456</gem:AgRegistreradId>'
  return `<gem:HU>${employer}${period}` +
    (tax ? `<gem:SummaSkatteavdr faltkod="497">${tax}</gem:SummaSkatteavdr>` : '') +
    `<gem:SummaArbAvgSlf faltkod="487">${fees}</gem:SummaArbAvgSlf></gem:HU>` +
    `<gem:IU>${employer}${period}<gem:Specifikationsnummer faltkod="570">1</gem:Specifikationsnummer>` +
    (tax ? `<gem:AvdrPrelSkatt faltkod="001">${tax}</gem:AvdrPrelSkatt>` : '') +
    '</gem:IU>'
}

it.each([[6606, 0], [6607, 0], [6606, 1]])('F100 checks FK487=%i and %i expected lines before LB export', async (fee, lines) => {
  mockAuth.mockResolvedValue({ data: { user: { id: 'user-1' } } })
  const stamp = mockChain({data:{id:'agi'}})
  const xml_content = paymentXml('202610',6308,fee)
    .replace('</gem:IU>', '<gem:KontantErsattningUlagAG faltkod="011">21028</gem:KontantErsattningUlagAG></gem:IU>')
  mockFrom.mockReturnValueOnce(mockChain({data:{
    id:'agi',total_tax:6308,total_avgifter:fee,xml_content,
    salary_run_id:'run',employee_count:1,salary_runs:{status:'booked',payment_date:'2026-10-25'},
  }})).mockReturnValueOnce(mockChain({count:1,data:[{
    line_items:[],line_count:[{count:lines}],employee:{specification_number:1},gross_salary:21028.99,avgifter_basis:21028.99,
    tax_withheld:6308,avgifter_rate:.3142,avgifter_amount:6607.31,
  }]}))
    .mockReturnValueOnce(mockChain({count:1,data:[{id:'run'}]}))
    .mockReturnValueOnce(mockChain({data:{name:'AB',org_number:'556012-3456'}}))
    .mockReturnValueOnce(mockChain({data:{bankgiro:'991-2346',vat_base_over_40m:false}}))
    .mockReturnValueOnce(stamp)
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-01'))
  const response = await download(new Request(url), createMockRouteParams({period:'2026-10'}))
    .finally(() => vi.useRealTimers())
  if(fee===6607 || lines > 0){
    expect(response.status).toBe(409)
    expect(stamp.update).not.toHaveBeenCalled()
  } else {
    expect(response.status).toBe(200)
    const [,payment,end]=(await response.text()).split(/\r?\n/)
    expect(payment.slice(37,49)).toBe('000001291400')
    expect(end).toContain('000001291400')
  }
})
