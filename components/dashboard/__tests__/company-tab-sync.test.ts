import { afterEach, expect, it, vi } from 'vitest'
import CompanyTabSync from '../CompanyTabSync'

let cleanup: (() => void) | undefined
let receive: (id: string | null) => void
vi.mock('@/contexts/CompanyContext', () => ({ useCompany: () => ({ company: { id: 'current' } }) }))
vi.mock('@/lib/company/switch-channel', () => ({
  listenForCompanySwitch(handler: typeof receive) { receive = handler; return vi.fn() },
}))
vi.mock('react', () => ({ useEffect(effect: () => () => void) { cleanup = effect() } }))

afterEach(() => {
  cleanup?.()
  vi.unstubAllGlobals()
})

function mount() {
  const assign = vi.fn()
  vi.stubGlobal('window', Object.assign(new EventTarget(), { location: { assign } }))
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }))
  const reads: ((id: string | null) => void)[] = []
  vi.stubGlobal('fetch', vi.fn(() => new Promise(resolve => {
    reads.push(companyId => resolve({ ok: true, json: async () => ({ companyId }) }))
  })))
  CompanyTabSync()
  const focus = () => document.dispatchEvent(new Event('visibilitychange'))
  const restore = () => window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
  const reply = async (index: number, companyId: string | null) => {
    reads[index](companyId)
    await new Promise(resolve => setTimeout(resolve, 0))
  }
  return { assign, focus, restore, reply }
}

it('F70 ignores a slower focus check after a newer restore read matches the open workspace', async () => {
  const { assign, focus, restore, reply } = mount()
  focus()
  restore()
  await reply(1, 'current')
  await reply(0, 'old')
  expect(assign).not.toHaveBeenCalled()
  focus()
  await reply(2, null)
  expect(assign).toHaveBeenCalledWith('/app')
})

it('F70 does not interpret an incomplete current-company response as an explicit empty selection', async () => {
  const { assign, focus, reply } = mount()
  focus()
  await reply(0, '')
  expect(assign).not.toHaveBeenCalled()
  focus()
  await reply(1, null)
  expect(assign).toHaveBeenCalledExactlyOnceWith('/app')
})

it.each(['unmount', 'other', 'same'] as const)('F70 discards a pending read after %s', async mode => {
  const { assign, focus, reply } = mount()
  focus()
  if (mode === 'unmount') cleanup?.()
  else receive(mode === 'same' ? 'current' : 'different')
  await reply(0, 'old')
  expect(assign).toHaveBeenCalledTimes(mode === 'other' ? 1 : 0)
})
