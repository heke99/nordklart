import { agencyMemberships } from '@/lib/agency/memberships'
import { AgencyUnavailable } from '@/components/agency/AgencyUnavailable'
import { redirect } from 'next/navigation'
import { dashboardSession } from '@/lib/supabase/dashboard-session'
import { SessionUnavailable } from '@/components/dashboard/SessionUnavailable'

export default async function AgencyLayout({ children }: { children: React.ReactNode }) {
  const { supabase, user, unavailable } = await dashboardSession()
  if (unavailable) return <SessionUnavailable />
  if (!user) redirect('/login')

  const memberships = await agencyMemberships(supabase, user.id)
  if (memberships === null) return <AgencyUnavailable />
  if (!memberships.length) redirect('/app')
  return children
}
