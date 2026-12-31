import { agencyBatches, mergeAgencyClients } from '@/lib/agency/batches'
import { agencyMemberships } from '@/lib/agency/memberships'
import { AgencyUnavailable } from '@/components/agency/AgencyUnavailable'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { dashboardSession } from '@/lib/supabase/dashboard-session'
import { SessionUnavailable } from '@/components/dashboard/SessionUnavailable'
import { AGENCY_ADMIN_ROLES } from '@/lib/agency/commercial'
import { InviteStaffDialog } from '@/components/agency/InviteStaffDialog'
import { PendingStaffInvites } from '@/components/agency/PendingStaffInvites'
import { NordklartActionCard, NordklartPageShell, NordklartStatCard } from '@/components/nordklart/NordklartShell'
import { Button } from '@/components/ui/button'
import { countedRows } from '@/lib/supabase/counted-rows'
import { buildAgencyWorkQueue, type AgencyClientOverviewRow } from '@/lib/agency/work-queue'

export const dynamic = 'force-dynamic'

async function countOrThrow(query: PromiseLike<{ count: number | null; error: unknown }>) {
  const { count, error } = await query
  if (error || count == null || !Number.isSafeInteger(count) || count < 0) throw new Error('Byråns statistik kunde inte läsas.')
  return count
}

export default async function AgencyPage() {
  const { supabase, user, unavailable } = await dashboardSession()
  if (unavailable) return <SessionUnavailable />
  if (!user) redirect('/login')

  const memberships = await agencyMemberships(supabase, user.id)
  if (memberships === null) return <AgencyUnavailable />
  if (!memberships.length) redirect('/app')
  const agencyIds = memberships.map((m) => m.agency_id)
  const groups = await agencyBatches(agencyIds, ids => Promise.all([
    countOrThrow(supabase.from('agency_clients').select('*', { count: 'exact', head: true }).in('agency_id', ids).neq('status', 'ended')),
    countOrThrow(supabase.from('agency_clients').select('*', { count: 'exact', head: true }).in('agency_id', ids).eq('status', 'active')),
    countOrThrow(supabase.from('review_queue_items').select('*', { count: 'exact', head: true }).in('agency_id', ids).in('status', ['open', 'in_review'])),
    countOrThrow(supabase.from('agency_templates').select('*', { count: 'exact', head: true }).in('agency_id', ids).eq('status', 'active')),
    countedRows<AgencyClientOverviewRow>(({ from, to }) =>
      supabase.from('agency_client_overview_v')
        .select('agency_id, company_id, company_name, primary_accountant_name, bank_status, review_items_count, vat_status, invoice_status, supplier_invoice_status, next_deadline_at', { count: 'exact' })
        .in('agency_id', ids).eq('agency_client_status', 'active')
        .order('company_name').order('agency_id').order('company_id').range(from, to),
      row => row.agency_id && row.company_id && `${row.agency_id}:${row.company_id}`),
  ]))
  // The active links and paginated overview are independent reads. Check
  // each batch before ranking so opposing discrepancies cannot cancel out.
  // The directory can still show individually confirmed clients.
  if (groups.some(([all, active, , , overview]) => active > all || active !== overview.length)) {
    return (
      <div className="space-y-4 text-center">
        <AgencyUnavailable clients />
        <Button asChild variant="secondary"><Link href="/agency/clients">Öppna kundlistan</Link></Button>
      </div>
    )
  }
  const total = (column: 0 | 1 | 2 | 3) => groups.reduce((sum, group) => sum + group[column], 0)
  const clientCount = total(0)
  const activeClientCount = total(1)
  const reviewCount = total(2)
  const templateCount = total(3)
  const clients = mergeAgencyClients(groups.map(group => group[4]))
  const latestClients = clients.slice(0, 5)
  const workQueue = buildAgencyWorkQueue(clients)

  const adminMembership = memberships.find((m) =>
    (AGENCY_ADMIN_ROLES as readonly string[]).includes(m.role),
  )

  return (
    <NordklartPageShell
      eyebrow="Redovisningsbyrå"
      title="Byråläge för kunder, deadlines och granskning"
      description="Nordklart ger byrån översikt över kundstatus, ansvariga konsulter, deadlines och granskning utan att kundernas data blandas."
      actions={
        <div className="flex flex-wrap gap-2">
          {adminMembership ? <InviteStaffDialog agencyId={adminMembership.agency_id} /> : null}
          <Button asChild>
            <Link href="/agency/clients">Visa kundstatus</Link>
          </Button>
        </div>
      }
    >
      <div className="grid gap-4 md:grid-cols-4">
        <NordklartStatCard label="Byråkopplingar" value={memberships?.length || 0} description="Byråkopplingar där du har behörighet." tone="primary" />
        <NordklartStatCard label="Kundbolag" value={clientCount || 0} description="Alla kunder kopplade till dina byråer." />
        <NordklartStatCard label="Aktiva kunder" value={activeClientCount || 0} description="Kunder med aktiv byrårelation." tone="success" />
        <NordklartStatCard label="Att granska" value={reviewCount || 0} description="Öppna ärenden i gemensam kö." tone="warning" />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <NordklartActionCard meta="Kundstatus" title="En vy per byråkund" description="Kundöversikten samlar bankstatus, granskning, moms, bokslut och nästa deadline.">
          <Button asChild variant="secondary" size="sm"><Link href="/agency/clients">Öppna kundlistan</Link></Button>
        </NordklartActionCard>
        <NordklartActionCard meta="Team" title="Ansvarig konsult" description="Varje kund kan tilldelas ansvarig konsult med rätt behörighet för arbetet." />
        <NordklartActionCard meta="Mallar" title={`${templateCount || 0} aktiva byråmallar`} description="Återanvändbara mallar hjälper byrån att standardisera onboarding, deadlines, granskning och rapporter." />
      </div>

      {adminMembership ? <PendingStaffInvites agencyId={adminMembership.agency_id} /> : null}

      {/* Work queue — clients ranked by urgency (deadlines, review, bank, moms). */}
      <div className="rounded-3xl border bg-card p-5 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-xl font-semibold">Arbetskö</h2>
          <span className="text-sm text-muted-foreground">{workQueue.length === 0 ? 'Allt är i fas' : `${workQueue.length} kunder behöver åtgärd`}</span>
        </div>
        {workQueue.length > 0 ? (
          <div className="mt-4 space-y-3">
            {workQueue.slice(0, 8).map((entry) => (
              <div key={`${entry.agencyId}:${entry.companyId}`} className="flex flex-col gap-2 rounded-2xl border bg-background/70 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="truncate font-medium">{entry.companyName}</div>
                  <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
                    {entry.items.map((item) => (
                      <li key={item.code} className="text-xs text-muted-foreground">{item.label_sv}</li>
                    ))}
                  </ul>
                  {entry.primaryAccountantName ? (
                    <p className="mt-1 text-xs text-muted-foreground">Ansvarig: {entry.primaryAccountantName}</p>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-4 text-sm text-muted-foreground">Inga kunder behöver åtgärd just nu.</p>
        )}
      </div>

      <div className="rounded-3xl border bg-card p-5 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-xl font-semibold">Senaste kundstatus</h2>
          <Button asChild variant="ghost" size="sm"><Link href="/agency/clients">Visa alla</Link></Button>
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-5">
          {(latestClients ?? []).map((client) => (
            <div key={`${client.agency_id}:${client.company_id}`} className="rounded-2xl border bg-background/70 p-4">
              <div className="truncate font-medium">{client.company_name}</div>
              <div className="mt-2 text-xs text-muted-foreground">Bank: {client.bank_status}</div>
              <div className="text-xs text-muted-foreground">Granska: {client.review_items_count}</div>
              <div className="text-xs text-muted-foreground">Deadline: {client.next_deadline_at ?? 'ingen'}</div>
            </div>
          ))}
          {(!latestClients || latestClients.length === 0) ? <div className="rounded-2xl border bg-background/70 p-4 text-sm text-muted-foreground">Inga kunder att visa ännu.</div> : null}
        </div>
      </div>
    </NordklartPageShell>
  )
}
