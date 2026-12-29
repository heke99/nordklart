import { NextResponse } from 'next/server'
import { withRouteContext } from '@/lib/api/with-route-context'
import { getAutomaticStatus } from '@/lib/deadlines/status-engine'
import { z } from 'zod'

const completion = z.object({ is_completed: z.boolean() })

/** POST /api/deadlines/[id]/complete sets a desired state, also on retry. */
export const POST = withRouteContext<{ params: Promise<{ id: string }> }>(
  'deadline.complete',
  async (request, { supabase, companyId }, { params }) => {
    const { id } = await params
    const parsed = completion.safeParse(await request.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Ange om fristen är klar.' }, { status: 400 })
    const done = parsed.data.is_completed
    const columns = '*, customer:customers(id, name)'
    for (let attempt = 0; attempt < 2; attempt++) {
      const { data: current, error } = await supabase.from('deadlines')
        .select(columns).eq('id', id).eq('company_id', companyId).maybeSingle()
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
      if (!current) return NextResponse.json({ error: 'Fristen finns inte.' }, { status: 404 })
      if (current.is_completed === done && Boolean(current.completed_at) === done && (current.status === 'confirmed') === done) {
        return NextResponse.json({ data: current })
      }
      const now = new Date().toISOString()
      const { data, error: writeError } = await supabase.from('deadlines')
        .update({
          is_completed: done,
          completed_at: done ? current.completed_at ?? now : null,
          status: done ? 'confirmed' : getAutomaticStatus(current.due_date, 'upcoming') ?? 'upcoming',
          status_changed_at: now,
        })
        .eq('id', id).eq('company_id', companyId).eq('updated_at', current.updated_at)
        .select(columns).maybeSingle()
      if (writeError) return NextResponse.json({ error: writeError.message }, { status: 500 })
      if (data) return NextResponse.json({ data })
    }
    return NextResponse.json({ error: 'Fristen har ändrats. Läs in den igen.' }, { status: 409 })
  },
  { requireWrite: true },
)
