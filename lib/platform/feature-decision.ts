import type { SupabaseClient } from '@supabase/supabase-js'
import type { FeatureCode } from './feature-codes'

// company_feature_access is STABLE and returns exactly one decision, even
// for a denial. GET allows bounded transport retries of this read alone.
export async function readFeatureDecision(db: SupabaseClient, companyId: string, feature: FeatureCode) {
  const { data, error } = await db.rpc('company_feature_access', {
    p_company_id: companyId,
    p_feature_code: feature,
  }, { get: true })
  if (error) return { row: null, error }
  if (!Array.isArray(data) || data.length !== 1 || typeof data[0]?.allowed !== 'boolean') {
    return { row: null, error: { message: 'Unexpected company_feature_access response' } }
  }
  return { row: data[0] as { allowed: boolean }, error: null }
}
