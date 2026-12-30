'use client'

// Keep the whole interactive table behind one client boundary. Next still
// renders its HTML on the server, but streams row data instead of a second
// representation of every cell and button in the Server Component payload.
import { agencyStatusTone, formatAgencyStatus, type AgencyClientOverview } from '@/lib/agency/dashboard'
import { OpenClientWorkspaceButton, WorkspaceSwitchGroup } from '@/components/agency/OpenClientWorkspaceButton'
import { Badge } from '@/components/ui/badge'

export type ClientListRow = Omit<AgencyClientOverview, 'bankgiro_status' | 'primary_accountant_id' | 'agency_client_status'>

export function AgencyClientList({ clients }: { clients: ClientListRow[] }) {
  return (
    <div className="overflow-x-auto rounded-3xl border bg-card shadow-sm">
      <WorkspaceSwitchGroup>
      <table className="block w-full text-left xl:table text-sm">
        <thead className="hidden xl:table-header-group bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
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
        <tbody className="block xl:table-row-group">
          {clients.map((client) => (
            <tr key={`${client.agency_id}-${client.company_id}`} className="grid grid-cols-2 border-t align-top xl:table-row">
              <td className="col-span-2 p-3 [overflow-wrap:anywhere]">
                <div className="font-medium">{client.company_name}</div>
                <div className="text-xs text-muted-foreground">{client.org_number ?? 'Org.nr saknas'}</div>
              </td>
              <td className="p-3 text-muted-foreground [overflow-wrap:anywhere]"><span className="block text-xs text-muted-foreground xl:hidden">Ansvarig</span>{client.primary_accountant_name ?? 'Ej tilldelad'}</td>
              <td className="col-span-2 p-3 [overflow-wrap:anywhere]"><span className="block text-xs text-muted-foreground xl:hidden">Bank</span><Badge variant={agencyStatusTone(client.bank_status)}>{formatAgencyStatus(client.bank_status)}</Badge></td>
              <td className="p-3 tabular-nums [overflow-wrap:anywhere]"><span className="block text-xs text-muted-foreground xl:hidden">Granska</span>{client.review_items_count}</td>
              <td className="col-span-2 p-3 [overflow-wrap:anywhere]"><span className="block text-xs text-muted-foreground xl:hidden">Moms</span><Badge variant={agencyStatusTone(client.vat_status)}>{formatAgencyStatus(client.vat_status)}</Badge></td>
              <td className="col-span-2 p-3 [overflow-wrap:anywhere]"><span className="block text-xs text-muted-foreground xl:hidden">Bokslut</span><Badge variant={agencyStatusTone(client.year_end_status)}>{formatAgencyStatus(client.year_end_status)}</Badge></td>
              <td className="p-3 text-muted-foreground [overflow-wrap:anywhere]"><span className="block text-xs text-muted-foreground xl:hidden">Nästa deadline</span>{client.next_deadline_at ?? 'Ingen'}</td>
              <td className="col-span-2 p-3 text-right">
                <OpenClientWorkspaceButton companyId={client.company_id} companyName={client.company_name} />
              </td>
            </tr>
          ))}
          {clients.length === 0 ? (
            <tr><td className="p-8 text-center text-muted-foreground" colSpan={8}>Inga byråkunder hittades för din behörighet.</td></tr>
          ) : null}
        </tbody>
      </table>
      </WorkspaceSwitchGroup>
    </div>
  )
}
