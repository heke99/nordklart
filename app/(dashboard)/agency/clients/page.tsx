import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { listAccessibleCompanies } from '@/lib/access/company'
import { AGENCY_ADMIN_ROLES } from '@/lib/agency/commercial'
import { agencyStatusTone, formatAgencyStatus, type AgencyClientOverview } from '@/lib/agency/dashboard'
import { AddClientDialog, type LinkableCompany } from '@/components/agency/AddClientDialog'
import { OpenClientWorkspaceButton } from '@/components/agency/OpenClientWorkspaceButton'
import { NordklartPageShell, NordklartStatCard } from '@/components/nordklart/NordklartShell'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

export const dynamic = 'force-dynamic'

export default async function AgencyClientsPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const [{ data: memberships, error: membershipError }, accessibleCompanies] = await Promise.all([
    supabase.from('agency_members')
      .select('agency_id, role, agencies:agency_id(company_id, name)')
      .eq('user_id', user.id).eq('status', 'active').order('agency_id'),
    listAccessibleCompanies(supabase),
  ])
  if (membershipError) throw new Error('Byråerna kunde inte läsas.')
  const agencyIds = memberships.map(row => row.agency_id)
  if (!agencyIds.length) redirect('/app')
  const [overview, history] = await Promise.all([
    supabase.from('agency_client_overview_v').select('*').in('agency_id', agencyIds)
      .eq('agency_client_status', 'active').order('company_name'),
    supabase.from('agency_clients').select('id, agency_id, company_id, status, approved_at, ended_at')
      .in('agency_id', agencyIds).order('created_at', { ascending: false }),
  ])
  if (overview.error || history.error) throw new Error('Kunduppdragen kunde inte läsas.')
  const clients = overview.data as AgencyClientOverview[]
  const otherLinks = history.data.filter(row => row.status !== 'active')
  const companyNames = new Map(accessibleCompanies.map(company => [company.companyId, company.name]))
  const needsReview = clients.filter((c) => c.review_items_count > 0).length
  const bankNeedsAttention = clients.filter((c) => ['not_connected', 'needs_attention'].includes(c.bank_status)).length
  const overdue = clients.filter((c) => c.invoice_status === 'overdue' || c.supplier_invoice_status === 'overdue').length

  const invitations = memberships.filter(m => AGENCY_ADMIN_ROLES.some(role => m.role === role)).map(membership => {
    const agency = Array.isArray(membership.agencies) ? membership.agencies[0] : membership.agencies
    const links = history.data.filter(row => row.agency_id === membership.agency_id)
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
      description="Byrån ser kundbolag, ansvarig konsult, bankstatus, granskningskö, fakturastatus, bokslut, Bankgiro och nästa deadline på ett ställe."
      actions={
        <div className="flex flex-wrap gap-2">
          {invitations}
          <Button asChild variant="secondary"><Link href="/agency">Byråöversikt</Link></Button>
        </div>
      }
    >
      <div className="grid gap-4 md:grid-cols-4">
        <NordklartStatCard label="Kunder" value={clients.length} description="Kopplade kundbolag." tone="primary" />
        <NordklartStatCard label="Behöver granskning" value={needsReview} description="Kunder med öppna granskningspunkter." tone="warning" />
        <NordklartStatCard label="Bank åtgärd" value={bankNeedsAttention} description="Saknad/avvikande bankkoppling." />
        <NordklartStatCard label="Försenat" value={overdue} description="Kund- eller leverantörsfakturor." tone={overdue > 0 ? 'warning' : 'success'} />
      </div>

      <div className="overflow-hidden rounded-3xl border bg-card shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="p-3">Kund</th>
              <th className="p-3">Ansvarig</th>
              <th className="p-3">Bank</th>
              <th className="p-3">Granska</th>
              <th className="p-3">Moms</th>
              <th className="p-3">Bokslut</th>
              <th className="p-3">Nästa deadline</th>
              <th className="p-3"><span className="sr-only">Åtgärder</span></th>
            </tr>
          </thead>
          <tbody>
            {clients.map((client) => (
              <tr key={`${client.agency_id}-${client.company_id}`} className="border-t align-top">
                <td className="p-3">
                  <div className="font-medium">{client.company_name}</div>
                  <div className="text-xs text-muted-foreground">{client.org_number ?? 'Org.nr saknas'}</div>
                </td>
                <td className="p-3 text-muted-foreground">{client.primary_accountant_name ?? 'Ej tilldelad'}</td>
                <td className="p-3"><Badge variant={agencyStatusTone(client.bank_status)}>{formatAgencyStatus(client.bank_status)}</Badge></td>
                <td className="p-3 tabular-nums">{client.review_items_count}</td>
                <td className="p-3"><Badge variant={agencyStatusTone(client.vat_status)}>{formatAgencyStatus(client.vat_status)}</Badge></td>
                <td className="p-3"><Badge variant={agencyStatusTone(client.year_end_status)}>{formatAgencyStatus(client.year_end_status)}</Badge></td>
                <td className="p-3 text-muted-foreground">{client.next_deadline_at ?? 'Ingen'}</td>
                <td className="p-3 text-right">
                  <OpenClientWorkspaceButton companyId={client.company_id} />
                </td>
              </tr>
            ))}
            {clients.length === 0 ? (
              <tr><td className="p-8 text-center text-muted-foreground" colSpan={8}>Inga byråkunder hittades för din behörighet.</td></tr>
            ) : null}
          </tbody>
        </table>
      </div>
      {otherLinks.length > 0 && (
        <section>
          <h2 className="font-semibold">Förfrågningar och historik</h2>
          <ul className="divide-y">
            {otherLinks.map(link => (
              <li key={link.id} className="py-2">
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
