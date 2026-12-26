import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { read, save, out } from './inventory.mjs'

// Only compare literal, top-level identifiers. Nested joins are separate resources.
export function columnsInCall(start, src) {
  const fields = []
  for (let n = start; ts.isPropertyAccessExpression(n.parent) && ts.isCallExpression(n.parent.parent); ) {
    n = n.parent.parent
    const action = n.expression.name.text
    const arg = n.arguments[0]
    if (!arg) continue
    if (['insert', 'upsert', 'update'].includes(action) && ts.isObjectLiteralExpression(arg)) {
      for (const field of arg.properties) if (field.name?.text) fields.push([action, field.name.text])
    }
    if (!ts.isStringLiteralLike(arg)) continue
    if (action === 'select') {
      let depth = 0,
        token = ''
      for (const c of arg.text + ',') {
        if (c === '(') {
          depth++
          token += '('
        }
        if (!depth && c === ',') {
          if (/^[a-z_][a-z_0-9]*$/i.test(token.trim())) fields.push([action, token.trim()])
          token = ''
        } else if (!depth) token += c
        if (c === ')') depth--
        if (depth < 0) break
      }
    } else if (
      ['eq', 'neq', 'in', 'order', 'lt', 'gt', 'lte', 'gte', 'not', 'is', 'ilike', 'like'].includes(action) &&
      /^[a-z_][a-z_0-9]*$/i.test(arg.text)
    ) {
      if (!n.arguments[1]?.getText(src).match(/foreignTable|referencedTable/)) fields.push([action, arg.text])
    }
  }
  return fields
}
export function compareApi(routes, spec) {
  const actual = new Set(
    routes
      .filter((r) => r.path.startsWith('/api/v1/') && r.path !== '/api/v1/openapi.json')
      .flatMap((r) => r.methods.map((m) => m + ' ' + r.path.replaceAll('[', '{').replaceAll(']', '}'))),
  )
  const listed = new Set(
    Object.entries(spec.paths).flatMap(([path, ops]) =>
      Object.keys(ops)
        .filter((x) => /^(get|post|delete|patch|put|options|head)$/.test(x))
        .map((m) => m.toUpperCase() + ' ' + path),
    ),
  )
  return {
    version: spec.openapi,
    actual: actual.size,
    listed: listed.size,
    undocumented: [...actual].filter((x) => !listed.has(x)),
    missing: [...listed].filter((x) => !actual.has(x)),
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const inv = JSON.parse(readFileSync(out + '/inventory.json'))
  if (process.env.PGHOST !== '127.0.0.1' || process.env.PGPORT !== '58433') throw Error('Local catalog only')
  const columns = JSON.parse(
    execFileSync(
      'psql',
      [
        '-XAtq',
        '-v',
        'ON_ERROR_STOP=1',
        '-c',
        "select jsonb_object_agg(table_name,cols) from (select table_name,jsonb_agg(column_name order by ordinal_position) cols from information_schema.columns where table_schema='public' group by table_name) objects",
      ],
      { encoding: 'utf8' },
    ),
  )
  save('columns.json', columns)
  const unmatched = []
  let checked = 0
  for (const file of new Set(inv.calls.filter((c) => c.method === 'from').map((c) => c.file))) {
    const src = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true)
    function check(node) {
      if (ts.isCallExpression(node) && node.expression.name?.text === 'from') {
        const table = node.arguments[0]?.text
        if (Object.hasOwn(columns, table))
          for (const [action, column] of columnsInCall(node, src)) {
            checked++
            if (!columns[table].includes(column))
              unmatched.push({
                file,
                line: src.getLineAndCharacterOfPosition(node.getStart(src)).line + 1,
                table,
                column,
                action,
              })
          }
      }
      ts.forEachChild(node, check)
    }
    check(src)
  }
  const spec = await (await fetch('http://127.0.0.1:3420/api/v1/openapi.json', { redirect: 'error' })).json()
  const api = compareApi(inv.routes, spec)
  save('contracts.json', { api, checked, unmatched })
  console.log(api, checked, unmatched.length)
  if (api.undocumented.length || api.missing.length || unmatched.length) process.exitCode = 1
}
