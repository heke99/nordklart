// Preload with node -r for the disposable standalone build only.
const http = require('node:http')
const net = require('node:net')
if (process.env.HOSTNAME !== '127.0.0.1' || process.env.PORT !== '3420') {
  throw Error('This probe requires the loopback audit server')
}
const connect = net.Socket.prototype.connect
net.Socket.prototype.connect = function (...args) {
  const first = Array.isArray(args[0]) ? args[0] : args
  const host = typeof first[0] === 'object' ? first[0]?.host : first[1]
  if (!['127.0.0.1', '::1'].includes(host)) throw Error('Nonlocal network disabled')
  return connect.apply(this, args)
}
// Only for the disposable lab. Attribute local gateway calls to a selection
// without emitting URLs, ids or headers. Concurrent calls may overlap.
const { AsyncLocalStorage } = require('node:async_hooks')
const { channel } = require('node:diagnostics_channel')
const traces = new AsyncLocalStorage()
const spans = new WeakMap()
if (process.env.AUDIT_GATEWAY_TIMING === '1') {
  channel('undici:request:create').subscribe(({ request }) => {
    const trace = traces.getStore()
    if (!trace || String(request.origin) !== 'http://127.0.0.1:58488') return
    const path = request.path.split('?')[0]
    const kind = path === '/auth/v1/user' ? 'auth' :
      path === '/rest/v1/user_preferences' ? (request.method === 'POST' ? 'save' : 'preferences') :
      path === '/rest/v1/rpc/resolve_company_access' ? 'access' : 'other'
    const span = { kind, created: Date.now() - trace.start }
    trace.calls.push(span)
    spans.set(request, { span, start: trace.start })
  })
  for (const [event, field] of [
    ['client:sendHeaders', 'sent'], ['request:headers', 'headers'],
    ['request:trailers', 'done'], ['request:error', 'error'],
  ]) {
    channel('undici:' + event).subscribe(({ request }) => {
      const current = spans.get(request)
      if (current) current.span[field] = Date.now() - current.start
    })
  }
}
const emit = http.Server.prototype.emit
http.Server.prototype.emit = function (kind, ...args) {
  if (kind === 'request') {
    const [req, res] = args
    const t = performance.now()
    // The local Chromium driver shares the server clock. Stamp only the
    // selection and destination responses, never the URL, cookie or body.
    if ((req.method === 'POST' && req.url === '/agency/clients/switch') ||
        (req.method === 'GET' && req.url === '/app')) {
      const received = Date.now()
      const trace = process.env.AUDIT_GATEWAY_TIMING === '1' && req.method === 'POST'
        ? { start: received, calls: [] } : null
      const writeHead = res.writeHead
      res.writeHead = function (...head) {
        if (trace) this.setHeader('X-Audit-Gateway', JSON.stringify(trace.calls))
        this.setHeader('X-Audit-Received', String(received))
        this.setHeader('X-Audit-Headers', String(Date.now()))
        return writeHead.apply(this, head)
      }
      if (trace) return traces.run(trace, () => emit.apply(this, [kind, ...args]))
    }
    const lag = Date.now() - Number(req.headers['x-audit-start'])
    if (Number.isFinite(lag) && ['/', '/login', '/priser', '/api/health'].includes(req.url)) {
      res.once('finish', () =>
        console.log('AUDIT', Date.now(), req.url, lag, (performance.now() - t).toFixed(2), res.statusCode),
      )
    }
  }
  return emit.apply(this, [kind, ...args])
}
