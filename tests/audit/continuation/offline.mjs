// Test helper for the local Next process only. Neither provider traffic nor a live key is needed.
import net from 'node:net'
if (
  process.env.NEXT_PUBLIC_SUPABASE_URL !== 'http://127.0.0.1:58431' ||
  process.env.RESEND_BASE_URL !== 'http://127.0.0.1:58438' ||
  process.env.RESEND_API_KEY !== 'local-test-only' ||
  process.env.INVOICE_FINANCING_PROVIDER !== 'sandbox'
)
  throw Error('Requires disposable local application')
const connect = net.Socket.prototype.connect
net.Socket.prototype.connect = function (...args) {
  const first = Array.isArray(args[0]) ? args[0] : args
  const opts = first[0]
  const host = typeof opts === 'object' ? opts?.host : first[1]
  if (!['127.0.0.1', '::1'].includes(host)) throw Error('Nonlocal network disabled during application QA')
  return connect.apply(this, args)
}
