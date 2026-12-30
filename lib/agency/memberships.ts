import { cache } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createLogger } from '@/lib/logger'
import { countedRows } from '@/lib/supabase/counted-rows'

const log = createLogger('agency-memberships')

// Layouts and the list can render concurrently. Share only this server
// render's result for the same authenticated client and user. A new request
// must recheck membership, including after an unavailable response.
export const agencyMemberships = cache(async (supabase: SupabaseClient, userId: string) => {
  try {
    return await countedRows(({ from, to }) => supabase.from('agency_members')
      .select('agency_id, role, agencies:agency_id(company_id, name)', { count: 'exact' })
      .eq('user_id', userId).eq('status', 'active').order('agency_id').range(from, to),
      row => row.agency_id)
  } catch {
    // Only a successful, empty list establishes absence of membership.
    log.warn('Byråtillhörigheten kunde inte läsas.')
    return null
  }
})
