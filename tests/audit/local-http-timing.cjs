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
// The original isolated build used 58488. lab.sh uses 58431.
const gatewayOrigin = process.env.NEXT_PUBLIC_SUPABASE_URL || 'http://127.0.0.1:58488'
const localGateway = ['http://127.0.0.1:58431', 'http://127.0.0.1:58488'].includes(gatewayOrigin)
const agencyTiming = process.env.AUDIT_AGENCY_TIMING === '1'
// Destination traces stay in the local server log. Never echo the route,
// search string, actor, company, tokens or body in the timing data.
let nextTrace = 0
const destinationReads = new Map([
  ['rpc/dashboard_workspace', 'workspace'],
  ['rpc/list_accessible_companies', 'directory'], ['rpc/account_period_sums', 'totals'],
  ...['companies', 'company_settings', 'agency_members', 'platform_roles', 'profiles',
    'bank_connections', 'customers', 'transactions', 'deadlines', 'fiscal_periods',
    'invoices', 'journal_entries', 'pending_operations', 'receipts', 'sie_imports',
    'skatteverket_connections_v', 'one_time_purchases', 'company_feature_access',
    'supplier_invoices', 'chart_of_accounts', 'invoice_inbox_items', 'document_attachments']
    .map(name => [name, name]),
].map(([path, label]) => ['/rest/v1/' + path, label]))
const agencyReads = new Map([
  ...destinationReads,
  ...['agency_client_snapshot', 'agency_client_context', 'agency_navigation', 'agency_company_selection', 'dashboard_user_context', 'company_menu_feature_access_catalog', 'agency_dashboard_summary',
    'resolve_company_access'].map(name => ['/rest/v1/rpc/' + name, name]),
  ...['agency_active_directory_v', 'agency_client_history_v', 'agencies', 'user_preferences',
    'agency_clients', 'rpc/pending_legal_documents']
    .map(name => ['/rest/v1/' + name, name]),
])
if (agencyTiming || process.env.AUDIT_GATEWAY_TIMING === '1') {
  const transportCodes = new Set([
    'UND_ERR_SOCKET', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT',
    'UND_ERR_BODY_TIMEOUT', 'UND_ERR_ABORTED', 'ECONNRESET', 'ECONNREFUSED',
    'EPIPE', 'ETIMEDOUT', 'ECONNABORTED', 'EADDRNOTAVAIL', 'EMFILE', 'ENFILE',
  ])
  channel('undici:request:create').subscribe(({ request }) => {
    const trace = traces.getStore()
    if (!trace || !localGateway || String(request.origin) !== gatewayOrigin) return
    const path = request.path.split('?')[0]
    if (trace.agency) {
      if (path.startsWith('/rest/v1/')) {
        trace.agency.calls++
        trace.agency.pending++
        const read = { kind: agencyReads.get(path) || 'other', start: Date.now() - trace.agency.received }
        trace.agency.reads.push(read)
        spans.set(request, { agency: trace.agency, failed: false, read })
      }
      return
    }
    const kind = path === '/auth/v1/user' ? 'auth' :
      path === '/rest/v1/user_preferences' ? (request.method === 'POST' ? 'save' : 'preferences') :
      path === '/rest/v1/rpc/resolve_company_access' ? 'access' :
      (trace.id && destinationReads.get(path)) || 'other'
    const span = { kind, created: Date.now() - trace.start }
    trace.calls.push(span)
    spans.set(request, { span, start: trace.start })
  })
  for (const [event, field] of [
    ['client:sendHeaders', 'sent'], ['request:headers', 'headers'],
    ['request:trailers', 'done'], ['request:error', 'error'],
  ]) {
    channel('undici:' + event).subscribe(({ request, response, error }) => {
      const current = spans.get(request)
      if (!current) return
      if (current.agency) {
        const { agency, read } = current
        read[field] = Date.now() - agency.received
        if (field === 'headers' && response.statusCode >= 400) current.failed = 'http_' + response.statusCode
        if (field === 'done' || field === 'error') {
          spans.delete(request)
          agency.pending--
          if (current.failed || field === 'error') {
            const reason = current.failed || (transportCodes.has(error?.code) ? error.code : 'other')
            agency.failed++
            agency.failures[reason] = (agency.failures[reason] ?? 0) + 1
          }
          // Trailers mark the complete PostgREST response, even if the
          // server has already started streaming the page to the reader.
          if (field === 'done') agency.lastDb = agency.received + read.done
        }
        return
      }
      const { span, start } = current
      span[field] = Date.now() - start
      if (field === 'error') {
        span.code = transportCodes.has(error?.code) ? error.code : 'other'
      }
      if (field === 'headers') {
        span.status = response.statusCode
        if (span.kind !== 'save') return
        // Undici reports alternating name/value buffers. Only copy the
        // integer sample number generated by the local gateway helper.
        const headers = response.headers
        if (!Array.isArray(headers)) return
        for (let i = 0; i + 1 < headers.length; i += 2) {
          if (String(headers[i]).toLowerCase() !== 'x-audit-save') continue
          const sample = Number(headers[i + 1])
          if (Number.isSafeInteger(sample) && sample > 0) span.gatewaySave = sample
        }
      }
    })
  }
}
if (process.env.AUDIT_HEALTH_STALLS === '1') require('./health-stalls.cjs')
const loop = agencyTiming && process.env.AUDIT_LOOP_TIMING === '1'
  ? require('./agency-loop.cjs').observeLoop(http.Server.prototype, row => console.log('LOOP', JSON.stringify(row)))
  : null
const emit = http.Server.prototype.emit
http.Server.prototype.emit = function (kind, ...args) {
  if (kind === 'request') {
    const [req, res] = args
    const t = performance.now()
    // Loopback driver and server share the clock. beforeNode includes the
    // client's dispatch and socket waits, not just the server accept queue.
    if (agencyTiming && req.method === 'GET' && req.url === '/agency/clients') {
      const received = Date.now()
      const sample = req.headers['x-audit-agency-id']
      const timestamp = req.headers['x-audit-start']
      if (/^[1-9]\d{0,15}$/.test(sample) && Number.isSafeInteger(Number(sample)) &&
          /^[1-9]\d{12}$/.test(timestamp) && Number(timestamp) <= received) {
        const id = Number(sample)
        const start = Number(timestamp)
        const agency = {
          id, start, received, beforeNode: received - start, headers: null, lastDb: null,
          reads: [], calls: 0, failed: 0, pending: 0, failures: {},
        }
        const writeHead = res.writeHead
        res.writeHead = function (...head) {
          this.setHeader('X-Audit-Agency-Id', String(id))
          agency.headers = Date.now()
          return writeHead.apply(this, head)
        }
        res.once('finish', () => console.log('AGENCY', JSON.stringify({
          ...agency, ...loop?.timing(req), finish: Date.now(), status: res.statusCode,
        })))
        return traces.run({ agency }, () => emit.apply(this, [kind, ...args]))
      }
    }
    // The local Chromium driver shares the server clock. Stamp only the
    // selection and destination responses, never the URL, cookie or body.
    if ((req.method === 'POST' && req.url === '/agency/clients/switch') ||
        (req.method === 'GET' && req.url === '/app')) {
      const received = Date.now()
      const destination = req.method === 'GET' && process.env.AUDIT_DESTINATION_TIMING === '1'
      const trace = process.env.AUDIT_GATEWAY_TIMING === '1' && (req.method === 'POST' || destination)
        ? { start: received, calls: [], id: destination ? ++nextTrace : null } : null
      if (trace?.id) {
        res.once('finish', () => console.log('DESTINATION', JSON.stringify({
          id: trace.id, finish: Date.now() - received, calls: trace.calls,
        })))
      }
      const writeHead = res.writeHead
      res.writeHead = function (...head) {
        if (trace?.id) this.setHeader('X-Audit-Destination', String(trace.id))
        else if (trace) this.setHeader('X-Audit-Gateway', JSON.stringify(trace.calls))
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
