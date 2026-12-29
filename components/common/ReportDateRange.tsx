'use client'

import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useCompany } from '@/contexts/CompanyContext'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { stockholmToday as todayIso } from '@/lib/dates/stockholm'
import { parseReportDateRange } from '@/lib/reports/date-range'
import { cn } from '@/lib/utils'

export type DateRangeValue = {
  /** Inclusive lower bound. ISO YYYY-MM-DD. `undefined` = period start. */
  fromDate?: string
  /** Inclusive upper bound. ISO YYYY-MM-DD. `undefined` = period end. */
  toDate?: string
}

type Preset = 'full_year' | 'ytd' | 'this_month' | 'last_month' | 'this_quarter' | 'custom'

interface Props {
  /** Selected fiscal period — bounds the range. */
  periodStart: string
  periodEnd: string
  value: DateRangeValue
  onChange: (next: DateRangeValue) => void
  className?: string
}

const STORAGE_KEY_PREFIX = 'Nordklart:report-range-preset:'

const PRESETS: Preset[] = ['full_year', 'ytd', 'this_month', 'last_month', 'this_quarter', 'custom']

function clampToPeriod(date: string, periodStart: string, periodEnd: string): string {
  if (date < periodStart) return periodStart
  if (date > periodEnd) return periodEnd
  return date
}

/**
 * Resolve a preset to a concrete range inside the fiscal period.
 *
 * Endpoints are always clamped to the period — e.g. "this month" outside the
 * period collapses to a zero-width range at whichever boundary you're nearest.
 * `full_year` returns `{}` so the API call omits the params entirely and the
 * report falls back to its full-period default (preserves cache parity with
 * the pre-feature behaviour).
 */
function resolvePreset(
  preset: Preset,
  periodStart: string,
  periodEnd: string,
  reference: string,
): DateRangeValue {
  if (preset === 'full_year') return {}
  if (preset === 'custom') return {}

  if (preset === 'ytd') {
    const to = clampToPeriod(reference, periodStart, periodEnd)
    return { fromDate: periodStart, toDate: to }
  }

  const ref = new Date(reference + 'T12:00:00')
  // Same UTC pitfall as todayIso(): Date.toISOString() returns UTC, so a
  // local Date constructed via `new Date(y, m, d)` round-trips to the wrong
  // calendar day in any timezone west of UTC. Use the local components.
  const toLocalIso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  if (preset === 'this_month') {
    const y = ref.getFullYear()
    const m = ref.getMonth()
    const start = `${y}-${String(m + 1).padStart(2, '0')}-01`
    const end = toLocalIso(new Date(y, m + 1, 0))
    return {
      fromDate: clampToPeriod(start, periodStart, periodEnd),
      toDate: clampToPeriod(end, periodStart, periodEnd),
    }
  }
  if (preset === 'last_month') {
    const y = ref.getFullYear()
    const m = ref.getMonth() - 1
    const start = toLocalIso(new Date(y, m, 1))
    const end = toLocalIso(new Date(y, m + 1, 0))
    return {
      fromDate: clampToPeriod(start, periodStart, periodEnd),
      toDate: clampToPeriod(end, periodStart, periodEnd),
    }
  }
  if (preset === 'this_quarter') {
    const y = ref.getFullYear()
    const q = Math.floor(ref.getMonth() / 3)
    const start = `${y}-${String(q * 3 + 1).padStart(2, '0')}-01`
    const end = toLocalIso(new Date(y, q * 3 + 3, 0))
    return {
      fromDate: clampToPeriod(start, periodStart, periodEnd),
      toDate: clampToPeriod(end, periodStart, periodEnd),
    }
  }
  return {}
}

/**
 * Date-range picker for the resultat-/balansrapport family.
 *
 * Default = "Hittills i år" (YTD) which matches Fortnox/Visma. A "Hela året"
 * preset clears the range entirely so the API falls back to full-period
 * behaviour. Custom range is clamped to the fiscal period — cross-year
 * ranges are out of scope.
 */
export function ReportDateRange({
  periodStart,
  periodEnd,
  value,
  onChange,
  className,
}: Props) {
  const t = useTranslations('reports')
  const { company } = useCompany()
  // Extracted so the memoized callback depends on the primitive id — the
  // compiler otherwise infers the whole `company` object as the dependency.
  const companyId = company?.id
  const inputId = useId()
  const invalidOrder = Boolean(value.fromDate && value.toDate && value.fromDate > value.toDate)
  const errorId = inputId + '-error'
  const customKey = `${STORAGE_KEY_PREFIX}${companyId}:${periodStart}:${periodEnd}`
  const [preset, setPreset] = useState<Preset>('ytd')

  // Restore last-used preset per company, then resolve it against the
  // current fiscal period. The period selector lives upstream — when it
  // changes, we re-resolve so the dates always sit inside the visible year.
  useEffect(() => {
    if (!companyId || typeof window === 'undefined') return
    // Defer to the next macrotask so the synchronous setState does not run
    // directly within the effect body.
    const timer = setTimeout(() => {
      const stored = window.localStorage.getItem(STORAGE_KEY_PREFIX + companyId) as Preset | null
      const initial: Preset = stored && PRESETS.includes(stored) ? stored : 'ytd'
      if (initial === 'custom') {
        const saved = new URLSearchParams(window.localStorage.getItem(customKey) ?? '')
        const parsed = parseReportDateRange(saved, { period_start: periodStart, period_end: periodEnd })
        if (parsed.ok && (parsed.range.fromDate || parsed.range.toDate)) {
          setPreset('custom')
          onChange(parsed.range)
          return
        }
      }
      const next = initial === 'custom' ? 'full_year' : initial
      setPreset(next)
      onChange(resolvePreset(next, periodStart, periodEnd, todayIso()))
    }, 0)
    return () => clearTimeout(timer)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, periodStart, periodEnd])

  const applyCustom = useCallback((range: DateRangeValue) => {
    const params = new URLSearchParams()
    if (range.fromDate) params.set('from_date', range.fromDate)
    if (range.toDate) params.set('to_date', range.toDate)
    if (companyId) window.localStorage.setItem(customKey, params.toString())
    onChange(range)
  }, [companyId, customKey, onChange])

  const handlePreset = useCallback(
    (next: Preset) => {
      setPreset(next)
      if (companyId && typeof window !== 'undefined') {
        window.localStorage.setItem(STORAGE_KEY_PREFIX + companyId, next)
      }
      if (next === 'custom') {
        // Seed the custom inputs with whatever is currently active so the
        // user can nudge them rather than start from scratch.
        applyCustom({
          fromDate: value.fromDate ?? periodStart,
          toDate: value.toDate ?? periodEnd,
        })
        return
      }
      onChange(resolvePreset(next, periodStart, periodEnd, todayIso()))
    },
    [applyCustom, companyId, onChange, periodEnd, periodStart, value.fromDate, value.toDate],
  )

  const handleFromChange = (raw: string) => {
    const next = raw ? clampToPeriod(raw, periodStart, periodEnd) : undefined
    applyCustom({ fromDate: next, toDate: value.toDate })
  }
  const handleToChange = (raw: string) => {
    const next = raw ? clampToPeriod(raw, periodStart, periodEnd) : undefined
    applyCustom({ fromDate: value.fromDate, toDate: next })
  }

  const presetLabels: Record<Preset, string> = useMemo(
    () => ({
      full_year: t('date_range_preset_full_year'),
      ytd: t('date_range_preset_ytd'),
      this_month: t('date_range_preset_this_month'),
      last_month: t('date_range_preset_last_month'),
      this_quarter: t('date_range_preset_this_quarter'),
      custom: t('date_range_preset_custom'),
    }),
    [t],
  )

  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <Label className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
        {t('date_range_label')}
      </Label>
      <div className="flex flex-wrap items-center gap-1.5">
        {PRESETS.map((p) => {
          const active = preset === p
          return (
            <button
              key={p}
              type="button"
              aria-pressed={active}
              onClick={() => handlePreset(p)}
              className={cn(
                'px-3 py-1.5 text-xs rounded-md border transition-colors duration-150',
                active
                  ? 'bg-secondary border-border text-foreground'
                  : 'bg-transparent border-border text-muted-foreground hover:bg-secondary/60 hover:text-foreground',
              )}
            >
              {presetLabels[p]}
            </button>
          )
        })}
      </div>
      {preset === 'custom' && (
        <div className="flex flex-wrap items-end gap-3 mt-1">
          <div className="flex flex-col gap-1">
            <Label htmlFor={inputId + '-from'} className="text-xs text-muted-foreground">{t('date_range_from')}</Label>
            <Input
              id={inputId + '-from'}
              type="date"
              aria-invalid={invalidOrder || undefined}
              aria-describedby={invalidOrder ? errorId : undefined}
              min={periodStart}
              max={periodEnd}
              value={value.fromDate ?? ''}
              onChange={(e) => handleFromChange(e.target.value)}
              className="w-[160px] tabular-nums"
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor={inputId + '-to'} className="text-xs text-muted-foreground">{t('date_range_to')}</Label>
            <Input
              id={inputId + '-to'}
              type="date"
              aria-invalid={invalidOrder || undefined}
              aria-describedby={invalidOrder ? errorId : undefined}
              min={periodStart}
              max={periodEnd}
              value={value.toDate ?? ''}
              onChange={(e) => handleToChange(e.target.value)}
              className="w-[160px] tabular-nums"
            />
          </div>
          {invalidOrder && (
            <p role="alert" id={errorId} className="w-full text-sm text-destructive">
              {t('date_range_invalid_order')}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
