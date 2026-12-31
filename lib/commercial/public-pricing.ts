import 'server-only'
import { withReadDeadline } from '@/lib/http/read-deadline'
import { TimeoutError } from '@/lib/http/fetch-with-timeout'
import { createLogger } from '@/lib/logger'
import { planMoney, planIntervalSuffix } from './price-display'

import { createServiceClient } from '@/lib/supabase/server'

const log = createLogger('pricing')
const PRICE_READ_MS = 3000

/**
 * public_price_plans_v is security_invoker and granted to service_role only
 * (20260925140000): it joins platform tables no session role has a policy on.
 * The rows it returns are the public catalog — active, is_public plans — so
 * reading it server-side with the service client exposes nothing tenant-scoped.
 * This module is the only reader.
 */

export type PublicPricePlan = {
  plan_id: string
  plan_version_id: string
  plan_code: string
  public_name: string
  public_summary: string | null
  public_badge: string | null
  audience_type: 'company' | 'agency'
  company_form_scope: string
  cta_label: string
  cta_href: string
  marketing_metadata: Record<string, unknown>
  currency: string
  monthly_price_ex_vat: number
  billing_interval: string
  price_from_label: string
  features_json: Array<{ code: string; name: string; category: string; limitValue: number | null; limitUnit: string | null }>
  limits_json: Record<string, { value: number | null; unit: string | null }>
  public_sort_order: number
}

function normalizePlan(row: Record<string, unknown>): PublicPricePlan | null {
  const raw = row.monthly_price_ex_vat
  const amount = Number(raw)
  const currency = String(row.currency ?? '').toUpperCase()
  const interval = String(row.billing_interval ?? '')
  if ((typeof raw !== 'number' && typeof raw !== 'string') || !String(raw).trim() ||
      !Number.isFinite(amount) || amount < 0 || !/^[A-Z]{3}$/.test(currency) ||
      !['month', 'year', 'one_time'].includes(interval)) {
    log.error('invalid public plan price')
    return null
  }
  return {
    plan_id: String(row.plan_id),
    plan_version_id: String(row.plan_version_id),
    plan_code: String(row.plan_code),
    public_name: String(row.public_name ?? 'Nordklart'),
    public_summary: typeof row.public_summary === 'string' ? row.public_summary : null,
    public_badge: typeof row.public_badge === 'string' ? row.public_badge : null,
    audience_type: row.audience_type === 'agency' ? 'agency' : 'company',
    company_form_scope: String(row.company_form_scope ?? 'company_all'),
    cta_label: String(row.cta_label ?? 'Kom igång'),
    cta_href: String(row.cta_href ?? '/register'),
    marketing_metadata: typeof row.marketing_metadata === 'object' && row.marketing_metadata !== null ? row.marketing_metadata as Record<string, unknown> : {},
    currency,
    monthly_price_ex_vat: amount,
    billing_interval: interval,
    price_from_label: `Från ${planMoney(amount, currency)}${planIntervalSuffix(interval)}`,
    features_json: Array.isArray(row.features_json) ? row.features_json as PublicPricePlan['features_json'] : [],
    limits_json: typeof row.limits_json === 'object' && row.limits_json !== null ? row.limits_json as PublicPricePlan['limits_json'] : {},
    public_sort_order: Number(row.public_sort_order ?? 100),
  }
}

// Only the anonymous public catalogue is shared. Never cache completed
// reads or use this pending request for a selected plan at registration.
let pendingCatalogue: Promise<PublicPricePlan[]> | undefined

export function listPublicPricePlans(): Promise<PublicPricePlan[]> {
  pendingCatalogue ??= withReadDeadline(PRICE_READ_MS, readPublicCatalogue).catch(error => {
    if (!(error instanceof TimeoutError)) throw error
    log.error('public catalogue timed out')
    return []
  }).finally(() => {
    pendingCatalogue = undefined
  })
  return pendingCatalogue
}

async function readPublicCatalogue(signal: AbortSignal): Promise<PublicPricePlan[]> {
  const supabase = createServiceClient()
  const { data, error } = await supabase
    .from('public_price_plans_v')
    .select('*')
    .order('audience_type', { ascending: true })
    .order('public_sort_order', { ascending: true })
    .abortSignal(signal)

  if (error) {
    log.error('public plans unavailable', { code: error.code, message: error.message })
    return []
  }

  return (data ?? []).flatMap(row => normalizePlan(row as Record<string, unknown>) ?? [])
}

export type PublicPricePlanLookup =
  | { ok: true; plan: PublicPricePlan | null }
  | { ok: false }

/** One public plan version by id (registration page); null when not public. */
export async function getPublicPricePlan(planVersionId: string): Promise<PublicPricePlanLookup> {
  try {
    return await withReadDeadline(PRICE_READ_MS, signal => readSelectedPlan(planVersionId, signal))
  } catch (error) {
    if (!(error instanceof TimeoutError)) throw error
    log.error('public plan timed out')
    return { ok: false }
  }
}

async function readSelectedPlan(planVersionId: string, signal: AbortSignal): Promise<PublicPricePlanLookup> {
  const supabase = createServiceClient()
  const { data, error } = await supabase
    .from('public_price_plans_v')
    .select('*')
    .eq('plan_version_id', planVersionId)
    .abortSignal(signal)
    .maybeSingle()

  if (error) {
    log.error('public plan unavailable', { code: error.code, message: error.message })
    return { ok: false }
  }
  if (!data) return { ok: true, plan: null }
  const plan = normalizePlan(data as Record<string, unknown>)
  return plan ? { ok: true, plan } : { ok: false }
}

export function planLimitLabel(plan: PublicPricePlan, code: string, fallback: string) {
  const limit = plan.limits_json?.[code]
  if (!limit) return fallback
  if (limit.value === null || limit.value === undefined) return 'Obegränsat'
  return `${limit.value}${limit.unit ? ` ${limit.unit}` : ''}`
}
