import type { SupabaseClient } from '@supabase/supabase-js'
import { cookies } from 'next/headers'
import { listAccessibleCompanies, resolveCompanyAccess } from '@/lib/access/company'

const COMPANY_COOKIE = 'nordklart-company-id'

/**
 * Resolves the active accounting company from user_preferences. The preference
 * is valid for direct memberships, agency-client access and platform admins.
 * This keeps app context aligned with the DB resolver/RLS source of truth.
 */
export async function getActiveCompanyId(
  supabase: SupabaseClient,
  userId: string,
): Promise<string | null> {
  const { data: prefs } = await supabase
    .from('user_preferences')
    .select('active_company_id')
    .eq('user_id', userId)
    .maybeSingle()

  return (await resolveActiveCompany(supabase, prefs?.active_company_id)).companyId
}

// Keep the verified access result for renderers that also need the role.
// The fallback directory may use legacy memberships, so its first row
// selects a company but does not replace the per-company access check.
export async function resolveActiveCompany(
  supabase: SupabaseClient,
  preferredId: string | null | undefined,
  directory = listAccessibleCompanies,
) {
  if (preferredId) {
    const access = await resolveCompanyAccess(supabase, preferredId)
    if (access?.canRead) return { companyId: preferredId, access }
  }

  const companies = await directory(supabase)
  return { companyId: companies[0]?.companyId ?? null, access: null }
}

/** Returns all directly, agency and platform-accessible companies. */
export async function getUserCompanies(
  supabase: SupabaseClient,
  _userId: string,
) {
  return listAccessibleCompanies(supabase)
}

export class CompanyAccessDenied extends Error {}

export type CompanySwitchStep = 'company' | 'save' | 'cookie'

/**
 * Sets the active accounting company after resolving effective access. The
 * workspace UI may be agency/platform, but bookkeeping always retains an
 * explicit company context for RLS and immutable accounting operations.
 */
export async function setActiveCompany(
  supabase: SupabaseClient,
  userId: string,
  companyId: string,
  onStep?: (step: CompanySwitchStep) => void,
  signal?: AbortSignal,
): Promise<void> {
  signal?.throwIfAborted()
  onStep?.('company')
  const access = await resolveCompanyAccess(supabase, companyId)
  if (!access?.canRead) {
    throw new CompanyAccessDenied('User is not allowed to access this company')
  }

  // A disconnected request waiting on access must not overwrite a newer
  // selection. Once submitted, the write can commit even after disconnect.
  signal?.throwIfAborted()
  onStep?.('save')
  const { error } = await supabase
    .from('user_preferences')
    .upsert(
      {
        user_id: userId,
        active_company_id: companyId,
        active_workspace_type: access.accessSource === 'agency' ? 'agency' : 'company',
        active_agency_id: access.agencyId,
      },
      { onConflict: 'user_id' },
    )
  if (error) throw error

  // Only reaching the cookie step confirms that the preference was saved.
  onStep?.('cookie')
  const cookieStore = await cookies()
  cookieStore.set(COMPANY_COOKIE, companyId, {
    path: '/',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 60 * 60 * 24 * 365,
  })
}

export async function requireCompanyId(
  supabase: SupabaseClient,
  userId: string,
): Promise<string> {
  const companyId = await getActiveCompanyId(supabase, userId)
  if (!companyId) throw new Error('No company context')
  return companyId
}
