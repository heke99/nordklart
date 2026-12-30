import { beforeEach, expect, it, vi } from 'vitest'
import { skatteverketExtension } from '../index'

const mocks = vi.hoisted(() => ({ receipts: vi.fn(), transition: vi.fn(), update: vi.fn(), set: vi.fn() }))
vi.mock('../lib/agi-client', () => ({ agiGetKvittenser: mocks.receipts }))
vi.mock('@/lib/skatteverket/submission-pipeline', () => ({ transitionTaxSubmission: mocks.transition }))

const original = { arbetsgivare: '165560000167', period: '202604', uuidKvittens: 'old', signeradTid: '2026-05-01T10:00:00Z' }
const corrected = { ...original, uuidKvittens: 'current', signeradTid: '2026-05-09T10:00:00Z' }
const pending = { id: 'agi', salary_run_id: 'run', status: 'pending_signature', is_correction: true, updated_at: '2026-05-09T09:00:00Z' }
beforeEach(() => vi.clearAllMocks())

function poll(receipts: unknown[], declaration: object = pending) {
  mocks.receipts.mockResolvedValue({ ok: true, data: { kvittenser: receipts } })
  const handler = skatteverketExtension.apiRoutes!.find(route => route.path === '/agi/kvittenser')!.handler
  const ctx = {
    userId: 'viewer', companyId: 'company', settings: { set: mocks.set },
    supabase: { from: () => ({
      eq(){ return this }, select(){ return this }, limit(){ return this }, order(){ return this },
      maybeSingle: async () => ({ data: declaration }),
      update(change: unknown){ mocks.update(change); return this },
      single: async () => ({ data: { id: 'agi' } }),
    }) },
  }
  return handler(new Request('http://localhost/agi/kvittenser?arbetsgivare=165560000167&period=202604'), ctx as never)
}

it.each([false, true])('returns only the current correction to the panel, reversed=%s', async reversed => {
  const values = [original, corrected]
  const response = await poll(reversed ? values.reverse() : values)
  expect(response.status).toBe(200)
  expect((await response.json()).data.kvittenser).toEqual([corrected])
  expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ status: 'submitted', kvittensnummer: 'current' }))
  expect(mocks.transition).toHaveBeenCalledOnce()
})
it('keeps a correction pending when no signature can be attributed to it', async () => {
  const response = await poll([original, { ...corrected, signeradTid: undefined },
    { ...corrected, period: '202603' }, { ...corrected, arbetsgivare: 'other' }])
  expect((await response.json()).data.kvittenser).toEqual([])
  expect(mocks.update).not.toHaveBeenCalled()
  expect(mocks.set).not.toHaveBeenCalled()
  expect(mocks.transition).not.toHaveBeenCalled()
})
it('does not choose between two possible signatures', async () => {
  expect((await poll([corrected, { ...corrected, uuidKvittens: 'other' }])).status).toBe(409)
  expect(mocks.update).not.toHaveBeenCalled()
  expect(mocks.transition).not.toHaveBeenCalled()
})
it('can reread a saved receipt after the database timestamp has advanced', async () => {
  const response = await poll([original, corrected], { ...pending, status: 'submitted', kvittensnummer: 'current',
    updated_at: '2026-05-12T10:00:00Z' })
  expect((await response.json()).data.kvittenser).toEqual([corrected])
  expect(mocks.update).not.toHaveBeenCalled()
})
