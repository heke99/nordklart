import { NextResponse } from 'next/server'
import { errorResponseFromCode } from '@/lib/errors/get-structured-error'
import { z } from 'zod'
import { withRouteContext } from '@/lib/api/with-route-context'
import { resolveCompanyAccess } from '@/lib/access/company'
import { createServiceClient } from '@/lib/supabase/server'
import { assertAgencyClientCapacity } from '@/lib/agency/commercial'

const BodySchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('approve'),
    access_level: z.enum(['bookkeeping', 'review', 'audit', 'full_service']).optional(),
  }),
  z.object({ action: z.literal('decline') }),
  z.object({ action: z.literal('revoke') }),
])

/**
 * PATCH /api/company/agency-links/[id]
 *
 * The client company's owner/admin approves a pending agency link (optionally
 * narrowing the scope) or revokes an existing one. Each is one conditional
 * UPDATE, so a concurrent approve/revoke cannot interleave: approve only
 * matches a pending row. Declining a stale request must never terminate
 * an already approved assignment.
 */
export const PATCH = withRouteContext<{ params: Promise<{ id: string }> }>(
  'company.agency_links.update',
  async (request, { supabase, user, companyId, log }, { params }) => {
    const access = await resolveCompanyAccess(supabase, companyId)
    if (!access?.canManageCompany) return errorResponseFromCode('FORBIDDEN', log, { messageSv: 'Behörighet saknas.', status: 403 })

    const parsed = BodySchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) return errorResponseFromCode('VALIDATION_ERROR', log, { messageSv: 'Ogiltig begäran.', status: 400 })

    const { id } = await params
    const now = new Date().toISOString()
    const service = createServiceClient()

    // The agency's plan caps its active clients. Links are created as
    // pending, so the cap is enforced when the client activates one.
    if (parsed.data.action === 'approve') {
      const { data: link, error: linkError } = await service
        .from('agency_clients')
        .select('id, agencies:agency_id(company_id)')
        .eq('id', id)
        .eq('company_id', companyId)
        .eq('status', 'pending')
        .maybeSingle()
      if (linkError) return errorResponseFromCode('INTERNAL_ERROR', log, { messageSv: 'Byråkopplingen kunde inte läsas.', status: 500 })
      if (!link) return errorResponseFromCode('CONFLICT', log, { messageSv: 'Förfrågan är inte längre väntande.', status: 409 })
      const agency = (Array.isArray(link?.agencies) ? link?.agencies[0] : link?.agencies) as { company_id: string | null } | null | undefined
      if (link && agency?.company_id) {
        const capacity = await assertAgencyClientCapacity(service, agency.company_id)
        if (!capacity.ok) {
          return errorResponseFromCode('CONFLICT', log, {
            messageSv: 'Byrån har nått taket för antal kundbolag i sin plan. Be byrån uppgradera innan du godkänner kopplingen.',
            status: 409,
          })
        }
      }
    }

    const update = parsed.data.action === 'approve'
      ? {
          status: 'active',
          approved_by_client_user_id: user.id,
          approved_at: now,
          ...(parsed.data.access_level ? { access_level: parsed.data.access_level } : {}),
        }
      : { status: 'ended', ended_by: user.id, ended_at: now, end_date: now.slice(0, 10) }
    const fromStatuses = parsed.data.action === 'revoke' ? ['active', 'paused', 'suspended'] : ['pending']
    const eventTypes = {
      approve: 'agency_link_approved',
      decline: 'agency_link_declined',
      revoke: 'agency_link_revoked',
    }

    const { data, error } = await service
      .from('agency_clients')
      .update(update)
      .eq('id', id)
      .eq('company_id', companyId)
      .in('status', fromStatuses)
      .select('id, agency_id, status, access_level')
      .maybeSingle()

    if (error) return errorResponseFromCode('INTERNAL_ERROR', log, { messageSv: 'Byråkopplingen kunde inte uppdateras.', status: 500 })
    if (!data) return errorResponseFromCode('CONFLICT', log, { messageSv: 'Byråkopplingen hittades inte eller har redan hanterats.', status: 409 })

    await service.from('auth_audit_events').insert({
      user_id: user.id,
      company_id: companyId,
      email: user.email ?? null,
      event_type: eventTypes[parsed.data.action],
      status: 'success',
      metadata: { company_id: companyId, agency_client_id: data.id, agency_id: data.agency_id, access_level: data.access_level },
    }).then(() => undefined, () => undefined)

    return NextResponse.json({ data })
  },
)
