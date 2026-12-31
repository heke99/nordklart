import { userLookupFetch } from './user-lookup-fetch'
import { isAuthUnavailable } from '@/lib/auth/unavailable'
import { cache } from 'react'
import { createClient } from '@/lib/supabase/server'
import { listAccessibleCompanies, normalizeAccess } from '@/lib/access/company'
import { resolveActiveCompany } from '@/lib/company/context'
import type { SupabaseClient } from '@supabase/supabase-js'

// React cache is scoped to the current server render, never shared across
// consultants. A fresh request still checks the session against Supabase.
export const dashboardSession = cache(async () => {
  const supabase = await createClient({ fetch: userLookupFetch })
  const { data: { user }, error } = await supabase.auth.getUser()
  const unavailable = !user && isAuthUnavailable(error)
  return { supabase, user, unavailable }
})

// The shell, /app and the agency directory share one server render. Keep
// these reads request-scoped and keyed by the authenticated client. The
// switch action and the following navigation always consult the DB anew.
export const dashboardCompanies = cache(listAccessibleCompanies)

export const dashboardCompany = cache(async (supabase: SupabaseClient, userId: string) => {
  // The selection and role belong to the same database snapshot. A new
  // navigation runs this again, including when another tab switched company.
  const result = await supabase.rpc('dashboard_workspace', {}, { get: true })
  if (!result.error) {
    const rows = result.data
    const row = rows?.[0]
    if (!Array.isArray(rows) || rows.length > 1 || (rows.length === 1 && row?.user_id !== userId)) {
      throw new Error('Företagsvalet kunde inte läsas.')
    }
    const workspacePrefs = row ? {
      active_company_id: row.active_company_id,
      active_workspace_type: row.active_workspace_type,
      active_agency_id: row.active_agency_id,
    } : null
    if (row?.company_access) {
      const access = normalizeAccess(row.company_access)
      if (access.companyId !== row.active_company_id) throw new Error('Företagsvalet kunde inte läsas.')
      if (access.canRead) return { companyId: access.companyId, access, workspacePrefs }
    }
    const selected = await resolveActiveCompany(supabase, null, dashboardCompanies)
    return { ...selected, workspacePrefs }
  }
  // Support the previous schema only when the new RPC is unavailable.
  // Never interpret a failed read as an empty selection.
  if (!['PGRST202', '42883'].includes(result.error.code)) {
    throw new Error('Företagsvalet kunde inte läsas.')
  }
  const { data: workspacePrefs, error } = await supabase
    .from('user_preferences')
    .select('active_company_id, active_workspace_type, active_agency_id')
    .eq('user_id', userId)
    .maybeSingle()
  // A failed read during a switch must not silently select the first company.
  if (error) throw new Error('Företagsvalet kunde inte läsas.')
  const selected = await resolveActiveCompany(supabase, workspacePrefs?.active_company_id, dashboardCompanies)
  return { ...selected, workspacePrefs }
})

// Newly linked companies may have no settings row. The company_id unique
// index guarantees zero or one record. Do not mask an actual read failure.
export const dashboardSettings = cache(async (
  supabase: Awaited<ReturnType<typeof createClient>>,
  companyId: string,
) => {
  const { data, error } = await supabase
    .from('company_settings')
    .select('company_name,is_sandbox,ore_rounding')
    .eq('company_id', companyId)
    .maybeSingle()
  if (error) throw new Error('Företagsinställningarna kunde inte läsas.')
  return data
})
