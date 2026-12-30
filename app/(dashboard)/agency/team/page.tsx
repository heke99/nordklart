import { redirect } from 'next/navigation'
import { fetchAllRows } from '@/lib/supabase/fetch-all'
import { dashboardSession } from '@/lib/supabase/dashboard-session'
import { SessionUnavailable } from '@/components/dashboard/SessionUnavailable'
import { AGENCY_ADMIN_ROLES } from '@/lib/agency/commercial'
import { AGENCY_INVITE_ROLE_LABELS } from '@/lib/email/invite-templates'
import { InviteStaffDialog } from '@/components/agency/InviteStaffDialog'
import { PendingStaffInvites } from '@/components/agency/PendingStaffInvites'

export default async function AgencyTeamPage() {
  const { supabase, user, unavailable } = await dashboardSession()
  if (unavailable) return <SessionUnavailable />
  if (!user) redirect('/login')
  const { data: memberships, error } = await supabase.from('agency_members')
    .select('agency_id, role, agencies:agency_id(name)')
    .eq('user_id', user.id).eq('status', 'active').order('agency_id')
  if (error) throw new Error('Byråerna kunde inte läsas.')
  if (!memberships?.length) redirect('/app')

  const staff = await fetchAllRows<{ id: string; agency_id: string; user_id: string; role: string }>(({ from, to }) =>
    supabase.from('agency_members')
      .select('id, agency_id, user_id, role')
      .in('agency_id', memberships.map(row => row.agency_id)).eq('status', 'active')
      .order('joined_at').order('id').range(from, to))
  // Keep the IN list below request URL limits, including on large teams.
  const ids = [...new Set(staff.map(row => row.user_id))]
  const names = new Map<string, string>()
  for (let offset = 0; offset < ids.length; offset += 100) {
    const { data: profiles, error: profileError } = await supabase.from('profiles')
      .select('id, full_name').in('id', ids.slice(offset, offset + 100))
    if (profileError) throw new Error('Byråns medarbetarprofiler kunde inte läsas.')
    for (const profile of profiles ?? []) {
      if (profile.full_name) names.set(profile.id, profile.full_name)
    }
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Byråteam</h1>
      {memberships.map(membership => {
        const agency = Array.isArray(membership.agencies) ? membership.agencies[0] : membership.agencies
        const members = staff.filter(row => row.agency_id === membership.agency_id)
        const admin = AGENCY_ADMIN_ROLES.some(role => role === membership.role)
        return (
          <section key={membership.agency_id} className="space-y-4 rounded-xl border p-4">
            <h2 className="font-medium">{agency?.name ?? 'Byrå'} · {members.length} aktiva medarbetare</h2>
            <ul className="divide-y">
              {members.map((member, index) => (
                <li className="flex flex-wrap justify-between gap-2 py-2" key={member.id}>
                  <span>{names.get(member.user_id) || `Medarbetare ${index + 1}`}{member.user_id === user.id && ' (du)'}</span>
                  <span>{member.role === 'agency_owner' ? 'byråägare' : AGENCY_INVITE_ROLE_LABELS[member.role] ?? member.role}</span>
                </li>
              ))}
            </ul>
            {admin && <>
              <InviteStaffDialog agencyId={membership.agency_id} />
              <PendingStaffInvites agencyId={membership.agency_id} />
            </>}
          </section>
        )
      })}
    </div>
  )
}
