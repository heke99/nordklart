import { cache } from 'react'
import { createClient } from '@/lib/supabase/server'
import { listAccessibleCompanies } from '@/lib/access/company'
import { resolveActiveCompany } from '@/lib/company/context'
import type { SupabaseClient } from '@supabase/supabase-js'

// A busy server can reuse a keep-alive socket just as its peer closes it.
// Retry only the idempotent user read, never a refresh, mutation or HTTP error.
export const dashboardFetch: typeof fetch = async (input, init) => {
  try {
    return await fetch(input, init)
  } catch (error) {
    const code = error instanceof Error ? (error.cause as { code?: string } | undefined)?.code : null
    if ((code !== 'UND_ERR_SOCKET' && code !== 'ECONNRESET') ||
        typeof input !== 'string' || (init?.method ?? 'GET') !== 'GET' ||
        init?.body || init?.signal?.aborted || !input.split('?')[0].endsWith('/auth/v1/user')) {
      throw error
    }
    // A signal opts out of Next's request memoization for this retry.
    const timeout = AbortSignal.timeout(5000)
    return fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout })
  }
}

// React cache is scoped to the current server render, never shared across
// consultants. A fresh request still checks the session against Supabase.
export const dashboardSession = cache(async () => {
  const supabase = await createClient({ fetch: dashboardFetch })
  const { data: { user }, error } = await supabase.auth.getUser()
  const unavailable = !user && !!error && (
    error.name === 'AuthRetryableFetchError' || error.status === 429 ||
    (error.status ?? 0) >= 500 || (!error.status && error.message === 'fetch failed')
  )
  return { supabase, user, unavailable }
})

// The shell, /app and the agency directory share one server render. Keep
// these reads request-scoped and keyed by the authenticated client. The
// switch action and the following navigation always consult the DB anew.
export const dashboardCompanies = cache(listAccessibleCompanies)

export const dashboardCompany = cache(async (supabase: SupabaseClient, userId: string) => {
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
