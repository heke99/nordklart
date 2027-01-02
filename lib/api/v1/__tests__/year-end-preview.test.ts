import { expect, it, vi } from 'vitest'
import { CorporateTaxReviewError } from '@/lib/core/bookkeeping/year-end-staging'
import { POST } from '@/app/api/v1/companies/[companyId]/fiscal-periods/[id]/year-end/preview/route'

const { access, check, persist } = vi.hoisted(() => ({
  access: vi.fn(), check: vi.fn(), persist: vi.fn(),
}))
vi.mock('@/lib/api/v1/with-api-v1', () => ({
  withApiV1: (_name: string, handler: CallableFunction) => (request: Request, params: unknown) =>
    handler(request, { companyId: 'company', userId: 'actor', supabase: {}, requestId: 'req', log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }, params),
}))
vi.mock('@/lib/api/v1/owns-fiscal-period', () => ({ ownsFiscalPeriod: async () => true }))
vi.mock('@/lib/year-end/access', () => ({ requireYearEndAccess: access }))
vi.mock('@/lib/core/bookkeeping/year-end-service', () => ({
  validateYearEndReadiness: check, previewYearEndClosing: async () => ({ net: 100 }),
}))
vi.mock('@/lib/core/bookkeeping/year-end-staging', () => ({
  persistYearEndPreview: persist, CorporateTaxReviewError: class extends Error {},
}))

it('checks the purchased period and readiness before persisting a reviewable preview', async () => {
  const id = crypto.randomUUID()
  const send = () => POST(new Request('https://localhost/', { method: 'POST' }), { params: Promise.resolve({ id, companyId: 'company' }) })
  access.mockResolvedValueOnce({ allowed: false }).mockResolvedValue({ allowed: true })
  expect((await send()).status).toBe(403)
  expect(access).toHaveBeenCalledWith({}, 'company', 'actor', id, expect.anything())
  expect(check).not.toHaveBeenCalled()
  check.mockResolvedValueOnce({ ready: false, errors: ['locked'] }).mockResolvedValue({ ready: true })
  expect((await send()).status).toBe(409)
  expect(persist).not.toHaveBeenCalled()
  persist.mockRejectedValueOnce(new CorporateTaxReviewError('Stäm av bolagsskatten på 8910.'))
  const conflict = await send()
  expect(conflict.status).toBe(409)
  expect(await conflict.text()).toContain('8910')
  const previewId = crypto.randomUUID()
  persist.mockResolvedValueOnce({ previewId, net: 100 })
  const response = await send()
  expect(response.status).toBe(200)
  expect((await response.json()).data).toMatchObject({ preview_id: previewId, preview: { net: 100 } })
})
