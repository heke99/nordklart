import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { out } from '../inventory.mjs'

const root = join(out, 'extended')
const groups = [
  'signup',
  'endpoints',
  'followup',
  'systems',
  'files',
  'payroll',
  'retest',
  'sales',
  'sales-lines',
  'totals',
  'control',
  'sole',
  'closing',
  'formats',
]
const load = (name) => JSON.parse(readFileSync(join(root, name + '.json'), 'utf8'))
const note = {
  'systems.articles.removed.sql': 'Testet förväntade hård radering. Inaktivering är korrekt. Se retest.',
  'systems.suppliers.change': 'Fel metod i första provet. PUT i retest.',
  'systems.suppliers.read': 'Följdfel av fel metod. Se retest.',
  'payroll.run.agi': 'Telefon saknades. Nytt prov med komplett kontakt i retest.',
  'files.sie.import': 'Öppet resultat och befintligt nästa år. Se control för balanserat fall.',
  'signup.signup.form': 'Bekräftad e-post. Omdirigerad till inloggning.',
  'formats.continuity.coverage': 'Periodlänk saknas. Kontroll med explicit länk i control.',
  'endpoints.bookkeeping.fiscal-periods.[id].ef-declaration': 'Aktiebolag. Se sole för enskild firma.',
  'endpoints.reports.ne-bilaga': 'Aktiebolag. Se sole för enskild firma.',
  'endpoints.reconciliation.bank.status': 'Se followup read-8 med tidsgränser.',
  'endpoints.reports.sie-export': 'Se totals för längre tidsgräns.',
  'sales.pay.75': 'Följdfel då första delbetalningen redan slutbetalat fakturan.',
}
export function identify(routes, method, path) {
  if (!method || !path) return null
  const parts = path.split('/')
  const matching = routes.filter((r) => {
    if (!r.methods.includes(method)) return false
    const p = r.path.split('/')
    return (
      p.length === parts.length &&
      p.every(
        (segment, i) =>
          segment === parts[i] || (/^\[[^/]+\]$/.test(segment) && /^(\[id\]|\d+)$/.test(parts[i])),
      )
    )
  })
  const hit = matching.find((r) => r.path === path) ?? (matching.length === 1 ? matching[0] : null)
  return hit ? method + ' ' + hit.path : null
}
export function appendExtended({ table, folder, linked, routes, journeys }) {
  if (!existsSync(join(root, 'pages.json'))) return null
  const extended = groups.flatMap((group) => load(group).map((x) => ({ ...x, group })))
  if (existsSync(join(root, 'recovery.json')))
    extended.push(...load('recovery').map((x) => ({ ...x, group: 'recovery' })))
  const views = load('pages')
  const methods = new Map()
  for (const r of [...journeys, ...extended]) {
    if (!r.method || !r.http) continue
    const key = identify(routes, r.method, r.path)
    if (!key) {
      console.warn('Ingen entydig metod', r.method, r.path)
      continue
    }
    if (!methods.has(key)) methods.set(key, [])
    methods.get(key).push(r)
  }
  const detail = extended.map((r) => [
    r.group,
    r.id,
    r.status,
    r.method,
    r.path,
    r.http,
    r.expected,
    r.actual,
    r.code ?? r.reason,
    r.ms,
    r.requestId,
    r.status === 'FAIL' || r.group === 'endpoints' ? (note[r.group + '.' + r.id] ?? '') : '',
  ])
  table(
    'fordjupning',
    'Fördjupning',
    'Serie|Prov|Status|Metod|Sökväg|HTTP|Förväntat|Utfall|Kod|ms|Spår-ID|Kommentar',
    detail,
  )
  const inventory = routes.flatMap((r) =>
    r.methods.map((m) => {
      const rows = methods.get(m + ' ' + r.path) ?? []
      const compared = rows.filter((x) => ['PASS', 'FAIL'].includes(x.status))
      return [
        r.path,
        m,
        rows.length ? (compared.length ? 'Jämförelse' : 'HTTP') : 'Ej belagd',
        rows.length,
        compared.length,
        rows.filter((x) => x.http >= 500).length,
        [...new Set(rows.map((x) => x.group ?? 'grundprov'))].join(', '),
        r.file,
      ]
    }),
  )
  table(
    'tackning',
    'Metodtäckning',
    'Sökväg|Metod|Provtyp|Svar|Jämförelser|HTTP 5xx|Provsamling|Fil',
    inventory,
  )
  const pages = linked.map(([path, status, pass, fail, blocked, file]) => {
    const r = status === 'EJ KÖRD' ? views.find((x) => x.path === path) : null
    return [path, status, pass, fail, blocked, r?.status, r?.http, r?.target, r?.errors?.join(', '), file]
  })
  table(
    'sidprov',
    'Samtliga sidmallar',
    'Sökväg|Grundprov|OK|Fel|Blockerade|Nytt prov|HTTP|Mål|Fel i delanrop|Fil',
    pages,
  )
  const levels = []
  for (const [key, name] of [
    ['consultants', 'Isolerat'],
    ['consultants-overlap', 'Överlapp'],
  ]) {
    if (!existsSync(join(root, key + '.json'))) continue
    for (const r of load(key)) levels.push([name, r.n, r.pass, r.n - r.pass, r.p50, r.p95, r.p99, r.max])
  }
  table(
    'byralast',
    'Inloggad byrålast',
    'Omgång|Konton|Kompletta|Avvikande|p50 ms|p95 ms|p99 ms|Max ms',
    levels,
  )
  for (const [key, name] of [
    ['quality', 'slutprov'],
    ['restored', 'slutprov-aterlast'],
  ]) {
    const path = join(root, key + '.tsv')
    if (existsSync(path)) writeFileSync(join(folder, name + '.txt'), readFileSync(path))
  }
  return {
    steps: detail.length,
    states: Object.fromEntries(
      [...new Set(extended.map((x) => x.status))].map((s) => [
        s,
        extended.filter((x) => x.status === s).length,
      ]),
    ),
    pages: pages.filter((r) => r[1] !== 'EJ KÖRD' || r[5]).length,
    render: pages.filter((r) => r[2] || r[5] === 'PASS').length,
    methods: methods.size,
    compared: inventory.filter((r) => r[2] === 'Jämförelse').length,
  }
}
