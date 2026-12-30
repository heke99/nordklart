import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { out } from '../inventory.mjs'

const read = (file) => readFileSync(join(out, 'ui', file), 'utf8')
const data = (file) => JSON.parse(read(file + '.json'))
const unique = (items) => [...new Set(items)]
const flag = (v) => (v == null ? 'okänt' : v ? 'ja' : 'nej')
const sum = (rows, key) => rows.filter(key).length
const counts = (items) =>
  Object.fromEntries(
    unique(items)
      .sort()
      .map((k) => [k, sum(items, (x) => x === k)]),
  )
const key = (r) => [r.width, r.role, r.view].join(' ')
function scrub(value) {
  return String(value ?? '')
    .replace(/[a-f0-9-]{36}/gi, '[id]')
    .replace(/[\w.+-]+@[\w.-]+/g, '[e-post]')
    .replace(/\d{6,}[-+ ]?\d*/g, '[nr]')
    .replace(/[\r\n\t ]+/g, ' ')
    .trim()
    .slice(0, 95)
}
export function caption(c) {
  if (
    (c.type === 'a' && c.link.includes('[id]')) ||
    /^(kund |artikel |leverantör |lab |audit |[a-z]\d+ 20\d\d-)/i.test(c.label)
  )
    return 'Testpost'
  return scrub(c.label)
}
export function summarize(rows) {
  if (new Set(rows.map(key)).size !== rows.length) throw Error('Repeated UI view')
  const inventory = [],
    views = [],
    actions = [],
    seen = new Set()
  const all = rows.flatMap((r) => r.controls)
  const signals = (c) => [
    c.disabled,
    c.named === false,
    c.named == null,
    !c.disabled && c.hit === false && c.w > 1 && c.h > 1,
    !c.disabled && Math.min(c.w, c.h) > 1 && Math.min(c.w, c.h) < 24,
  ]
  for (const r of rows) {
    const row = [r.view, r.role, r.width],
      groups = new Map()
    const checks = r.controls.filter((c) => c.checked)
    for (const c of r.controls) {
      const group = [
        ...row,
        c.zone,
        c.type,
        caption(c),
        scrub(c.link),
        flag(c.disabled),
        flag(c.named),
        flag(c.hit),
        c.tab,
        c.w,
        c.h,
        c.checked || '',
      ]
      const k = JSON.stringify(group)
      if (!groups.has(k)) groups.set(k, [...group, c.idx, 0])
      const item = groups.get(k)
      item[item.length - 1]++
      if (c.checked) actions.push([...row, c.idx, c.probe, caption(c), c.checked, c.ms])
    }
    for (const v of groups.values()) inventory.push(v)
    for (const k of r.missing ?? []) seen.add(k)
    views.push([
      ...row,
      r.state,
      r.http,
      scrub(r.dest),
      r.reason || '',
      r.controls.length,
      ...[0, 1, 2, 3, 4].map((i) => sum(r.controls, (c) => signals(c)[i])),
      checks.length,
      sum(checks, (c) => c.checked === 'PASS'),
      r.overflow,
      r.js,
      r.requests,
      r.ready == null ? '' : flag(!!r.busy),
      unique(r.errors.map(([s, p]) => s + ' ' + scrub(p))).join(', '),
      (r.missing ?? []).length,
    ])
  }
  return {
    views,
    inventory,
    actions,
    seen,
    summary: {
      views: rows.length,
      pairs: unique(rows.map((r) => r.view + ' ' + r.role)).length,
      states: counts(rows.map((r) => r.state)),
      controls: all.length,
      buttons: sum(all, (c) => c.type === 'button'),
      disabled: sum(all, (c) => c.disabled),
      unnamed: sum(all, (c) => c.named === false),
      unknown: sum(all, (c) => c.named == null),
      hiddenCenter: sum(all, (c) => signals(c)[3]),
      small: sum(all, (c) => signals(c)[4]),
      overflow: sum(rows, (r) => r.overflow > 0),
      busy: sum(rows, (r) => r.busy),
      actions: counts(actions.map((r) => r[6])),
    },
  }
}
export function overlay(original, repeat) {
  const map = new Map(original.map((r) => [key(r), r]))
  const diff = []
  const trial = (r) => r.controls.filter((c) => c.checked)
  for (const r of repeat) {
    const old = map.get(key(r))
    if (!old || old.width !== r.width || old.path !== r.path) throw Error('Missing first run')
    const reason =
      old.state === 'BLOCKED'
        ? 'Avbrott'
        : trial(old).some((c) => c.checked !== 'PASS')
          ? 'Klick'
          : 'Sidinnehåll'
    const summary = (row) => [
      row.state,
      row.controls.length,
      trial(row).length,
      sum(trial(row), (c) => c.checked === 'PASS'),
    ]
    diff.push([r.view, r.role, r.width, reason, ...summary(old), ...summary(r)])
    map.set(key(r), r)
  }
  if (map.size !== original.length || unique(repeat.map(key)).length !== repeat.length)
    throw Error('Repeated UI view')
  return { diff, latest: [...map.values()] }
}
export function appendUi({ table }) {
  const source = data('source')
  const rows = [1440, 390].flatMap((w) => data('controls-' + w)).sort((a, b) => key(a).localeCompare(key(b)))
  const rerun = [1440, 390].flatMap((w) =>
    existsSync(join(out, 'ui', 'recheck-controls-' + w + '.json')) ? data('recheck-controls-' + w) : [],
  )
  const { diff, latest } = overlay(rows, rerun)
  const { pages } = JSON.parse(readFileSync(join(out, 'inventory.json'), 'utf8'))
  const measured = new Set(latest.filter((r) => r.role !== 'viewer').map((r) => r.path))
  if (pages.some((p) => !measured.has(p.path))) throw Error('UI measurement missing for a page template')
  if (
    ![390, 1440].every((w) => latest.some((r) => r.width === w)) ||
    latest.some((r) => !latest.some((s) => s.width !== r.width && r.view === s.view && s.role === r.role))
  )
    throw Error('Both UI sweeps must be complete')
  const { views, inventory, actions, seen, summary } = summarize(latest)
  const files = ['navigation', 'register', 'ekonomi']
  const tests = files.flatMap((name) =>
    read('ui-' + name + '.tsv')
      .trimEnd()
      .split('\n')
      .slice(1)
      .map((row) => row.split('\t')),
  )
  for (const [name, id] of [
    ['journeys', 'UI'],
    ['agency', 'BY'],
    ['invoice', 'IBAN'],
    ['assistant', 'FAQ'],
    ['choices', 'VAL'],
  ]) {
    tests.push(
      ...data(name).map((r, i) => [
        id + '-' + String(i + 1).padStart(2, '0'),
        r.view,
        r.name,
        r.expected,
        r.actual,
        r.state,
        r.ms,
      ]),
    )
  }
  if (
    unique(tests.map((t) => t[0])).length !== tests.length ||
    tests.some((t) => !['PASS', 'FAIL', 'BLOCKED'].includes(t[5]))
  )
    throw Error('Unexpected UI step')
  table('ui-klick', 'Riktade UI-prov', 'ID|Vy|Kontroll|Förväntat|Utfall|Status|ms', tests)
  table(
    'ui-mobil',
    'Mobil och surfplatta',
    'Vy|Roll|Bredd|Överbredd px|Huvudreglage|Minst delvis utanför|Helt till höger|Högerkant px|Tryckprov|Hinder',
    data('mobile').map((r) => [
      r.view,
      r.role,
      r.width,
      r.excess,
      r.all,
      r.outside,
      r.full,
      r.right || '',
      r.tap == null ? '' : r.tap ? 'PASS' : 'FAIL',
      r.problem,
    ]),
  )
  table(
    'ui-kontrollprov',
    'Export och avstämning',
    'API|Urval|SQL|Utfall|HTTP|Status|ms',
    data('compare').map((r) => [r.path, r.label, r.expected, r.actual, r.http, r.state, r.ms]),
  )
  table(
    'ui-omprov',
    'Omprov av vyer',
    'Vy|Roll|Bredd|Orsak|Första utfall|Reglage|Klickprov|Klick OK|Senaste utfall|Reglage nu|Klickprov nu|Klick OK nu',
    diff,
  )
  table(
    'ui-vyer',
    'UI per vy',
    'Vy|Roll|Bredd|Utfall|HTTP|Sista väg|Hinder|Reglage|Inaktiva|Utan namn|Namn okänt|Mittpunkt missad|Under 24 px|Klickprov|Klick OK|Överbredd px|JS-fel|Fetch och XHR|Väntan bröts|Felsvar|Textnycklar',
    views,
  )
  table(
    'ui-reglage',
    'Visade reglage',
    'Vy|Roll|Bredd|Område|Typ|Text eller namn|Länkmål|Inaktiv|Har namn|Träff|Tabindex|Bredd px|Höjd px|Klickprov|Första index|Antal',
    inventory,
  )
  table('ui-menyer', 'Flikar och menyer', 'Vy|Roll|Bredd|Index|Typ|Text eller namn|Utfall|ms', actions)
  table(
    'ui-texter',
    'Saknade texter',
    'Fil|Rad|Nyckel|Finns på svenska|Finns på engelska|Synlig vid mätning',
    source.language.map((r) => [r.file, r.line, r.key, flag(r.sv), flag(r.en), flag(seen.has(r.key))]),
  )
  table(
    'ui-tangentbord',
    'Tangentbord i kod',
    'Fil|Rad|Element|Tabindex|Tangenthanterare|Roll|Spridda attribut',
    source.mouse.map((r) => [
      r.file,
      r.line,
      r.tag,
      flag(r.focus),
      flag(r.keyboard),
      flag(r.role),
      flag(r.spread),
    ]),
  )
  table(
    'ui-bank',
    'Bankhistorik',
    'Urval|SQL|Antal rader|Enbart bokförda|Netto kr för bokförda|Sidor vid listning|Körning|Tid ms|Median ms|Buffertträffar|Lästa block|Resultatrader',
    data('balance').flatMap((r) =>
      r.metrics.map((m, i) => [
        r.id,
        r.kind,
        r.n,
        r.posted,
        r.net,
        r.pages,
        i + 1,
        m.ms,
        r.median,
        m.hits,
        m.reads,
        m.rows,
      ]),
    ),
  )
  return {
    ...summary,
    mobile: data('mobile').length,
    rechecked: diff.length,
    comparison: counts(data('compare').map((r) => r.state)),
    steps: counts(tests.map((r) => r[5])),
    ...source.counts,
    language: source.language.length,
    uniqueMissing: unique(source.language.map((r) => r.key)).length,
    visibleMissing: unique(source.language.filter((r) => seen.has(r.key)).map((r) => r.key)).length,
    mouse: source.mouse.length,
  }
}
