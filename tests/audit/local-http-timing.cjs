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
      const writeHead = res.writeHead
      res.writeHead = function (...head) {
        this.setHeader('X-Audit-Received', String(received))
        this.setHeader('X-Audit-Headers', String(Date.now()))
        return writeHead.apply(this, head)
      }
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
