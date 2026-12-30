// Disposable loopback gateway only. Match the app's timing by ephemeral
// sample number, never by URL, user, company, credentials or body.
let sample = 0
const transportCodes = new Set([
  'ECONNRESET', 'ECONNREFUSED', 'EPIPE', 'ETIMEDOUT', 'ERR_STREAM_PREMATURE_CLOSE',
  'ECONNABORTED', 'EADDRNOTAVAIL', 'EMFILE', 'ENFILE',
])

export function traceGatewaySave(req, res) {
  if (process.env.AUDIT_GATEWAY_TIMING !== '1' || req.socket.localAddress !== '127.0.0.1' ||
      req.method !== 'POST' || req.url.split('?')[0] !== '/rest/v1/user_preferences') return

  const start = performance.now()
  const elapsed = () => Math.round(performance.now() - start)
  const row = { gatewaySave: ++sample, receivedAt: Date.now() }
  res.setHeader('X-Audit-Save', String(sample))
  res.once('finish', () => { row.finish = elapsed() })
  res.once('close', () => {
    row.close = elapsed()
    row.status = res.headersSent ? res.statusCode : null
    console.log(JSON.stringify(row))
  })

  return upstream => {
    upstream.once('socket', () => {
      row.socket = elapsed()
      row.reused = upstream.reusedSocket
    })
    upstream.once('finish', () => { row.sent = elapsed() })
    upstream.once('response', response => {
      row.headers = elapsed()
      row.upstreamStatus = response.statusCode
      response.once('end', () => { row.done = elapsed() })
      response.once('aborted', () => { row.aborted = elapsed() })
    })
    upstream.once('error', error => {
      row.error = elapsed()
      row.code = transportCodes.has(error.code) ? error.code : 'other'
    })
  }
}
