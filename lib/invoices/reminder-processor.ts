import { roundOre } from '@/lib/money'
import { createServerClient } from '@supabase/ssr'
import { getEmailService } from '@/lib/email/service'
import {
  generateReminderEmailHtml,
  generateReminderEmailText,
  generateReminderEmailSubject,
  getReminderDaysConfig
} from '@/lib/email/reminder-templates'
import { calculateLatePaymentInterest } from '@/lib/invoices/late-payment-interest'
import { createReminderFeeEntry } from '@/lib/bookkeeping/reminder-fee-entries'
import { createLogger } from '@/lib/logger'
import type { Invoice, Customer, CompanySettings } from '@/types'

const log = createLogger('reminder-processor')

// Create a service client for cron jobs (no cookie access needed)
function createServiceClient() {
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {
      cookies: {
        getAll() { return [] },
        setAll() { }
      }
    }
  )
}

export interface ReminderResult {
  invoiceId: string
  invoiceNumber: string
  customerEmail: string
  reminderLevel: 1 | 2 | 3
  success: boolean
  error?: string
}

export interface ProcessRemindersResult {
  processed: number
  sent: number
  failed: number
  results: ReminderResult[]
}

/**
 * Determine which reminder level should be sent based on days overdue
 * Returns null if no reminder should be sent
 */
export function determineReminderLevel(
  daysOverdue: number,
  existingLevels: number[]
): 1 | 2 | 3 | null {
  const config = getReminderDaysConfig()

  const highest = Math.max(0, ...existingLevels)
  for (const level of [3, 2, 1] as const) {
    if (level > highest && daysOverdue >= config[level]) return level
  }
  return null
}

/**
 * Calculate days overdue from due date
 */
export function calculateDaysOverdue(dueDate: string): number {
  const due = new Date(dueDate)
  const now = new Date()
  const diffTime = now.getTime() - due.getTime()
  const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24))
  return diffDays
}

/**
 * Surcharges computed before sending the reminder. These are passed to the
 * email template and persisted on the invoice_reminders row for audit.
 */
export interface ReminderSurcharges {
  interestAmount: number
  interestRate: number
  interestFromDate: string
  interestDays: number
  reminderFee: number
  totalDue: number
}

/**
 * Send a single reminder email
 */
export async function sendReminder(
  invoice: Invoice & { customer: Customer },
  company: CompanySettings,
  reminderLevel: 1 | 2 | 3,
  actionToken: string,
  surcharges: ReminderSurcharges,
): Promise<{ success: boolean; error?: string }> {
  const customer = invoice.customer

  if (!customer.email) {
    return { success: false, error: 'Customer has no email' }
  }

  const daysOverdue = calculateDaysOverdue(invoice.due_date)

  // Build action URL (public page for customer response)
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://app.nordklart.se'
  const actionUrl = `${baseUrl}/invoice-action/${actionToken}`

  const emailData = {
    invoice,
    customer,
    company,
    reminderLevel,
    daysOverdue,
    actionUrl,
    ...surcharges,
  }

  const result = await getEmailService().sendEmail({
    to: customer.email,
    subject: generateReminderEmailSubject(emailData),
    html: generateReminderEmailHtml(emailData),
    text: generateReminderEmailText(emailData),
    replyTo: company.email || undefined,
    fromName: company.company_name || undefined,
    context: {
      companyId: invoice.company_id,
      templateKey: `invoice.reminder_l${reminderLevel}`,
    },
  })

  return result
}

/**
 * Process all overdue invoices and send reminders
 * This is the main function called by the cron job
 */
/**
 * Book the påminnelseavgift for a reminder that HAS been sent and link it to
 * the reminder row. Lag 1981:739 allows the fee only for a skriftlig
 * påminnelse that was actually sent, so the processor calls this after a
 * successful delivery — never before, and never for a failed send.
 * Failures are logged, not thrown: the reminder itself has already gone out.
 */
export async function bookSentReminderFee(
  supabase: Parameters<typeof createReminderFeeEntry>[0],
  params: {
    invoiceId: string
    invoiceNumber: string
    companyId: string
    userId: string
    reminderId: string
    feeAmount: number
    asOfDate: string
  },
): Promise<string | null> {
  try {
    const feeResult = await createReminderFeeEntry(supabase, {
      invoiceId: params.invoiceId,
      invoiceNumber: params.invoiceNumber,
      companyId: params.companyId,
      userId: params.userId,
      feeAmount: params.feeAmount,
      asOfDate: params.asOfDate,
    })
    const feeJournalEntryId = feeResult?.journal_entry_id ?? null
    if (feeJournalEntryId) {
      const { error: feeLinkError } = await supabase
        .from('invoice_reminders')
        .update({ fee_journal_entry_id: feeJournalEntryId })
        .eq('id', params.reminderId)
        .eq('company_id', params.companyId)
      if (feeLinkError) {
        log.error(`Reminder fee booked but not linked for invoice ${params.invoiceNumber}:`, feeLinkError)
      }
    }
    return feeJournalEntryId
  } catch (feeError) {
    log.error(
      `Reminder sent but the fee could not be booked for invoice ${params.invoiceNumber} — book it manually:`,
      feeError as Error,
    )
    return null
  }
}

export async function processOverdueReminders(): Promise<ProcessRemindersResult> {
  const supabase = createServiceClient()
  const results: ReminderResult[] = []
  const config = getReminderDaysConfig()

  // Find all sent invoices that are past due date (at least 15 days overdue)
  const minOverdueDays = config[1]
  const cutoffDate = new Date()
  cutoffDate.setDate(cutoffDate.getDate() - minOverdueDays)

  // Positive allowlist — excludes paid/cancelled/credited/disputed.
  // Includes partially_paid so real restbelopp keeps flowing through reminders.
  const { data: overdueInvoices, error: invoiceError } = await supabase
    .from('invoices')
    .select(`
      *,
      customer:customers(*)
    `)
    .in('status', ['sent', 'partially_paid', 'overdue'])
    .is('credited_invoice_id', null)
    .lte('due_date', cutoffDate.toISOString().split('T')[0])
    .order('due_date', { ascending: true })

  if (invoiceError) {
    log.error('Error fetching overdue invoices:', invoiceError)
    return { processed: 0, sent: 0, failed: 0, results: [] }
  }

  if (!overdueInvoices || overdueInvoices.length === 0) {
    log.info('No overdue invoices found')
    return { processed: 0, sent: 0, failed: 0, results: [] }
  }

  log.info(`Found ${overdueInvoices.length} overdue invoices to process`)

  // Process each invoice
  for (const invoice of overdueInvoices) {
    const customer = invoice.customer as Customer

    // Skip if customer has no email
    if (!customer?.email) {
      log.info(`Skipping invoice ${invoice.invoice_number}: customer has no email`)
      continue
    }

    // Get existing reminders for this invoice
    const { data: existingReminders, error: previousError } = await supabase
      .from('invoice_reminders')
      .select('reminder_level, response_type, send_status, reminder_fee, fee_journal_entry_id')
      .eq('company_id', invoice.company_id)
      .eq('invoice_id', invoice.id)

    if (previousError || existingReminders?.some(r => r.send_status === 'pending')) continue

    // Skip if customer already responded (marked paid OR disputed) — they've
    // told us they don't want another reminder. The business owner still needs
    // to record the actual payment (mark-paid / match-invoice) to flip status
    // and post the journal entry; we don't do that here because the customer
    // action is unauthenticated and posting a JE without a verified payment
    // would put the books out of sync.
    const customerResponded = existingReminders?.some(r => r.response_type !== null)
    if (customerResponded) {
      log.info(`Skipping invoice ${invoice.invoice_number}: customer already responded via reminder link`)
      continue
    }

    // Failed sends do NOT consume the level — the next run retries them by
    // re-claiming the failed row (see the claim logic below).
    const existingLevels = existingReminders
      ?.filter(r => r.send_status !== 'failed')
      .map(r => r.reminder_level) || []
    const daysOverdue = calculateDaysOverdue(invoice.due_date)
    const reminderLevel = determineReminderLevel(daysOverdue, existingLevels)

    // Skip if no reminder needed
    if (!reminderLevel) {
      log.info(`Skipping invoice ${invoice.invoice_number}: no reminder needed (${daysOverdue} days overdue, existing levels: ${existingLevels.join(', ')})`)
      continue
    }

    // Get company settings for this user
    const { data: company, error: companyError } = await supabase
      .from('company_settings')
      .select('*')
      .eq('company_id', invoice.company_id)
      .single()

    if (companyError || !company) {
      log.error(`Skipping invoice ${invoice.invoice_number}: company settings not found`)
      results.push({
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoice_number,
        customerEmail: customer.email,
        reminderLevel,
        success: false,
        error: 'Company settings not found'
      })
      continue
    }

    // Per-company kill switch (settings → Fakturering → "Skicka automatiska påminnelser")
    if (company.send_invoice_reminders === false) {
      log.info(`Skipping invoice ${invoice.invoice_number}: automatic reminders disabled for company ${invoice.company_id}`)
      continue
    }

    // Sandbox companies must never send real reminder emails to real
    // addresses — same rule as guardSandbox on the manual send routes.
    if (company.is_sandbox === true) {
      log.info(`Skipping invoice ${invoice.invoice_number}: sandbox company ${invoice.company_id} never sends real email`)
      continue
    }

    // Race-window guard — re-check invoice status immediately before sending.
    // The cron runs at 08:00; a payment match arriving during the run shouldn't
    // produce a reminder for an already-paid invoice.
    const { data: currentInvoice } = await supabase
      .from('invoices')
      .select('status, total, remaining_amount, due_date, reminder_fee_agreed, currency')
      .eq('company_id', invoice.company_id)
      .eq('id', invoice.id)
      .single()

    if (!currentInvoice || !['sent', 'partially_paid', 'overdue'].includes(currentInvoice.status as string)) {
      log.info(`Skipping invoice ${invoice.invoice_number}: status changed to ${currentInvoice?.status ?? 'unknown'} mid-run`)
      continue
    }

    if (currentInvoice.due_date !== invoice.due_date || currentInvoice.remaining_amount == null) continue
    const overdueAmount = roundOre(Number(currentInvoice.remaining_amount))
    if (overdueAmount <= 0) {
      log.info(`Skipping invoice ${invoice.invoice_number}: no remaining amount`)
      continue
    }

    // Compute statutory late-payment interest (Räntelagen §6) using the
    // company override if set, else Riksbankens referensränta + 8 pp.
    const asOfDate = new Date().toISOString().split('T')[0]
    const interest = calculateLatePaymentInterest({
      overdueAmount,
      dueDate: invoice.due_date,
      asOfDate,
      overrideRate: company.reminder_interest_rate_override,
    })

    // Determine the lagstadgad påminnelseavgift (Lag 1981:739, max 60 kr).
    // Clamp at 60 kr — the statute caps the fee even if company_settings
    // somehow holds a higher value (defense in depth against a stale DB row).
    const alreadyCharged = existingReminders?.some(r =>
      r.fee_journal_entry_id || (r.send_status === 'sent' && Number(r.reminder_fee) > 0))
    const reminderFee = !alreadyCharged && currentInvoice.currency === 'SEK' &&
      currentInvoice.reminder_fee_agreed && company.reminder_fee_enabled
      ? Math.min(60, roundOre(company.reminder_fee_amount ?? 60))
      : 0

    const totalDue =
      roundOre(overdueAmount + interest.amount + reminderFee)

    // Claim the reminder row FIRST (send_status='pending'). The partial
    // unique index on (invoice_id, reminder_level) where send_status IN
    // ('pending','sent') makes this concurrency-safe: a second cron run
    // hits 23505 and skips. A previously FAILED send is retried by
    // compare-and-swap re-claiming the failed row.
    let reminderRecord: { id: string; action_token: string } | null = null
    {
      const { data: inserted, error: reminderError } = await supabase
        .from('invoice_reminders')
        .insert({
          invoice_id: invoice.id,
          user_id: invoice.user_id,
          company_id: invoice.company_id,
          reminder_level: reminderLevel,
          email_to: customer.email,
          send_status: 'pending',
          interest_amount: interest.amount,
          interest_rate: interest.rate,
          interest_from_date: interest.fromDate,
          interest_days: interest.days,
          principal_amount: overdueAmount,
          reminder_fee: reminderFee,
        })
        .select('id, action_token')
        .single()

      if (!reminderError && inserted) {
        reminderRecord = inserted as { id: string; action_token: string }
      } else if ((reminderError as { code?: string } | null)?.code === '23505') {
        // A pending/sent row already exists — a concurrent run claimed this
        // level (or it was sent between our read and this insert). Failed
        // rows are OUTSIDE the partial index, so a retry after failure takes
        // the plain-insert path above with a fresh action token; the failed
        // row remains as audit.
        log.info(`Skipping invoice ${invoice.invoice_number}: level ${reminderLevel} already claimed by another run`)
        continue
      }

      if (!reminderRecord) {
        log.error(`Failed to create reminder record for invoice ${invoice.invoice_number}:`, reminderError)
        results.push({
          invoiceId: invoice.id,
          invoiceNumber: invoice.invoice_number,
          customerEmail: customer.email,
          reminderLevel,
          success: false,
          error: 'Failed to create reminder record'
        })
        continue
      }
    }

    // Send the reminder email
    const sendResult = await sendReminder(
      { ...invoice, ...currentInvoice } as Invoice & { customer: Customer },
      company as CompanySettings,
      reminderLevel,
      reminderRecord.action_token,
      {
        interestAmount: interest.amount,
        interestRate: interest.rate,
        interestFromDate: interest.fromDate,
        interestDays: interest.days,
        reminderFee,
        totalDue,
      },
    )

    // Mark the claimed row with the real outcome. Failed rows leave the
    // unique-index predicate so the next cron run retries the level.
    await supabase
      .from('invoice_reminders')
      .update({
        send_status: sendResult.success ? 'sent' : 'failed',
        sent_at: sendResult.success ? new Date().toISOString() : null,
      })
      .eq('id', reminderRecord.id)
      .eq('company_id', invoice.company_id)

    if (sendResult.success) {
      log.info(`Sent level ${reminderLevel} reminder for invoice ${invoice.invoice_number} to ${customer.email}`)

      // Påminnelseavgift may only be charged for a skriftlig påminnelse that
      // was actually sent (lag 1981:739), so it is booked only now — after
      // the claim (no concurrent run can reach this point for the same level)
      // and after delivery (a failed send books nothing; its retry books once).
      if (reminderFee > 0) {
        await bookSentReminderFee(supabase, {
          invoiceId: invoice.id,
          invoiceNumber: invoice.invoice_number,
          companyId: invoice.company_id,
          userId: invoice.user_id,
          reminderId: reminderRecord.id,
          feeAmount: reminderFee,
          asOfDate,
        })
      }

      // Update invoice status to overdue if not already
      if (invoice.status === 'sent') {
        await supabase
          .from('invoices')
          .update({ status: 'overdue' })
          .eq('id', invoice.id)
          .eq('company_id', invoice.company_id)
          .eq('status', 'sent')
      }
    } else {
      log.error(`Failed to send reminder for invoice ${invoice.invoice_number}:`, sendResult.error)
    }

    results.push({
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoice_number,
      customerEmail: customer.email,
      reminderLevel,
      success: sendResult.success,
      error: sendResult.error
    })
  }

  const sent = results.filter(r => r.success).length
  const failed = results.filter(r => !r.success).length

  return {
    processed: results.length,
    sent,
    failed,
    results
  }
}
