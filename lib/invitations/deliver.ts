import type { SupabaseClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'

/** A rejected attempt must not leave the recipient blocked by a pending invitation. */
export async function deliverInvitation(
  service: SupabaseClient,
  target: { kind: 'company' | 'agency'; id: string; tokenHash: string; inviterId: string },
  send: () => Promise<{ success: boolean }>,
): Promise<Response | null> {
  try {
    if ((await send()).success) return null
  } catch {
    // A provider exception has no confirmed hand-off. Invalidate this attempt only.
  }

  const { data, error } = await service
    .from(target.kind === 'company' ? 'company_invitations' : 'agency_invitations')
    .update({ status: 'revoked', revoked_by: target.inviterId, revoked_at: new Date().toISOString() })
    .eq(target.kind === 'company' ? 'company_id' : 'agency_id', target.id)
    .eq('token_hash', target.tokenHash)
    .eq('status', 'pending')
    .select('id')
    .maybeSingle()

  return NextResponse.json({
    delivery: 'failed',
    error: error || !data
      ? 'Leveransen kunde inte bekräftas. Kontrollera väntande inbjudningar innan du försöker igen.'
      : 'Inbjudan kunde inte skickas. Kontrollera adressen och försök igen.',
  }, { status: 502 })
}
