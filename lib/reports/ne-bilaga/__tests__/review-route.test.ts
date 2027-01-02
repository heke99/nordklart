import { beforeEach, describe, expect, it, vi } from 'vitest'
import JSZip from 'jszip'
import { GET, POST } from '@/app/api/reports/ne-bilaga/route'
import { NE_REVIEW_KEY } from '../review'
import type { NECompletionInput } from '../completion'
import { validateNESRUSubmission } from '../sru-generator'

// Keep the real access resolver, engine, questionnaire review, calculation,
// audit payload, archive and local SRU validation. Substitute only session
// and database boundaries. No network or authority services are involved.
vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => ({ rpc: access }) }))
vi.mock('@/lib/api/with-route-context', () => ({
  withRouteContext: (_key: string, handler: (...args: unknown[]) => unknown) =>
    (req: Request) => handler(req, {
      supabase: db, companyId: 'company', user: { id: 'user' }, requestId: 'request',
      log: { error: logError, child: () => ({ error: logError }) },
    }),
}))

type Payload = Record<string, unknown>
interface Saved {
  answer: { revision: string; input: NECompletionInput; approved: boolean; source: string }
  requires_review: boolean
}

function initialState() {
  return {
    period: {
      id: 'period', name: '2026', period_start: '2026-01-01', period_end: '2026-12-31',
      is_closed: true, ledger_locked: true, closing_entry_id: '412f7b50-cc1e-462d-985b-60186e3fbb24',
    },
    settings: {
      company_name: 'Östs Åkeri', org_number: '19800101-1231', entity_type: 'enskild_firma', vat_registered: true,
      postal_code: '123 45', city: 'Malmö',
    },
    sums: [
      { account_number: '1930', debit: 100000, credit: 0 },
      { account_number: '3001', debit: 0, credit: 120000 },
      { account_number: '5010', debit: 20000, credit: 0 },
    ],
    saved: null as Saved | null,
    adjustments: [] as Payload[],
    source: 'one_time_purchase',
    canWrite: true,
    unavailable: false,
    rejectSave: false,
    exportUnavailable: false,
    reopenDuringExport: false,
  }
}
let state = initialState()
const logError = vi.fn()
const access = vi.fn((name: string, args: Payload) => {
  expect(name).toBe('resolve_year_end_period_capability_for_user')
  expect(args).toMatchObject({ p_user_id: 'user', p_company_id: 'company' })
  if (state.unavailable) return { error: { code: 'offline' } }
  if (args.p_fiscal_period_id !== state.period.id) return { data: { allowed: false, code: 'YEAR_END_PERIOD_PURCHASE_REQUIRED' } }
  if (args.p_require_write && !state.canWrite) return { data: { allowed: false, code: 'YEAR_END_COMPANY_WRITE_FORBIDDEN' } }
  return { data: { allowed: true, access_source: state.source } }
})
const writes = vi.fn((_table: string, _values: Payload) => undefined)
const reads = vi.fn((_table: string, _scope: Payload) => undefined)
const db = {
  rpc: vi.fn((name: string, args: Payload) => {
    if (name === 'account_period_sums') {
      expect(args).toMatchObject({ p_company_id: 'company', p_fiscal_period_id: 'period',
        p_exclude_source_types: ['year_end', 'year_end_closing'] })
      return { data: state.sums, count: state.sums.length }
    }
    expect(name).toBe('save_ne_review')
    expect(args).toMatchObject({ p_company_id: 'company', p_period_id: 'period' })
    if (state.rejectSave || args.p_expected_review_id !== (state.saved?.answer.revision ?? null)) {
      return { error: { code: '40001' } }
    }
    const answer = structuredClone(args.p_answer) as Saved['answer']
    state.saved = { answer, requires_review: !answer.approved }
    return { data: answer.revision }
  }),
  from: vi.fn((table: string) => {
    const filters: Payload = {}
    const chain = {
      select: () => chain,
      is: () => chain,
      eq: (key: string, value: unknown) => { filters[key] = value; return chain },
      order: () => {
        if (table !== 'tax_declaration_adjustments') return chain
        reads(table, filters)
        return { data: state.adjustments }
      },
      range: () => { reads(table, filters); return { data: [], count: 0 } },
      single: () => {
        reads(table, filters)
        if (table === 'fiscal_periods') return { data: { ...state.period } }
        if (table === 'company_settings') return { data: { ...state.settings } }
        throw new Error('Unexpected read from ' + table)
      },
      maybeSingle: () => {
        reads(table, filters)
        if (table === 'tax_declaration_questionnaire_answers') return { data: structuredClone(state.saved) }
        if (table === 'tax_declaration_projects') return { data: { id: 'project' } }
        if (table === 'tax_declaration_exports') return { data: state.exportUnavailable ? null : { id: 'export' } }
        throw new Error('Unexpected read from ' + table)
      },
      upsert: (values: Payload) => {
        writes(table, values)
        if (state.reopenDuringExport) state.period.ledger_locked = false
        return chain
      },
      insert: (values: Payload) => { writes(table, values); return chain },
      update: (values: Payload) => { writes(table, values); return chain },
      in: () => { reads(table, filters); return { data: null } },
    }
    return chain
  }),
}

const endpoint = 'http://localhost/api/reports/ne-bilaga?'
const context = { params: Promise.resolve({}) }
const get = (query = 'period_id=period') => GET(new Request(endpoint + query), context)
const post = (body: Payload, query = 'period_id=period') => POST(new Request(endpoint + query, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
}), context)
const download = (revision: string) => get('period_id=period&format=sru&review_id=' + revision)
const input: NECompletionInput = {
  businessDescription: 'Åkeri och bud', category: 'full', outsideEEA: false, simplified: true, assisted: false,
  leasedCar: false, ceased: false, reviewed: true, allocationCapital: 0, savedAllocation: 0,
  employerPaidIncome: 0, reserveOpening: 0, expansionOpening: 0, R13: 2000, R14: 1000, R20: -1000,
}

async function current() {
  const response = await get()
  expect(response.status, JSON.stringify(logError.mock.calls)).toBe(200)
  expect(response.headers.get('Cache-Control')).toBe('private, no-store')
  return (await response.json()).data
}

async function approve() {
  const { review } = await current()
  const response = await post({ input, approve: true, basis: review.basis })
  expect(response.status, JSON.stringify(logError.mock.calls)).toBe(200)
  const { data } = await response.json()
  expect(data.review).toMatchObject({ approved: true, stale: false, reviewId: state.saved?.answer.revision })
  expect(data.completion.rows).toMatchObject({ R12: 100000, R43: 25000, R47: 75000, R48: 0 })
  expect(data.taxAnalysis).toMatchObject({ status: 'ready_to_export', blockerCount: 0 })
  return data.review.reviewId as string
}

beforeEach(() => {
  vi.clearAllMocks()
  state = initialState()
})

describe('NE questionnaire and reviewed ZIP', () => {
  it.each(['one_time_purchase', 'feature_entitlement'])('approves and downloads the validated period for %s', async source => {
    state.source = source
    const id = await approve()
    expect(writes).not.toHaveBeenCalled()
    const response = await download(id)
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Disposition')).toBe('attachment; filename="NE_SRU_2026.zip"')
    expect(response.headers.get('Cache-Control')).toBe('private, no-store')
    const zip = await JSZip.loadAsync(await response.arrayBuffer(), { checkCRC32: true })
    expect(Object.keys(zip.files)).toEqual(['INFO.SRU', 'BLANKETTER.SRU'])
    const infoSru = (await zip.file('INFO.SRU')!.async('nodebuffer')).toString('latin1')
    const blanketterSru = (await zip.file('BLANKETTER.SRU')!.async('nodebuffer')).toString('latin1')
    expect(validateNESRUSubmission({ infoSru, blanketterSru, generatedAt: '' }, { requireComplete: true }).errors).toEqual([])
    expect(blanketterSru).toContain('#UPPGIFT 7020 Åkeri och bud\r\n')
    expect(blanketterSru).toContain('#UPPGIFT 7630 75000\r\n')
    expect(reads).toHaveBeenCalledWith('fiscal_periods', { company_id: 'company', id: 'period' })
    expect(reads).toHaveBeenCalledWith('company_settings', { company_id: 'company' })
    expect(reads).toHaveBeenCalledWith('chart_of_accounts', { company_id: 'company' })
    const scope = { company_id: 'company', fiscal_period_id: 'period', declaration_type: 'NE' }
    expect(reads).toHaveBeenCalledWith('tax_declaration_adjustments', scope)
    expect(reads).toHaveBeenCalledWith('tax_declaration_questionnaire_answers', { ...scope, question_key: NE_REVIEW_KEY })
    expect(writes).toHaveBeenCalledWith('tax_declaration_exports', expect.objectContaining({
      ...scope, filename: 'NE_SRU_2026.zip', format: 'sru_zip', blocker_count: 0, exported_by: 'user',
      tax_declaration_project_id: 'project',
    }))
    expect(writes).toHaveBeenCalledWith('tax_declaration_projects', { status: 'exported' })
  })

  it('distinguishes missing answers, drafts and a checked declaration', async () => {
    const first = await current()
    expect(first.review).toMatchObject({ approved: false, stale: false, reviewId: null })
    expect(first.completion.ready).toBe(false)
    expect((await post({ basis: first.review.basis, approve: true, input: { reviewed: true } })).status).toBe(422)
    expect(state.saved).toBeNull()
    const draft = await post({ basis: first.review.basis, approve: false, input: { R14: 500 } })
    expect(draft.status).toBe(200)
    const { data } = await draft.json()
    expect(data.review.approved).toBe(false)
    expect(data.completion.input.R14).toBe(500)
    expect((await download(data.review.reviewId)).status).toBe(409)
    const response = await get('period_id=period&format=sru&allow_draft=1')
    expect(response.headers.get('Content-Disposition')).toContain('_UTKAST.zip')
    const zip = await JSZip.loadAsync(await response.arrayBuffer())
    const text = (await zip.file('BLANKETTER.SRU')!.async('nodebuffer')).toString('latin1')
    expect(text).not.toMatch(/#UPPGIFT (7600|7700|7630|7730) /)
    expect(writes).not.toHaveBeenCalledWith('tax_declaration_projects', { status: 'exported' })
  })

  it('rejects a stale caller, a conflicting database revision, computed rows and unconfirmed approval', async () => {
    const { review } = await current()
    expect((await post({ basis: review.basis, input: { ...input, R47: 100 }, approve: true })).status).toBe(400)
    expect((await post({ basis: review.basis, input: { ...input, reviewed: false }, approve: true })).status).toBe(400)
    expect((await post({ basis: 'b'.repeat(64), input, approve: true })).status).toBe(409)
    state.rejectSave = true
    expect((await post({ basis: review.basis, input, approve: true })).status).toBe(409)
    expect(state.saved).toBeNull()
  })

  it('invalidates an old revision even if the accounting amounts are unchanged', async () => {
    const first = await approve()
    const next = await approve()
    expect(next).not.toBe(first)
    expect((await get('period_id=period&format=sru')).status).toBe(409)
    expect((await download(first)).status).toBe(409)
    expect(writes).not.toHaveBeenCalled()
  })

  it.each(['open', 'unlocked', 'reclosed', 'sender', 'öre', 'adjustment'])('blocks stale data after a change to %s', async change => {
    const revision = await approve()
    if (change === 'open') state.period.is_closed = false
    if (change === 'unlocked') state.period.ledger_locked = false
    if (change === 'reclosed') state.period.closing_entry_id = '78076723-8342-46ee-9afb-1fd72ac342a6'
    if (change === 'sender') state.settings.city = 'Växjö'
    if (change === 'öre') {
      state.sums[0].debit = 100000.01
      state.sums[1].credit = 120000.01
    }
    if (change === 'adjustment') state.adjustments.push({ id: 'a', form: 'NE', field_code: '7601', amount: 25 })
    const read = await current()
    expect(read.review).toMatchObject({ stale: true, approved: false })
    expect(read.completion.input.reviewed).toBe(false)
    expect((await download(revision)).status).toBe(409)
    expect(writes).not.toHaveBeenCalled()
  })

  it('checks the period again before releasing the ZIP', async () => {
    const revision = await approve()
    state.reopenDuringExport = true
    expect((await download(revision)).status).toBe(409)
    expect(writes).not.toHaveBeenCalledWith('tax_declaration_exports', expect.anything())
  })

  it('withholds the ZIP if the export audit entry could not be recorded', async () => {
    const revision = await approve()
    state.exportUnavailable = true
    expect((await download(revision)).status).toBe(503)
    expect(writes).not.toHaveBeenCalledWith('tax_declaration_projects', { status: 'exported' })
  })

  it('requires a period, granted access to that exact period, and a working resolver', async () => {
    const body = { basis: 'a'.repeat(64), input, approve: true }
    expect((await get('')).status).toBe(400)
    expect((await post(body, '')).status).toBe(400)
    expect(access).not.toHaveBeenCalled()
    expect((await get('period_id=other')).status).toBe(403)
    expect((await post(body, 'period_id=other')).status).toBe(403)
    state.unavailable = true
    expect((await get()).status).toBe(503)
    expect((await post(body)).status).toBe(503)
    expect(db.from).not.toHaveBeenCalled()
    expect(db.rpc).not.toHaveBeenCalled()
  })

  it('permits a read-only review but requires write access for approval and both ZIPs', async () => {
    const revision = await approve()
    state.canWrite = false
    const { review } = await current()
    expect(review.canWrite).toBe(false)
    expect((await post({ basis: review.basis, input, approve: true })).status).toBe(403)
    expect((await get('period_id=period&format=sru&allow_draft=1')).status).toBe(403)
    expect((await download(revision)).status).toBe(403)
    expect(writes).not.toHaveBeenCalled()
  })
})
