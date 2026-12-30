// Loaded by the disposable loopback Next workers only. A timer records
// scheduling stalls, not CPU usage. Keep URLs, headers and bodies out of logs.
if (process.env.HOSTNAME !== '127.0.0.1' || process.env.PORT !== '3420') {
  throw Error('Expected the loopback audit server')
}
const { channel } = require('node:diagnostics_channel')
const requests = new WeakMap()
let tick = performance.now()
setInterval(() => {
  const now = performance.now()
  const delay = Math.round(now - tick - 20)
  tick = now
  if (delay >= 50) console.log('STALL', process.pid, Date.now(), delay)
}, 20).unref()

channel('undici:request:create').subscribe(({ request }) => {
  if (request.method === 'HEAD' && String(request.origin) === 'http://127.0.0.1:58488' &&
      request.path.split('?')[0] === '/rest/v1/fiscal_periods') {
    requests.set(request, { start: performance.now(), sent: -1 })
  }
})
channel('undici:client:sendHeaders').subscribe(({ request }) => {
  const probe = requests.get(request)
  if (probe) probe.sent = Math.round(performance.now() - probe.start)
})
for (const event of ['headers', 'error']) {
  channel('undici:request:' + event).subscribe(({ request, response }) => {
    const probe = requests.get(request)
    if (!probe) return
    requests.delete(request)
    console.log('PROBE', process.pid, Date.now(), probe.sent,
      Math.round(performance.now() - probe.start), response?.statusCode ?? 'error')
  })
}
