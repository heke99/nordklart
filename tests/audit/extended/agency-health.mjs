// Fixed loopback probe on a separate event loop. Keep the client start
// timestamp for matching AUDIT lines emitted by local-http-timing.cjs.
import { parentPort } from 'node:worker_threads'
import { setTimeout as sleep } from 'node:timers/promises'

async function sample(due) {
  // Worker startup and delayed timers would otherwise disappear from the
  // results. Keep actual request duration separate from scheduling lag.
  const wait = due - performance.now()
  if (wait > 0) await sleep(Math.ceil(wait))
  const sent = performance.now()
  const lagMs = Math.max(0, Math.round(sent - due))
  const start = Date.now()
  try {
    const response = await fetch('http://127.0.0.1:3420/api/health', {
      headers: { 'x-audit-start': String(start) }, redirect: 'error', signal: AbortSignal.timeout(15000),
    })
    const ok = response.status === 200 && (await response.json()).status === 'healthy'
    return { start, lagMs, ms: Math.round(performance.now() - sent), ok }
  } catch {
    return { start, lagMs, ms: Math.round(performance.now() - sent), ok: false }
  }
}

parentPort.on('message', async ({ leg, scheduled }) => {
  const health = await Promise.all(Array.from({ length: 10 }, (_, n) => sample(scheduled + n * 400)))
  parentPort.postMessage({ leg, health })
})
