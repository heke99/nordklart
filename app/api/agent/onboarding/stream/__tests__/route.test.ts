import { expect, it, vi } from 'vitest'
import { POST } from '../route'

const db = { from: vi.fn().mockReturnThis(), upsert: vi.fn().mockResolvedValue({ error: null }) }
const configured = vi.fn()
const writeAccess = vi.fn(() => ({ canWrite: true } as { canWrite: boolean } | null))
const select = vi.fn()
const narrative = vi.fn()
const selection = { horizontal_atoms: [], vertical_atoms: [], modifier_atoms: [], verification_questions: [], uncertainty_notes: [] }
vi.mock('@/lib/supabase/server', () => ({ createClient: () => db }))
vi.mock('@/lib/auth/require-auth', () => ({ requireAuth: () => ({ user: { id: 'user' } }) }))
vi.mock('@/lib/company/context', () => ({ getActiveCompanyId: () => 'company' }))
vi.mock('@/lib/access/route-guards', () => ({ getCompanyWriteAccess: () => writeAccess() }))
vi.mock('@/lib/sandbox/guard', () => ({ guardSandbox: () => null }))
vi.mock('@/lib/rate-limits/agent', () => ({ checkAgentRateLimit: () => ({ ok: true }) }))
vi.mock('@/lib/agent/availability', () => ({ isAiConfigured: () => configured() }))
vi.mock('@/lib/agent/composer/inputs', () => ({ gatherComposerInputs: () => ({}), inputsToSourceSignals: () => ({}) }))
vi.mock('@/lib/agent/composer/atom-selection', () => ({ selectAtoms: () => select(), filterRedundantQuestions: () => [] }))
vi.mock('@/lib/agent/composer/narrative', () => ({ writeNarrative: () => narrative() }))
vi.mock('@/lib/agent/composer/fallback', () => ({ fallbackNarrative: () => 'Lokal', fallbackAtomSelection: () => selection }))
vi.mock('@/lib/agent/composer/prewarm', () => ({ preWarmAtomCache: vi.fn() }))
vi.mock('@/lib/agent/composer/client', () => ({ OPUS_MODEL: 'test-selector', HAIKU_MODEL: 'test-narrator' }))
vi.mock('@/lib/agent/composer/tic-fetch', () => ({ ensureTicSnapshot: async () => ({ snapshot: null }) }))

it.each(['disabled', 'configured', 'interrupted'])('records the actual source for each composer stage when %s', async mode => {
  vi.clearAllMocks()
  configured.mockReturnValue(mode !== 'disabled')
  select.mockResolvedValue(selection)
  narrative.mockResolvedValue('Modellsvar')
  if (mode === 'interrupted') narrative.mockRejectedValueOnce(new Error('interrupted'))
  const res = await POST(new Request('http://localhost/api/agent/onboarding/stream', { method: 'POST', body: '{}' }))
  const events = (await res.text()).trim().split('\n').map(line => JSON.parse(line))
  const selector = mode === 'disabled' ? 'local_fallback' : 'test-selector'
  const narrator = mode === 'configured' ? 'test-narrator' : 'local_fallback'
  expect(select).toHaveBeenCalledTimes(mode === 'disabled' ? 0 : 1)
  expect(narrative).toHaveBeenCalledTimes(mode === 'disabled' ? 0 : 1)
  expect(db.upsert.mock.calls[0][0]).toMatchObject({
    composer_model: selector, source_signals: { selection_source: selector, narrative_source: narrator },
  })
  expect(events.find(event => event.step === 'finalize').profile.composer_model).toBe(selector)
})

it('does not build or persist profiles for read-only access', async () => {
  vi.clearAllMocks()
  writeAccess.mockReturnValueOnce(null)
  const res = await POST(new Request('http://localhost/api/agent/onboarding/stream', { method: 'POST', body: '{}' }))
  expect(res.status).toBe(403)
  expect(select).not.toHaveBeenCalled()
  expect(narrative).not.toHaveBeenCalled()
  expect(db.upsert).not.toHaveBeenCalled()
})
