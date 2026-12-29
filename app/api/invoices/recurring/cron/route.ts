import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ensureInitialized } from '@/lib/init'
import { withCronContext, type CronItemContext } from '@/lib/api/with-cron-context'
import { createServiceClient } from '@/lib/supabase/server'
import {
  executeRecurringSchedule,
  RecurringRunSkipped,
} from '@/lib/invoices/recurring-schedule-service'
import { nextRunDate as advanceRunDate, scheduleEndsAfterRun } from '@/lib/invoices/recurring-period'
import type {
  RecurringInvoiceSchedule,
  RecurringInvoiceScheduleItem,
} from '@/types'

ensureInitialized()

type DueSchedule = RecurringInvoiceSchedule & { items: RecurringInvoiceScheduleItem[] }

type ClaimOutcome =
  | { claimed: true; runId: string }
  | { claimed: false; reason: 'already_succeeded'; invoiceId: string | null; warning: string | null; finishedAt: string | null }
  | { claimed: false; reason: 'concurrent_run' | 'claim_failed' }

/**
 * Claim the (schedule, run_date) slot in recurring_invoice_runs.
 *
 * The UNIQUE index on (schedule_id, run_date) is the duplicate-invoice guard:
 *  - fresh insert            → claim acquired
 *  - existing 'succeeded'    → this run date already produced an invoice; skip
 *  - existing 'running'      → concurrent runner in flight; skip
 *  - existing 'failed'       → previous attempt failed; take over via CAS so
 *                              exactly one retryer proceeds
 */
async function claimRun(
  supabase: SupabaseClient,
  schedule: DueSchedule,
  runDate: string,
  requestId: string,
): Promise<ClaimOutcome> {
  const { data: inserted, error: insertError } = await supabase
    .from('recurring_invoice_runs')
    .insert({
      schedule_id: schedule.id,
      company_id: schedule.company_id,
      run_date: runDate,
      status: 'running',
      request_id: requestId,
    })
    .select('id')
    .single()

  if (!insertError && inserted) return { claimed: true, runId: inserted.id }

  if (insertError && insertError.code !== '23505') {
    return { claimed: false, reason: 'claim_failed' }
  }

  // Unique violation — inspect the holder.
  const { data: existing } = await supabase
    .from('recurring_invoice_runs')
    .select('id, status, invoice_id, warning, finished_at')
    .eq('company_id', schedule.company_id)
    .eq('schedule_id', schedule.id)
    .eq('run_date', runDate)
    .maybeSingle()

  if (!existing) return { claimed: false, reason: 'claim_failed' }
  if (existing.status === 'succeeded') return {
    claimed: false, reason: 'already_succeeded', invoiceId: existing.invoice_id,
    warning: existing.warning, finishedAt: existing.finished_at,
  }
  if (existing.status === 'running') return { claimed: false, reason: 'concurrent_run' }

  // failed/skipped → CAS takeover. Only one concurrent retryer wins.
  const { data: takenOver, error: takeoverError } = await supabase
    .from('recurring_invoice_runs')
    .update({ status: 'running', started_at: new Date().toISOString(), finished_at: null, error: null, request_id: requestId })
    .eq('company_id', schedule.company_id)
    .eq('id', existing.id)
    .in('status', ['failed', 'skipped'])
    .select('id')

  if (takeoverError || !takenOver || takenOver.length === 0) {
    return { claimed: false, reason: 'concurrent_run' }
  }
  return { claimed: true, runId: existing.id }
}

async function finalizeRun(
  supabase: SupabaseClient,
  companyId: string,
  runId: string,
  patch: Record<string, unknown>,
  itemLog: CronItemContext['log'],
): Promise<void> {
  const { error } = await supabase
    .from('recurring_invoice_runs')
    .update({ ...patch, finished_at: new Date().toISOString() })
    .eq('company_id', companyId)
    .eq('id', runId)
  if (error) {
    itemLog.error('failed to finalize recurring invoice run row', error, { runId })
  }
}

/**
 * GET /api/invoices/recurring/cron — daily 06:30 UTC.
 *
 * Spawns invoices for every active schedule whose next_run_date is today or
 * earlier. Each schedule runs in isolated try/catch so a failure on one
 * doesn't block the rest. Idempotency is DB-enforced through
 * recurring_invoice_runs (unique per schedule + intended run date) — cron
 * retries, overlapping invocations and finalize failures can never spawn a
 * duplicate invoice for the same run date.
 */
export const GET = withCronContext('cron.recurring_invoices', async (_request, ctx) => {
  const supabase = createServiceClient()

  const today = new Date()
  const todayIso = today.toISOString().slice(0, 10)

  const { data: due, error } = await supabase
    .from('recurring_invoice_schedules')
    .select('*, items:recurring_invoice_schedule_items(*)')
    .eq('status', 'active')
    .lte('next_run_date', todayIso)

  if (error) {
    ctx.log.error('failed to load due recurring schedules', error)
    return NextResponse.json(
      { success: false, error: error.message },
      { status: 500 },
    )
  }

  const schedules = (due ?? []) as DueSchedule[]

  ctx.log.info('recurring invoice cron starting', {
    dueCount: schedules.length,
    todayIso,
  })

  let spawned = 0
  let skipped = 0

  const summary = await ctx.forEach('schedule', schedules, async (schedule, itemCtx) => {
    // The intended run date is the schedule's due date (not the wall clock) —
    // a failed attempt retried the next calendar day still claims the same
    // slot, and a succeeded slot blocks any re-spawn even if the schedule's
    // next_run_date failed to advance.
    const runDate = schedule.next_run_date <= todayIso ? schedule.next_run_date : todayIso

    // An end date moved before the next run (or a schedule created with an
    // end date in the past) ends the schedule without invoicing.
    if (schedule.end_date && runDate > schedule.end_date) {
      await supabase
        .from('recurring_invoice_schedules')
        .update({ status: 'ended', ended_at: new Date().toISOString() })
        .eq('id', schedule.id)
        .eq('company_id', schedule.company_id)
      skipped += 1
      return
    }

    const claim = await claimRun(supabase, schedule, runDate, itemCtx.requestId)

    if (!claim.claimed) {
      if (claim.reason === 'already_succeeded') {
        // Self-heal: the invoice for this run date exists but the schedule
        // pointer was never advanced (finalize failure on a previous run).
        // Advance next_run_date so the schedule resumes its normal cadence.
        const nextRunDate = advanceRunDate(runDate, schedule.day_of_month, schedule.interval_months ?? 1)
        // Restore the count and end condition as well as the pointer. Otherwise
        // a one-shot schedule would invoice the following month again.
        const generatedAfterRun = schedule.generated_count + 1
        const ends = scheduleEndsAfterRun({
          generatedAfterRun, maxOccurrences: schedule.max_occurrences ?? null,
          endDate: schedule.end_date ?? null, nextRunDate,
        })
        const { error: repairError } = await supabase
          .from('recurring_invoice_schedules')
          .update({
            next_run_date: nextRunDate, generated_count: generatedAfterRun,
            last_invoice_id: claim.invoiceId, last_run_at: claim.finishedAt,
            last_run_warning: claim.warning,
            ...(ends ? { status: 'ended', ended_at: new Date().toISOString() } : {}),
          })
          .eq('id', schedule.id)
          .eq('company_id', schedule.company_id)
          .eq('next_run_date', schedule.next_run_date)
        if (repairError) throw new Error(`schedule recovery failed: ${repairError.message}`)
        itemCtx.log.warn('run date already succeeded — advanced next_run_date (self-heal)', {
          runDate,
          nextRunDate,
        })
      } else {
        itemCtx.log.info('schedule claim not acquired — skipping', { reason: claim.reason, runDate })
      }
      skipped += 1
      return
    }

    // The run date is the scheduled one even when catching up; the next
    // run is one interval after it, so a missed period is invoiced on the
    // following days instead of being skipped.
    const nextRunDate = advanceRunDate(runDate, schedule.day_of_month, schedule.interval_months ?? 1)

    let result: Awaited<ReturnType<typeof executeRecurringSchedule>>
    try {
      result = await executeRecurringSchedule(supabase, schedule, today, runDate)
    } catch (err) {
      if (err instanceof RecurringRunSkipped) {
        // Nothing to invoice for this period (every line is limited to other
        // periods). Record it, move on to the next period.
        await finalizeRun(supabase, schedule.company_id, claim.runId, { status: 'skipped', warning: err.message }, itemCtx.log)
        const ends = scheduleEndsAfterRun({
          generatedAfterRun: schedule.generated_count,
          maxOccurrences: schedule.max_occurrences ?? null,
          endDate: schedule.end_date ?? null,
          nextRunDate,
        })
        await supabase
          .from('recurring_invoice_schedules')
          .update({
            next_run_date: nextRunDate,
            last_run_warning: err.message,
            ...(ends ? { status: 'ended', ended_at: new Date().toISOString() } : {}),
          })
          .eq('id', schedule.id)
          .eq('company_id', schedule.company_id)
        skipped += 1
        return
      }
      await finalizeRun(supabase, schedule.company_id, claim.runId, {
        status: 'failed',
        error: err instanceof Error ? err.message : String(err),
      }, itemCtx.log)
      throw err
    }

    await finalizeRun(supabase, schedule.company_id, claim.runId, {
      status: 'succeeded',
      invoice_id: result.invoiceId,
      auto_sent: result.autoSent,
      warning: result.warning,
    }, itemCtx.log)

    // Lines limited to the next N invoices count down; a line that has been
    // used up is removed from the template.
    await consumeLimitedLines(supabase, schedule, result.usedItemIds, itemCtx.log)

    const generatedAfterRun = schedule.generated_count + 1
    const ends = scheduleEndsAfterRun({
      generatedAfterRun,
      maxOccurrences: schedule.max_occurrences ?? null,
      endDate: schedule.end_date ?? null,
      nextRunDate,
    })
    const { error: updateError } = await supabase
      .from('recurring_invoice_schedules')
      .update({
        next_run_date: nextRunDate,
        last_run_at: new Date().toISOString(),
        last_invoice_id: result.invoiceId,
        last_run_warning: result.warning,
        generated_count: generatedAfterRun,
        ...(ends ? { status: 'ended', ended_at: new Date().toISOString() } : {}),
      })
      .eq('id', schedule.id)
      .eq('company_id', schedule.company_id)

    if (updateError) {
      // The invoice exists and the run row is 'succeeded', so a retry can
      // never double-spawn this run date — the claim check self-heals the
      // pointer tomorrow. Surface loudly for visibility.
      itemCtx.log.error(
        'invoice created but failed to finalize schedule — next_run_date not advanced',
        updateError,
        { scheduleId: schedule.id, invoiceId: result.invoiceId },
      )
      throw new Error(
        `schedule finalize failed after invoice ${result.invoiceId} created: ${updateError.message}`,
      )
    }

    spawned += 1
  })

  ctx.log.info('recurring invoice cron summary', {
    total: summary.total,
    succeeded: summary.succeeded,
    failed: summary.failed,
    spawned,
    skipped,
  })

  // Deliberately no per-tenant identifiers in the response body: run details
  // are persisted in recurring_invoice_runs and visible in structured logs
  // via the request id.
  return NextResponse.json({
    success: true,
    total: summary.total,
    succeeded: summary.succeeded,
    failed: summary.failed,
    spawned,
    skipped,
    failureCount: summary.failures.length,
  })
})

async function consumeLimitedLines(
  supabase: SupabaseClient,
  schedule: DueSchedule,
  usedItemIds: string[],
  itemLog: CronItemContext['log'],
): Promise<void> {
  const used = new Set(usedItemIds)
  for (const item of schedule.items ?? []) {
    if (!used.has(item.id) || item.remaining_occurrences == null) continue
    const { error } = item.remaining_occurrences <= 1
      ? await supabase.from('recurring_invoice_schedule_items').delete().eq('id', item.id).eq('schedule_id', schedule.id)
      : await supabase
          .from('recurring_invoice_schedule_items')
          .update({ remaining_occurrences: item.remaining_occurrences - 1 })
          .eq('id', item.id)
          .eq('schedule_id', schedule.id)
    if (error) itemLog.error('failed to count down a limited recurring line', error, { itemId: item.id })
  }
}

export const POST = GET
