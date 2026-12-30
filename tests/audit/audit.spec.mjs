import { test } from 'node:test'
import assert from 'node:assert/strict'
import ts from 'typescript'
import { webPath, inspect } from './inventory.mjs'
import { compareApi, columnsInCall } from './contracts.mjs'
test('route groups, root, nested groups and dynamic segments', () => {
  assert.equal(webPath('app/(public)/page.tsx'), '/')
  assert.equal(webPath('app/(dashboard)/app/page.tsx'), '/app')
  assert.equal(webPath('app/@dialog/(.)customers/[id]/page.tsx'), '/customers/[id]')
})
test('finds typed exports and interactive JSX, ignores type exports', () => {
  const sample = inspect(
    'sample.tsx',
    `export {GET, put as PUT, type HEAD} from './foo'
    export const DELETE=()=> <button onClick={submit}>Save</button>
    export async function POST(){return db.from('journal_entries')}`,
  )
  assert.deepEqual(sample.methods.sort(), ['DELETE', 'GET', 'POST', 'PUT'])
  assert.deepEqual(sample.controls[0].events, ['onClick'])
  assert.equal(sample.calls[0].target, 'journal_entries')
  assert.deepEqual(inspect('sample.ts', "'use server'; export async function save(){}").actions, ['save'])
})
test('literal fields on a chain exclude joined columns, wildcards, computed fields and spreads', () => {
  const src = ts.createSourceFile(
    'test.ts',
    `db.from('sample').insert({id, ...body}).select('*, active, user:profiles(id, company(name)), status').eq('id',id).order('name',{referencedTable:'user'})`,
    ts.ScriptTarget.Latest,
    true,
  )
  let fields = []
  function visit(n) {
    if (ts.isCallExpression(n) && n.expression.name?.text === 'from') fields = columnsInCall(n, src)
    ts.forEachChild(n, visit)
  }
  visit(src)
  assert.deepEqual(fields, [
    ['insert', 'id'],
    ['select', 'active'],
    ['select', 'status'],
    ['eq', 'id'],
  ])
})
test('reports OpenAPI drift in both directions with dynamic segments', () => {
  const result = compareApi([{ path: '/api/v1/test/[id]', methods: ['GET', 'POST'] }], {
    paths: { '/api/v1/test/{id}': { get: {}, put: {}, parameters: [] } },
  })
  assert.deepEqual(result.undocumented, ['POST /api/v1/test/{id}'])
  assert.deepEqual(result.missing, ['PUT /api/v1/test/{id}'])
})

test('report links measured HTTP methods without guessing ambiguous routes', async () => {
  const { identify } = await import('./extended/report.mjs')
  const routes = [
    { path: '/a/[customerId]', methods: ['GET'] },
    { path: '/a/[year]', methods: ['GET'] },
    { path: '/b/[year]', methods: ['GET'] },
    { path: '/b/2025', methods: ['GET'] },
    { path: '/a/[id]/runs/[employeeId]', methods: ['POST'] },
  ]
  assert.equal(identify(routes, 'GET', '/a/[id]'), null)
  assert.equal(identify(routes, 'GET', '/b/2026'), 'GET /b/[year]')
  assert.equal(identify(routes, 'GET', '/b/2025'), 'GET /b/2025')
  assert.equal(identify(routes, 'GET', '/b/status'), null)
  assert.equal(identify(routes, 'POST', '/a/[id]/runs/[id]'), 'POST /a/[id]/runs/[employeeId]')
  assert.equal(identify(routes, 'PATCH', '/b/2026'), null)
})
