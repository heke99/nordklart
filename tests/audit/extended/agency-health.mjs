// Fixed loopback probe on a separate event loop. Keep the client start
// timestamp for matching AUDIT lines emitted by local-http-timing.cjs.
import { parentPort } from 'node:worker_threads'
import { setTimeout as sleep } from 'node:timers/promises'

async function sample(offset) {
  await sleep(offset)
  const start = Date.now()
  try {
    const response = await fetch('http://127.0.0.1:3420/api/health', {
      headers: { 'x-audit-start': String(start) }, redirect: 'error', signal: AbortSignal.timeout(15000),
    })
    const ok = response.status === 200 && (await response.json()).status === 'healthy'
    return { start, ms: Date.now() - start, ok }
  } catch {
    return { start, ms: Date.now() - start, ok: false }
  }
}

parentPort.on('message', async leg => {
  const health = await Promise.all(Array.from({ length: 10 }, (_, n) => sample(n * 400)))
  parentPort.postMessage({ leg, health })
})
