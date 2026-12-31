// Run with node --import tsx in the disposable volume lab. Uses the same
// 100,000-voucher year as sie-previous.mjs, now as the year being exported.
import { createClient } from '@supabase/supabase-js'
import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { fixture, sql, uuid } from './local.mjs'
import { generateSIEExport, encodeSieToPc8 } from '../../../lib/reports/sie-export.ts'

const company = uuid(fixture.company)
const period = uuid(fixture.previous)
const [mode, reference] = process.argv.slice(2)
assert(['before', 'after', 'sample'].includes(mode) && /^\/tmp\/sie-current-[a-zA-Z0-9]+\/reference$/.test(reference))
assert.equal(sql(`select count(*) from journal_entries where company_id='${company}'
  and fiscal_period_id='${period}' and status='posted'`), '100000')
const origin = 'http://127.0.0.1:58431'
let bytes = 0, pages = 0, keyPages = 0
const client = createClient(origin, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { fetch: async (url, init) => {
    const target = new URL(url)
    assert.equal(target.origin, origin)
    const response = await fetch(url, { ...init, redirect: 'error' })
    if (!target.pathname.endsWith('/journal_entries')) return response
    const body = await response.arrayBuffer()
    bytes += body.byteLength
    if (target.searchParams.get('select')?.includes('lines:')) pages++
    else keyPages++
    return new Response(body, { status: response.status, headers: response.headers })
  } },
})
const { error } = await client.auth.signInWithPassword({
  email: 'owner@audit.example.org', password: process.env.NKPW,
})
assert.equal(error?.message, undefined)
const start = performance.now()
const sie = await generateSIEExport(client, company, {
  fiscal_period_id: period, company_name: 'Test AB', org_number: null, program_name: 'Test',
})
const file = encodeSieToPc8(sie)
const ms = Math.round(performance.now() - start)
assert.equal(pages, keyPages ? 101 : 100)
if (keyPages) assert.equal(keyPages, 100)
assert.equal(sie.match(/^#VER /gm)?.length, 100000)
assert.equal(sie.match(/^\s*#TRANS /gm)?.length, 300000)
for (const row of ['#UB 0 1930 12500000.00', '#UB 0 2611 -2500000.00', '#RES 0 3001 -10000000.00']) {
  assert(sie.includes(row + '\r\n'), row)
}
if (mode === 'before') writeFileSync(reference, file, { flag: 'wx', mode: 0o600 })
else if (mode === 'after') assert(Buffer.from(file).equals(readFileSync(reference)), 'Export differs from reference')
console.log(JSON.stringify({ mode, pages, keyPages, bytes, pc8: file.length, ms }))
