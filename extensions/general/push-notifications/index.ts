/**
 * Push Notifications Extension
 *
 * Converts system events into instant push notifications.
 * Also provides cron-based scheduling for time-dependent checks
 * (tax deadlines, invoice due/overdue).
 *
 * Event handlers follow the gate pattern:
 *   check extension setting -> build payload -> send via unified pipeline
 */

import type { NotificationSettings } from '@/types'
import type { Extension, ExtensionContext } from '@/lib/extensions/types'
import type { EventPayload } from '@/lib/events/types'
import { pushNotificationsApiRoutes } from './api-routes'
import { sendNotificationToUser } from './notification-sender'
import {
  createPeriodLockedPayload,
  createYearClosedPayload,
  createInvoiceSentPayload,
  createReceiptExtractedPayload,
  createReceiptMatchedPayload,
} from './payload-builders'
import { invoiceNumberDisplay } from '@/lib/invoices/display'

// ============================================================
// Settings
// ============================================================

export interface PushNotificationSettings {
  periodLockedEnabled: boolean
  periodYearClosedEnabled: boolean
  invoiceSentEnabled: boolean
  receiptExtractedEnabled: boolean
  receiptMatchedEnabled: boolean
  missingUnderlagEnabled: boolean
}

const DEFAULT_SETTINGS: PushNotificationSettings = {
  periodLockedEnabled: true,
  periodYearClosedEnabled: true,
  invoiceSentEnabled: false,
  receiptExtractedEnabled: true,
  receiptMatchedEnabled: true,
  missingUnderlagEnabled: true,
}

const columns = {
  periodLockedEnabled: 'period_locked_enabled',
  periodYearClosedEnabled: 'period_year_closed_enabled',
  invoiceSentEnabled: 'invoice_sent_enabled',
  receiptExtractedEnabled: 'receipt_extracted_enabled',
  receiptMatchedEnabled: 'receipt_matched_enabled',
  missingUnderlagEnabled: 'missing_underlag_enabled',
} as const satisfies Record<keyof PushNotificationSettings, keyof NotificationSettings>

export const settingKeys = Object.keys(columns) as (keyof PushNotificationSettings)[]
const selection = 'period_locked_enabled,period_year_closed_enabled,invoice_sent_enabled,receipt_extracted_enabled,receipt_matched_enabled,missing_underlag_enabled'

function settingsFromRow(row: Partial<NotificationSettings> | null) {
  const settings = { ...DEFAULT_SETTINGS }
  for (const key of settingKeys) {
    settings[key] = row?.[columns[key]] ?? DEFAULT_SETTINGS[key]
  }
  return settings
}

// The per-user setting is independent of the company's extension defaults.
// Neither a failed read nor a company default may override a user's opt-out.
export async function getSettings(userId: string, ctx?: ExtensionContext): Promise<PushNotificationSettings> {
  const supabase = ctx?.supabase ?? await (await import('@/lib/supabase/server')).createClient()
  const { data, error } = await supabase
    .from('notification_settings')
    .select(selection)
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw new Error('Kunde inte läsa aviseringsinställningar.')
  const settings = settingsFromRow(data)
  if (ctx) {
    const company = await ctx.settings.get<Partial<PushNotificationSettings>>()
    for (const key of settingKeys) {
      if (company?.[key] === false) settings[key] = false
    }
  }
  return settings
}

export async function saveSettings(
  userId: string,
  partial: Partial<PushNotificationSettings>
): Promise<PushNotificationSettings> {
  const { createClient } = await import('@/lib/supabase/server')
  const supabase = await createClient()

  // A read-merge-write would undo a concurrent opt-out from another tab.
  const changed: Record<string, boolean> = {}
  for (const key of settingKeys) {
    const value = partial[key]
    if (typeof value === 'boolean') changed[columns[key]] = value
  }
  const { data, error } = await supabase
    .from('notification_settings')
    .upsert({ user_id: userId, ...changed }, { onConflict: 'user_id' })
    .select(selection)
    .single()
  if (error || !data) throw new Error('Kunde inte spara aviseringsinställningar.')
  return settingsFromRow(data)
}

// ============================================================
// Event Handlers
// ============================================================

async function handlePeriodLocked(
  payload: EventPayload<'period.locked'>,
  ctx?: ExtensionContext
): Promise<void> {
  const { period, userId } = payload

  const settings = await getSettings(userId, ctx)
  if (!settings.periodLockedEnabled) return

  const supabase = ctx?.supabase ?? await (await import('@/lib/supabase/server')).createClient()
  const notificationPayload = createPeriodLockedPayload(period.name, period.id)

  const result = await sendNotificationToUser(
    supabase,
    userId,
    notificationPayload,
    'period_locked',
    period.id
  )

  if (result.sent) {
    (ctx?.log ?? console).info(`Period locked notification sent for ${period.name}`)
  }
}

async function handleYearClosed(
  payload: EventPayload<'period.year_closed'>,
  ctx?: ExtensionContext
): Promise<void> {
  const { period, userId } = payload

  const settings = await getSettings(userId, ctx)
  if (!settings.periodYearClosedEnabled) return

  const supabase = ctx?.supabase ?? await (await import('@/lib/supabase/server')).createClient()
  const notificationPayload = createYearClosedPayload(period.name, period.id)

  const result = await sendNotificationToUser(
    supabase,
    userId,
    notificationPayload,
    'period_year_closed',
    period.id
  )

  if (result.sent) {
    (ctx?.log ?? console).info(`Year closed notification sent for ${period.name}`)
  }
}

async function handleInvoiceSent(
  payload: EventPayload<'invoice.sent'>,
  ctx?: ExtensionContext
): Promise<void> {
  const { invoice, userId } = payload

  const settings = await getSettings(userId, ctx)
  if (!settings.invoiceSentEnabled) return

  const supabase = ctx?.supabase ?? await (await import('@/lib/supabase/server')).createClient()
  const notificationPayload = createInvoiceSentPayload(
    invoiceNumberDisplay(invoice.invoice_number),
    invoice.id
  )

  const result = await sendNotificationToUser(
    supabase,
    userId,
    notificationPayload,
    'invoice_sent',
    invoice.id
  )

  if (result.sent) {
    (ctx?.log ?? console).info(`Invoice sent notification for #${invoice.invoice_number}`)
  }
}

async function handleReceiptExtracted(
  payload: EventPayload<'receipt.extracted'>,
  ctx?: ExtensionContext
): Promise<void> {
  const { receipt, userId } = payload

  const settings = await getSettings(userId, ctx)
  if (!settings.receiptExtractedEnabled) return

  const supabase = ctx?.supabase ?? await (await import('@/lib/supabase/server')).createClient()
  const notificationPayload = createReceiptExtractedPayload(
    receipt.merchant_name,
    receipt.id
  )

  const result = await sendNotificationToUser(
    supabase,
    userId,
    notificationPayload,
    'receipt_extracted',
    receipt.id
  )

  if (result.sent) {
    (ctx?.log ?? console).info(`Receipt extracted notification for ${receipt.id}`)
  }
}

async function handleReceiptMatched(
  payload: EventPayload<'receipt.matched'>,
  ctx?: ExtensionContext
): Promise<void> {
  const { receipt, transaction, userId } = payload

  const settings = await getSettings(userId, ctx)
  if (!settings.receiptMatchedEnabled) return

  const supabase = ctx?.supabase ?? await (await import('@/lib/supabase/server')).createClient()
  const notificationPayload = createReceiptMatchedPayload(receipt.id, transaction.id)

  const result = await sendNotificationToUser(
    supabase,
    userId,
    notificationPayload,
    'receipt_matched',
    receipt.id
  )

  if (result.sent) {
    (ctx?.log ?? console).info(`Receipt matched notification for ${receipt.id}`)
  }
}

// ============================================================
// Extension Object
// ============================================================

export const pushNotificationsExtension: Extension = {
  id: 'push-notifications',
  name: 'Push-notiser',
  version: '1.0.0',
  sector: 'general',
  apiRoutes: pushNotificationsApiRoutes,
  eventHandlers: [
    { eventType: 'period.locked', handler: handlePeriodLocked },
    { eventType: 'period.year_closed', handler: handleYearClosed },
    { eventType: 'invoice.sent', handler: handleInvoiceSent },
    { eventType: 'receipt.extracted', handler: handleReceiptExtracted },
    { eventType: 'receipt.matched', handler: handleReceiptMatched },
  ],
  settingsPanel: {
    label: 'Push-notiser',
    path: '/e/general/push-notifications',
  },
  async onInstall(ctx) {
    await ctx.settings.set('settings', DEFAULT_SETTINGS)
  },
}
