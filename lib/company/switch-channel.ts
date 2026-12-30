// BroadcastChannel excludes the sending *object*, not every listener in
// the same tab. Share one channel in this document so its own switch does
// not trigger a second navigation while the first one is in progress.
let channel: BroadcastChannel | undefined
const listeners = new Set<(id: string | null) => void>()

function openChannel() {
  if (typeof BroadcastChannel === 'undefined') return
  try {
    return new BroadcastChannel('nordklart-company-switch')
  } catch {
    // CompanyTabSync also refreshes on visibility change and bfcache restore.
    return undefined
  }
}

export function listenForCompanySwitch(listener: (id: string | null) => void) {
  listeners.add(listener)
  channel ??= openChannel()
  if (channel) {
    channel.onmessage = (event: MessageEvent<{ companyId: string | null }>) => {
      for (const receive of listeners) receive(event.data?.companyId ?? null)
    }
  }
  return () => {
    listeners.delete(listener)
    if (!listeners.size) {
      channel?.close()
      channel = undefined
    }
  }
}

export function announceCompanySwitch(companyId: string) {
  const sender = channel ?? openChannel()
  try {
    sender?.postMessage({ companyId })
  } catch {
    // The calling tab still performs its own hard navigation.
  } finally {
    if (sender !== channel) sender?.close()
  }
}
