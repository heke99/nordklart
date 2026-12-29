import { NextResponse } from 'next/server'
import { withRouteContext } from '@/lib/api/with-route-context'
import { z } from 'zod'

const RejectBodySchema = z.object({
  rejection_category: z
    .enum(['wrong_category', 'wrong_amount', 'duplicate', 'wrong_period', 'other'])
    .optional(),
  rejection_reason: z.string().max(2000).optional(),
})

/**
 * POST /api/pending-operations/:id/reject
 *
 * Reject a pending operation. Optionally accepts a JSON body with
 * `rejection_category` (fixed enum) and `rejection_reason` (free text). Both
 * are stored on the row so agents can fetch them via nordklart_get_recent_rejections
 * and learn from "no". The body is optional — bodyless POSTs from older
 * clients still mark the op rejected with NULL category/reason.
 */
export const POST = withRouteContext<{ params: Promise<{ id: string }> }>(
  'pending_operation.reject',
  async (request, { supabase, companyId, user }, { params }) => {
  const { id } = await params
  // Body is optional — accept empty/missing body without rejecting the request.
  // Old clients posted no body; the UI dialog will now post a body, but we
  // keep accepting both shapes to avoid coupling the API to the UI version.
  let rejectionCategory: string | undefined
  let rejectionReason: string | undefined
  const contentLength = request.headers.get('content-length')
  if (contentLength && contentLength !== '0') {
    try {
      const raw = await request.json()
      const parsed = RejectBodySchema.safeParse(raw)
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues.map((i) => i.message).join('; ') },
          { status: 400 },
        )
      }
      rejectionCategory = parsed.data.rejection_category
      rejectionReason = parsed.data.rejection_reason?.trim() || undefined
    } catch {
      // Body present but unparseable — fail closed.
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
    }
  }

  const { data: op, error: fetchError } = await supabase
    .from('pending_operations')
    .select('id, status')
    .eq('id', id)
    .eq('company_id', companyId)
    .single()

  if (fetchError || !op) {
    return NextResponse.json({ error: 'Pending operation not found' }, { status: 404 })
  }

  if (op.status !== 'pending') {
    return NextResponse.json(
      { error: `Operation already ${op.status}` },
      { status: 409 }
    )
  }

  const { data: rejected, error: updateError } = await supabase
    .from('pending_operations')
    .update({
      status: 'rejected',
      resolved_at: new Date().toISOString(),
      ...(rejectionCategory ? { rejection_category: rejectionCategory } : {}),
      ...(rejectionReason ? { rejection_reason: rejectionReason } : {}),
    })
    .eq('id', id)
    .eq('company_id', companyId)
    .eq('status', 'pending')
    .select('id')
    .maybeSingle()

  if (updateError) {
    return NextResponse.json({ error: updateError.message }, { status: 500 })
  }

  if (!rejected) return NextResponse.json({ error: 'Förslaget har redan hanterats.' }, { status: 409 })
  return NextResponse.json({ data: { id, status: 'rejected' } })
  },
  { requireWrite: true },
)
