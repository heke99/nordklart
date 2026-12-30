import { agencyBatches, mergeAgencyClients } from '@/lib/agency/batches'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { dashboardSession } from '@/lib/supabase/dashboard-session'
import { SessionUnavailable } from '@/components/dashboard/SessionUnavailable'
import { listAccessibleCompanies } from '@/lib/access/company'
import { AGENCY_ADMIN_ROLES } from '@/lib/agency/commercial'
import { countedRows } from '@/lib/supabase/counted-rows'
import { formatAgencyStatus } from '@/lib/agency/dashboard'
import { AddClientDialog, type LinkableCompany } from '@/components/agency/AddClientDialog'
import { AgencyClientList, type ClientListRow } from '@/components/agency/AgencyClientList'
import { NordklartPageShell, NordklartStatCard } from '@/components/nordklart/NordklartShell'
import { Button } from '@/components/ui/button'

export const dynamic = 'force-dynamic'

export default async function AgencyClientsPage() {
  const { supabase, user, unavailable } = await dashboardSession()
  if (unavailable) return <SessionUnavailable />
  if (!user) redirect('/login')

  const memberships = await countedRows(({ from, to }) => supabase.from('agency_members')
    .select('agency_id, role, agencies:agency_id(company_id, name)', { count: 'exact' })
    .eq('user_id', user.id).eq('status', 'active').order('agency_id').range(from, to),
    row => row.agency_id)
  const adminMemberships = memberships.filter(m => AGENCY_ADMIN_ROLES.some(role => m.role === role))
  const agencyIds = memberships.map(row => row.agency_id)
  if (!agencyIds.length) redirect('/app')
  // The bankgiro column in the overview performs a further subquery per
  // client. This page never displays it. Keep the two result sets complete.
  // The active overview already has company names. Only invitations and
  // inactive links need a separate directory lookup. Start the administrator
  // lookup alongside the batches and await both even if one read fails.
  const [groups, directory] = await Promise.all([
    agencyBatches(agencyIds, ids => Promise.all([
      countedRows<ClientListRow>(({ from, to }) =>
        supabase.from('agency_client_overview_v')
          .select('agency_id, company_id, company_name, org_number, primary_accountant_name, bank_status, review_items_count, vat_status, year_end_status, invoice_status, supplier_invoice_status, next_deadline_at', { count: 'exact' })
          .in('agency_id', ids).eq('agency_client_status', 'active')
          .order('company_name').order('agency_id').order('company_id').range(from, to),
            row => row.agency_id && row.company_id && `${row.agency_id}:${row.company_id}`),
      countedRows<{ id: string; agency_id: string; company_id: string; status: string; created_at: string; approved_at: string | null; ended_at: string | null }>(({ from, to }) =>
        supabase.from('agency_clients').select('id, agency_id, company_id, status, created_at, approved_at, ended_at', { count: 'exact' })
          .in('agency_id', ids).order('created_at', { ascending: false }).order('id').range(from, to), row => row.id),
    ])),
    adminMemberships.length ? listAccessibleCompanies(supabase) : null,
  ])
  const overview = mergeAgencyClients(groups.map(group => group[0]))
  const history = groups.flatMap(group => group[1])
  if (groups.length > 1) {
    history.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || a.id.localeCompare(b.id))
  }
  // A relationship can end between reading the view and the history.
  // Never offer a workspace action unless both reads still show it as active.
  const active = new Set(history.filter(link => link.status === 'active')
    .map(link => `${link.agency_id}:${link.company_id}`))
  const clients = overview.filter(row => active.has(`${row.agency_id}:${row.company_id}`))
  const agencyNames = new Map(memberships.map(membership => {
    const agency = Array.isArray(membership.agencies) ? membership.agencies[0] : membership.agencies
    return [membership.agency_id, agency?.name] as const
  }))
  const otherLinks = history.filter(row => row.status !== 'active')
  const accessibleCompanies = directory ?? (otherLinks.length ? await listAccessibleCompanies(supabase) : [])
  const companyNames = new Map(accessibleCompanies.map(company => [company.companyId, company.name]))
  const needsReview = clients.filter((c) => c.review_items_count > 0).length
  const bankNeedsAttention = clients.filter((c) => ['not_connected', 'needs_attention'].includes(c.bank_status)).length
  const overdue = clients.filter((c) => c.invoice_status === 'overdue' || c.supplier_invoice_status === 'overdue').length

  const invitations = adminMemberships.map(membership => {
    const agency = Array.isArray(membership.agencies) ? membership.agencies[0] : membership.agencies
    const links = history.filter(row => row.agency_id === membership.agency_id)
    const current = new Set(links.filter(row => row.status !== 'ended').map(row => row.company_id))
    const ended = new Set(links.filter(row => row.status === 'ended').map(row => row.company_id))
    const companies: LinkableCompany[] = accessibleCompanies
      .filter(c => c.accessSource === 'direct' && c.canManageCompany && !c.archivedAt &&
        !current.has(c.companyId) && c.companyId !== agency?.company_id)
      .map(c => ({ id: c.companyId, name: c.name, orgNumber: c.orgNumber, requestApproval: ended.has(c.companyId) }))
    // When access has ended, do not fetch former customer details via a privileged client.
    for (const id of ended) {
      if (!current.has(id) && !companyNames.has(id) && id !== agency?.company_id) {
        companies.push({ id, name: `Tidigare kund • ${String(id).slice(0, 8)}`, orgNumber: null, requestApproval: true })
      }
    }
    return <AddClientDialog key={membership.agency_id} agencyId={membership.agency_id}
      agencyName={memberships.length > 1 ? agency?.name : undefined} linkableCompanies={companies} />
  })

  return (
    <NordklartPageShell
      eyebrow="Redovisningsbyrå"
      title="Kundbolag och status"
      description="Byrån ser kundbolag, ansvarig konsult, bankstatus, granskningskö, fakturastatus, bokslut och nästa deadline på ett ställe."
      actions={
        <div className="flex flex-wrap gap-2">
          {invitations}
          <Button asChild variant="secondary"><Link href="/agency">Byråöversikt</Link></Button>
        </div>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <NordklartStatCard label="Kunder" value={clients.length} description="Kopplade kundbolag." tone="primary" />
        <NordklartStatCard label="Behöver granskning" value={needsReview} description="Kunder med öppna granskningspunkter." tone="warning" />
        <NordklartStatCard label="Bank åtgärd" value={bankNeedsAttention} description="Saknad/avvikande bankkoppling." />
        <NordklartStatCard label="Försenat" value={overdue} description="Kund- eller leverantörsfakturor." tone={overdue > 0 ? 'warning' : 'success'} />
      </div>

      <AgencyClientList clients={clients} />
      {otherLinks.length > 0 && (
        <section>
          <h2 className="font-semibold">Förfrågningar och historik</h2>
          <ul className="divide-y">
            {otherLinks.map(link => (
              <li key={link.id} className="py-2 [overflow-wrap:anywhere]">
                {memberships.length > 1 && `${agencyNames.get(link.agency_id) ?? 'Byrå'} · `}
                {companyNames.get(link.company_id) ?? `Kund • ${link.company_id.slice(0, 8)}`} · {' '}
                {link.status === 'ended' && !link.approved_at ? 'Avslutad utan godkännande' : formatAgencyStatus(link.status)}
                {link.ended_at && ` · ${link.ended_at.slice(0, 10)}`}
              </li>
            ))}
          </ul>
        </section>
      )}
    </NordklartPageShell>
  )
}
