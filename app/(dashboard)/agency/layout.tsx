import { redirect } from 'next/navigation'
import { dashboardSession } from '@/lib/supabase/dashboard-session'
import { SessionUnavailable } from '@/components/dashboard/SessionUnavailable'

export default async function AgencyLayout({ children }: { children: React.ReactNode }) {
  const { supabase, user, unavailable } = await dashboardSession()
  if (unavailable) return <SessionUnavailable />
  if (!user) redirect('/login')

  const { data: membership, error } = await supabase
    .from('agency_members')
    .select('agency_id')
    .eq('user_id', user.id)
    .eq('status', 'active')
    .limit(1)
    .maybeSingle()

  if (error) throw new Error('Byråtillhörigheten kunde inte läsas.')
  if (!membership) redirect('/app')
  return children
}
