import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { out } from '../inventory.mjs'
import { caption } from '../ui/report.mjs'
const read = (name) => JSON.parse(readFileSync(join(out, name + '.json'), 'utf8'))
const by = (rows, key) =>
  Object.fromEntries(
    [...new Set(rows.map((r) => r[key]))].sort().map((k) => [k, rows.filter((r) => r[key] === k).length]),
  )
export const groups = [
  'screen',
  'payroll',
  'transactions',
  'planning',
  'registry',
  'preview',
  'read',
  'details',
  'help',
]
const key = (path, method) => method + ' ' + path
const passedOrFailed = (r) => ['PASS', 'FAIL'].includes(r.status)
export function mergeCoverage(previous, results) {
  const known = new Set(previous.map(([p, m]) => key(p, m)))
  if (known.size !== previous.length) throw Error('Repeated inventory route')
  const responses = results.filter((r) => Number.isInteger(r.http))
  if (responses.some((r) => !known.has(key(r.path, r.method)))) throw Error('Missing inventory route')
  return previous.map(([path, method, , old, checked, errors, sources, file]) => {
    const fresh = responses.filter((r) => r.path === path && r.method === method)
    const total = Number(old) + fresh.length
    const compared = Number(checked) + fresh.filter(passedOrFailed).length
    const codes = Number(errors) + fresh.filter((r) => r.http >= 500).length
    const suites = [sources, ...new Set(fresh.map((r) => r.group))].filter(Boolean).join(', ')
    return [path, method, Number(old), fresh.length, total, compared, codes, suites, file]
  })
}
// A new render has a new DOM index. Only pair unique controls in the same
// view, role and viewport. Retain all original measurements.
export function matchTrial(r, c, repeat) {
  if (
    !repeat ||
    r.view !== repeat.view ||
    r.role !== repeat.role ||
    r.width !== repeat.width ||
    repeat.state !== 'OPEN'
  )
    return null
  const same = (el) => c.zone === el.zone && c.type === el.type && c.label === el.label
  if (!c.label || r.controls.filter(same).length !== 1) return null
  const found = repeat.controls.filter(same)
  return found.length === 1 ? found[0] : null
}
function appendRound({ table, folder, routes }, groups, prefix, title, coverage, prior) {
  const rows = groups.flatMap((group) =>
    read('continuation/' + group).map((r, i) => ({
      ...r,
      group,
      step: group.toUpperCase() + '-' + String(i + 1).padStart(3, '0'),
    })),
  )
  if (groups.some((g) => !rows.some((r) => r.group === g))) throw Error('Incomplete results')
  table(
    prefix + '-prov',
    title,
    'Prov|Resultat|Handling eller kontroll|Väntat|Utfall|Metod|Sökväg|HTTP|ms',
    rows.map((r) => [r.step, r.status, r.name, r.expected, r.actual, r.method, r.path, r.http, r.ms]),
  )
  const previous = readFileSync(join(folder, prior), 'utf8')
    .trimEnd()
    .split('\n')
    .slice(1)
    .map((s) => s.split('\t'))
  const merged = mergeCoverage(prior === 'tackning.tsv' ? previous : carryForward(previous), rows)
  if (merged.length !== routes.flatMap((r) => r.methods).length) throw Error('Incomplete coverage')
  table(
    prefix + '-metoder',
    coverage,
    'Sökväg|Metod|Tidigare svar|Nya svar|Totalt svar|Jämförelser|HTTP 5xx|Provsamling|Fil',
    merged,
  )
  return { rows, merged }
}
export function carryForward(previous) {
  return previous.map((row) => {
    if (
      row.length !== 9 ||
      !row.slice(2, 7).every((n) => /^\d+$/.test(n.toString())) ||
      Number(row[2]) + Number(row[3]) !== Number(row[4]) ||
      Number(row[5]) > Number(row[4]) ||
      Number(row[6]) > Number(row[4])
    )
      throw Error('Invalid previous coverage')
    const [path, method, , , total, compared, errors, sources, file] = row
    return [path, method, '', total, compared, errors, sources, file]
  })
}
function roundTotals(rows, merged, groups) {
  const methods = merged.filter((r) => r[4] > 0)
  return {
    steps: by(rows, 'status'),
    groups: Object.fromEntries(
      groups.map((group) => [
        group,
        by(
          rows.filter((r) => r.group === group),
          'status',
        ),
      ]),
    ),
    responses: rows.filter((r) => r.http).length,
    methods: methods.length,
    compared: methods.filter((r) => r[5] > 0).length,
    newMethods: methods.filter((r) => !r[2]).length,
    testedMethods: methods.filter((r) => r[3] > 0).length,
    errors: rows.filter((r) => r.http >= 500).length,
    v1: methods.filter((r) => r[0].startsWith('/api/v1/')).length,
  }
}
export function appendFlows(ctx, coverage = 'Senaste metodtäckning') {
  const names = [
    'banking',
    'supplier',
    'transfers',
    'sales',
    'ledger',
    'imports',
    'importui',
    'assets',
    'stock',
    'stockretry',
    'stocktrace',
    'corrections',
    'archive',
    'estimates',
    'crosscheck',
  ]
  const { rows, merged } = appendRound(
    ctx,
    names,
    'flode',
    'Bokföring och betalningar',
    coverage,
    'fort-metoder.tsv',
  )
  const mixed = read('continuation/mixed')
  if (
    mixed.length !== 25 ||
    mixed.some(
      ([level, , n, pass, ok, miss, p50, p95, max], i) =>
        level !== [5, 10, 50, 100, 250][Math.floor(i / 5)] ||
        level !== n * 5 ||
        pass > ok ||
        ok + miss > n ||
        p50 > p95 ||
        p95 > max,
    )
  )
    throw Error('Incomplete mixed load run')
  ctx.table(
    'flode-last',
    'Blandad byrålast',
    'Samtidiga användare|Uppgift|Anrop|Innehåll OK|HTTP 200|Utan svar|p50 ms|p95 ms|Max ms',
    mixed,
  )
  return {
    ...roundTotals(rows, merged, names),
    mixed: {
      responses: mixed.reduce((v, r) => v + r[2] - r[5], 0),
      passed: mixed.reduce((v, r) => v + r[3], 0),
    },
  }
}
export function appendContinuation(ctx) {
  const { table } = ctx
  const { rows, merged } = appendRound(
    ctx,
    groups,
    'fort',
    'Lön, flöden och API',
    'Samlad metodtäckning',
    'tackning.tsv',
  )
  const schema = read('continuation/schema')
  if (schema.some((r) => !rows.some((a) => a.group === 'read' && a.path === r.route && a.http === r.http)))
    throw Error('Unmatched schema')
  table(
    'fort-kontrakt',
    'Svar mot OpenAPI',
    'GET|HTTP|Innehållstyp|Form|Metadata stämmer|Status beskriven|Innehållstyp i svarsschema|Hela svaret|Enbart data',
    schema.map((r) => [
      r.route,
      r.http,
      r.type,
      r.kind,
      ...[r.meta, r.documented, r.content].map((x) => (x ? 'ja' : 'nej')),
      r.outer,
      r.inner,
    ]),
  )
  const trials = [1440, 390]
    .flatMap((width) => read('ui/trial-controls-' + width))
    .sort((a, b) => a.view.localeCompare(b.view) || a.role.localeCompare(b.role) || a.width - b.width)
  const views = new Set(trials.map((r) => [r.role, r.view, r.width].join(' ')))
  const inventory = [1440, 390].flatMap((width) => read('ui/controls-' + width))
  if (
    views.size !== trials.length ||
    views.size !== inventory.length ||
    inventory.some((r) => !views.has([r.role, r.view, r.width].join(' ')))
  )
    throw Error('Incomplete actionability run')
  const retry = [1440, 390].flatMap((width) => read('ui/retry-controls-' + width))
  const repeatRows = retry.flatMap((r) =>
    r.controls.map((c) => [
      r.view,
      r.role,
      r.width,
      r.state,
      c.idx,
      c.zone,
      c.type,
      caption(c),
      c.trial,
      c.ms,
      c.note,
    ]),
  )
  table(
    'fort-omprov',
    'Omprov före klick',
    'Vy|Roll|Bredd|Vyläge|Index|Område|Typ|Text eller namn|Beredskap|ms|Orsak',
    repeatRows,
  )
  const probes = trials.flatMap((r) => {
    const repeat = retry.find((p) => p.width === r.width && p.role === r.role && p.view === r.view)
    if (
      (r.state === 'BLOCKED' || r.controls.some((c) => !['READY', 'DISABLED'].includes(c.trial))) &&
      !repeat
    )
      throw Error('Missing retry for ' + r.view)
    return r.controls.map((c) => {
      const retest = ['READY', 'DISABLED'].includes(c.trial) ? null : matchTrial(r, c, repeat)
      return [
        r.view,
        r.role,
        r.width,
        r.state,
        c.idx,
        c.zone,
        c.type,
        caption(c),
        c.trial,
        c.ms,
        retest?.trial,
        retest?.ms,
        retest?.note,
      ]
    })
  })
  if (probes.some((r) => !r[8])) throw Error('Incomplete actionability probe')
  table(
    'fort-reglage',
    'Knappar före klick',
    'Vy|Roll|Bredd|Vyläge|Index|Område|Typ|Text eller namn|Beredskap|ms|Omprov|ms omprov|Orsak vid omprov',
    probes,
  )
  table(
    'fort-vyer',
    'Nytt visningsprov',
    'Vy|Roll|Bredd|Vyläge|HTTP|Reglage|READY|DISABLED|CHANGED|TIMEOUT|BLOCKED|JS-fel|Omprov av vy',
    trials.map((r) => [
      r.view,
      r.role,
      r.width,
      r.state,
      r.http,
      r.controls.length,
      ...['READY', 'DISABLED', 'CHANGED', 'TIMEOUT', 'BLOCKED'].map(
        (t) => r.controls.filter((c) => c.trial === t).length,
      ),
      r.js,
      retry.find((p) => p.width === r.width && p.role === r.role && p.view === r.view)?.state,
    ]),
  )
  return {
    ...roundTotals(rows, merged, groups),
    schema: by(schema, 'outer'),
    inner: by(schema, 'inner'),
    views: by(trials, 'state'),
    controls: by(probes, 8),
    repeatViews: by(retry, 'state'),
    repeatControls: by(repeatRows, 8),
    rechecked: by(
      probes.filter((r) => r[10]),
      10,
    ),
    buttons: by(
      probes.filter((r) => r[6] === 'button'),
      8,
    ),
  }
}

export function appendYear(ctx) {
  const names = [
    'prices',
    'onboarding',
    'documents',
    'journalapi',
    'bankfile',
    'matchapi',
    'wageapi',
    'pending',
    'periods',
    'annual',
    'closing',
    'siecycle',
    'redirects',
  ]
  const { rows, merged } = appendRound(
    ctx,
    names,
    'ar',
    'Registrering och bokslut',
    'Senaste metodtäckning',
    'flode-metoder.tsv',
  )
  return roundTotals(rows, merged, names)
}
