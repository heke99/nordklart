import { NextResponse } from 'next/server'
import { withRouteContext } from '@/lib/api/with-route-context'
import { validateQuery } from '@/lib/api/validate'
import { PendingOperationsQuerySchema } from '@/lib/api/schemas'

/**
 * GET /api/pending-operations
 *
 * List pending operations for the authenticated user.
 * Query params: status (default: pending), limit, offset
 */
export const GET = withRouteContext(
  'pending_operation.list',
  async (request, { supabase, companyId, user }) => {
  const result = validateQuery(request, PendingOperationsQuerySchema)
  if (!result.success) return result.response
  const { status, limit, offset, source, conversation, operation } = result.data

  let query = supabase
    .from('pending_operations')
    .select('*', { count: 'exact' })
    .eq('company_id', companyId)
    .eq('status', status)
  if (conversation) query = query.eq('agent_metadata->>conversation_id', conversation)
  if (operation) query = query.eq('id', operation)
  if (source === 'agent') query = query.in('actor_type', ['api_key', 'mcp_oauth', 'cron', 'agent_chat'])
  if (source === 'automation') query = query.eq('actor_type', 'automation')
  if (source === 'high_risk') query = query.eq('risk_level', 'high')
  const { data, error, count } = await query
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(offset, offset + limit - 1)

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json({ data: data ?? [], count })
  },
)
