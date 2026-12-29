// From repository root: node tests/audit/f07.mjs --list
// Use a disposable audit lab (see README and seed.mjs), Postgres on 58433,
// synthetic companies (include agency.mjs for the agency pages),
// the loopback gateway and a matching offline Next app on 3420. Use the
// standard lab port 58431 or F07_GATEWAY_PORT=58488 for the isolated build.
// Export PGHOST=127.0.0.1, PGPORT=58433, NKPW, NEXT_PUBLIC_SUPABASE_ANON_KEY,
// F07_DATA=<exact PG data directory> and F07_OUTPUT=<new .jsonl path>.
// node tests/audit/f07.mjs [role or role:/path ...] runs the selection.
// node tests/audit/f07.mjs --report first.jsonl retries.jsonl > results.tsv
// Each raw attempt remains separate. Only combine runs of the same version.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { appendFileSync, globSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createServerClient } from '@supabase/ssr'
import { chromium } from 'playwright'

const read = (file) => readFileSync(file, 'utf8')
// Ensure the compiled Tailwind bundle carries both color declarations from
// the same checkout. A stale stylesheet otherwise contaminates every result.
if (process.argv[2] === '--check-css') {
  const root = process.argv[3]
  assert.ok(root, 'Specify the checkout containing app/globals.css and .next')
  const palette = (css) =>
    Array.from(css.matchAll(/--success\s*:\s*([^;}]+)/g), (match) => match[1].trim().replace(/\s+/g, ' '))
  const expected = palette(read(root + '/app/globals.css'))
  assert.equal(expected.length, 2)
  const files = globSync('.next/static/**/*.css', { cwd: root })
  assert.ok(files.length, 'No compiled CSS')
  let found = false
  for (const file of files) {
    const values = palette(read(root + '/' + file))
    if (!values.length) continue
    console.log(file, JSON.stringify({ expected, actual: values }))
    assert.deepEqual(values, expected, 'Rebuild from a clean checkout before measuring')
    found = true
  }
  assert.ok(found, 'Compiled --success colors missing')
  process.exit(0)
}

const rows = read(new URL('../../docs/audits/system/underlag/webb.tsv', import.meta.url))
  .trimEnd()
  .split(/\r?\n/)
  .slice(1)
  .map((line) => line.split('\t'))
// A literal zero was a completed clean check. A dash was never measured.
const checks = rows
  .filter((row) => /^\d+$/.test(row[13]))
  .map((row) => {
    const [path, , role, engine, viewport, step, final, http] = row
    assert.deepEqual([engine, viewport, step, final, http], ['chromium', 'desktop', 'render', path, '200'])
    assert.match(path, /^\/(?!\/)/)
    return { role, path, original: Number(row[13]) }
  })
assert.equal(checks.length, 120)
assert.equal(new Set(checks.map((check) => check.role + ':' + check.path)).size, 120)
assert.equal(checks.filter((check) => check.original > 0).length, 92)
const counts = { admin: 13, new: 2, owner: 74, public: 26, viewer: 5 }
for (const [role, count] of Object.entries(counts)) {
  assert.equal(checks.filter((check) => check.role === role).length, count)
}
if (process.argv.includes('--list')) {
  console.log('Roll\tSökväg\tUrsprungliga axe-regler med träff')
  for (const { role, path, original } of checks) console.log([role, path, original].join('\t'))
  process.exit(0)
}

if (process.argv[2] === '--report') {
  const observations = new Map()
  for (const file of process.argv.slice(3)) {
    for (const line of read(file).split('\n').filter(Boolean)) {
      const row = JSON.parse(line)
      const key = row.role + ':' + row.path
      assert.ok(
        checks.some((check) => check.role + ':' + check.path === key && check.original === row.original),
      )
      const attempts = observations.get(key) ?? []
      attempts.push(row)
      observations.set(key, attempts)
    }
  }
  console.log(
    'Roll\tSökväg\tTidigare regler\tFörsök\tStatus\tMål\tHTTP\tSkriptfel\tHTTP-fel\tÖverbredd px\tRegler\tRegel, nivå och antal noder\tFörsta element per regel\tAntal kontroller\tAvbrott',
  )
  for (const { role, path, original } of checks) {
    const attempts = observations.get(role + ':' + path) ?? []
    const row = attempts.at(-1)
    console.log(
      [
        role,
        path,
        original,
        attempts.length,
        row?.status ?? 'missing',
        row?.final,
        row?.http,
        row?.js,
        row?.failed.map(([code, url]) => code + ' ' + url).join(', '),
        row?.overflow,
        row?.axe?.length,
        row?.axe?.map((f) => [f.id, f.impact, f.count].join(' ')).join(', '),
        row?.axe?.map((f) => f.id + ' ' + f.selector).join(' | '),
        row?.controls,
        row?.error,
      ]
        .map((value) => String(value ?? '—').replace(/[\t\r\n]+/g, ' '))
        .join('\t'),
    )
  }
  process.exit(
    [...observations.values()].every((history) => history.at(-1)?.status === 'measured') &&
      observations.size === checks.length
      ? 0
      : 1,
  )
}

const app = 'http://127.0.0.1:3420'
const gatewayPort = process.env.F07_GATEWAY_PORT ?? '58431'
assert.ok(['58431', '58488'].includes(gatewayPort))
const gateway = 'http://127.0.0.1:' + gatewayPort
const { PGHOST, PGPORT, NEXT_PUBLIC_SUPABASE_ANON_KEY, NKPW, F07_OUTPUT, F07_DATA } = process.env
assert.ok(NKPW && NEXT_PUBLIC_SUPABASE_ANON_KEY && F07_OUTPUT && F07_DATA?.startsWith('/'))
assert.equal(PGHOST, '127.0.0.1')
assert.equal(PGPORT, '58433')
const sql = (query) =>
  execFileSync('psql', ['-XAtq', '-v', 'ON_ERROR_STOP=1', '-c', query], {
    env: { ...process.env, PGHOSTADDR: PGHOST, PGOPTIONS: '-c default_transaction_read_only=on' },
    encoding: 'utf8',
  }).trim()
assert.equal(sql('show data_directory'), F07_DATA)
const company = sql("select id from companies where name='Testbolag A' and org_number='5560000001'")
const uuid = /^[a-f0-9-]{36}$/
assert.match(company, uuid)
const targets = { '/platform/companies/[companyId]': '/platform/companies/' + company }
for (const [table, slug] of [
  ['journal_entries', 'bookkeeping'],
  ['articles', 'articles'],
  ['suppliers', 'suppliers'],
  ['customers', 'customers'],
]) {
  const id = sql(`select id from ${table} where company_id='${company}' order by id limit 1`)
  assert.match(id, uuid)
  targets['/' + slug + '/[id]'] = '/' + slug + '/' + id
}
const require = createRequire(import.meta.url)
const axe = read(require.resolve('axe-core/axe.min.js'))
assert.equal(require('axe-core/package.json').version, '4.10.3')

async function signIn(context, role) {
  const jar = new Map()
  const client = createServerClient(gateway, NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (list) => list.forEach(({ name, value }) => jar.set(name, value)),
    },
    global: {
      fetch(url, init) {
        assert.equal(new URL(url).origin, gateway)
        return fetch(url, { ...init, redirect: 'error' })
      },
    },
  })
  const email = role + '@audit.example.org'
  const { data, error } = await client.auth.signInWithPassword({ email, password: NKPW })
  assert.equal(error?.status, undefined, 'Synthetic sign-in failed for ' + role)
  assert.equal(data.user?.email, email)
  assert.match(data.user.id, uuid)
  if (role === 'admin') {
    assert.equal(sql(`select role from platform_roles where user_id='${data.user.id}'`), 'platform_admin')
  } else if (role === 'new') {
    assert.equal(sql(`select count(*) from company_members where user_id='${data.user.id}'`), '0')
  } else {
    assert.equal(
      sql(`select m.role from company_members m join user_preferences p on p.user_id=m.user_id and p.active_company_id=m.company_id
      where m.user_id='${data.user.id}' and m.company_id='${company}'`),
      role,
    )
  }
  await context.addCookies([...jar].map(([name, value]) => ({ name, value, url: app })))
}

async function inspect(context, check) {
  const page = await context.newPage()
  const target = targets[check.path] ?? check.path
  const result = { ...check, js: 0, failed: [], status: 'blocked' }
  page.on('pageerror', () => result.js++)
  page.on('response', (response) => {
    const url = new URL(response.url())
    if (response.status() >= 400 && [app, gateway].includes(url.origin)) {
      result.failed.push([response.status(), url.pathname.replace(/[a-f0-9-]{36}/g, '[id]')])
    }
  })
  // A renderer stuck in an accessibility-tree update must not stop all
  // subsequent roles. Keep the failed visit and allow a fresh attempt.
  const deadline = setTimeout(() => void page.close().catch(() => {}), target === '/app' ? 270000 : 110000)
  try {
    const start = performance.now()
    const response = await page.goto(app + target, {
      waitUntil: 'domcontentloaded',
      timeout: target === '/app' ? 240000 : 90000,
    })
    result.domContentLoadedMs = Math.round(performance.now() - start)
    result.http = response?.status()
    await page.waitForFunction(() => document.body?.innerText.trim().length > 4, undefined, {
      timeout: 15000,
    })
    await page.waitForTimeout(check.role === 'public' ? 300 : 700)
    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    const { pathname, origin } = new URL(page.url())
    result.final = pathname === target ? check.path : pathname.replace(/[a-f0-9-]{36}/g, '[id]')
    if (result.http !== 200 || origin !== app || pathname !== target) return result
    const details = await page.evaluate(() => ({
      controls: document.querySelectorAll('button,a[href],input,textarea,select').length,
      overflow: document.documentElement.scrollWidth - innerWidth,
      crashed:
        /Något gick fel|Ett oväntat fel uppstod|Application error:|This page could not be found|Unhandled Runtime Error|Internal Server Error/i.test(
          document.body.innerText,
        ),
    }))
    Object.assign(result, details)
    if (details.crashed || details.controls === 0) return result
    await page.evaluate(axe)
    const findings = await page.evaluate(async () => {
      const { violations } = await window.axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
      })
      return violations.map((v) => ({
        id: v.id,
        impact: v.impact,
        count: v.nodes.length,
        affected: v.nodes.map((node) => ({
          target: String(node.target[0])
            .replace(/[a-f0-9-]{36}/g, '[id]')
            .slice(0, 160),
          ratio: node.any?.[0]?.data?.contrastRatio,
        })),
        selector: String(v.nodes[0]?.target?.[0] ?? '')
          .replace(/[a-f0-9-]{36}/g, '[id]')
          .slice(0, 100),
      }))
    })
    if (new URL(page.url()).pathname !== target) return result
    result.axe = findings
    result.status = result.js || result.failed.some(([http]) => http >= 500) ? 'degraded' : 'measured'
  } catch (error) {
    result.error = error.name
    result.reason = String(error.message)
      .split('\n')[0]
      .replace(/[a-f0-9-]{36}/g, '[id]')
      .slice(0, 100)
  } finally {
    clearTimeout(deadline)
    await page.close()
  }
  return result
}

const all = process.argv.includes('--all')
const requested = process.argv.slice(2).filter((arg) => arg !== '--all')
const matches = (check) => requested.includes(check.role) || requested.includes(check.role + ':' + check.path)
for (const arg of requested) {
  assert.ok(
    checks.some((check) => arg === check.role || arg === check.role + ':' + check.path),
    'Unknown selection: ' + arg,
  )
}
const selected = checks.filter((check) => all || !requested.length || matches(check))
if (all) selected.sort((a, b) => Number(matches(b)) - Number(matches(a)))
assert.ok(selected.length)
writeFileSync(F07_OUTPUT, '', { flag: 'wx' })
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
  args: ['--disable-background-networking'],
})
try {
  for (const role of Object.keys(counts)) {
    const items = selected.filter((check) => check.role === role)
    if (!items.length) continue
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      locale: 'sv-SE',
      timezoneId: 'Europe/Stockholm',
      reducedMotion: 'reduce',
      serviceWorkers: 'block',
    })
    try {
      await context.route('**/*', (r) =>
        [app, gateway].includes(new URL(r.request().url()).origin) ? r.continue() : r.abort(),
      )
      if (role !== 'public') await signIn(context, role)
      for (const check of items) {
        const result = await inspect(context, check)
        appendFileSync(F07_OUTPUT, JSON.stringify(result) + '\n')
        console.log(
          role,
          check.path,
          result.status,
          result.final,
          result.axe?.length,
          result.js,
          result.failed.length,
        )
        if (result.status !== 'measured') process.exitCode = 1
      }
    } finally {
      await context.close()
    }
  }
} finally {
  await browser.close()
}
