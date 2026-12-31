import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import { Worker } from 'node:worker_threads'

test('a delayed probe retains each scheduled offset and reports failed requests', async () => {
  const script = new URL('./agency-health.mjs', import.meta.url)
  const source = `
    let calls = 0
    globalThis.fetch = async () => {
      if (++calls === 1) throw new Error('offline')
      return { status: 200, json: async () => ({ status: 'healthy' }) }
    }
    await import(${JSON.stringify(script.href)})
  `
  const worker = new Worker(new URL('data:text/javascript,' + encodeURIComponent(source)))
  try {
    const result = once(worker, 'message', { signal: AbortSignal.timeout(10000) })
    worker.postMessage({ leg: 0, scheduled: performance.now() - 5000 })
    const [{ leg, health }] = await result
    assert.equal(leg, 0)
    assert.equal(health.length, 10)
    for (const [index, row] of health.entries()) {
      assert.equal(row.ok, index !== 0)
      assert.ok(row.lagMs >= 5000 - index * 400)
      assert.ok(row.ms >= 0)
      // Each offset is relative to the same planned start.
      assert.ok(Math.abs(row.lagMs + index * 400 - health[0].lagMs - (row.start - health[0].start)) <= 5)
    }
  } finally {
    await worker.terminate()
  }
})
