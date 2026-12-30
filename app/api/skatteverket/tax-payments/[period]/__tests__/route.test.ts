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

describe('F100/F101 historical AGI files across Swedish calendar boundaries', () => {
  it.each([
    // Period, request instant, large company, payroll month end, creation,
    // execution, payment deadline, filing deadline, LB allowed, tax and fee overrides, expected öre.
    // April 2020: Good Friday to Easter Monday are not banking days.
    ['2020-03', '2020-04-01T10:00:00Z', false, '2020-03-31', '200401', '200409', '200414', '200414', true, null, null, '000001289800'],
    ['2024-02', '2024-03-01T10:00:00Z', false, '2024-02-29', '240301', '240311', '240312', '240312', true, 6100, null, '000001269800'],
    ['2024-12', '2024-12-31T23:15:00Z', true, '2024-12-31', '250101', '250116', '250117', '250127', true, null, 6500, '000001280000'],
    ['2025-07', '2025-07-31T22:15:00Z', false, '2025-07-31', '250801', '250815', '250818', '250818', true, 6100, 6500, '000001260000'],
    ['2025-07', '2025-07-31T22:15:00Z', true, '2025-07-31', '250801', '250811', '250812', '250826', true, 6100, 6500, '000001260000'],
    ['2025-12', '2025-12-31T23:01:00Z', false, '2025-12-31', '260101', '260116', '260119', '260119', true, 6100, 6500, '000001260000'],
    ['2025-12', '2026-01-16T22:59:59Z', true, '2025-12-31', '260116', '260116', '260119', '260126', true, 6100, 6500, '000001260000'],
    ['2025-12', '2026-01-16T23:00:00Z', true, '2025-12-31', '260117', '260116', '260119', '260126', false, 6100, 6500, '000001260000'],
    ['2024-12', '2026-01-03T10:00:00Z', false, '2024-12-31', '260103', '250116', '250117', '250117', false, 6100, 6500, '000001260000'],
    ['2026-12', '2026-12-31T23:01:00Z', false, '2026-12-31', '270101', '270115', '270118', '270118', false, 6100, 6500, '000001260000'],
  ] as const)('checks period %s at %s large=%s', async (
    period, instant, large, lastDay, created, execution, due, filing, allowed, taxOverride, feeOverride, expectedOre,
  ) => {
    mockAuth.mockResolvedValue({ data: { user: { id: 'user-1' } } })
    const runs = mockChain({ count: 1, data: [{ id: 'run' }] })
    const stamp = mockChain({ data: { id: 'agi' } })
    const tax = taxOverride ?? 6300
    const fees = feeOverride ?? 6598
    const declaration = mockChain({ data: {
      id: 'agi', updated_at: 'version', total_tax: tax, total_avgifter: fees,
      xml_content: paymentXml(period.replace('-', ''), tax, fees),
      salary_run_id: 'run', employee_count: 1, salary_runs: { status: 'booked', payment_date: lastDay },
    } })
    const roster = mockChain({ count: 1, data: [{
      line_items: [], line_count: [{ count: 0 }], employee: { specification_number: 1 },
      tax_withheld: 6300, tax_withheld_override: taxOverride, avgifter_rate: 0.3142,
      avgifter_amount: 6598.2, avgifter_amount_override: feeOverride,
    }] })
    const settings = mockChain({ data: { bankgiro: '991-2346', vat_base_over_40m: large } })
    const endpoint = url.replace('2026-04', period)
    mockFrom.mockReturnValueOnce(declaration).mockReturnValueOnce(roster)
      .mockReturnValueOnce(runs).mockReturnValueOnce(settings)
    const status = await GET(new Request(endpoint), createMockRouteParams({ period }))
    expect(status.status).toBe(200)
    const iso = (day: string) => '20' + day.slice(0, 2) + '-' + day.slice(2, 4) + '-' + day.slice(4)
    expect((await status.json()).data).toMatchObject({
      total_tax: tax, total_avgifter: fees,
      paymentDate: iso(execution), paymentDeadline: iso(due), filingDeadline: iso(filing),
    })
    mockFrom.mockReturnValueOnce(declaration).mockReturnValueOnce(roster)
      .mockReturnValueOnce(runs)
      .mockReturnValueOnce(mockChain({ data: { name: 'AB', org_number: '556012-3456' } }))
      .mockReturnValueOnce(settings)
      .mockReturnValueOnce(stamp)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(instant))
    const response = await download(new Request(endpoint + '/payment-file'), createMockRouteParams({ period }))
      .finally(() => vi.useRealTimers())
    expect(declaration.eq).toHaveBeenCalledWith('period_year', Number(period.slice(0, 4)))
    expect(declaration.eq).toHaveBeenCalledWith('period_month', Number(period.slice(5)))
    expect(runs.gte).toHaveBeenCalledWith('payment_date', period + '-01')
    expect(runs.lte).toHaveBeenCalledWith('payment_date', lastDay)
    if (!allowed) {
      expect(response.status).toBe(409)
      expect(stamp.update).not.toHaveBeenCalled()
      return
    }
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Disposition')).toContain('bg_lb_skatt_' + period + '.txt')
    const [opening, payment, closing] = (await response.text()).split('\r\n')
    expect(opening.slice(44, 50)).toBe(execution)
    expect(payment.slice(49, 55)).toBe(execution)
    expect(payment.slice(37, 49)).toBe(expectedOre)
    expect(closing.slice(20, 32)).toBe(expectedOre)
    expect(opening.slice(12, 18)).toBe(created)
  })
})
