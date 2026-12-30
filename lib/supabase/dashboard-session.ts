import { cache } from 'react'
import { createClient } from '@/lib/supabase/server'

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
