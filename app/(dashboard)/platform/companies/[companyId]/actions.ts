'use server'

import { revalidatePath } from 'next/cache'
import { redirect, unstable_rethrow } from 'next/navigation'
import { requirePlatformAdmin } from '@/lib/auth/platform'

function fail(companyId: string, message: string): never {
  redirect(`/platform/companies/${companyId}?error=${encodeURIComponent(message)}`)
}

function done(companyId: string, message: string): never {
  redirect(`/platform/companies/${companyId}?notice=${encodeURIComponent(message)}`)
}

function text(formData: FormData, key: string, required = false) {
  const value = String(formData.get(key) ?? '').trim()
  if (required && !value) throw new Error('required')
  return value || null
}

function dateValue(formData: FormData, key: string) {
  const value = text(formData, key)
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) throw new Error('invalid_date')
  return date.toISOString()
}

function numberValue(formData: FormData, key: string, fallback: number) {
  const raw = text(formData, key)
  if (!raw) return fallback
  const parsed = Number(raw.replace(',', '.'))
  if (!Number.isFinite(parsed) || parsed <= 0) throw new Error('invalid_number')
  return parsed
}

function revalidateCompanyCommercialAccess(companyId: string) {
  revalidatePath('/platform/companies')
  revalidatePath(`/platform/companies/${companyId}`)
  revalidatePath('/settings/billing')
  revalidatePath('/', 'layout')
}

async function verifyGrantedFeature(
  supabase: Awaited<ReturnType<typeof requirePlatformAdmin>>['supabase'],
  companyId: string,
  featureCode: string,
) {
  const { data, error } = await supabase.rpc('company_feature_access', {
    p_company_id: companyId,
    p_feature_code: featureCode,
  })
  const row = Array.isArray(data) ? data[0] as { allowed?: boolean; reason?: string | null } | undefined : undefined
  if (error || row?.allowed !== true) {
    throw new Error(`Åtkomsten skapades men kunde inte verifieras (${row?.reason ?? error?.message ?? 'okänd orsak'}).`)
  }
}

async function assertCompany(companyId: string) {
  const { supabase } = await requirePlatformAdmin()
  const { data, error } = await supabase.from('companies').select('id').eq('id', companyId).maybeSingle()
  if (error || !data) fail(companyId, 'Bolaget finns inte eller kan inte administreras.')
  return supabase
}

export async function setCompanySubscriptionFromCardAction(formData: FormData) {
  const companyId = text(formData, 'company_id', true)!
  try {
    const supabase = await assertCompany(companyId)
    const planVersionId = text(formData, 'plan_version_id', true)!
    const status = text(formData, 'status', true) || 'active'
    const periodEnd = dateValue(formData, 'current_period_end')
    const note = text(formData, 'note') || 'Manuellt administrerat från bolagskortet'

    const { error } = await supabase.rpc('platform_set_company_subscription', {
      p_company_id: companyId,
      p_plan_version_id: planVersionId,
      p_status: status,
      p_starts_at: new Date().toISOString(),
      p_current_period_end: periodEnd,
      p_trial_ends_at: null,
      p_override_note: note,
    })
    if (error) fail(companyId, error.message || 'Abonnemanget kunde inte uppdateras.')
    revalidatePath('/platform/companies')
    revalidatePath(`/platform/companies/${companyId}`)
    done(companyId, 'Bolagets abonnemang har uppdaterats och audit-loggats.')
  } catch (error) {
    unstable_rethrow(error)
    fail(companyId, error instanceof Error && error.message !== 'required' ? error.message : 'Ett obligatoriskt fält saknas.')
  }
}

export async function addSubscriptionItemFromCardAction(formData: FormData) {
  const companyId = text(formData, 'company_id', true)!
  try {
    const supabase = await assertCompany(companyId)
    const subscriptionId = text(formData, 'subscription_id', true)!
    const planVersionId = text(formData, 'plan_version_id', true)!
    const quantity = numberValue(formData, 'quantity', 1)
    const currentPeriodEnd = dateValue(formData, 'current_period_end')
    const note = text(formData, 'note') || 'Tillägg administrerat från bolagskortet'

    const { error } = await supabase.rpc('platform_add_subscription_item', {
      p_subscription_id: subscriptionId,
      p_plan_version_id: planVersionId,
      p_item_type: 'addon',
      p_quantity: quantity,
      p_current_period_end: currentPeriodEnd,
      p_note: note,
    })
    if (error) fail(companyId, error.message || 'Tillägget kunde inte läggas till.')
    revalidatePath('/platform/companies')
    revalidatePath(`/platform/companies/${companyId}`)
    done(companyId, 'Tillägget har lagts till och audit-loggats.')
  } catch (error) {
    unstable_rethrow(error)
    fail(companyId, error instanceof Error && error.message !== 'required' ? error.message : 'Ett obligatoriskt fält saknas.')
  }
}

export async function grantCompanyAccessFromCardAction(formData: FormData) {
  const companyId = text(formData, 'company_id', true)!
  try {
    const supabase = await assertCompany(companyId)
    const grantType = text(formData, 'grant_type', true)!
    const startsAt = dateValue(formData, 'starts_at') || new Date().toISOString()
    const expiresAt = dateValue(formData, 'expires_at')
    const note = text(formData, 'note') || 'Beviljad från bolagskortet'
    const rpcName = grantType === 'complimentary_bankgiro'
      ? 'platform_grant_complimentary_bankgiro'
      : 'platform_grant_complimentary_full_access'

    const { error } = await supabase.rpc(rpcName, {
      p_company_id: companyId,
      p_starts_at: startsAt,
      p_expires_at: expiresAt,
      p_note: note,
    })
    if (error) throw new Error(error.message || 'Åtkomsten kunde inte beviljas.')
    if (new Date(startsAt).getTime() <= Date.now() + 1_000) {
      await verifyGrantedFeature(
        supabase,
        companyId,
        grantType === 'complimentary_bankgiro' ? 'bankgiro.application' : 'bookkeeping.core',
      )
    }
    revalidateCompanyCommercialAccess(companyId)
  } catch (error) {
    unstable_rethrow(error)
    fail(companyId, error instanceof Error && error.message !== 'required' ? error.message : 'Ett obligatoriskt fält saknas.')
  }

  done(companyId, 'Åtkomsten har beviljats och verifierats.')
}

export async function revokeCompanyAccessFromCardAction(formData: FormData) {
  const companyId = text(formData, 'company_id', true)!
  try {
    const supabase = await assertCompany(companyId)
    const grantId = text(formData, 'grant_id', true)!
    const reason = text(formData, 'reason', true)
    const { error } = await supabase.rpc('platform_revoke_commercial_access_grant', {
      p_grant_id: grantId,
      p_reason: reason,
    })
    if (error) throw new Error(error.message || 'Åtkomsten kunde inte återkallas.')
    revalidateCompanyCommercialAccess(companyId)
  } catch (error) {
    unstable_rethrow(error)
    fail(companyId, error instanceof Error && error.message !== 'required' ? error.message : 'Ett obligatoriskt fält saknas.')
  }

  done(companyId, 'Åtkomsten har återkallats och audit-loggats.')
}

export async function createFiscalYearFromCompanyCardAction(formData: FormData) {
  const companyId = text(formData, 'company_id', true)!
  try {
    const { user } = await requirePlatformAdmin()
    await assertCompany(companyId)
    const name = text(formData, 'name', true)!
    const periodStart = text(formData, 'period_start', true)!
    const periodEnd = text(formData, 'period_end', true)!
    const { createServiceClient } = await import('@/lib/supabase/server')
    const serviceDb = createServiceClient()
    const requestId = `platform_${crypto.randomUUID()}`
    const { data, error } = await serviceDb.rpc('create_fiscal_year_atomic_internal', {
      p_company_id: companyId,
      p_actor_user_id: user.id,
      p_name: name,
      p_period_start: periodStart,
      p_period_end: periodEnd,
      p_request_id: requestId,
    })
    if (error) fail(companyId, error.message || 'Räkenskapsåret kunde inte skapas.')
    const period = Array.isArray(data) ? data[0] : data
    revalidatePath(`/platform/companies/${companyId}`)
    done(companyId, `Räkenskapsåret ${period?.name ?? name} har skapats atomiskt.`)
  } catch (error) {
    unstable_rethrow(error)
    fail(companyId, error instanceof Error && error.message !== 'required' ? error.message : 'Kontrollera namn och datum.')
  }
}
