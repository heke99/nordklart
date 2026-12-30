import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { getActiveCompanyId } from '@/lib/company/context'
import { ensureSandboxAgentProfile } from '@/lib/sandbox/ensure-agent'
import ChatSidebar from '@/components/agent/ChatSidebar'
import Link from 'next/link'
import { AI_UNAVAILABLE_MESSAGE_SV, isAiConfigured } from '@/lib/agent/availability'

export const dynamic = 'force-dynamic'

function ChatUnavailable({ message }: { message: string }) {
  return (
    <section className="mx-auto max-w-xl p-6">
      <h1 className="text-xl font-semibold">Chatten är inte tillgänglig</h1>
      <p className="my-4">{message}</p>
      <Link href="/app" className="underline">Till översikten</Link>
    </section>
  )
}

// Two-pane chat layout: sidebar with conversations on the left, active
// conversation (or empty state) in the main panel. Both /chat and /chat/[id]
// share this layout so the sidebar doesn't unmount on conversation switches.
export default async function ChatLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const companyId = await getActiveCompanyId(supabase, user.id)
  if (!companyId) redirect('/onboarding')

  // No AI provider configured: the assistant cannot answer, so the chat is
  // not offered (the nav entry is hidden too). The sandbox keeps its preview.
  if (!isAiConfigured()) {
    const { data: sandbox } = await supabase
      .from('company_settings')
      .select('is_sandbox')
      .eq('company_id', companyId)
      .maybeSingle()
    if (!sandbox?.is_sandbox) return <ChatUnavailable message={AI_UNAVAILABLE_MESSAGE_SV} />
  }

  // A stale interview link should explain why chat cannot start.
  let { data: agent, error: profileError } = await supabase
    .from('agent_profiles')
    .select('verified_at')
    .eq('company_id', companyId)
    .maybeSingle()

  // Sandbox sessions get a pre-built assistant — backfill if a pre-seed
  // session is missing it so /chat doesn't bounce back to / in a loop.
  if (!agent?.verified_at) {
    const { data: settings } = await supabase
      .from('company_settings')
      .select('is_sandbox')
      .eq('company_id', companyId)
      .maybeSingle()
    if (settings?.is_sandbox) {
      await ensureSandboxAgentProfile(supabase, companyId)
      const refresh = await supabase
        .from('agent_profiles')
        .select('verified_at')
        .eq('company_id', companyId)
        .maybeSingle()
      agent = refresh.data
      profileError = refresh.error
    }
  }

  if (profileError) return <ChatUnavailable message="Assistentprofilen kunde inte läsas. Försök igen senare." />
  if (!agent?.verified_at) return <ChatUnavailable message="Assistentprofilen behöver bekräftas innan du kan starta en intervju eller chatt." />

  const { data: conversations } = await supabase
    .from('agent_conversations')
    .select(
      'id, intent_id, context_ref, title, pinned, archived, last_message_at, last_message_preview, created_at',
    )
    .eq('company_id', companyId)
    .eq('archived', false)
    .order('pinned', { ascending: false })
    .order('last_message_at', { ascending: false, nullsFirst: false })
    .limit(100)

  return (
    // MainContainer hands /chat a full-bleed h-full wrapper, so we don't
    // need negative margins to break out of any chrome padding.
    //
    // dvh handles mobile browser chrome shrinking on scroll. Mobile: subtract
    // the bottom nav (h-16 = 64px) + safe-area-inset-bottom so the chat
    // pane fills the visible viewport exactly. Desktop: full viewport.
    <div className="flex h-[calc(100dvh-4rem-env(safe-area-inset-bottom,0px))] md:h-screen">
      <ChatSidebar initialConversations={conversations ?? []} />
      <div className="flex-1 min-w-0 flex flex-col bg-background">{children}</div>
    </div>
  )
}
