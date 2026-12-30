import { beforeEach, expect, it, vi } from 'vitest'
import { POST } from '../route'
import { AI_UNAVAILABLE_MESSAGE_SV } from '@/lib/agent/availability'

const state = vi.hoisted(() => ({
  configured: true, sandbox: false, newConversation: vi.fn(), stamp: vi.fn(), model: vi.fn(),
}))
const id = '11111111-2222-4333-8444-555555555555'
vi.mock('@/lib/init', () => ({ ensureInitialized: vi.fn() }))
vi.mock('@/lib/logger', () => ({ createLogger: () => ({ error: vi.fn() }) }))
vi.mock('@/lib/auth/require-auth', () => ({ requireAuth: () => ({ user: { id:'test' } }) }))
vi.mock('@/lib/company/context', () => ({ getActiveCompanyId: () => 'company' }))
vi.mock('@/lib/access/route-guards', () => ({ getCompanyReadAccess: () => ({ canRead:true }) }))
vi.mock('@/lib/sandbox/guard', () => ({ guardSandbox: () => state.sandbox ? new Response(null,{status:403}) : null }))
vi.mock('@/lib/rate-limits/agent', () => ({ checkAgentRateLimit: () => ({ ok:true }) }))
vi.mock('@/lib/agent/availability', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/agent/availability')>(),
  isAiConfigured: () => state.configured,
}))
vi.mock('@/lib/agent/composer/client', () => ({ SONNET_MODEL:'local' }))
vi.mock('@/lib/agent/intents/registry', async () => {
  const { onboardingIntake } = await import('@/lib/agent/intents/onboarding-intake')
  return { getIntent: (intent:string) => intent === onboardingIntake.id ? onboardingIntake : null }
})
vi.mock('@/lib/agent/chat/run-turn', () => ({
  runChatTurn: (args:{emit:(ev:unknown)=>void, userMessageHidden:boolean}) => {
    state.model(args)
    const delta = args.userMessageHidden ? 'Var säljer ni?' : 'Tack, intervjun är klar.'
    args.emit({kind:'text_delta',delta})
    args.emit({kind:'turn_complete',assistant_text:delta})
  },
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: () => ({
    from(table:string) {
      const row = () => {
        if (table === 'agent_profiles') return {display_name:'Liv',profile_summary:'Mindre bolag',verification_questions:['Var säljer ni?']}
        if (table === 'agent_conversations') return {id}
        if (table === 'companies') return {name:'Prov AB'}
        if (table === 'profiles') return {full_name:'Kim Test'}
        throw new Error(table)
      }
      return {
        select(){return this}, eq(){return this}, order(){return this},
        limit(){return {data:[]}},
        single(){return {data:row()}}, maybeSingle(){return {data:row()}},
        insert(payload:unknown){state.newConversation(table,payload);return this},
        update(payload:unknown){state.stamp(table,payload);return this},
        is(field:string,value:unknown){expect([field,value]).toEqual(['intake_completed_at',null])},
      }
    },
  }),
}))

function invoke(message = '', conversationId: string | null = null) {
  return POST(new Request('https://local.test/api/agent/invoke', {
    method:'POST', body:JSON.stringify({intent_id:'onboarding.intake',conversation_id:conversationId,user_message:message}),
  }))
}

beforeEach(() => {
  vi.clearAllMocks()
  state.configured = true
  state.sandbox = false
})

it.each([[false,false,503],[true,true,403]] as const)('no interview when configured=%s sandbox=%s', async (configured,sandbox,status) => {
  Object.assign(state,{configured,sandbox})
  const result = await invoke()
  expect(result.status).toBe(status)
  if (status === 503) expect(await result.json()).toMatchObject({code:'NOT_IMPLEMENTED',message:AI_UNAVAILABLE_MESSAGE_SV})
  expect(state.newConversation).not.toHaveBeenCalled()
  expect(state.stamp).not.toHaveBeenCalled()
  expect(state.model).not.toHaveBeenCalled()
})

it('uses a hidden profile question first, then keeps the same conversation for the real reply', async () => {
  const greeting = await invoke()
  expect(greeting.status).toBe(200)
  expect((await greeting.text()).trim().split('\n').map(line=>JSON.parse(line))).toEqual([
    {kind:'conversation',conversation_id:id},{kind:'text_delta',delta:'Var säljer ni?'},{kind:'turn_complete',assistant_text:'Var säljer ni?'},
  ])
  expect(state.model.mock.calls[0][0]).toMatchObject({userMessageHidden:true,conversationId:id})
  for(const prompt of ['Liv','Kim','Prov AB','Mindre bolag','Var säljer ni?']) {
    expect(state.model.mock.calls[0][0].userMessage).toContain(prompt)
  }
  expect(state.stamp).not.toHaveBeenCalled()
  const reply = await invoke('I Sverige.',id)
  expect(await reply.text()).toContain('Tack, intervjun är klar.')
  expect(state.newConversation).toHaveBeenCalledTimes(1)
  expect(state.model.mock.calls[1][0]).toMatchObject({userMessage:'I Sverige.',userMessageHidden:false,conversationId:id})
  expect(state.stamp).toHaveBeenCalledExactlyOnceWith('agent_profiles',{intake_completed_at:expect.any(String)})
})
