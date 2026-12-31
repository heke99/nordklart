import { cache } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ensureSandboxAgentProfile } from '@/lib/sandbox/ensure-agent'

async function readIdentity(supabase: SupabaseClient, companyId: string) {
  const { data } = await supabase
    .from('agent_profiles')
    .select('display_name, avatar_id, verified_at')
    .eq('company_id', companyId)
    .maybeSingle()
  return data
}

// The layout and /app share a client and company only for this server render.
// Cache the resolved request, not the SDK query builder (a reusable thenable).
export const dashboardAgentIdentity = cache(readIdentity)

// Keep sandbox seeding after the caller's checks. Reload directly to bypass
// the cached initial read, which may have found no profile at all.
const backfillAndReload = cache(async (supabase: SupabaseClient, companyId: string) => {
  await ensureSandboxAgentProfile(supabase, companyId)
  return readIdentity(supabase, companyId)
})

export async function resolveDashboardAgentIdentity(
  supabase: SupabaseClient,
  companyId: string,
  isSandbox: boolean,
  initial: Awaited<ReturnType<typeof readIdentity>>,
) {
  if (!isSandbox || initial?.verified_at) return initial
  return (await backfillAndReload(supabase, companyId)) ?? initial
}
