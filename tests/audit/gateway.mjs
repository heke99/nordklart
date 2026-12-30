import { interruptSelection, holdDefault } from './extended/selection-fault.mjs'
// Fixed loopback ports. No fallback to a remote Supabase or external mail.
import { createServer, request } from 'node:http'
import { serveArchive } from './extended/storage.mjs'
import { traceGatewaySave } from './extended/gateway-timing.mjs'
import { socketFault } from './extended/socket-fault.mjs'
const interruptRead = process.env.AUDIT_LOOKUP_MARKER ? socketFault(process.env.AUDIT_LOOKUP_MARKER) : null
// Optional comparison under load. Keep the Node default for normal runs.
const options = process.env.AUDIT_LONG_KEEPALIVE === '1' ? { keepAliveTimeout: 120000 } : {}
createServer(options, async (req, res) => {
  if (interruptSelection(req, res)) return
  if (process.env.AUDIT_SELECTION_MARKER) await holdDefault(req)
  const traceSave = traceGatewaySave(req, res)
  if (interruptRead?.(req, res)) return
  if (
    process.env.AUDIT_DOCUMENTS === '1' &&
    /^\/storage\/v1\/(bucket|object)(\/(authenticated|sign))?\/documents(\/|$)/.test(req.url)
  ) {
    import('./continuation/localfiles.mjs')
      .then(({ serveFiles }) => serveFiles(req, res))
      .catch(() => res.writeHead(500).end())
    return
  }
  if (process.env.AUDIT_SIE_ARCHIVE === '1' && req.url.startsWith('/storage/v1/object/')) {
    serveArchive(req, res).catch(() => res.writeHead(500).end())
    return
  }
  const auth = req.url.startsWith('/auth/v1/')
  if (!auth && !req.url.startsWith('/rest/v1/')) {
    res.writeHead(501).end()
    return
  }
  const headers = {
    'access-control-allow-origin': 'http://127.0.0.1:3420',
    'access-control-allow-headers': req.headers['access-control-request-headers'] ?? '*',
    'access-control-allow-methods': 'GET,POST,PATCH,PUT,HEAD,DELETE,OPTIONS',
    'access-control-expose-headers': 'Content-Range,Range-Unit,Content-Profile',
  }
  if (req.method === 'OPTIONS') return res.writeHead(204, headers).end()
  const upstream = request(
    {
      hostname: '127.0.0.1',
      port: auth ? 58434 : 58435,
      method: req.method,
      path: req.url.slice(8),
      headers: req.headers,
    },
    (r) => {
      res.writeHead(r.statusCode, { ...r.headers, ...headers })
      r.pipe(res)
    },
  )
  upstream.on('error', () => res.writeHead(502, headers).end())
  traceSave?.(upstream)
  req.pipe(upstream)
}).listen(58431, '127.0.0.1')
