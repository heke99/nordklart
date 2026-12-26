import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { fixture, sql, login, uuid, origin } from '../extended/local.mjs'
import { out } from '../inventory.mjs'
export { fixture, sql, uuid, origin }
export const folder = out + '/continuation'
mkdirSync(folder, { recursive: true })
const { routes } = JSON.parse(readFileSync(out + '/inventory.json', 'utf8'))
// Never persist actual URLs, credentials, query strings, response bodies or dynamic identifiers.
export function template(method, path) {
  const url = new URL(path, origin)
  if (url.origin !== origin || !path.startsWith('/')) throw Error('Local path required')
  const parts = url.pathname.split('/')
  const matching = routes.filter((r) => {
    if (!r.methods.includes(method)) return false
    const p = r.path.split('/')
    return (
      p.length === parts.length &&
      p.every(
        (segment, i) =>
          segment === parts[i] ||
          (/^\[.+\]$/.test(segment) && parts[i]) ||
          (segment === '[slug].md' && /^[a-z0-9-]+\.md$/.test(parts[i])),
      )
    )
  })
  const route = matching.find((r) => r.path === url.pathname) ?? (matching.length === 1 ? matching[0] : null)
  if (!route) throw Error('Expected one inventoried method')
  return route.path
}
function fact(value) {
  if (value === undefined || value === null) return null
  if (typeof value === 'number' && !Number.isSafeInteger(value) && !Number.isFinite(value))
    throw Error('Invalid result')
  if (typeof value === 'number' || typeof value === 'boolean') return value
  if (Array.isArray(value) && value.length <= 35) return value.map(fact)
  if (
    typeof value === 'string' &&
    value.length <= 220 &&
    !/@|[\r\n\t]|[a-f0-9]{8}-[a-f0-9]{4}-|[\w-]{36,}|\d{10,}|:\/\//i.test(value)
  )
    return value
  throw Error('Expected aggregate result')
}
export async function suite(name, run, actor = 'owner') {
  if (!/^[a-z-]+$/.test(name)) throw Error('Suite name required')
  const ctx = await login(actor)
  const rows = []
  function save(row) {
    const normalized = {
      ...row,
      name: fact(row.name),
      actual: fact(row.actual),
      expected: fact(row.expected),
    }
    rows.push(normalized)
    writeFileSync(folder + '/' + name + '.json', JSON.stringify(rows, null, 2) + '\n', { mode: 0o600 })
    console.log(name, rows.length, row.status, row.name, row.http ?? '', row.actual)
  }
  function compare(name, actual, expected) {
    save({ name, actual, expected, status: isDeepStrictEqual(actual, expected) ? 'PASS' : 'FAIL' })
  }
  function blocked(name, why) {
    save({ name, status: 'BLOCKED', actual: why })
  }
  async function check(name, path, method = 'GET', body, extract, expected, send = ctx.send) {
    const row = { name, method, path: template(method, path), expected }
    let r
    try {
      r = await send(path, method, body)
    } catch (e) {
      save({ ...row, status: 'BLOCKED', actual: e.name })
      return null
    }
    row.http = r.http
    row.ms = r.ms
    try {
      row.actual = extract ? await extract(r) : r.http
      if (!extract && expected === undefined) row.expected = 200
      row.status = isDeepStrictEqual(row.actual, row.expected) ? 'PASS' : 'FAIL'
    } catch (e) {
      row.status = 'BLOCKED'
      row.actual = e.name
    }
    save(row)
    return r
  }
  try {
    await run({ check, compare, blocked })
  } finally {
    await ctx.close()
  }
  if (!rows.length || rows.some((r) => r.status !== 'PASS')) process.exitCode = 1
}
