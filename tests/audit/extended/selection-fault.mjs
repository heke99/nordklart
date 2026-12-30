// Test-only gateway for selection-interruption.mjs, never a remote service.
import { readFileSync } from 'node:fs'
export function interruptSelection(req, res) {
  const marker = process.env.AUDIT_SELECTION_MARKER
  if (!marker?.startsWith('/tmp/') || req.socket.localAddress !== '127.0.0.1') return false
  let mode
  try {
    mode = readFileSync(marker, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return false
    throw error
  }
  const route = req.method + ' ' + req.url.split('?')[0]
  if ((mode === 'preferences' && route === 'GET /rest/v1/user_preferences') ||
      (mode === 'access' && route === 'GET /rest/v1/rpc/resolve_company_access') ||
      (mode === 'save' && route === 'POST /rest/v1/user_preferences')) {
    res.writeHead(503, { 'Content-Type': 'application/json' }).end(JSON.stringify({
      code: 'PGRST003', message: 'Synthetic pool timeout',
    }))
    return true
  }
  return false
}
