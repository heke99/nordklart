// Disposable volume lab only. Use one client and identical inputs, alternating
// the older schema fallback with the scalar snapshot. Verify the whole file.
import { createClient } from '@supabase/supabase-js'
import assert from 'node:assert/strict'
import { fixture, uuid } from './local.mjs'
import { verify } from './sie-previous.mjs'
import { generateSIEExport, encodeSieToPc8 } from '../../../lib/reports/sie-export.ts'

const origin = 'http://127.0.0.1:58488'
let legacy = false
let scans = 0
const client = createClient(origin, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { fetch: async (url, init) => {
    const target = new URL(url)
    assert.equal(target.origin, origin)
    if (legacy && target.pathname.endsWith('/compute_prior_opening_balances_snapshot')) {
      return Response.json({ code: 'PGRST202', message: 'Older schema' }, { status: 404 })
    }
    if (target.pathname.includes('/compute_prior_opening_balances')) scans++
    return fetch(url, { ...init, redirect: 'error' })
  } },
})
const { error } = await client.auth.signInWithPassword({
  email: 'owner@audit.example.org', password: process.env.NKPW,
})
assert.equal(error?.message, undefined)
let reference
console.log('serie\tmetod\ttotalt_ms\tib_anrop\tbyte\tverifikationer\trader')
for (const [i, old] of [true,false,false,true,true,false].entries()) {
  legacy = old
  scans = 0
  const start = performance.now()
  const sie = await generateSIEExport(client, uuid(fixture.company), {
    fiscal_period_id: uuid(fixture.period), company_name: 'Test AB', org_number: null,
  })
  const file = Buffer.from(encodeSieToPc8(sie))
  const ms = Math.round(performance.now() - start)
  reference ??= file
  assert(file.equals(reference))
  assert.equal(scans, 1)
  console.log([i+1, old ? 'sidor' : 'snapshot', ms, scans, file.length, ...verify(file)].join('\t'))
}
