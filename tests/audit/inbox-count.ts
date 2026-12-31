// Disposable PostgREST only. The fixture has 1001 current unlinked documents,
// duplicate references, stale links, superseded versions and another company.
import assert from 'node:assert/strict'
import { createClient } from '@supabase/supabase-js'
import { countInboxDocuments } from '../../lib/worklist/categories'

const origin = 'http://127.0.0.1:58463'
const requests: string[] = []
const db = createClient(origin, 'local-fixture', {
  auth: { persistSession: false, autoRefreshToken: false },
  global: {
    fetch: async (url, init) => {
      const address = new URL(String(url))
      assert.equal(address.origin, origin)
      address.pathname = address.pathname.replace('/rest/v1/', '/')
      requests.push(init?.method ?? 'GET')
      const headers = new Headers(init?.headers)
      headers.delete('authorization')
      const response = await fetch(address, { ...init, headers, redirect: 'error' })
      assert(response.ok, String(response.status))
      return response
    },
  },
})

async function check() {
  const count = await countInboxDocuments(db, 'a')
  console.log({ count, requests })
  assert.equal(count, 1001)
  assert.deepEqual(requests, ['HEAD'])
  assert.equal(await countInboxDocuments(db, 'b'), 1)
  assert.equal(await countInboxDocuments(db, 'empty'), 0)
  assert.deepEqual(requests, ['HEAD', 'HEAD', 'HEAD'])
}
void check()
