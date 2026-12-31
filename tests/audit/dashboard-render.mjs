// node --conditions=react-server --import tsx --test tests/audit/dashboard-render.mjs
// Use the real server renderer and SDK. No HTTP request leaves this process.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { createElement } from 'react'
import { createClient } from '@supabase/supabase-js'

const require = createRequire(import.meta.url)
const { renderToReadableStream } = require('next/dist/compiled/react-server-dom-webpack/server.node')
const { dashboardCompanies, dashboardCompany } = require('../../lib/supabase/dashboard-session.ts')

const {
  dashboardAgentIdentity, resolveDashboardAgentIdentity,
} = require('../../lib/dashboard/agent-identity.ts')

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

function session(userId, preference, companies) {
  const state = { preference, failed: false, reads: [] }
  const client = createClient('http://127.0.0.1:58431', 'synthetic', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async input => {
        const url = new URL(String(input))
        const resource = url.pathname.split('/').at(-1)
        state.reads.push(resource)
        if (resource === 'dashboard_workspace') {
          if (state.legacy) return Response.json({ code: 'PGRST202' }, { status: 404 })
          if (state.failed) return Response.json({ message: 'unavailable' }, { status: 500 })
          if (state.override) return Response.json([state.override])
          return Response.json(state.preference ? [{
            user_id: userId, active_company_id: state.preference, active_workspace_type: 'agency',
            active_agency_id: userId, company_access: companies.find(row => row.company_id === state.preference) ?? null,
          }] : [])
        }
        if (resource === 'user_preferences') {
          assert.equal(url.searchParams.get('user_id'), 'eq.' + userId)
          if (state.failed) return Response.json({ message: 'unavailable' }, { status: 400 })
          return Response.json(state.preference ? [{
            active_company_id: state.preference, active_workspace_type: 'agency', active_agency_id: userId,
          }] : [])
        }
        if (resource === 'resolve_company_access') {
          const id = url.searchParams.get('p_company_id')
          return Response.json(companies.filter(row => row.company_id === id))
        }
        assert.equal(resource, 'list_accessible_companies')
        const offset = Number(url.searchParams.get('offset'))
        const rows = companies.slice(offset, offset + 350)
        return Response.json(rows, { headers: {
          'Content-Range': rows.length ? `${offset}-${offset + rows.length - 1}/${companies.length}` : '*/0',
        } })
      },
    },
  })
  return { client, state, current: () => dashboardCompany(client, userId) }
}

const company = id => ({
  company_id: id, company_name: id, access_source: 'agency', effective_role: 'accountant', can_read: true,
})

test('F70 shares one preference and access read per render, isolates clients and reloads after switching', async () => {
  const a = session('one', 'B', [company('A'), company('B')])
  const b = session('two', 'C', [company('C')])
  const [layout, page, other] = await render(() => Promise.all([a.current(), a.current(), b.current()]))
  assert.equal(layout.companyId, 'B')
  assert.equal(layout.access.companyId, 'B')
  assert.equal(page.workspacePrefs.active_agency_id, 'one')
  assert.equal(other.companyId, 'C')
  for (const { state } of [a, b]) assert.deepEqual(state.reads, ['dashboard_workspace'])
  a.state.preference = 'A'
  assert.equal((await render(a.current)).companyId, 'A')
  assert.deepEqual(a.state.reads.slice(1), ['dashboard_workspace'])
})

test('F17 shares all six short pages between fallback, layout and agency directory', async () => {
  const rows = Array.from({ length: 2001 }, (_, index) => company('client-' + index))
  const user = session('one', 'no-longer-active', rows)
  const [selection, directory, clients] = await render(() => Promise.all([
    user.current(), dashboardCompanies(user.client), dashboardCompanies(user.client),
  ]))
  assert.equal(selection.companyId, rows[0].company_id)
  assert.equal(selection.access, null)
  for (const list of [directory, clients]) {
    assert.deepEqual(list.map(row => row.companyId), rows.map(row => row.company_id))
  }
  assert.equal(user.state.reads.filter(name => name === 'list_accessible_companies').length, 6)
})

test('F70 distinguishes missing preferences from read failures and never chooses another company on error', async () => {
  const user = session('one', null, [])
  assert.equal((await render(user.current)).companyId, null)
  user.state.failed = true
  user.state.reads = []
  await assert.rejects(render(user.current), /Företagsvalet kunde inte läsas/)
  assert.deepEqual(user.state.reads, ['dashboard_workspace'])
})

test('F70 only uses the two separate reads during a migration gap', async () => {
  const user = session('one', 'B', [company('A'), company('B')])
  user.state.legacy = true
  assert.equal((await render(user.current)).companyId, 'B')
  assert.deepEqual(user.state.reads, ['dashboard_workspace', 'user_preferences', 'resolve_company_access'])
})

test('F70 rejects a mismatched workspace without falling back to another company', async () => {
  const user = session('one', 'A', [company('A')])
  for (const [user_id, id] of [['one', 'B'], ['two', 'A']]) {
    user.state.override = { user_id, active_company_id: 'A', company_access: company(id) }
    await assert.rejects(render(user.current), /Företagsvalet kunde inte läsas/)
  }
  assert.deepEqual(user.state.reads, ['dashboard_workspace', 'dashboard_workspace'])
})

function agents(profiles, failAt = 0) {
  const calls = []
  const client = createClient('http://127.0.0.1:58431', 'synthetic', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input, init) => {
        const url = new URL(String(input))
        assert.equal(url.pathname, '/rest/v1/agent_profiles')
        if (init.method === 'POST') {
          const { company_id, display_name, avatar_id, verified_at } = JSON.parse(init.body)
          calls.push('insert ' + company_id)
          profiles[company_id] = { display_name, avatar_id, verified_at }
          return new Response(null, { status: 201 })
        }
        const id = url.searchParams.get('company_id').slice(3)
        const columns = url.searchParams.get('select')
        calls.push(columns + ' ' + id)
        if (calls.length === failAt) return Response.json({ message: 'unavailable' }, { status: 400 })
        if (!profiles[id]) return Response.json([])
        return Response.json([columns === 'id' ? { id } : profiles[id]])
      },
    },
  })
  async function identity(id, sandbox = false) {
    const initial = await dashboardAgentIdentity(client, id)
    return resolveDashboardAgentIdentity(client, id, sandbox, initial)
  }
  return { calls, identity }
}

test('F70 shares one assistant read between layout and /app without crossing clients, companies or requests', async () => {
  const profiles = { A: { display_name: 'Ada', avatar_id: 'a', verified_at: '2026-01-01' } }
  const a = agents(profiles)
  const b = agents({ A: { display_name: 'Bea', verified_at: null } })
  const [layout, page, missing, other] = await render(() => Promise.all([
    a.identity('A'), a.identity('A'), a.identity('B'), b.identity('A'),
  ]))
  assert.deepEqual(layout, profiles.A)
  assert.deepEqual(page, layout)
  assert.equal(missing, null)
  assert.equal(other.display_name, 'Bea')
  assert.deepEqual(a.calls, ['display_name,avatar_id,verified_at A', 'display_name,avatar_id,verified_at B'])
  assert.deepEqual(b.calls, ['display_name,avatar_id,verified_at A'])
  profiles.A.display_name = 'Cecilia'
  assert.equal((await render(() => a.identity('A'))).display_name, 'Cecilia')
  assert.equal(a.calls.length, 3)
})

test('F70 performs only one sandbox backfill and shares the refreshed assistant', async () => {
  const a = agents({})
  const [layout, page] = await render(() => Promise.all([a.identity('A', true), a.identity('A', true)]))
  assert.deepEqual(a.calls, [
    'display_name,avatar_id,verified_at A', 'id A', 'insert A', 'display_name,avatar_id,verified_at A',
  ])
  assert.equal(layout.display_name, 'Anna')
  assert.ok(page.verified_at)
  assert.deepEqual(layout, page)
  a.calls.length = 0
  await render(() => Promise.all([a.identity('A', true), a.identity('A', true)]))
  assert.deepEqual(a.calls, ['display_name,avatar_id,verified_at A'])
})

test('F70 retains the unverified sandbox name on a failed refresh and retries in the next render', async () => {
  const profiles = { A: { display_name: 'Ada', avatar_id: 'a', verified_at: null } }
  const a = agents(profiles, 3)
  const [layout, page] = await render(() => Promise.all([a.identity('A', true), a.identity('A', true)]))
  assert.deepEqual(layout, profiles.A)
  assert.deepEqual(page, layout)
  assert.deepEqual(a.calls, ['display_name,avatar_id,verified_at A', 'id A', 'display_name,avatar_id,verified_at A'])
  profiles.A.verified_at = '2026-02-01'
  assert.equal((await render(() => a.identity('A', true))).verified_at, '2026-02-01')
  assert.equal(a.calls.length, 4)
})
