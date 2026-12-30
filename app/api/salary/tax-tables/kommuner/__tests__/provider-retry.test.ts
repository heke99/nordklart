import { afterEach, describe, expect, it, vi } from 'vitest'
import { GET } from '../route'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuth: async () => ({user: {id: 'user-1'}, supabase: {}, error: null}),
}))
vi.mock('@/lib/company/context', () => ({
  getActiveCompanyId: async () => 'company-1',
}))

function row(year: number, rate = '32.700') {
  return { år: String(year), kommun: 'KALMAR', 'summa, exkl. kyrkoavgift': rate }
}

describe('municipality provider through the cached API route', () => {
  afterEach(() => vi.unstubAllGlobals())

  it.each([
    { year: 2026, fault: 'wrong income year', pages: [{offset: 0, resultCount: 1, results: [row(2025)]}] },
    { year: 2027, fault: 'repeated first page', pages: Array(2).fill({offset: 0, resultCount: 1000, results: Array(500).fill(row(2027))}) },
    { year: 2028, fault: 'conflicting tables', pages: [{offset: 0, resultCount: 2, results: [row(2028), row(2028, '34.5')]}] },
    { year: 2029, fault: 'invalid empty results', pages: [{offset: 0, resultCount: 0, results: ''}] },
  ])('does not cache $fault and permits retry', async ({year, pages}) => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    for (const page of pages) fetch.mockResolvedValueOnce(Response.json(page))
    fetch.mockResolvedValueOnce(Response.json({offset: 0, resultCount: 1, results: [row(year)]}))
    const get = () => GET(new Request('http://localhost/api/salary/tax-tables/kommuner?year=' + year), {params: Promise.resolve({})})
    const first = await get()
    expect(first.status).toBe(503)
    expect(await first.text()).toContain('MUNICIPALITIES_UNAVAILABLE')
    for (let i = 0; i < 2; i++) {
      expect(await (await get()).json()).toEqual({data: {year, kommuner: [{kommun:'Kalmar', totalRate:32.7, tableNumber:33}]}})
    }
    expect(fetch).toHaveBeenCalledTimes(pages.length + 1)
  })
})
