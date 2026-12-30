// Run with node --conditions=react-server --import tsx tests/audit/agency-memberships.mjs.
// Use React's actual request cache. No database or network calls.
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToReadableStream } from 'next/dist/compiled/react-server-dom-webpack/server.node.js'
import { agencyMemberships } from '../../lib/agency/memberships.ts'

let failures = false
const calls = []
function client() {
  return {
    from(table) {
      assert.equal(table, 'agency_members')
      let userId
      const query = {
        select: () => query, order: () => query,
        eq(key, value) { if (key === 'user_id') userId = value; return query },
        async range() {
          calls.push(userId)
          if (failures) throw new Error('test outage')
          return { count: 1, data: [{ agency_id: userId, role: 'accountant' }], error: null }
        },
      }
      return query
    },
  }
}
const first = client(), second = client()
async function probe() {
  const values = await Promise.all([
    agencyMemberships(first, 'a'), agencyMemberships(first, 'a'), agencyMemberships(first, 'a'),
    agencyMemberships(first, 'b'), agencyMemberships(second, 'a'),
  ])
  return values.map(rows => rows?.[0]?.agency_id ?? '?').join(',')
}
for (const outage of [false, true, false]) {
  calls.length = 0
  failures = outage
  const stream = renderToReadableStream(createElement(probe), {})
  const html = await new Response(stream).text()
  assert.deepEqual(calls, ['a', 'b', 'a'])
  assert(html.includes(outage ? '"?,?,?,?,?"' : '"a,a,a,b,a"'))
  console.log('PASS', outage ? 'outage' : 'available', '5 lookups, 3 distinct client/user pairs, 3 reads')
}
