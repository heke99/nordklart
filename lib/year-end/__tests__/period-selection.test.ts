import { describe, expect, it } from 'vitest'
import { stockholmToday } from '@/lib/dates/stockholm'
import { selectYearEndPeriod, yearEndHref } from '../period-selection'
import { featureForDashboardPath } from '@/lib/navigation/feature-access-routing'

const year = (id: string, closed = false) => ({
  id, period_start: id + '-01-01', period_end: id + '-12-31', is_closed: closed,
})

describe('year-end navigation', () => {
  it('keeps a future purchase and never substitutes another year for an unavailable link', () => {
    const periods = [year('2099'), year('2024')]
    expect(selectYearEndPeriod(periods, '2099', '2026-03-01')?.id).toBe('2099')
    expect(selectYearEndPeriod(periods, '2025', '2026-03-01')).toBeNull()
  })
  it('proposes the oldest open year, including after several previously completed years', () => {
    const periods = [year('2025'), year('2022', true), year('2023', true), year('2024')]
    expect(selectYearEndPeriod(periods, null, '2026-03-01')?.id).toBe('2024')
    expect(selectYearEndPeriod(periods, '2023', '2026-03-01')?.id).toBe('2023')
    expect(selectYearEndPeriod(periods.filter((p) => p.is_closed), null, '2026-03-01')?.id).toBe('2023')
  })
  it.each([
    ['2026-12-30T23:30:00Z', '2026-12-31'],
    ['2026-06-29T22:30:00Z', '2026-06-30'],
  ])('uses the Swedish end date at %s', (instant, expected) => {
    expect(stockholmToday(new Date(instant))).toBe(expected)
  })
  it('opens the purchased report area and keeps period and company in the return link', () => {
    const url = new URL(yearEndHref('p', 'c', true), 'https://example.test')
    expect(featureForDashboardPath(url.pathname)).toBe('year_end.projects')
    expect(yearEndHref(url.searchParams.get('period'), url.searchParams.get('company_id')))
      .toBe('/bookkeeping/year-end?period=p&company_id=c')
  })
})
