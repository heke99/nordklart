const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter, once } = require('node:events')
const { observeLoop } = require('./agency-loop.cjs')

test('distinguishes fresh sockets from reused ones without recording payloads', async () => {
  const server = new EventEmitter()
  const original = server.emit
  const loop = observeLoop(server, row => server.emit('sample', row))
  const socket = { remoteAddress: 'private' }
  const request = { socket, headers: { cookie: 'private' } }
  try {
    assert.deepEqual(loop.timing(request), {})
    const start = Date.now()
    server.emit('connection', socket)
    server.emit('request', request)
    const first = loop.timing(request)
    assert(first.connection >= start && first.connection <= Date.now())
    assert.deepEqual(first, { worker: process.pid, connection: first.connection, reused: false })
    server.emit('request', request)
    assert.deepEqual(loop.timing(request), { ...first, reused: true })
    const other = {}
    server.emit('connection', other)
    server.emit('request', { socket: other })
    assert.equal(loop.timing({ socket: other }).reused, false)
    const [sample] = await Promise.race([
      once(server, 'sample'),
      new Promise(resolve => setTimeout(resolve, 1000, [])),
    ])
    assert.deepEqual(Object.keys(sample).sort(), ['active', 'at', 'cpu', 'idle', 'worker'])
    assert(Object.values(sample).every(value => Number.isFinite(value) && value >= 0))
  } finally {
    loop.close()
  }
  assert.equal(server.emit, original)
})
