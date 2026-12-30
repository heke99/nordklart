import { requireAuth } from '@/lib/auth/require-auth'
import { resolveCompanyAccess } from '@/lib/access/company'

const headers = { 'Cache-Control': 'private, no-store' }

// After a lost switch response, only the persisted preference is evidence
// of the active selection. Neither the old cookie nor a directory fallback
// may supply it. Keep this read outside the dashboard's onboarding proxy.
export async function GET() {
  const unavailable = () => Response.json({ code: 'selection_unconfirmed' }, { status: 503, headers })
  try {
    const auth = await requireAuth()
    if (auth.error) return auth.error
    const { data, error } = await auth.supabase
      .from('user_preferences')
      .select('active_company_id')
      .eq('user_id', auth.user.id)
      .maybeSingle()
    const companyId = data?.active_company_id
    if (error || !companyId) return unavailable()
    const access = await resolveCompanyAccess(auth.supabase, companyId)
    if (!access?.canRead) return unavailable()
    return Response.json({ companyId }, { headers })
  } catch {
    return unavailable()
  }
}
