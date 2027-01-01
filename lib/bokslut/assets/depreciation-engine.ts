import type { SupabaseClient } from '@supabase/supabase-js'
import { createDraftEntry } from '@/lib/bookkeeping/engine'
import { BookkeepingDatabaseError } from '@/lib/bookkeeping/errors'
import { eventBus } from '@/lib/events'
import { roundOre, sumOre } from '@/lib/money'
import { fetchAllRows } from '@/lib/supabase/fetch-all'
import { loadPostedDepreciation } from './posted-depreciation'
import { listAssets } from './asset-service'
import { depreciableBaseForAsset } from './property-rules'
import type {
  Asset,
  FiscalPeriod,
  JournalEntry,
  CreateJournalEntryLineInput,
} from '@/types'

/** Rate constants for the non-linear Swedish depreciation methods. */
const DECLINING_RATE_30 = 0.3
const DECLINING_RATE_20 = 0.2
const RESTVARDE_RATE_25 = 0.25

export interface AssetDepreciation {
  asset: Asset
  /** Planenlig avskrivning för denna period, avrundad till hela kronor utom vid restvärdesgränsen. */
  amount: number
  /** Net book value vid periodens slut (ackumulerad avskrivning inklusive
   *  denna period subtraherat från anskaffningsvärdet). Används av wizard
   *  UI:t för att visa restvärde efter avskrivning. */
  netBookValueAfter: number
  /** True om avskrivningen pro-rateras (tillgång anskaffad eller fullt
   *  avskriven mitt i perioden). */
  proRated: boolean
  /** Befintligt depreciation_schedules-id om en proposal redan finns för
   *  denna kombination. Wizard:t använder detta för att veta att proposalen
   *  redan har bokförts (om journal_entry_id är satt) eller är väntande
   *  (om journal_entry_id är null). */
  existingScheduleId?: string
  existingJournalEntryId?: string | null
}

export interface DepreciationProposal {
  fiscalPeriod: { id: string; name: string; period_start: string; period_end: string }
  items: AssetDepreciation[]
  totalAmount: number
}

/**
 * Compute avskrivning för en enskild tillgång under en given fiscal period.
 *
 * Method dispatch:
 *   * 'linear' (planenlig raklinje) — pro-rates by day-overlap of the
 *     period with the asset's active life and the disposal cutoff. Annual
 *     amount = (acquisition_cost − salvage_value) × 12 / useful_life_months.
 *   * Declining methods apply a plan rate to book value, reduced by
 *     restvarde_target for the 25% option. A short or extended period
 *     changes the annual rate. Acquisition month does not.
 *     The 20% method is NOT the acquisition-cost tax calculation in
 *     IL 18 kap. 17 §. See compute20Rule for that separate calculation.
 *
 * For non-linear methods, currentBookValue =
 *   acquisition_cost − accumulated_depreciation_through_period_start.
 *
 * Callers that don't know prior accumulated depreciation pass 0 (e.g. tests
 * for year-1 declining-balance). The orchestrator (`proposeAnnualPostings`)
 * fetches it from posted depreciation_schedules.
 */
export function computeAnnualDepreciation(
  asset: Asset,
  fiscalPeriod: Pick<FiscalPeriod, 'period_start' | 'period_end'>,
  priorAccumulated: number = 0,
): { amount: number; proRated: boolean } {
  if (asset.acquisition_date > fiscalPeriod.period_end || (asset.disposed_at && asset.disposed_at < fiscalPeriod.period_start)) {
    return { amount: 0, proRated: false }
  }

  // K3 component approach (BFNAR 2012:1 ch.17.4) overrides the method-based
  // dispatch entirely. When non-null and non-empty, each component is
  // depreciated linearly on its own life (with the same pro-ration logic
  // as the asset-level linear method) and the per-component amounts are
  // summed. The asset's `depreciation_method` and `salvage_value` are
  // ignored — components carry their own salvage_value and life.
  if (Array.isArray(asset.k3_components) && asset.k3_components.length > 0) {
    const result = computeComponentDepreciation(asset, fiscalPeriod)
    const base = sumOre(asset.k3_components.map(c => Number(c.cost) - Number(c.salvage_value ?? 0)))
    const remaining = Math.max(0, roundOre(base - priorAccumulated))
    return { amount: Math.min(result.amount, remaining), proRated: result.proRated }
  }

  const acquisitionCost = depreciableBaseForAsset(asset)
  const method = asset.depreciation_method

  if (method === 'linear') {
    const result = computeLinearAnnual(asset, fiscalPeriod)
    const remaining = Math.max(0, roundOre(acquisitionCost - Number(asset.salvage_value) - priorAccumulated))
    return { amount: Math.min(result.amount, remaining), proRated: result.proRated }
  }

  const currentBookValue = acquisitionCost - priorAccumulated

  // Already fully depreciated (linear-style accumulated overshoot) or
  // negative — defensive guard.
  if (currentBookValue <= 0.005) {
    return { amount: 0, proRated: false }
  }

  let annualAmount = 0
  if (method === 'declining_balance_30') {
    annualAmount = currentBookValue * DECLINING_RATE_30
  } else if (method === 'declining_balance_20') {
    annualAmount = currentBookValue * DECLINING_RATE_20
  } else if (method === 'restvardesavskrivning_25') {
    const target = Number(asset.restvarde_target ?? 0)
    const depreciable = currentBookValue - target
    if (depreciable <= 0.005) {
      // Already at or below restvärde — never deplete past the floor.
      return { amount: 0, proRated: false }
    }
    annualAmount = depreciable * RESTVARDE_RATE_25
  }

  // Monetary rounding per CLAUDE.md guard-rail #9. Schedules store NUMERIC
  // values, but the journal entry rounds to whole kronor downstream — match
  // the linear branch which rounds to integer kronor for the entry amount.
  const fraction = decliningPeriodFraction(fiscalPeriod)
  return {
    amount: Math.round(annualAmount * fraction),
    proRated: fraction !== 1,
  }
}

// Use twelfths for whole fiscal months. A partial first or last month
// takes its share of that calendar month. End dates are inclusive.
function decliningPeriodFraction(period: Pick<FiscalPeriod, 'period_start' | 'period_end'>) {
  const start = isoToDate(period.period_start)
  const end = addDays(isoToDate(period.period_end), 1)
  if (end <= start) return 0
  const months = (end.getUTCFullYear() - start.getUTCFullYear()) * 12 + end.getUTCMonth() - start.getUTCMonth()
  if (start.getUTCDate() === end.getUTCDate()) return months / 12
  const elapsedShare = (date: Date) => (date.getUTCDate() - 1) /
    new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate()
  return (months + elapsedShare(end) - elapsedShare(start)) / 12
}

// A full annual amount covers twelve months. Split extended periods at
// anniversaries so leap days only affect the year in which they occur.
function annualFraction(periodStart: Date, windowStart: Date, windowEnd: Date): number {
  const end = addDays(windowEnd, 1)
  let fraction = 0
  let start = periodStart
  for (let year = 1; start < end; year++) {
    const next = addMonths(periodStart, 12 * year)
    const days = daysBetween(maxDate(windowStart, start), minDate(end, next))
    fraction += Math.max(0, days) / daysBetween(start, next)
    start = next
  }
  return fraction
}

function computeLinearAnnual(
  asset: Asset,
  fiscalPeriod: Pick<FiscalPeriod, 'period_start' | 'period_end'>,
): { amount: number; proRated: boolean } {
  const acquisitionCost = depreciableBaseForAsset(asset)
  const salvageValue = Number(asset.salvage_value)
  const depreciableBase = acquisitionCost - salvageValue
  if (depreciableBase <= 0) return { amount: 0, proRated: false }

  const usefulLifeMonths = asset.useful_life_months
  const annualRate = 12 / usefulLifeMonths

  // Determine the depreciation window for this period: the overlap between
  // the asset's active life and the fiscal period.
  const acquisition = isoToDate(asset.acquisition_date)
  const lifeEndExclusive = addMonths(acquisition, usefulLifeMonths)
  const periodStart = isoToDate(fiscalPeriod.period_start)
  const periodEndInclusive = isoToDate(fiscalPeriod.period_end)
  const disposalEnd = asset.disposed_at ? isoToDate(asset.disposed_at) : null

  const windowStart = maxDate(acquisition, periodStart)
  let windowEnd = minDate(periodEndInclusive, addDays(lifeEndExclusive, -1))
  if (disposalEnd) windowEnd = minDate(windowEnd, disposalEnd)

  if (windowEnd < windowStart) return { amount: 0, proRated: false }

  const fraction = annualFraction(periodStart, windowStart, windowEnd)
  const proRated = fraction !== 1

  // A life entirely inside this period exhausts the base exactly, even
  // if the number of days in those months is above/below the average.
  if (windowStart <= acquisition && addDays(windowEnd, 1) >= lifeEndExclusive) {
    return { amount: roundOre(depreciableBase), proRated }
  }

  // Full-year amount = annualRate × depreciableBase (linear).
  const annualAmount = depreciableBase * annualRate
  const proRatedAmount = annualAmount * fraction

  return {
    amount: Math.round(proRatedAmount),
    proRated,
  }
}

export interface ComponentDepreciationResult {
  /** Sum of per-component depreciation, rounded to whole kronor except at the depreciable limit. */
  amount: number
  /** True if any component was pro-rated (mid-year acquisition or disposal). */
  proRated: boolean
  /** Per-component breakdown — names mirror `asset.k3_components[*].name`.
   *  Amounts preserve öre at the depreciable limit. The total `amount` is the sum
   *  of these rounded values (so the breakdown reconciles exactly with the
   *  total — no hidden öre). */
  perComponent: { name: string; amount: number }[]
}

/**
 * Compute component depreciation for a K3 asset (BFNAR 2012:1 ch.17.4).
 *
 * Mirrors `computeLinearAnnual` per component: the depreciable base is
 * `cost − salvage_value` (salvage defaults to 0 when omitted), and the
 * annual amount is `depreciableBase × 12 / useful_life_months`. The
 * pro-ration window is the overlap between the period and the asset's
 * active life — components share the same acquisition_date and disposal
 * date as the parent asset, because BFNAR 2012:1 treats them as a single
 * accounting unit for acquisition / disposal purposes; only the depreciation
 * schedule is split.
 *
 * Per-component amounts use the exact remaining base for a full useful life
 * and otherwise round to whole kronor up to the depreciable base. They are
 * summed, so the breakdown returned by this function reconciles exactly
 * with `amount`. This matches the linear / declining methods which also
 * round at the per-asset level.
 */
export function computeComponentDepreciation(
  asset: Asset,
  fiscalPeriod: Pick<FiscalPeriod, 'period_start' | 'period_end'>,
): ComponentDepreciationResult {
  const components = asset.k3_components ?? []
  if (components.length === 0) {
    return { amount: 0, proRated: false, perComponent: [] }
  }

  // Pre-compute the period vs life window so each component shares the
  // same date math (acquisition_date and disposal date are asset-level).
  const acquisition = isoToDate(asset.acquisition_date)
  const periodStart = isoToDate(fiscalPeriod.period_start)
  const periodEndInclusive = isoToDate(fiscalPeriod.period_end)
  const disposalEnd = asset.disposed_at ? isoToDate(asset.disposed_at) : null

  const perComponent: { name: string; amount: number }[] = []
  let total = 0
  let anyProRated = false

  for (const [index, component] of components.entries()) {
    const label = component.name?.trim() || `Komponent ${index + 1}`
    const cost = Number(component.cost)
    const salvage = Number(component.salvage_value ?? 0)
    const depreciableBase = cost - salvage
    if (depreciableBase <= 0 || component.useful_life_months <= 0) {
      perComponent.push({ name: label, amount: 0 })
      continue
    }

    const annualRate = 12 / component.useful_life_months
    const lifeEndExclusive = addMonths(acquisition, component.useful_life_months)

    const windowStart = maxDate(acquisition, periodStart)
    let windowEnd = minDate(periodEndInclusive, addDays(lifeEndExclusive, -1))
    if (disposalEnd) windowEnd = minDate(windowEnd, disposalEnd)

    if (windowEnd < windowStart) {
      perComponent.push({ name: label, amount: 0 })
      continue
    }

    const fraction = annualFraction(periodStart, windowStart, windowEnd)
    if (fraction !== 1) anyProRated = true

    const annualAmount = depreciableBase * annualRate
    const proRatedAmount = annualAmount * fraction
    const rounded = windowStart <= acquisition && addDays(windowEnd, 1) >= lifeEndExclusive
      ? roundOre(depreciableBase)
      : Math.min(Math.round(proRatedAmount), roundOre(depreciableBase))
    perComponent.push({ name: label, amount: rounded })
    total = roundOre(total + rounded)
  }

  return {
    amount: total,
    proRated: anyProRated,
    perComponent,
  }
}

/**
 * Build a proposal listing planenlig avskrivning för every active asset.
 * Reads existing depreciation_schedules so already-posted entries aren't
 * proposed twice (the unique constraint on (asset_id, fiscal_period_id)
 * would reject duplicates anyway, but the UI wants to display "redan
 * bokförd" rather than fail).
 */
export async function proposeAnnualPostings(
  supabase: SupabaseClient,
  companyId: string,
  fiscalPeriodId: string,
): Promise<DepreciationProposal> {
  const [periodResult, assets, currentSchedules] = await Promise.all([
    supabase
      .from('fiscal_periods')
      .select('id, name, period_start, period_end')
      .eq('id', fiscalPeriodId)
      .eq('company_id', companyId)
      .single(),
    listAssets(supabase, companyId, { activeOnly: true }),
    // Even a reversed original occupies its unique schedule slot.
    fetchAllRows<{ id: string; asset_id: string; journal_entry_id: string | null }>(({ from, to }) => supabase
      .from('depreciation_schedules')
      .select('id, asset_id, journal_entry_id')
      .eq('company_id', companyId)
      .eq('fiscal_period_id', fiscalPeriodId)
      .order('id')
      .range(from, to)),
  ])

  if (periodResult.error || !periodResult.data) {
    throw new Error('Fiscal period not found')
  }
  const period = periodResult.data
  const existing = new Map(currentSchedules.map(row => [row.asset_id, row]))
  const posted = await loadPostedDepreciation(supabase, companyId, assets, period.period_start, period.period_end)

  const items: AssetDepreciation[] = []
  for (const asset of assets) {
    // The disposal entry has already cleared cost and accumulated depreciation.
    if (asset.disposed_at) continue

    const existingSchedule = existing.get(asset.id)
    const movement = posted.get(asset.id)
    const accumulated = roundOre((movement?.opening ?? 0) + (movement?.current ?? 0))
    // A replacement may have moved this charge here from another period.
    // Present the actual current amount, never a second proposed posting.
    const existingJournalEntryId = (movement && movement.current > 0 ? movement.currentEntryId : null)
      ?? existingSchedule?.journal_entry_id ?? null
    const { amount, proRated } = existingJournalEntryId
      ? { amount: movement?.current ?? 0, proRated: false }
      : computeAnnualDepreciation(asset, period, accumulated)
    if (!existingJournalEntryId && amount <= 0) continue
    const netBookValueAfter = roundOre(Number(asset.acquisition_cost) - accumulated - (existingJournalEntryId ? 0 : amount))

    items.push({
      asset,
      amount,
      netBookValueAfter,
      proRated,
      existingScheduleId: existingSchedule?.id,
      existingJournalEntryId,
    })
  }

  return {
    fiscalPeriod: period,
    items,
    totalAmount: items.reduce((sum, item) => sum + item.amount, 0),
  }
}

/**
 * Commit the proposal as journal entries. Creates ONE journal entry per
 * asset (rather than a single batch entry) so each can be reversed
 * independently and so the depreciation_schedules row links one-to-one to
 * its journal entry.
 *
 * Atomic: every voucher is created as a draft, then post_depreciation_batch
 * commits them all and links each schedule row in ONE transaction. A failure
 * cancels the drafts and posts nothing, so a retry can never depreciate an
 * asset twice. Assets already posted for the period are skipped.
 */
export async function commitAnnualPostings(
  supabase: SupabaseClient,
  companyId: string,
  userId: string,
  fiscalPeriodId: string,
  options: { assetIds?: string[] } = {},
): Promise<{
  posted: { assetId: string; entry: JournalEntry; scheduleId: string }[]
  skipped: { assetId: string; reason: string }[]
}> {
  const proposal = await proposeAnnualPostings(supabase, companyId, fiscalPeriodId)
  const periodEnd = proposal.fiscalPeriod.period_end
  const periodName = proposal.fiscalPeriod.name

  const allowed = options.assetIds ? new Set(options.assetIds) : null
  const skipped: { assetId: string; reason: string }[] = []
  const toPost = proposal.items.filter((item) => {
    if (allowed && !allowed.has(item.asset.id)) return false
    if (item.existingJournalEntryId) {
      skipped.push({ assetId: item.asset.id, reason: 'already_posted' })
      return false
    }
    return true
  })
  if (toPost.length === 0) return { posted: [], skipped }

  const drafts: { assetId: string; entryId: string; amount: number }[] = []
  const cancelDrafts = async () => {
    if (drafts.length === 0) return
    await supabase
      .from('journal_entries')
      .update({ status: 'cancelled' })
      .in('id', drafts.map((d) => d.entryId))
      .eq('company_id', companyId)
      .eq('status', 'draft')
  }

  try {
    for (const item of toPost) {
      const lines: CreateJournalEntryLineInput[] = [
        {
          account_number: item.asset.bas_expense_account,
          debit_amount: item.amount,
          credit_amount: 0,
          line_description: `Avskrivning ${item.asset.name}`,
        },
        {
          account_number: item.asset.bas_accumulated_account,
          debit_amount: 0,
          credit_amount: item.amount,
          line_description: `Ack. avskrivning ${item.asset.name}`,
        },
      ]
      const draft = await createDraftEntry(supabase, companyId, userId, {
        fiscal_period_id: fiscalPeriodId,
        entry_date: periodEnd,
        description: `Planenlig avskrivning ${periodName}: ${item.asset.name}`,
        source_type: 'year_end_depreciation',
        lines,
      })
      drafts.push({ assetId: item.asset.id, entryId: draft.id, amount: item.amount })
    }
  } catch (err) {
    await cancelDrafts()
    throw err
  }

  const { data, error } = await supabase.rpc('post_depreciation_batch', {
    p_company_id: companyId,
    p_user_id: userId,
    p_fiscal_period_id: fiscalPeriodId,
    p_items: drafts.map((d) => ({ asset_id: d.assetId, journal_entry_id: d.entryId, amount: d.amount })),
  })
  if (error || !Array.isArray(data)) {
    await cancelDrafts()
    throw new BookkeepingDatabaseError('commit_entry', error?.message ?? 'post_depreciation_batch returned no result')
  }

  const { data: entries, error: entriesError } = await supabase
    .from('journal_entries')
    .select('*, lines:journal_entry_lines(*)')
    .eq('company_id', companyId)
    .in('id', drafts.map((d) => d.entryId))
  if (entriesError) throw new BookkeepingDatabaseError('commit_entry', entriesError.message)
  const byId = new Map((entries ?? []).map((e) => [e.id as string, e as JournalEntry]))

  const posted = (data as Array<{ asset_id: string; journal_entry_id: string; schedule_id: string }>).map((row) => {
    const entry = byId.get(row.journal_entry_id)!
    return { assetId: row.asset_id, entry, scheduleId: row.schedule_id }
  })
  for (const { entry } of posted) {
    await eventBus.emit({ type: 'journal_entry.committed', payload: { entry, userId, companyId } })
  }

  return { posted, skipped }
}

// ============================================================
// Date helpers — keep pure so the unit tests don't need to mock anything.
// ============================================================

function isoToDate(iso: string): Date {
  // Force UTC midnight to avoid local-time DST drift confusing days math.
  return new Date(iso + 'T00:00:00Z')
}

function addMonths(date: Date, months: number): Date {
  // Clamp the day to the last valid day of the target month so end-of-month
  // dates don't overflow forward (Jan 31 + 1 month → Feb 28, not Mar 3).
  const targetMonth = date.getUTCMonth() + months
  const lastDayOfTargetMonth = new Date(
    Date.UTC(date.getUTCFullYear(), targetMonth + 1, 0),
  ).getUTCDate()
  return new Date(
    Date.UTC(
      date.getUTCFullYear(),
      targetMonth,
      Math.min(date.getUTCDate(), lastDayOfTargetMonth),
    ),
  )
}

function addDays(date: Date, days: number): Date {
  const result = new Date(date)
  result.setUTCDate(result.getUTCDate() + days)
  return result
}

function maxDate(a: Date, b: Date): Date {
  return a > b ? a : b
}

function minDate(a: Date, b: Date): Date {
  return a < b ? a : b
}

function daysBetween(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / (1000 * 60 * 60 * 24))
}
