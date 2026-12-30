import { stockholmToday } from '@/lib/dates/stockholm'

type Period = { id: string; period_start: string; period_end: string; is_closed: boolean }

/** An explicit URL may be unavailable, but it never silently opens a different year. */
export function selectYearEndPeriod<T extends Period>(
  periods: T[], requested: string | null, today = stockholmToday(),
): T | null {
  if (requested !== null) return periods.find((p) => p.id === requested) ?? null
  const sorted = [...periods].sort((a, b) => a.period_start.localeCompare(b.period_start))
  return sorted.find((p) => !p.is_closed && p.period_end <= today)
    ?? sorted.find((p) => !p.is_closed)
    ?? sorted.at(-1)
    ?? null
}

export function yearEndHref(period: string | null, companyId?: string | null, reports = false) {
  const params = new URLSearchParams()
  if (period) params.set('period', period)
  if (companyId) params.set('company_id', companyId)
  return `/bookkeeping/year-end${reports ? '/reports' : ''}${params.size ? '?' + params : ''}`
}
