// Run with --conditions=react-server so React itself owns the cache lifetime.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createElement } from 'react'
import { createClient } from '@supabase/supabase-js'

const require = createRequire(import.meta.url)
const { renderToReadableStream } = require('next/dist/compiled/react-server-dom-webpack/server.node')
const { countPendingOperations, countUnbookedTransactions, getWorklistCounts } = require('../index.ts')

function session(initial) {
  const state = { value: initial, reads: [] }
  const client = createClient('http://127.0.0.1', 'synthetic', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async input => {
        const { pathname, searchParams } = new URL(String(input))
        const table = pathname.split('/').at(-1)
        const company = searchParams.get('company_id')
        // Suggested matches have a separate transaction predicate.
        const unbooked = table === 'transactions' && !searchParams.has('or')
        if (!unbooked && table !== 'pending_operations') {
          return Response.json([], { headers: { 'Content-Range': '*/0' } })
        }
        state.reads.push([table, company])
        const count = state.value + (company === 'eq.B' ? 10 : 0) + (unbooked ? 0 : 1)
        return new Response(null, { headers: { 'Content-Range': '0-0/' + count } })
      },
    },
  })
  return { client, state }
}

function badges(client, company) {
  return Promise.all([countUnbookedTransactions(client, company), countPendingOperations(client, company)])
}

async function render(read) {
  let result
  const errors = []
  async function Page() {
    result = await read()
    return null
  }
  const stream = renderToReadableStream(createElement(Page), {}, { onError: error => { errors.push(error) } })
  await new Response(stream).text()
  if (errors.length) throw errors[0]
  return result
}

const first = session(3)
const second = session(7)
const [page, menu, otherCompany, otherClient] = await render(() => Promise.all([
  getWorklistCounts(first.client, 'A'),
  badges(first.client, 'A'),
  badges(first.client, 'B'),
  badges(second.client, 'A'),
]))
assert.deepEqual(menu, [3, 4])
assert.deepEqual([page.counts.book_transaction, page.counts.pending_operations], menu)
assert.deepEqual(otherCompany, [13, 14])
assert.deepEqual(otherClient, [7, 8])
const reads = company => [['transactions', company], ['pending_operations', company]]
assert.deepEqual(first.state.reads.sort(), [...reads('eq.A'), ...reads('eq.B')].sort())
assert.deepEqual(second.state.reads.sort(), reads('eq.A').sort())

first.state.value = 25
first.state.reads = []
assert.deepEqual(await render(() => badges(first.client, 'A')), [25, 26])
assert.deepEqual(first.state.reads.sort(), reads('eq.A').sort())
