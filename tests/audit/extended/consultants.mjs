import { provision, uuid, sql, login, fixture, save } from './local.mjs'
const agency = uuid(
  sql("select id from agencies where company_id='" + fixture.other + "' and name='Granskningsbyrån'"),
)
const name = (i) => 'labconsultant' + i
async function setup(i) {
  const id = await provision(name(i))
  sql(`INSERT INTO agency_members(agency_id,user_id,role,status)
  select '${agency}','${id}','accountant','active' where not exists(select 1 from agency_members where agency_id='${agency}' and user_id='${id}');`)
  const ctx = await login(name(i))
  const { data: pending, error } = await ctx.client.rpc('pending_legal_documents')
  if (error) throw Error('Local legal gate unavailable')
  if (pending.length) {
    const res = await ctx.send('/api/legal/accept', 'POST', {
      versionIds: pending.map((t) => t.legal_text_version_id),
    })
    if (res.http !== 200) throw Error('Local acceptance failed ' + res.http)
  }
  return ctx
}
const clients = []
const results = []
try {
  for (const n of [1, 10, 50, 100, 250]) {
    while (clients.length < n) {
      const idx = clients.length
      const batch = await Promise.all(Array.from({ length: Math.min(4, n - idx) }, (_, i) => setup(idx + i)))
      clients.push(...batch)
    }
    const rows = await Promise.all(
      clients.map(async (c) => {
        try {
          const r = await c.send('/agency/clients')
          const html = r.bytes.toString()
          const count = (html.match(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/)?.[1]?.match(/<tr\b/g) || []).length
          const ok =
            r.http === 200 &&
            count === 100 &&
            html.includes('Testbolag A') &&
            html.includes('Testkund 99') &&
            html.includes('Kundbolag och status')
          return { http: r.http, ms: r.ms, count, ok, redirect: r.redirect }
        } catch (e) {
          return { ok: false, ms: 90000, http: 0, reason: e.name }
        }
      }),
    )
    const times = rows.map((r) => r.ms).sort((a, b) => a - b)
    const q = (p) => times[Math.ceil(p * n) - 1]
    const row = {
      n,
      pass: rows.filter((r) => r.ok).length,
      p50: q(0.5),
      p95: q(0.95),
      p99: q(0.99),
      max: q(1),
      outcomes: Object.entries(
        Object.groupBy(rows, (r) =>
          r.ok ? 'ok' : String(r.http) + ' ' + (r.redirect || r.reason || 'incomplete'),
        ),
      ).map(([outcome, list]) => ({ outcome, total: list.length })),
    }
    results.push(row)
    save('consultants', results)
    console.log(row)
    if (row.pass < n) {
      process.exitCode = 1
      break
    }
  }
} finally {
  for (let i = 0; i < clients.length; i += 6) await Promise.all(clients.slice(i, i + 6).map((c) => c.close()))
}
