import { z } from 'zod'
import { createLogger } from '@/lib/logger'
import type { SupabaseClient } from '@supabase/supabase-js'
import { agencyMemberships } from '@/lib/agency/memberships'
import { AgencyUnavailable } from '@/components/agency/AgencyUnavailable'
import { agencyBatches, confirmedAgencyClients, mergeAgencyClients } from '@/lib/agency/batches'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { dashboardCompanies, dashboardSession } from '@/lib/supabase/dashboard-session'
import { SessionUnavailable } from '@/components/dashboard/SessionUnavailable'
import { AGENCY_ADMIN_ROLES } from '@/lib/agency/commercial'
import { countedRows } from '@/lib/supabase/counted-rows'
import { formatAgencyStatus } from '@/lib/agency/dashboard'
import { AddClientDialog, type LinkableCompany } from '@/components/agency/AddClientDialog'
import { AgencyClientList, type ClientListRow } from '@/components/agency/AgencyClientList'
import { NordklartPageShell, NordklartStatCard } from '@/components/nordklart/NordklartShell'
import { Button } from '@/components/ui/button'

export const dynamic = 'force-dynamic'

const log = createLogger('agency-clients')

type ClientLink = {
  id: string
  agency_id: string
  company_id: string
  status: string
  created_at: string
  approved_at: string | null
  ended_at: string | null
}

// Both views count the visible rows for one agency before pagination.
// countedRows also checks totals across pages, row identities and completeness.
function agencyPage<Row extends { agency_id: string; agency_total: number }>(
  view: 'agency_active_directory_v' | 'agency_client_history_v',
  agencyId: string,
  from: number,
  { data, error }: { data: Row[] | null; error: { code: string; message: string } | null },
) {
  if (error) {
    // Only fall back during rollout when this specific view is missing.
    if (['PGRST205', '42P01'].includes(error.code) && error.message.split(/\W+/).includes(view)) return null
    throw new Error(error.message)
  }
  const total = data?.length === 0 && from === 0 ? 0 : data?.[0]?.agency_total
  if (!Array.isArray(data) || typeof total !== 'number' || !Number.isSafeInteger(total) ||
      data.some(row => row.agency_total !== total || row.agency_id !== agencyId)) {
    throw new Error('Kundlistans antal kunde inte bekräftas.')
  }
  return {
    data: data.map(({ agency_total: _count, ...row }) => row),
    count: total,
    error: null,
  }
}

const snapshotRows = z.tuple([z.object({
  agency_id: z.string().min(1),
  clients: z.array(z.object({
    agency_id: z.string(), company_id: z.guid(), company_name: z.string(), org_number: z.string().nullable(),
    primary_accountant_name: z.string().nullable(), bank_status: z.string(), review_items_count: z.int().nonnegative(),
    vat_status: z.string(), year_end_status: z.string(), next_deadline_at: z.string().nullable(),
    has_overdue_invoice: z.boolean(),
  })).max(200),
  history: z.array(z.object({
    id: z.guid(), agency_id: z.string(), company_id: z.guid(), status: z.string().min(1),
    created_at: z.string(), approved_at: z.string().nullable(), ended_at: z.string().nullable(),
  })).max(200),
})])

// No caller-supplied agency. Only use the result after matching the separate
// membership read. An empty set delegates multi-agency and large lists to paging.
async function clientSnapshot(supabase: SupabaseClient) {
  if (!supabase.rpc) return undefined
  const { data, error } = await supabase.rpc('agency_client_snapshot', {}, { get: true })
  if (error) return ['PGRST202', '42883'].includes(error.code) ? undefined : null
  if (Array.isArray(data) && data.length === 0) return undefined
  const parsed = snapshotRows.safeParse(data)
  return parsed.success ? parsed.data[0] : null
}

async function readClients(
  supabase: SupabaseClient, agencyIds: string[], administrator: boolean,
  snapshot: Awaited<ReturnType<typeof clientSnapshot>>,
) {
  if (snapshot === null) throw new Error('Kundlistan kunde inte bekräftas.')
  if (snapshot) {
    const { agency_id, clients, history } = snapshot
    if (agencyIds.length !== 1 || agencyIds[0] !== agency_id ||
        clients.some(c => c.agency_id !== agency_id) || history.some(h => h.agency_id !== agency_id) ||
        new Set(clients.map(c => c.company_id)).size !== clients.length ||
        new Set(history.map(h => h.id)).size !== history.length) {
      throw new Error('Kundlistans identiteter kunde inte bekräftas.')
    }
    const active = history.filter(h => h.status === 'active')
    const companies = new Set(active.map(h => h.company_id))
    if (companies.size === active.length && companies.size === clients.length &&
        clients.every(c => companies.has(c.company_id))) {
      const otherLinks = history.filter(h => h.status !== 'active')
      const accessibleCompanies = administrator || otherLinks.length ? await dashboardCompanies(supabase) : []
      return { clients, complete: true, history, otherLinks, accessibleCompanies }
    }
    // Retry inconsistent active links using the existing confirmation path.
  }
  // The bankgiro column in the overview performs a further subquery per
  // client. This page never displays it. Keep the two result sets complete.
  // The active overview already has company names. Only invitations and
  // inactive links need a separate directory lookup. Start the administrator
  // lookup alongside the batches and await both even if one read fails.
  const [groups, directory] = await Promise.all([
    agencyBatches(agencyIds, ids => confirmedAgencyClients(() => Promise.all([
      countedRows<ClientListRow & { has_overdue_invoice: boolean }>(async ({ from, to }) => {
        const overview = () => supabase.from('agency_client_overview_v')
        const fields = 'agency_id, company_id, company_name, org_number, primary_accountant_name, bank_status, review_items_count, vat_status, year_end_status, next_deadline_at'
        if (ids.length === 1) {
          const view = 'agency_active_directory_v'
          const page = await supabase.from(view)
            .select(`${fields}, has_overdue_invoice, agency_total`)
            .eq('agency_id', ids[0])
            .order('company_name').order('agency_id').order('company_id').range(from, to)
          const result = agencyPage(view, ids[0], from, page)
          if (result) return result
        }
        const result = await overview().select(`${fields}, has_overdue_invoice`, { count: 'exact' })
          .in('agency_id', ids).eq('agency_client_status', 'active')
          .order('company_name').order('agency_id').order('company_id').range(from, to)
        // During rollout only retry a missing indicator on the previous view.
        if (result.error?.code !== '42703' || !result.error.message.includes('has_overdue_invoice')) return result
        const legacy = await overview().select(`${fields}, invoice_status, supplier_invoice_status`, { count: 'exact' })
          .in('agency_id', ids).eq('agency_client_status', 'active')
          .order('company_name').order('agency_id').order('company_id').range(from, to)
        return {
          ...legacy,
          data: legacy.data?.map(({ invoice_status, supplier_invoice_status, ...client }) => ({
            ...client, has_overdue_invoice: invoice_status === 'overdue' || supplier_invoice_status === 'overdue',
          })) ?? null,
        }
      },
        row => row.agency_id && row.company_id && `${row.agency_id}:${row.company_id}`),
      countedRows<ClientLink>(async ({ from, to }) => {
        const fields = 'id, agency_id, company_id, status, created_at, approved_at, ended_at'
        // Cheaper in SQL, but slower at peak load in the local comparison.
        // Keep the existing path until the separate load test confirms a gain.
        if (ids.length === 1 && process.env.AGENCY_HISTORY_WINDOW === 'true') {
          const view = 'agency_client_history_v'
          const page = await supabase.from(view).select(`${fields}, agency_total`)
            .eq('agency_id', ids[0]).order('created_at', { ascending: false }).order('id').range(from, to)
          const result = agencyPage(view, ids[0], from, page)
          if (result) return result
        }
        return supabase.from('agency_clients').select(fields, { count: 'exact' })
          .in('agency_id', ids).order('created_at', { ascending: false }).order('id').range(from, to)
      }, row => row.id),
    ]))),
    administrator ? dashboardCompanies(supabase) : null,
  ])
  const clients = mergeAgencyClients(groups.map(group => group.clients))
  const complete = groups.every(group => group.complete)
  const history = groups.flatMap(group => group.history)
  if (groups.length > 1) {
    history.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || a.id.localeCompare(b.id))
  }
  const otherLinks = history.filter(row => row.status !== 'active')
  const accessibleCompanies = directory ?? (otherLinks.length ? await dashboardCompanies(supabase) : [])
  return { clients, complete, history, otherLinks, accessibleCompanies }
}

export default async function AgencyClientsPage() {
  const { supabase, user, unavailable } = await dashboardSession()
  if (unavailable) return <SessionUnavailable />
  if (!user) redirect('/login')

  const [memberships, snapshot] = await Promise.all([
    agencyMemberships(supabase, user.id),
    clientSnapshot(supabase).catch(() => null),
  ])
  if (memberships === null) return <AgencyUnavailable />
  const adminMemberships = memberships.filter(m => AGENCY_ADMIN_ROLES.some(role => m.role === role))
  const agencyIds = memberships.map(row => row.agency_id)
  if (!agencyIds.length) redirect('/app')

  const result = await readClients(supabase, agencyIds, adminMemberships.length > 0, snapshot).catch(() => {
    log.warn('Byråns kundlista kunde inte läsas.')
    return null
  })
  if (!result) return <AgencyUnavailable clients />
  const { clients, complete, history, otherLinks, accessibleCompanies } = result
  const agencyNames = new Map(memberships.map(membership => {
    const agency = Array.isArray(membership.agencies) ? membership.agencies[0] : membership.agencies
    return [membership.agency_id, agency?.name] as const
  }))
  const companyNames = new Map(accessibleCompanies.map(company => [company.companyId, company.name]))
  const needsReview = clients.filter((c) => c.review_items_count > 0).length
  const bankNeedsAttention = clients.filter((c) => ['not_connected', 'needs_attention'].includes(c.bank_status)).length
  const overdue = clients.filter(c => c.has_overdue_invoice).length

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
          {complete && invitations}
          <Button asChild variant="secondary"><Link href="/agency">Byråöversikt</Link></Button>
        </div>
      }
    >
      {!complete && (
        <p role="alert" className="text-sm text-destructive">
          Kundlistan kan vara ofullständig. Antalen nedan gäller bara bekräftade kundkopplingar. Ladda om sidan innan du lägger till kunder.
        </p>
      )}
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
