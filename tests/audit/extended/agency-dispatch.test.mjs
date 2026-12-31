import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import test from 'node:test'
import { observeDispatch } from './agency-dispatch.mjs'

test('records only the dispatch instant for concurrent local client lists', async () => {
  const server = createServer((req, res) => res.end('ok'))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const origin = 'http://127.0.0.1:' + server.address().port
    const observe = observeDispatch(origin)
    await Promise.all(['/agency/clients', '/agency/clients', '/app'].map(async path => {
      const row = {}
      const start = Date.now()
      const response = await observe(row, () => fetch(origin + path))
      await response.text()
      if (path === '/app') return assert.deepEqual(row, {})
      assert.deepEqual(Object.keys(row), ['dispatch'])
      assert(row.dispatch >= start && row.dispatch <= Date.now())
    }))
  } finally {
    server.close()
  }
})
