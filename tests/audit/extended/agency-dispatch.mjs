import { AsyncLocalStorage } from 'node:async_hooks'
import { channel } from 'node:diagnostics_channel'

// Connect each local GET to its own Undici request. Never retain the
// request, its headers or a session identifier in the measurement.
export function observeDispatch(origin) {
  const traces = new AsyncLocalStorage()
  const pending = new WeakMap()
  channel('undici:request:create').subscribe(({ request }) => {
    const trace = traces.getStore()
    if (trace && String(request.origin) === origin && request.path === '/agency/clients' && request.method === 'GET') {
      pending.set(request, trace)
    }
  })
  channel('undici:client:sendHeaders').subscribe(({ request }) => {
    const trace = pending.get(request)
    if (trace) {
      trace.dispatch = Date.now()
      pending.delete(request)
    }
  })
  return (trace, send) => traces.run(trace, send)
}
