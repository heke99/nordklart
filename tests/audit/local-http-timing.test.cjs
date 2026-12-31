const { test } = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')

// Isolate the preload's process-wide hooks. Publish synthetic Undici events,
// without opening a socket or contacting the local lab's gateway.
function sample() {
  const http = require('node:http')
  const { channel } = require('node:diagnostics_channel')
  const publish = (event, request, statusCode = 200) =>
    channel('undici:request:' + event).publish({ request, response: { statusCode }, error: { code: 'private' } })
  const start = 1798716000000
  let clock = start
  Date.now = () => clock
  const server = http.createServer(async (req, res) => {
    const make = (path, origin = process.env.TEST_ORIGIN || 'http://127.0.0.1:58488') => {
      const request = { origin, path, method: 'GET' }
      publish('create', request)
      return request
    }
    make('/auth/v1/user')
    make('/rest/v1/private', 'http://127.0.0.1:1234')
    const first = make('/rest/v1/private?private')
    const second = make('/rest/v1/rpc/agency_dashboard_summary?private')
    if (req.headers['x-audit-agency-id'] === '1') await Promise.resolve()
    clock += 10
    publish('headers', second)
    publish('trailers', second)
    clock += 5
    res.writeHead(200)
    clock += 3
    if (req.headers['x-audit-agency-id'] === '2') {
      publish('headers', first, 403)
      publish('trailers', first)
      publish('error', make('/rest/v1/failed'))
      make('/rest/v1/pending')
    } else {
      publish('headers', first)
      publish('trailers', first)
    }
    clock += 4
    res.emit('finish')
    console.log('ECHO', res.getHeader('x-audit-agency-id') ?? '-')
  })
  function dispatch(id, timestamp = start, url = '/agency/clients', method = 'GET') {
    const req = { url, method, headers: {
      'x-audit-agency-id': String(id), 'x-audit-start': String(timestamp), cookie: 'private',
    } }
    const res = new http.ServerResponse(req)
    clock += 2
    server.emit('request', req, res)
  }
  dispatch(1)
  dispatch(2)
  dispatch('private')
  dispatch(3, 'private')
  dispatch(4, start, '/agency/clients?other')
  dispatch(5, start, '/agency/clients', 'POST')
  dispatch(9007199254740992)
}

function capture(agencyTiming, gatewayTiming, origin, sampleOrigin = origin) {
  const text = execFileSync(process.execPath, ['-r', require.resolve('./local-http-timing.cjs'),
    '-e', '(' + sample.toString() + ')()'], {
    encoding: 'utf8',
    env: { NEXT_PUBLIC_SUPABASE_URL: origin, TEST_ORIGIN: sampleOrigin, HOSTNAME: '127.0.0.1', PORT: '3420', AUDIT_AGENCY_TIMING: agencyTiming, AUDIT_GATEWAY_TIMING: gatewayTiming },
  })
  assert(!text.includes('private'))
  const lines = text.trim().split('\n')
  const events = lines.filter(line => line.startsWith('AGENCY ')).map(line => JSON.parse(line.slice(7)))
  const echoes = lines.filter(line => line.startsWith('ECHO ')).map(line => line.slice(5))
  return { events, echoes }
}

test('client-list timing is off by default even with gateway timing', () => {
  const { events, echoes } = capture('0', '1')
  assert.deepEqual(events, [])
  assert.deepEqual(echoes, Array(7).fill('-'))
})

for (const gateway of ['0', '1']) {
  test('matches concurrent client lists without recording payloads, gateway timing ' + gateway, () => {
    const { events, echoes } = capture('1', gateway)
    assert.deepEqual(echoes, ['2', '-', '-', '-', '-', '-', '1'])
    const start = 1798716000000
    assert.deepEqual(events[0].reads, [
      { kind: 'other', start: 0, headers: 18, done: 18 },
      { kind: 'agency_dashboard_summary', start: 0, headers: 10, done: 10 },
      { kind: 'other', start: 18, error: 18 },
      { kind: 'other', start: 18 },
    ])
    assert.deepEqual(events.map(({ reads: _reads, ...record }) => record), [
      { id: 2, start, received: start + 4, beforeNode: 4, headers: start + 19, lastDb: start + 22,
        finish: start + 26, status: 200, calls: 4, failed: 2, pending: 1, failures: { http_403: 1, other: 1 } },
      { id: 1, start, received: start + 2, beforeNode: 2, headers: start + 161, lastDb: start + 164,
        finish: start + 168, status: 200, calls: 2, failed: 0, pending: 0, failures: {} },
    ])
  })
}

test('matches the standard local gateway and excludes unrelated origins', () => {
  const local = 'http://127.0.0.1:58431'
  const other = 'http://127.0.0.1:58488'
  assert.deepEqual(capture('1', '0', local).events.map(row => row.calls), [4, 2])
  assert.deepEqual(capture('1', '0', local, other).events.map(row => row.calls), [0, 0])
  assert.deepEqual(capture('1', '0', 'https://other.invalid').events.map(row => row.calls), [0, 0])
})
