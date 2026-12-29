import type { SupabaseClient } from '@supabase/supabase-js'
import { roundOre as r } from '@/lib/money'
import { fetchAllRows } from '@/lib/supabase/fetch-all'
import type { PayrollConfig } from './payroll-config'
import {
  calculateVabDeduction,
  calculateParentalLeaveDeduction,
} from './absence-calculator'

/**
 * Derive payroll line items from per-day absence records.
 *
 * Why this lives outside the existing absence-calculator: those formulas
 * still take `sickDays: number`. They cannot determine sjuklöneperiod
 * boundaries, återinsjuknande, or högriskskydd — those depend on actual
 * dates, which now live in `salary_absence_days`. This module is the
 * bridge: it walks the per-day records and emits correctly-classified
 * line items.
 *
 * Swedish payroll rules implemented:
 *   - **Sjuklöneperiod** (Sjuklönelagen) = first sick day → calendar-day 14.
 *     Day 1 is karensavdrag (one per period). Days 2–14 are sjuklön at 80%.
 *     Day 15+ is Försäkringskassan; employer pays nothing but must report.
 *   - **Återinsjuknande**: if the next sick day is within 5 calendar days of
 *     the previous sjuklöneperiod's last day, both merge — no new karens.
 *   - **Allmänt högriskskydd**: max 10 karensavdrag per rolling 12-month
 *     window (inclusive of the new one). The 11th is suppressed.
 *
 * For VAB and parental leave, days are aggregated within the pay period and
 * forwarded to the existing calculators with YTD context.
 */

export type AbsenceType =
  | 'sick'
  | 'vab'
  | 'parental'
  | 'pregnancy'
  | 'care_relative'
  | 'study'
  | 'unpaid_leave'
  | 'other_leave'

export interface AbsenceDay {
  absence_date: string // YYYY-MM-DD
  absence_type: AbsenceType
  hours: number
}

export interface DerivedLineItem {
  item_type: 'sick_karens' | 'sick_day2_14' | 'sick_day15_plus' | 'vab' | 'parental_leave' | 'unpaid_leave'
  description: string
  quantity: number
  amount: number
  is_taxable: boolean
  is_avgift_basis: boolean
  is_vacation_basis: boolean
  is_gross_deduction: boolean
}

export interface AggregatedCounts {
  sickDays: number
  vabDays: number
  parentalDays: number
  unpaidLeaveDays: number
}

export interface DeriveResult {
  lineItems: DerivedLineItem[]
  aggregated: AggregatedCounts
  /** Hourly wages omit protected absence, monthly wages already include it. */
  protectedHours: number
  /** Full ordinary pay (not just the net sick deduction) above the standard limit. */
  excessSickPayBasis: number
  warnings: string[]
  /** At least one sick day in the pay period fell on segment day 15+ (Försäkringskassan reporting required). */
  flagFkReporting: boolean
  /** At least one segment passed day 8 in the period (läkarintyg expected). */
  flagLakarintyg: boolean
}

interface SjukloneperiodSegment {
  startDate: string
  endDate: string
  /** Number of *sick days* in this merged segment (not calendar days). */
  sickDayCount: number
  /** True if this segment is the continuation of a prior segment via
   *  återinsjuknande (gap 1–5 calendar days). No new karensavdrag. */
  isAterinsjuknande: boolean
}

const ONE_DAY_MS = 24 * 60 * 60 * 1000

function dateOnly(s: string): Date {
  return new Date(`${s}T00:00:00Z`)
}

function daysBetween(a: string, b: string): number {
  return Math.round((dateOnly(b).getTime() - dateOnly(a).getTime()) / ONE_DAY_MS)
}

function addDays(d: string, n: number): string {
  const t = new Date(dateOnly(d).getTime() + n * ONE_DAY_MS)
  return t.toISOString().slice(0, 10)
}

/**
 * Walk the (sorted ascending) sick dates and merge them into sjuklöneperioder
 * using the SjLL återinsjuknande rule: gap of 1–5 calendar days = same
 * period continues; gap ≥ 6 = new period.
 */
export function buildSjukloneperioder(sickDates: string[]): SjukloneperiodSegment[] {
  if (sickDates.length === 0) return []
  const sorted = [...new Set(sickDates)].sort()

  const segments: SjukloneperiodSegment[] = []
  let startDate = sorted[0]
  let endDate = sorted[0]
  let count = 1

  const flush = (gapToNext: number | null) => {
    segments.push({
      startDate,
      endDate,
      sickDayCount: count,
      // The *first* segment is never återinsjuknande (no prior period).
      // For subsequent segments, this flag is set below when starting a new one.
      isAterinsjuknande: false,
    })
    void gapToNext
  }

  for (let i = 1; i < sorted.length; i++) {
    const date = sorted[i]
    const gap = daysBetween(endDate, date)
    if (gap === 0) continue
    if (gap >= 1 && gap <= 5) {
      // Within 5 calendar days — same period (contiguous OR återinsjuknande)
      endDate = date
      count += 1
      continue
    }
    // gap > 5 — close current segment, start new one
    flush(gap)
    startDate = date
    endDate = date
    count = 1
  }
  flush(null)

  // Annotate isAterinsjuknande based on inter-segment gap (only meaningful if
  // the gap from prior segment's end to this segment's start is 1–5 days,
  // which the merge logic above already excludes — so this stays false. The
  // återinsjuknande logic is fully captured by the merge above; we keep the
  // flag for caller introspection if they pass in pre-segmented data.)
  return segments
}

export interface DeriveInput {
  monthlySalary: number
  payrollConfig: PayrollConfig
  scheduledHoursPerDay?: number
  /** Absence rows in the pay period being calculated. */
  periodDays: AbsenceDay[]
  /** All sick dates in the prior 12 months (excluding the period). Needed
   *  to merge segments across pay periods (a period that started in the
   *  previous month already consumed some of the 14-day window) and to
   *  count karensavdrag for högriskskydd. */
  lookbackSickDates: string[]
  lookbackSickHours?: Record<string,number>
  /** VAB in the current intjänandeår, excluding the current pay month. */
  vabDaysYtd: number
  /** Recorded parental leave in the lookback window. Child identity is unavailable. */
  parentalDaysPregnancyYtd: number
}

export function deriveAbsenceLineItems(input: DeriveInput): DeriveResult {
  const { monthlySalary, payrollConfig } = input
  const periodDays = [...input.periodDays].sort((a, b) => a.absence_date.localeCompare(b.absence_date))
  const warnings: string[] = []
  const lineItems: DerivedLineItem[] = []

  const scheduled = input.scheduledHoursPerDay ?? 8
  // The average workday is a divisor for the monthly rate, not a limit
  // on a shift. A 50% employee can work one 8h shift or two 4h shifts.
  const hours = (rows: AbsenceDay[]) => r(rows.reduce((sum, day) => sum + (day.hours ?? scheduled), 0))
  const days = (rows: AbsenceDay[]) => hours(rows) / scheduled
  if (monthlySalary > 0 && periodDays.some(day => day.hours > scheduled)) {
    warnings.push('Registrerad frånvaro överstiger en genomsnittlig arbetsdag. Kontrollera timmarna mot schemat och avtalets avdrag per timme.')
  }
  if (periodDays.some(day => ['pregnancy', 'care_relative', 'study', 'other_leave'].includes(day.absence_type))) {
    warnings.push('Graviditetspenning, närståendevård, studier eller övrig ledighet finns registrerad. Kontrollera och justera lön och semesterunderlag manuellt för dessa frånvarotyper.')
  }
  const sick = periodDays.filter(day => day.absence_type === 'sick')
  const sickDayFractions = new Map(sick
    .map(day => [day.absence_date, days([day])]))
  const periodSickDates = sick.map(day => day.absence_date)
  const vabDays = periodDays.filter(d => d.absence_type === 'vab')
  const parentalDays = periodDays.filter(d => d.absence_type === 'parental')
  const unpaidLeaveDays = periodDays.filter(d => d.absence_type === 'unpaid_leave')

  // Semesterlagen 3, 16 b and 17 §§. Count reported dates (including
  // partial days) separately from the hours of ordinary wages they replace.
  const priorSickDays = sick.length
    ? input.lookbackSickDates.filter(date => date >= earningYearStart(sick[0].absence_date)).length
    : 0
  const eligibleSickDays = Math.max(0, 180 - priorSickDays)
  let protectedHours = hours(sick.slice(0, eligibleSickDays))
  const excessSickPayBasis = r(r(monthlySalary / 21) * days(sick.slice(eligibleSickDays)))
  if (sick.length && priorSickDays + sick.length >= 180) {
    warnings.push('Sjukfrånvaron har nått 180 registrerade dagar under intjänandeåret. Kontrollera arbetsskada, sammanhängande frånvaro och arbetsfria dagar innan semesterunderlaget godkänns.')
  }
  let flagFkReporting = false
  let flagLakarintyg = false

  if (periodSickDates.length > 0) {
    const periodMin = periodSickDates[0]

    // Build segments over (lookback ∪ period). Segments may straddle the
    // boundary; we need the full picture to classify each period day's
    // index within its segment.
    const allSickDates = [...input.lookbackSickDates, ...periodSickDates]
    const segments = buildSjukloneperioder(allSickDates)

    // Allmänt högriskskydd (Sjuklönelagen 11§): from the 11th sjuklöneperiod
    // within a rolling 12-month window, no karensavdrag is made.
    //
    // Interpretation: we count *sjuklöneperioder* in the lookback window. The
    // law's phrasing — "från och med den 11:e sjukperioden under en
    // tolvmånadersperiod görs inget karensavdrag" — keys the cap to the
    // period count. An alternative reading is that cap-suppressed periods
    // shouldn't count toward future windows (only periods that actually
    // had karens deducted). That requires persisting per-period karens-
    // deduction state, which Nordklart doesn't yet do. The period-count
    // reading can over-suppress karens for an employee who hits the cap
    // repeatedly — softer error than the opposite.
    //
    // TODO: persist per-period karens deduction state if the period-count
    // reading produces complaints in the field.
    const cap = payrollConfig.maxKarensavdragPerYear ?? 10
    const cutoff = addDays(periodMin, -365)
    const lookbackOnlySegments = buildSjukloneperioder(
      input.lookbackSickDates.filter(d => d >= cutoff),
    )
    let karensInWindow = lookbackOnlySegments.length

    const dailyRate = r(monthlySalary / 21)
    const weeklyRate = r(monthlySalary * 12 / 52 * payrollConfig.sjuklonRate)
    const karensAmount = r(weeklyRate * payrollConfig.karensavdragFactor)

    let day2_14CountTotal = 0
    let day15PlusCountTotal = 0

    // Walk each segment that touches the period.
    for (const seg of segments) {
      // Skip segments that don't touch the period at all.
      if (seg.endDate < periodMin) continue
      if (seg.startDate > periodSickDates[periodSickDates.length - 1]) continue

      const segmentStartsInPeriod = seg.startDate >= periodMin

      // A partial first day may not provide enough sick pay for the
      // full deduction. Carry the remainder across the payroll boundary.
      const priorFractions = input.lookbackSickDates
        .filter(date => date >= seg.startDate && daysBetween(seg.startDate,date)<14)
        .reduce((sum,date) => sum + (input.lookbackSickHours?.[date] ?? scheduled) / scheduled,0)
      const currentFractions = periodSickDates
        .filter(date => date >= seg.startDate && daysBetween(seg.startDate,date)<14 && date<=seg.endDate)
        .reduce((sum,date) => sum + (sickDayFractions.get(date) ?? 0),0)
      const available = r(dailyRate * payrollConfig.sjuklonRate * currentFractions)
      const remaining = r(karensAmount - r(dailyRate * payrollConfig.sjuklonRate * priorFractions))
      const deduction = Math.min(remaining,available)
      if (deduction > 0 && karensInWindow - (segmentStartsInPeriod ? 0 : 1) < cap) {
        lineItems.push({
          item_type: 'sick_karens',
          description: `Karensavdrag (${seg.startDate})`,
          quantity: 1, amount: -deduction,
          is_taxable: true, is_avgift_basis: true, is_vacation_basis: true, is_gross_deduction: true,
        })
        if (segmentStartsInPeriod) karensInWindow += 1
      }

      // Classify each *period* sick day in this segment by its segment day
      // index (calendar days from segment start, 1-based).
      for (const d of periodSickDates) {
        if (d < seg.startDate || d > seg.endDate) continue
        const segDayIndex = daysBetween(seg.startDate, d) + 1
        if (segDayIndex === 1 && segmentStartsInPeriod) {
          // already nordklart for as karens (or suppressed); skip
          continue
        }
        if (segDayIndex >= 2 && segDayIndex <= 14) {
          day2_14CountTotal += sickDayFractions.get(d) ?? 0
          if (segDayIndex >= 8) flagLakarintyg = true
        } else if (segDayIndex >= 15) {
          day15PlusCountTotal += sickDayFractions.get(d) ?? 0
          flagFkReporting = true
        }
      }
    }

    if (day2_14CountTotal > 0) {
      const lostPay = r(dailyRate * day2_14CountTotal)
      const sjuklon = r(dailyRate * payrollConfig.sjuklonRate * day2_14CountTotal)
      lineItems.push({
        item_type: 'sick_day2_14',
        description: `Sjuklön dag 2–14 (${day2_14CountTotal} dagar)`,
        quantity: day2_14CountTotal,
        // Net deduction vs full pay = lostPay - sjuklon (employer pays 80%).
        amount: -(lostPay - sjuklon),
        is_taxable: true,
        is_avgift_basis: true,
        is_vacation_basis: true,
        is_gross_deduction: true,
      })
    }

    if (day15PlusCountTotal > 0) {
      const lostPay = r(dailyRate * day15PlusCountTotal)
      lineItems.push({
        item_type: 'sick_day15_plus',
        description: `Sjukfrånvaro dag 15+ (FK) (${day15PlusCountTotal} dagar)`,
        quantity: day15PlusCountTotal,
        // Employer pays nothing — full daily rate deducted.
        amount: -lostPay,
        is_taxable: true,
        is_avgift_basis: false,
        is_vacation_basis: true,
        is_gross_deduction: true,
      })
    }
  }

  // Calendar days consume entitlement, while the actual pay reduction
  // follows the hours missed. Split a month crossing the 120-day boundary.
  const vabCount = vabDays.length
  const parentalCount = parentalDays.length
  if (parentalCount) {
    warnings.push('Kontrollera föräldrapenning och antal dagar per barn eller flerbarnsbörd. Beräkningen använder föregående 365 dagars registrerade föräldraledighet utan uppgift om barn.')
  }
  if ((vabCount && input.vabDaysYtd + vabCount > 120) || (parentalCount && input.parentalDaysPregnancyYtd + parentalCount > 120)) {
    warnings.push('Kontrollera om 180 dagar gäller för ensamstående förälder. Semesterunderlaget har beräknats med 120 dagar.')
  }
  for (const [rows, prior, kind, label, calculate] of [
    [vabDays, input.vabDaysYtd, 'vab', 'VAB', calculateVabDeduction],
    [parentalDays, input.parentalDaysPregnancyYtd, 'parental_leave', 'Föräldraledighet', calculateParentalLeaveDeduction],
  ] as const) {
    const eligible = Math.max(0,120 - prior)
    for (const [group, protectedLeave] of [[rows.slice(0,eligible),true],[rows.slice(eligible),false]] as const) {
      if (!group.length) continue
      if (protectedLeave) protectedHours += hours(group)
      const quantity = days(group)
      const {deduction} = calculate(monthlySalary, quantity, prior)
      lineItems.push({
        item_type: kind, description: `${label} (${hours(group)} timmar)`, quantity,
        amount: -deduction, is_taxable: true, is_avgift_basis: true,
        is_vacation_basis: protectedLeave, is_gross_deduction: true,
      })
    }
  }

  // ── Unpaid leave (tjänstledighet utan lön) ─────────────────────────────
  // Ordinary unpaid leave is not protected. Step 3 in the engine
  // already subtracts this line from the monthly wage.
  const unpaidLeaveCount = unpaidLeaveDays.length
  if (unpaidLeaveCount > 0) {
    // Round the total once so exactly 21 average days match the
    // monthly wage even if its daily equivalent has fractional öre.
    const deduction = r(monthlySalary * days(unpaidLeaveDays) / 21)
    lineItems.push({
      item_type: 'unpaid_leave',
      description: `Tjänstledighet utan lön (${hours(unpaidLeaveDays)} timmar)`,
      quantity: days(unpaidLeaveDays),
      amount: -deduction,
      is_taxable: true,
      is_avgift_basis: true,
      is_vacation_basis: false,
      is_gross_deduction: false,
    })
  }

  return {
    lineItems,
    protectedHours: r(protectedHours),
    excessSickPayBasis,
    warnings,
    aggregated: {
      sickDays: periodSickDates.length,
      vabDays: vabCount,
      parentalDays: parentalCount,
      unpaidLeaveDays: unpaidLeaveCount,
    },
    flagFkReporting,
    flagLakarintyg,
  }
}

/** Absence row as loaded for a whole salary run (one query for all employees). */
export interface PreloadedAbsenceRow {
  employee_id: string
  absence_date: string
  absence_type: string
  hours: number | null
}

// The statutory default runs April–March. An alternative collective
// agreement still needs individual review.
function earningYearStart(date: string): string {
  const year = Number(date.slice(0, 4))
  return `${date.slice(5, 7) < '04' ? year - 1 : year}-04-01`
}

// Also used by the revision trigger for changes to historical absences.
export function absenceLookbackStart(periodStart: string): string {
  return addDays(periodStart, -365)
}

/**
 * Same derivation as loadAndDeriveAbsence, from rows preloaded for the whole
 * run (rows of other employees are ignored).
 */
export function deriveAbsenceFromRows(params: {
  employeeId: string
  rows: PreloadedAbsenceRow[]
  scheduledHoursPerDay?: number
  monthlySalary: number
  payrollConfig: PayrollConfig
  periodStart: string
  periodEnd: string
}): DeriveResult {
  const { periodStart, periodEnd } = params
  const lookbackStart = absenceLookbackStart(periodStart)
  const yearStart = earningYearStart(periodStart)
  const own = params.rows.filter((r) => r.employee_id === params.employeeId)

  const periodDays = own
    .filter((r) => r.absence_date >= periodStart && r.absence_date <= periodEnd)
    .map((row): AbsenceDay => ({
      absence_date: row.absence_date,
      absence_type: row.absence_type as AbsenceType,
      hours: row.hours ?? params.scheduledHoursPerDay ?? 8,
    }))
  const before = own.filter((r) => r.absence_date < periodStart)

  return deriveAbsenceLineItems({
    monthlySalary: params.monthlySalary,
    scheduledHoursPerDay: params.scheduledHoursPerDay,
    payrollConfig: params.payrollConfig,
    periodDays,
    lookbackSickHours: Object.fromEntries(before.filter(r => r.absence_type === 'sick').map(row => [row.absence_date, row.hours ?? params.scheduledHoursPerDay ?? 8])),
    lookbackSickDates: before
      .filter((r) => r.absence_type === 'sick' && r.absence_date >= lookbackStart)
      .map((r) => r.absence_date),
    vabDaysYtd: before.filter((r) => r.absence_type === 'vab' && r.absence_date >= yearStart).length,
    parentalDaysPregnancyYtd: before.filter((r) => r.absence_type === 'parental' && r.absence_date >= lookbackStart).length,
  })
}

/**
 * Convenience: load all DB inputs and derive in one call for one employee.
 */
export async function loadAndDeriveAbsence(params: {
  supabase: SupabaseClient
  scheduledHoursPerDay?: number
  companyId: string
  employeeId: string
  monthlySalary: number
  payrollConfig: PayrollConfig
  periodStart: string
  periodEnd: string
}): Promise<DeriveResult> {
  const { supabase, companyId, employeeId, periodStart, periodEnd } = params

  // Same paging, historical window and failure behaviour as a full run.
  const rows = await fetchAllRows<PreloadedAbsenceRow>(({ from, to }) =>
    supabase
      .from('salary_absence_days')
      .select('employee_id, absence_date, absence_type, hours')
      .eq('company_id', companyId)
      .eq('employee_id', employeeId)
      .gte('absence_date', absenceLookbackStart(periodStart))
      .lte('absence_date', periodEnd)
      .order('id', { ascending: true })
      .range(from, to),
  )
  return deriveAbsenceFromRows({ ...params, rows })
}
