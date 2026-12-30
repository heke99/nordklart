/**
 * Integration tests for the v1 reports + imports surface (Phase 5 PR-3).
 *
 * Most report routes are thin wrappers over `lib/reports/*` generators —
 * the lib functions have their own unit tests, so these specs focus on
 * the route-layer contract: auth / scope, period_id validation, the
 * shared `loadPeriodFromQuery` helper, and the safeGenerate error path.
 *
 * Imports are tested for multipart parsing + operation-id response shape;
 * the actual SIE / bank-file lib behavior is covered elsewhere.
 */

import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

beforeAll(() => {
  if (process.env.NODE_ENV !== 'test') {
    throw new Error(
      `reports route tests require NODE_ENV=test (got ${process.env.NODE_ENV ?? 'undefined'})`,
    )
  }
  process.env.NEXT_PUBLIC_SUPABASE_URL ||= 'http://localhost:54321'
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= 'test-anon-key'
})

vi.mock('@/lib/auth/api-keys', async () => {
  const actual = await vi.importActual<typeof import('@/lib/auth/api-keys')>('@/lib/auth/api-keys')
  return {
    ...actual,
    validateApiKey: vi.fn(),
    createServiceClientNoCookies: vi.fn(),
  }
})

vi.mock('@supabase/supabase-js', async () => {
  const actual = await vi.importActual<typeof import('@supabase/supabase-js')>('@supabase/supabase-js')
  return { ...actual, createClient: vi.fn().mockReturnValue({}) }
})

const mocks = vi.hoisted(() => ({
  generateBalanceSheet: vi.fn(),
  generateTrialBalance: vi.fn(),
  generateIncomeStatement: vi.fn(),
  generateSIEExport: vi.fn(),
  calculateVatDeclaration: vi.fn(),
}))

vi.mock('@/lib/reports/balance-sheet', () => ({
  generateBalanceSheet: mocks.generateBalanceSheet,
}))
vi.mock('@/lib/reports/trial-balance', () => ({
  generateTrialBalance: mocks.generateTrialBalance,
}))
vi.mock('@/lib/reports/income-statement', () => ({
  generateIncomeStatement: mocks.generateIncomeStatement,
}))
// Keep the real encodeSieToPc8 (I20: the response bytes must BE CP437)
// while mocking the expensive generator.
vi.mock('@/lib/reports/sie-export', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/reports/sie-export')>()
  return {
    ...actual,
    generateSIEExport: mocks.generateSIEExport,
  }
})
vi.mock('@/lib/reports/vat-declaration', () => ({
  calculateVatDeclaration: mocks.calculateVatDeclaration,
  VatFiscalPeriodNotFound: class extends Error {},
}))

import { validateApiKey, createServiceClientNoCookies } from '@/lib/auth/api-keys'
import { getEndpoint, generateOpenApiSpec } from '@/lib/api/v1/registry'
import { reportResponses } from '@/lib/api/v1/report-contracts'
import { COOKBOOK_VAT_DECLARATION_MD } from '@/lib/docs/content/cookbook/file-vat-declaration'
import { VatFiscalPeriodNotFound } from '@/lib/reports/vat-declaration'
import { GET as balanceSheet } from '../balance-sheet/route'
import { GET as trialBalance } from '../trial-balance/route'
import { GET as incomeStatement } from '../income-statement/route'
import { GET as sieExport } from '../sie-export/route'
import { GET as vatDeclaration } from '../vat-declaration/route'

const mockValidate = validateApiKey as ReturnType<typeof vi.fn>
const mockServiceClient = createServiceClientNoCookies as ReturnType<typeof vi.fn>

interface TableResp {
  data?: unknown
  error?: unknown
  count?: number | null
}

function makeFlexibleSupabase(byTable: Record<string, TableResp | TableResp[]>) {
  const queues = new Map<string, TableResp[]>()
  for (const [t, val] of Object.entries(byTable)) {
    queues.set(t, Array.isArray(val) ? [...val] : [val])
  }
  const buildChain = (table: string): unknown => {
    const handler: ProxyHandler<object> = {
      get(_t, prop) {
        if (prop === 'then') {
          return (resolve: (v: unknown) => void) => {
            const q = queues.get(table)
            const next = q && q.length > 1 ? q.shift()! : (q?.[0] ?? { data: null, error: null })
            resolve(next)
          }
        }
        return (..._args: unknown[]) => buildChain(table)
      },
    }
    return new Proxy({}, handler)
  }
  return { from: vi.fn((table: string) => buildChain(table)) }
}

const COMPANY_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const PERIOD_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

function makeReq(url: string): Request {
  return new Request(url, {
    headers: { Authorization: 'Bearer test-fixture-not-a-real-key' },
  })
}

function companyParams(companyId: string) {
  return { params: Promise.resolve({ companyId }) }
}

beforeEach(() => {
  vi.clearAllMocks()
  mockValidate.mockResolvedValue({
    userId: 'user-1',
    companyId: COMPANY_ID,
    apiKeyId: 'ak_1',
    apiKeyName: 'CI key',
    scopes: ['reports:read'],
    mode: 'live',
  })
})

describe('GET /reports/trial-balance', () => {
  it('returns 400 VALIDATION_ERROR when period_id is missing', async () => {
    mockServiceClient.mockReturnValue(
      makeFlexibleSupabase({
        company_members: { data: { company_id: COMPANY_ID, role: 'owner' }, error: null },
      }),
    )

    const res = await trialBalance(
      makeReq(`https://x.test/api/v1/companies/${COMPANY_ID}/reports/trial-balance`),
      companyParams(COMPANY_ID),
    )

    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error.code).toBe('VALIDATION_ERROR')
    expect(body.error.details.field).toBe('period_id')
    expect(mocks.generateTrialBalance).not.toHaveBeenCalled()
  })

  it('returns 400 VALIDATION_ERROR when period_id is not a UUID', async () => {
    mockServiceClient.mockReturnValue(
      makeFlexibleSupabase({
        company_members: { data: { company_id: COMPANY_ID, role: 'owner' }, error: null },
      }),
    )

    const res = await trialBalance(
      makeReq(
        `https://x.test/api/v1/companies/${COMPANY_ID}/reports/trial-balance?period_id=not-a-uuid`,
      ),
      companyParams(COMPANY_ID),
    )

    expect(res.status).toBe(400)
    expect(mocks.generateTrialBalance).not.toHaveBeenCalled()
  })

  it('returns 404 NOT_FOUND when the period belongs to another company', async () => {
    mockServiceClient.mockReturnValue(
      makeFlexibleSupabase({
        company_members: { data: { company_id: COMPANY_ID, role: 'owner' }, error: null },
        fiscal_periods: { data: null, error: null },
      }),
    )

    const res = await trialBalance(
      makeReq(
        `https://x.test/api/v1/companies/${COMPANY_ID}/reports/trial-balance?period_id=${PERIOD_ID}`,
      ),
      companyParams(COMPANY_ID),
    )

    expect(res.status).toBe(404)
    expect(mocks.generateTrialBalance).not.toHaveBeenCalled()
  })

  it('returns the trial-balance from the generator on the happy path', async () => {
    mockServiceClient.mockReturnValue(
      makeFlexibleSupabase({
        company_members: { data: { company_id: COMPANY_ID, role: 'owner' }, error: null },
        fiscal_periods: {
          data: {
            id: PERIOD_ID,
            period_start: '2026-01-01',
            period_end: '2026-12-31',
            is_closed: false,
            locked_at: null,
          },
          error: null,
        },
      }),
    )
    mocks.generateTrialBalance.mockResolvedValue({
      rows: [],
      totalDebit: 0,
      totalCredit: 0,
      isBalanced: true,
    })

    const res = await trialBalance(
      makeReq(
        `https://x.test/api/v1/companies/${COMPANY_ID}/reports/trial-balance?period_id=${PERIOD_ID}`,
      ),
      companyParams(COMPANY_ID),
    )

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.data.isBalanced).toBe(true)
    expect(mocks.generateTrialBalance).toHaveBeenCalledOnce()
  })

  it('surfaces REPORT_GENERATION_FAILED when the lib throws', async () => {
    mockServiceClient.mockReturnValue(
      makeFlexibleSupabase({
        company_members: { data: { company_id: COMPANY_ID, role: 'owner' }, error: null },
        fiscal_periods: {
          data: {
            id: PERIOD_ID,
            period_start: '2026-01-01',
            period_end: '2026-12-31',
            is_closed: false,
            locked_at: null,
          },
          error: null,
        },
      }),
    )
    mocks.generateTrialBalance.mockRejectedValue(new Error('lib crash'))

    const res = await trialBalance(
      makeReq(
        `https://x.test/api/v1/companies/${COMPANY_ID}/reports/trial-balance?period_id=${PERIOD_ID}`,
      ),
      companyParams(COMPANY_ID),
    )

    expect(res.status).toBe(500)
    const body = await res.json()
    expect(body.error.code).toBe('REPORT_GENERATION_FAILED')
  })

  it('rejects keys without reports:read scope', async () => {
    mockValidate.mockResolvedValue({
      userId: 'user-1',
      companyId: COMPANY_ID,
      apiKeyId: 'ak_1',
      apiKeyName: 'wrong scope',
      scopes: ['invoices:read'],
      mode: 'live',
    })
    mockServiceClient.mockReturnValue(makeFlexibleSupabase({}))

    const res = await trialBalance(
      makeReq(
        `https://x.test/api/v1/companies/${COMPANY_ID}/reports/trial-balance?period_id=${PERIOD_ID}`,
      ),
      companyParams(COMPANY_ID),
    )

    expect(res.status).toBe(403)
  })
})

describe('GET /reports/balance-sheet', () => {
  it('enriches the generator result with period dates', async () => {
    mockServiceClient.mockReturnValue(
      makeFlexibleSupabase({
        company_members: { data: { company_id: COMPANY_ID, role: 'owner' }, error: null },
        fiscal_periods: {
          data: {
            id: PERIOD_ID,
            period_start: '2026-01-01',
            period_end: '2026-12-31',
            is_closed: false,
            locked_at: null,
          },
          error: null,
        },
      }),
    )
    mocks.generateBalanceSheet.mockResolvedValue({ sections: [], totals: {} })

    const res = await balanceSheet(
      makeReq(
        `https://x.test/api/v1/companies/${COMPANY_ID}/reports/balance-sheet?period_id=${PERIOD_ID}`,
      ),
      companyParams(COMPANY_ID),
    )

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.data.period).toEqual({ start: '2026-01-01', end: '2026-12-31' })
  })
})

describe('GET /reports/income-statement', () => {
  it('enriches the generator result with period dates', async () => {
    mockServiceClient.mockReturnValue(
      makeFlexibleSupabase({
        company_members: { data: { company_id: COMPANY_ID, role: 'owner' }, error: null },
        fiscal_periods: {
          data: {
            id: PERIOD_ID,
            period_start: '2026-01-01',
            period_end: '2026-12-31',
            is_closed: false,
            locked_at: null,
          },
          error: null,
        },
      }),
    )
    mocks.generateIncomeStatement.mockResolvedValue({ sections: [], grossMargin: 0, netResult: 0 })

    const res = await incomeStatement(
      makeReq(
        `https://x.test/api/v1/companies/${COMPANY_ID}/reports/income-statement?period_id=${PERIOD_ID}`,
      ),
      companyParams(COMPANY_ID),
    )

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.data.period).toEqual({ start: '2026-01-01', end: '2026-12-31' })
  })
})

describe('GET /reports/sie-export', () => {
  it('reports a retryable conflict when the SIE source changes', async () => {
    mockServiceClient.mockReturnValue(
      makeFlexibleSupabase({
        company_members: { data: { company_id: COMPANY_ID, role: 'owner' }, error: null },
        fiscal_periods: {
          data: {
            id: PERIOD_ID,
            period_start: '2026-01-01',
            period_end: '2026-12-31',
            is_closed: false,
            locked_at: null,
          },
          error: null,
        },
        company_settings: {
          data: { company_name: 'Test AB', org_number: '5566778899' },
          error: null,
        },
      }),
    )
    const { SieExportConflict } = await import('@/lib/reports/sie-conflict')
    mocks.generateSIEExport.mockRejectedValueOnce(new SieExportConflict())
    const res = await sieExport(
      makeReq(
        `https://x.test/api/v1/companies/${COMPANY_ID}/reports/sie-export?period_id=${PERIOD_ID}`,
      ),
      companyParams(COMPANY_ID),
    )

    expect(res.status).toBe(409)
    expect(await res.text()).toContain('SIE_EXPORT_CHANGED')
    expect(res.headers.has('Content-Disposition')).toBe(false)
  })

  it('returns CP437-encoded SIE bytes with octet-stream Content-Type + attachment Content-Disposition (I20)', async () => {
    mockServiceClient.mockReturnValue(
      makeFlexibleSupabase({
        company_members: { data: { company_id: COMPANY_ID, role: 'owner' }, error: null },
        fiscal_periods: {
          data: {
            id: PERIOD_ID,
            period_start: '2026-01-01',
            period_end: '2026-12-31',
            is_closed: false,
            locked_at: null,
          },
          error: null,
        },
        company_settings: {
          data: { company_name: 'Test AB', org_number: '5566778899' },
          error: null,
        },
      }),
    )
    mocks.generateSIEExport.mockResolvedValue('#FLAGGA 0\n#FNAMN "Söder AB"\n')

    const res = await sieExport(
      makeReq(
        `https://x.test/api/v1/companies/${COMPANY_ID}/reports/sie-export?period_id=${PERIOD_ID}`,
      ),
      companyParams(COMPANY_ID),
    )

    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toMatch(/application\/octet-stream/)
    expect(res.headers.get('Content-Disposition')).toMatch(/attachment.*\.se/)
    const bytes = new Uint8Array(await res.arrayBuffer())
    const ascii = Buffer.from(bytes).toString('latin1')
    expect(ascii).toContain('#FLAGGA')
    // 'ö' must be the CP437 byte 0x94, not UTF-8 (0xC3 0xB6).
    expect(bytes).toContain(0x94)
    expect(ascii).not.toContain('\u00c3')
  })
})

describe('GET /reports/vat-declaration', () => {
  const path = '/api/v1/companies/:companyId/reports/vat-declaration'
  const get = (query: string) => vatDeclaration(
    makeReq('https://x.test' + path.replace(':companyId', COMPANY_ID) + '?' + query),
    companyParams(COMPANY_ID),
  )

  beforeEach(() => {
    mockServiceClient.mockReturnValue(makeFlexibleSupabase({
      company_members: { data: { company_id: COMPANY_ID, role: 'owner' }, error: null },
    }))
  })

  it('documents the optional UUID and valid numeric response using the real wire schema', () => {
    const operation = generateOpenApiSpec('https://x.test').paths[path.replace(':companyId', '{companyId}')].get
    expect(operation).toMatchObject({
      parameters: expect.arrayContaining([expect.objectContaining({
        name: 'fiscal_period_id', in: 'query', required: false, schema: expect.objectContaining({ format: 'uuid' }),
      })]),
    })
    const example = getEndpoint('GET', path)!.example.response
    expect(reportResponses['vat-declaration'].parse(example.data)).toEqual(example.data)
    const sample = COOKBOOK_VAT_DECLARATION_MD.split('```json')[1].split('```')[0]
    expect(example).toMatchObject(JSON.parse(sample))
  })

  it.each([
    'period_type=yearly&year=2026&period=1&fiscal_period_id=',
    'period_type=yearly&year=2026&period=1&fiscal_period_id=oops',
    'period_type=monthly&year=2026&period=1&fiscal_period_id=' + PERIOD_ID,
    'period_type=quarterly&year=2026&period=1&fiscal_period_id=' + PERIOD_ID,
    'period_type=quarterly&year=2026&period=5',
    'period_type=yearly&year=2026&period=2',
    'period_type=yearly&year=2.026e3&period=1',
    'period_type=monthly&year=2026&period=2026-04',
  ])('refuses invalid period selection %s', async query => {
    expect((await get(query)).status).toBe(400)
    expect(mocks.calculateVatDeclaration).not.toHaveBeenCalled()
  })

  it('passes the fiscal ID through and checks the actual end year of the declaration', async () => {
    const period = { type: 'yearly', year: 2026, period: 1, start: '2025-07-01', end: '2026-06-30' }
    mocks.calculateVatDeclaration.mockResolvedValue({ period })
    const query = 'period_type=yearly&year=2026&period=1&accounting_method=cash&fiscal_period_id=' + PERIOD_ID
    const response = await get(query)
    expect(response.status).toBe(200)
    expect((await response.json()).data.period).toEqual(period)
    expect(mocks.calculateVatDeclaration).toHaveBeenCalledWith(
      expect.anything(), COMPANY_ID, 'yearly', 2026, 1, 'cash', { fiscalPeriodId: PERIOD_ID },
    )
    expect((await get(query.replace('2026', '2025'))).status).toBe(400)
  })

  it('distinguishes a missing year from a database error and never retries with a calendar year', async () => {
    const query = 'period_type=yearly&year=2026&period=1&fiscal_period_id=' + PERIOD_ID
    mocks.calculateVatDeclaration.mockRejectedValueOnce(new VatFiscalPeriodNotFound())
      .mockRejectedValueOnce(new Error('database unavailable'))
    expect((await get(query)).status).toBe(404)
    const failed = await get(query)
    expect(failed.status).toBe(500)
    expect((await failed.json()).error.code).toBe('REPORT_GENERATION_FAILED')
    expect(mocks.calculateVatDeclaration).toHaveBeenCalledTimes(2)
  })

  it('rejects missing required period_type/year/period', async () => {
    const res = await get('')
    expect(res.status).toBe(400)
    expect((await res.json()).error.code).toBe('VALIDATION_ERROR')
    expect(mocks.calculateVatDeclaration).not.toHaveBeenCalled()
  })

  it('rejects out-of-range period_type', async () => {
    expect((await get('period_type=biennial&year=2026&period=1')).status).toBe(400)
  })

  it('accepts both monthly and annual queries copied from the cookbook', async () => {
    const calls = [...COOKBOOK_VAT_DECLARATION_MD.matchAll(/reports\/vat-declaration\?([^"]+)"/g)]
    expect(calls).toHaveLength(2)
    const monthly = getEndpoint('GET', path)!.example.response.data
    mocks.calculateVatDeclaration.mockResolvedValueOnce(monthly)
      .mockResolvedValueOnce({ period: { start: '2025-07-01', end: '2026-06-30' } })
    const response = await get(calls[0][1])
    expect(response.status).toBe(200)
    expect((await response.json()).data).toEqual(monthly)
    expect(mocks.calculateVatDeclaration).toHaveBeenCalledWith(
      expect.anything(), COMPANY_ID, 'monthly', 2026, 4, undefined, { fiscalPeriodId: undefined },
    )
    expect((await get(calls[1][1].replace('$FISCAL_PERIOD_ID', PERIOD_ID))).status).toBe(200)
    expect(mocks.calculateVatDeclaration).toHaveBeenLastCalledWith(
      expect.anything(), COMPANY_ID, 'yearly', 2026, 1, undefined, { fiscalPeriodId: PERIOD_ID },
    )
  })
})
