import { beforeEach, expect, it, vi } from 'vitest'
import { PUT, GET } from '../route'
import { POST as saveExtension, GET as findExtension } from '@/app/api/extensions/[sector]/[slug]/data/route'
import { PATCH as patchExtension } from '@/app/api/extensions/[sector]/[slug]/settings/route'
import { POST as sync } from '@/app/api/company-registry/bolagsverket/sync/route'
import { GET as readSnapshot } from '@/app/api/company-registry/bolagsverket/snapshot/route'
import { listPlatformCompanies } from '@/lib/platform/company-overview'
import { UpdateSettingsSchema } from '@/lib/api/schemas'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase/server', () => ({ createClient: () => db, createServiceClient: () => db }))
vi.mock('@/lib/auth/require-auth', () => ({ requireAuth: () => ({ user: { id: 'u' }, supabase: db }) }))
vi.mock('@/lib/auth/require-write', () => ({ requireWritePermission: () => ({ ok: true }) }))
vi.mock('@/lib/company/context', () => ({ requireCompanyId: () => company, getActiveCompanyId: () => company }))
vi.mock('@/lib/company-registry/provider', () => ({ lookupCompanyAtBolagsverket: () => lookup() }))

let company = 'A'
const lookup = vi.fn()
const db = {
  from: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
  upsert: vi.fn().mockReturnThis(), single: vi.fn(), maybeSingle: vi.fn(), like: vi.fn(),
  insert: vi.fn().mockReturnThis(), update: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
  limit: vi.fn().mockReturnThis(), range: vi.fn().mockReturnThis(), or: vi.fn().mockReturnThis(),
  in: vi.fn().mockReturnThis(),
}
const params = { params: Promise.resolve({ sector: 'general', slug: 'tic' }) }
const request = (body: unknown) => new Request('http://localhost', { method: 'POST', body: JSON.stringify(body) })
beforeEach(() => {
  vi.clearAllMocks()
  db.maybeSingle.mockReset()
  db.single.mockReset()
  company = 'A'
  db.single.mockResolvedValue({ data: { value: {} } })
  db.maybeSingle.mockResolvedValue({ data: null })
  db.like.mockResolvedValue({ data: [] })
})
it('uses the company key for preferences, profiles and settings across workspaces', async () => {
  for (company of ['A', 'B']) {
    const prefs = { visibleKpis: ['cashPosition'], accountOverrides: { cashPosition: ['1930'] } }
    expect((await PUT(request(prefs))).ok).toBe(true)
    db.maybeSingle.mockResolvedValueOnce({ data: { value: prefs } })
    expect((await (await GET()).json()).data).toMatchObject(prefs)
    expect(db.eq).toHaveBeenCalledWith('company_id', company)
    expect((await saveExtension(request({ key: 'company_profile', value: {} }), params)).ok).toBe(true)
    expect((await patchExtension(request({ visible: true }), params)).ok).toBe(true)
    for (const [row, options] of db.upsert.mock.calls.slice(-3)) {
      expect(row.company_id).toBe(company)
      expect(options.onConflict).toBe('company_id,extension_id,key')
    }
  }
  expect(db.upsert).toHaveBeenCalledTimes(6)
})
it.each([null, { visibleKpis: 'x' }, { kpiOrder: ['x'] }, { accountOverrides: { cashPosition: ['193'] } }])('rejects invalid KPI payload %j', async body => {
  expect((await PUT(request(body))).status).toBe(400)
  expect(db.upsert).not.toHaveBeenCalled()
})
it('uses the Swedish suffix and distinguishes zero from an empty monthly amount', () => {
  for (const amount of [null, 0, 123.45]) expect(UpdateSettingsSchema.safeParse({ vat_number: 'SE556012579001', preliminary_tax_monthly: amount }).success).toBe(true)
  for (const vat of ['SE16556012579001', 'SE556012579002']) expect(UpdateSettingsSchema.safeParse({ vat_number: vat }).success).toBe(false)
})
it.each([['company_profile', 'company\\_profile%'], ['company-profile','company-profile%'], ['25%', '25\\%%']])('matches a literal prefix %s', async (prefix, pattern) => {
  await findExtension(new Request('http://localhost?prefix=' + encodeURIComponent(prefix)), params)
  expect(db.like).toHaveBeenCalledWith('key', pattern)
})
it.each(['unavailable', 'missing', 'snapshot', 'lost', 'mismatch', 'success'])('reports only confirmed registry changes for %s', async result => {
  const organizationNumber = '5560125790'
  const value = { company_name: 'Nytt AB' }
  db.maybeSingle.mockResolvedValueOnce({ data: { org_number: organizationNumber } })
    .mockResolvedValueOnce({ data: { company_name: 'Förra AB' } })
    .mockResolvedValueOnce({ data: null })
    .mockResolvedValueOnce({ data: result === 'lost' ? null : result === 'mismatch' ? {} : value })
  lookup.mockResolvedValue({ available: result !== 'unavailable', found: result !== 'missing', company: { organizationNumber, companyName: value.company_name } })
  if (result === 'snapshot') db.single.mockResolvedValueOnce({ error: { message: 'snapshot' } })
  const response = await sync(request({ applySafeFields: true }))
  expect(response.ok).toBe(result === 'success')
  expect(db.insert.mock.calls.at(-1)?.[0].applied_safe_fields).toBe(result === 'success')
})
it('distinguishes a read failure from a missing snapshot', async () => {
  db.maybeSingle.mockResolvedValueOnce({ error: { message: 'interrupted' } })
  expect((await readSnapshot()).status).toBe(500)
  expect(await (await readSnapshot()).json()).toEqual({ snapshot: null })
})
it('filters before pagination and includes issues past the first page of totals', async () => {
  const rows = Array.from({ length: 101 }, (_, i) => ({ id: i, pending_inbox_count: i === 100 ? 1 : 0 }))
  db.range.mockReturnValueOnce(db)
    .mockResolvedValueOnce({ count: 101, data: rows.slice(0, 100) })
    .mockResolvedValueOnce({ count: 101, data: rows.slice(100) })
  db.or.mockReturnValueOnce(db).mockResolvedValueOnce({ count: 1, data: rows.slice(100) })
  const result = await listPlatformCompanies({ accountingStatus: 'issues', q: '556012-5790', page: 1 })
  expect(db.or.mock.calls[0][0]).toContain('org_number.ilike.%5560125790%')
  expect(db.or.mock.calls[1][0]).toContain('pending_inbox_count.gt.0')
  expect(db.order).toHaveBeenCalledWith('id', { ascending: true })
  expect(result).toMatchObject({ count: 1, pages: 1, kpis: { totalCompanies: 101, accountingIssues: 1 } })
})
