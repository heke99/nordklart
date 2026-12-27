import { compareSamples, linkTargets } from './inventory-follow.mjs'
import { buttonPlan } from './button-plan.mjs'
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

export function appendYear(ctx, coverage = 'Senaste metodtäckning') {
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
    coverage,
    'flode-metoder.tsv',
  )
  return roundTotals(rows, merged, names)
}

export function appendExtra(ctx, historical = false) {
  const names = [
    'rowmobile',
    'rowdesktop',
    'rowactions',
    'customerlife',
    'teamui',
    'accrualcycle',
    'yearapi',
    'yearopen',
    'assistprefs',
    'readback',
    'addon',
    'batchbook',
    'taxlocal',
  ]
  const { rows, merged } = appendRound(
    ctx,
    names,
    'extra',
    'Kundarbete och perioder',
    historical ? 'Metoder efter sju omgångar' : 'Senaste metodtäckning',
    'ar-metoder.tsv',
  )
  ctx.table(
    'extra-kvar',
    historical ? 'Kvar efter sju omgångar' : 'Återstående metoder',
    'Sökväg|Metod|Utfall|Område|Föreslaget acceptansprov|Fil',
    remainingTests(merged),
  )
  const source = (file) =>
    readFileSync(join(ctx.folder, file + '.tsv'), 'utf8')
      .trimEnd()
      .split('\n')
      .slice(1)
      .map((s) => s.split('\t'))
  ctx.table(
    'extra-knappar',
    'Knappar per vy',
    'Vy|Roll|Bredd|Första vy|Andra vy|Visade knappar|Utan namn|Överbredd px|Andra provet|Nåbara direkt|Inaktiva|Nåbara vid omprov|Utan säkert omprov|Uppföljning',
    compareButtonViews(...['ui-vyer', 'fort-vyer', 'ui-reglage', 'fort-reglage'].map(source)),
  )
  const timings = [390, 1440].flatMap((width) => {
    const name = width === 390 ? 'rowmobile' : 'rowdesktop'
    const times = read('continuation/' + name + '-times')
    if (
      times.length !== 100 ||
      times.some(([n, a, b], i) => n !== i + 1 || !Number.isInteger(a) || !Number.isInteger(b))
    )
      throw Error('Incomplete client test')
    return times.map(([i, load, change]) => [width, i, i === 1 ? '' : load, change])
  })
  ctx.table('extra-tider', 'Bolagsbyten', 'Bredd|Kundrad|Lista ms|Byte ms', timings)
  return roundTotals(rows, merged, names)
}

// These are suggested acceptance checks. No unmeasured result is inferred.
export function remainingTests(merged) {
  const cases = [
    [
      /\/cron$/,
      'Schemalagt jobb',
      'Kör två lokala jobb mot samma klockslag. Kontrollera antal, omstart och att inga poster behandlas dubbelt.',
    ],
    [
      /webhooks?|deliveries/,
      'Händelser',
      'Isolerad mottagare. Stäm av leveransjournalen efter avbrott, nytt försök och dubbelt kvitto.',
    ],
    [
      /tax-submissions|skatteverket|agi\/submit|vat-declaration|tax-tables|vat\/validate/,
      'Skatt',
      'Kontrollera period, summa, avrundning och kvittens mot testunderlag. Stäm av SQL efter avvisat svar.',
    ],
    [
      /financing|bankgiro|bankid|enable-banking|currency\/rate/,
      'Bank och finans',
      'Använd leverantörens testflöde. Följ belopp, ändring, avbrott och slutstatus till reskontran.',
    ],
    [
      /billing|stripe/,
      'Köp',
      'Testkonto med prisbyte och avbrutet köp. Kontrollera betald period, åtkomst och återställning.',
    ],
    [
      /agency|members|team\//,
      'Samarbete',
      'Egen testorganisation med lokal brevlåda. Stäm av adressat, roll och medlemsstatus efter varje steg.',
    ],
    [
      /account|auth|oauth|well-known|\/delete$/,
      'Konto och anslutning',
      'Separat tillfälligt konto. Följ skärmbilder, avbryt och slutför. Stäm av avsedd slutstatus och dokumenterat svar.',
    ],
    [
      /send|reminders|peppol|support/,
      'Meddelanden',
      'Isolerad testmottagare. Kontrollera språk, bilagor, belopp, avbrott och att ett omförsök ger ett utskick.',
    ],
    [
      /signatures|reopen/,
      'Årsavslut',
      'Skapa ett helt år i en kopia. Kontrollera underlag, beslut, historik och rätt år efter omladdning.',
    ],
    [
      /lookup|bolagsverket/,
      'Register',
      'Testregister med känd träff, saknat företag och otillgänglig tjänst. Jämför fält och återhämtning.',
    ],
    [
      /agent\//,
      'Assistent',
      'Syntetiskt ärende med testsvar. Verifiera förhandsvisning, avbrott och ett bekräftat resultat.',
    ],
    [
      /extensions\//,
      'Tillägg',
      'Kör den installerade modulens eget testfall. Följ sparat värde och felmeddelande efter omladdning.',
    ],
    [
      /platform|health|\/log$|sandbox\//,
      'Drift och testmiljö',
      'Isolerad instans. Jämför dokumenterad status mot känt testläge och återhämtning efter fel.',
    ],
  ]
  return merged
    .filter((row) => row[5] === 0)
    .map(([path, method, , , total, , , , file]) => {
      const item = cases.find(([re]) => re.test(path))
      if (!item) throw Error('Missing acceptance check ' + path)
      return [path, method, total ? 'Enbart svar' : 'Saknar svar', item[1], item[2], file]
    })
}

// Compare views, never individual DOM indexes from different renders.
export function compareButtonViews(views, repeated, seen, tried) {
  const keyOf = (row) => JSON.stringify(row.slice(0, 3))
  const index = new Map(repeated.map((r) => [keyOf(r), r]))
  const first = new Set(views.map(keyOf))
  if (
    first.size !== views.length ||
    index.size !== repeated.length ||
    first.size !== index.size ||
    [...first].some((k) => !index.has(k)) ||
    [...seen, ...tried].some((r) => !first.has(keyOf(r)))
  )
    throw Error('Different view sets')
  const rows = views.map((v) => {
    const key = keyOf(v)
    const second = index.get(key)
    const buttons = seen.filter((r) => r[4] === 'button' && keyOf(r) === key)
    const count = (fn) => buttons.filter(fn).reduce((n, r) => n + Number(r[15]), 0)
    const tested = tried.filter((r) => r[6] === 'button' && keyOf(r) === key)
    const ready = tested.filter((r) => r[8] === 'READY').length
    const inactive = tested.filter((r) => r[8] === 'DISABLED').length
    const retried = tested.filter(
      (r) => ['TIMEOUT', 'CHANGED', 'BLOCKED'].includes(r[8]) && r[10] === 'READY',
    ).length
    const unmatched = tested.length - ready - inactive - retried
    const missing = count((r) => r[8] === 'nej')
    const notes = []
    if (v[3] !== 'OPEN' || second[3] !== 'OPEN')
      notes.push('Kontrollera avsedd destination och förutsättningar.')
    if (missing) notes.push('Kontrollera knappnamn med hjälpmedel.')
    if (Number(v[15]) > 0) notes.push('Kontrollera åtkomst utan centrering.')
    if (unmatched)
      notes.push(
        {
          '/agency/clients': 'Se F116 och ROWMOBILE eller ROWDESKTOP med konsult.',
          '/transactions': 'Se ROWACTIONS 001–072. Två bilagor saknades.',
          '/platform/access': 'Se ROWACTIONS 073–079. Ingen roll togs bort.',
        }[v[0]] ?? 'Kräver separat omprov.',
      )
    if (!notes.length && tested.length) notes.push('Följ effekten per handling. Nåbarhet räcker inte.')
    if (!notes.length) notes.push('Kontrollera länkar och andra vyer efter interaktion.')
    return [
      ...v.slice(0, 4),
      second[3],
      count(() => true),
      missing,
      v[15],
      tested.length,
      ready,
      inactive,
      retried,
      unmatched,
      notes.join(' '),
    ]
  })
  return rows
}

export function appendDelivery(ctx, historical = false) {
  const names = [
    'finlocal',
    'annualfix',
    'invitelocal',
    'inboxlocal',
    'outbox',
    'reminderlab',
    'jobcycle',
    'providerstates',
    'sliplocal',
    'registrylocal',
    'officelocal',
  ]
  const { rows, merged } = appendRound(
    ctx,
    names,
    'leverans',
    'Leverans och avstämning',
    historical ? 'Metoder efter åtta omgångar' : 'Senaste metodtäckning',
    'extra-metoder.tsv',
  )
  ctx.table(
    'leverans-kvar',
    historical ? 'Kvar efter åtta omgångar' : 'Återstående metoder',
    'Sökväg|Metod|Utfall|Område|Föreslaget acceptansprov|Fil',
    remainingTests(merged),
  )
  return roundTotals(rows, merged, names)
}

// A navigation observation is tied to an original trigger by route, role, width
// and inventory index. The index is never used to click a re-rendered DOM.
export function navCoverage(buttons, visits, initial, checks) {
  const id = (view, role, width, index) => [view, role, width, index].join('|')
  const key = (r) => id(r.view, r.role, r.width, r.index)
  const one = new Map(initial.map((r) => [key(r), r]))
  const last = new Map(visits.map((r) => [key(r), r]))
  if (last.size !== visits.length || one.size !== initial.length || one.size !== last.size)
    throw Error('Repeated or missing menu evidence')
  const used = new Set()
  const proof = new Map(checks.map((r) => [r.name, r]))
  const data = buttons
    .filter((r) => r[6] === 'button')
    .map((r) => {
      const [view, role, width, , index, zone, , label, first, , repeat] = r
      const k = id(view, role, width, index)
      const menu =
        (width === '390' && label === 'Öppna meny') || (width === '1440' && label === 'FÖRETAG Testbolag A')
      const base = [view, role, width, index, zone, label, first, repeat]
      if (!menu) return [...base, 'Utanför menyprovet', '', '', '', '', '', '', '']
      const prior = one.get(k),
        v = last.get(k)
      if (used.has(k) || !prior?.stage || !v?.stage) throw Error('Menu inventory mismatch')
      used.add(k)
      const prefix = width + ' ' + role + ' ' + view
      const a = proof.get(prefix + ' Rätt vy och aktivt bolag')
      const b = proof.get(prefix + ' Befintligt val, stängning, oförändrad sida och inga bytesanrop')
      const skipped = proof.get(prefix)
      if (v.stage === 'klar' ? !a || !b || skipped : !skipped || a || b || skipped.status !== 'BLOCKED')
        throw Error('Missing button result')
      const status = skipped ? 'BLOCKED' : [a, b].every((t) => t.status === 'PASS') ? 'PASS' : 'FAIL'
      return [
        ...base,
        status,
        v.first ?? '',
        '' + (v.menu ?? ''),
        v.list ?? '',
        v.load ?? '',
        skipped?.step ?? a.step,
        b?.step ?? '',
        v.second ? (v.second === 'klar' ? 'Avvikelse' : v.second) : '',
      ]
    })
  if (used.size !== last.size) throw Error('Unlinked navigation record')
  return data
}
export function appendButtons(ctx, historical = false) {
  const names = [
    'expenseui',
    'mealrows',
    'taxview',
    'taximport',
    'taxsave',
    'termsui',
    'recoveryui',
    'joinui',
    'workspaceui',
    'demoui',
    'guideui',
    'datebuttons',
    'voucherbuttons',
    'navmatrix',
    'modebuttons',
  ]
  const { rows, merged } = appendRound(
    ctx,
    names,
    'knapp',
    'Klick och bokföring',
    historical ? 'Metoder efter nio omgångar' : 'Senaste metodtäckning',
    'leverans-metoder.tsv',
  )
  ctx.table(
    'knapp-kvar',
    historical ? 'Kvar efter nio omgångar' : 'Återstående metoder',
    'Sökväg|Metod|Utfall|Område|Föreslaget acceptansprov|Fil',
    remainingTests(merged),
  )
  const buttons = readFileSync(join(ctx.folder, 'fort-reglage.tsv'), 'utf8')
    .trimEnd()
    .split('\n')
    .slice(1)
    .map((l) => l.split('\t'))
  const matrix = navCoverage(
    buttons,
    read('continuation/nav-final'),
    read('continuation/nav-detail'),
    rows.filter((r) => r.group === 'navmatrix'),
  )
  ctx.table(
    'knapp-meny',
    'Menyprov per knapp',
    'Vy|Roll|Bredd|Tidigare index|Område|Knapp|Tidigare beredskap|Tidigare omprov|Menyprov|Första utfall vid omtag|Öppna meny ms|Bolagslista ms|Väntan före klick ms|Prov A|Prov B|Andra utfall vid ytterligare omtag',
    matrix,
  )
  const proofs = ['extra-prov', 'fort-prov', 'knapp-prov'].flatMap((name) =>
    readFileSync(join(ctx.folder, name + '.tsv'), 'utf8')
      .trimEnd()
      .split('\n')
      .slice(1)
      .map((l) => l.split('\t')),
  )
  const plan = buttonPlan(matrix, proofs)
  ctx.table(
    'knapp-lage',
    'Uppföljning per knapp',
    'Vy|Roll|Bredd|Index|Område|Knapp|Beredskap|Provkoppling|Referens i provtabell|Nästa kontroll',
    plan,
  )
  return {
    ...roundTotals(rows, merged, names),
    links: by(
      plan.map((r) => ({ kind: r[7] })),
      'kind',
    ),
    menu: by(
      matrix.map((r) => ({ result: r[8] })),
      'result',
    ),
    rechecked: matrix.filter((r) => r[9]).length,
  }
}

// A button number is the immutable ordinal of one earlier measurement. Do not silently
// join different roles, pages or widths, or discard a first result after a retry.
const followUp = {
  Klick: 'Kontrollera även med tangentbord, omtag och andra startdata. Stäm av sparade uppgifter.',
  Dialog: 'Pröva bekräftelse och fel i isolerad miljö. Kontrollera återgång och sidoeffekter.',
  Visning: 'Endast visning. Prova åtgärd och kontrollera slutresultat separat.',
  Inaktiv: 'Pröva alternativt läge där valet ska vara aktivt och kontrollera resultatet.',
  Simulerat: 'Kontrollera samma svar med avsedd testtjänst och följ hela kedjan.',
  Hinder: 'Lös hindret i provtabellen och gör om hela steget.',
}
export function pressCoverage(prior, rows) {
  const visits = new Map()
  for (const row of rows) {
    if (!/^K\d{4}\b/.test(row.name)) continue
    const [code, mode, width, role, view] = row.name.split(' ')
    const entry = prior[Number(code.slice(1)) - 1]
    if (
      !entry ||
      !Object.hasOwn(followUp, mode) ||
      entry[0] !== view ||
      entry[1] !== role ||
      entry[2] !== width
    )
      throw Error('Mismatched control ' + code)
    if ((row.status === 'BLOCKED') !== (mode === 'Hinder')) throw Error('Unclear result ' + code)
    const list = visits.get(code) ?? []
    if (list.some((x) => x.group === row.group)) throw Error('Repeated control ' + code)
    list.push({ ...row, mode })
    visits.set(code, list)
  }
  return prior.map((r, n) => {
    const code = 'K' + String(n + 1).padStart(4, '0'),
      list = visits.get(code) ?? [],
      last = list.at(-1)
    if (!last && ['Utan koppling', 'Annat urval'].includes(r[7])) throw Error('No new observation ' + code)
    const next = last
      ? (last.status === 'FAIL' ? 'Följ upp avvikelsen. ' : '') +
        (r[0] === '/agency/clients' && r[5] === 'Öppna' && r[2] === '390'
          ? 'Kräv åtkomst utan centrering. Se F116. '
          : '') +
        followUp[last.mode]
      : r[9]
    return [
      code,
      ...r.slice(0, 9),
      last?.mode ?? 'Tidigare prov',
      last?.status ?? '',
      list.map((t) => t.step).join(', '),
      next,
    ]
  })
}
export function appendPress(ctx) {
  const names = [
    'paypress',
    'payfollow',
    'prefpress',
    'salespress',
    'salesfollow',
    'bankpress',
    'bankfit',
    'cashfile',
    'filepress',
    'balancepress',
    'bookpress',
    'bookagain',
    'otherpress',
    'clientmobile',
    'clientdesktop',
    'sidepressviewer',
    'sidepressadmin',
    'sidepressowner',
    'registrycheck',
    'fieldpress',
    'fieldagain',
    'fielddetail',
    'assetdecimal',
  ]
  const { rows, merged } = appendRound(
    ctx,
    names,
    'tryck',
    'Knappar och löneunderlag',
    'Senaste metodtäckning',
    'knapp-metoder.tsv',
  )
  ctx.table(
    'tryck-kvar',
    'Återstående metoder',
    'Sökväg|Metod|Utfall|Område|Föreslaget acceptansprov|Fil',
    remainingTests(merged),
  )
  const tab = (name) =>
    readFileSync(join(ctx.folder, name + '.tsv'), 'utf8')
      .trimEnd()
      .split('\n')
      .slice(1)
      .map((l) => l.split('\t'))
  const prior = tab('knapp-lage')
  const matrix = pressCoverage(prior, rows)
  ctx.table(
    'tryck-lage',
    'Knappar efter omprov',
    'Kod|Vy|Roll|Bredd|Index|Område|Knapp|Beredskap|Tidigare koppling|Tidigare referens|Omgång tio|Senaste utfall i omgång tio|Prov i omgång tio|Följ upp',
    matrix,
  )
  const controls = tab('fort-reglage')
  const ui = tab('ui-reglage')
  const source = controls.filter((r) => r[6] !== 'button')
  const keyboard = Object.values(read('continuation/nativefocus'))
    .flat()
    .sort(
      (a, b) =>
        a[0].localeCompare(b[0], 'sv') ||
        a[1].localeCompare(b[1]) ||
        Number(a[2]) - Number(b[2]) ||
        a[6] - b[6],
    )
  if (keyboard.length !== 456) throw Error('Incomplete Tab test')
  ctx.table(
    'tryck-tab',
    'Tab i formulär',
    'Vy|Roll|Bredd|Område|Typ|Text eller namn|Nr i urvalet|Hade namn|Har namn|Steg till fokus|Tab|Inom skärmen|Tidigare försök',
    keyboard,
  )
  const both = compareSamples(ui, controls)
  const links = linkTargets(ui, tab('sidprov'), merged)
  ctx.table(
    'tryck-lankar',
    'Mål för visade länkar',
    'Mål|Förekomster|Antal vyer|Roller|Utan namn|Typ|Matchning|Underlag',
    links,
  )
  ctx.table(
    'tryck-skillnad',
    'Tidigare reglage utan exakt träff',
    'Vy|Roll|Bredd|Område|Typ|Text eller namn|Antal|Uppföljning',
    both.diff,
  )
  const fields = fieldCoverage(source, rows)
  const missingNames = new Map()
  for (const group of ['fieldpress', 'fieldagain', 'fielddetail']) {
    const codes = read('continuation/' + group + '-names')
    const summary = rows.find(
      (r) => r.group === group && r.name.endsWith('Saknar namn för hjälpmedel · antal'),
    )
    if (!summary || summary.actual !== codes.length || new Set(codes).size !== codes.length)
      throw Error('Different name total for ' + group)
    for (const code of codes) {
      const step = rows.find((r) => r.group === group && r.name.startsWith(code + ' '))
      if (!step) throw Error('Missing reference for ' + code)
      missingNames.set(code, [...(missingNames.get(code) ?? []), step.step])
    }
  }
  ctx.table(
    'tryck-namn',
    'Reglage utan namn i ARIA-trädet',
    'Kod|Vy|Roll|Bredd|Område|Typ|Text eller namn i inventeringen|Observationer',
    fields
      .filter((r) => missingNames.has(r[0]))
      .map((r) => [...r.slice(0, 4), ...r.slice(5, 8), missingNames.get(r[0]).join(', ')]),
  )
  ctx.table(
    'tryck-falt',
    'Övriga reglage efter omprov',
    'Kod|Vy|Roll|Bredd|Index|Område|Typ|Text eller namn|Beredskap|Omgång tio|Senaste utfall|Prov i omgång tio',
    fields,
  )
  ctx.table(
    'tryck-period',
    'Översiktens periodfrågor',
    'Fråga|Anrop enligt kod|Konton|Nettobelopp klasser 3 till 8 exkl. 8999|Prov 1 ms|Prov 2 ms|Prov 3 ms|Median ms',
    read('continuation/periodcost'),
  )
  ctx.table(
    'tryck-schema',
    'Fält att stämma av',
    'Område|Tabell|Fält|Testkopia|Antal referenser|Fil och rad|Befintliga fält att jämföra|Relaterade fynd|Omprov',
    read('continuation/schemafollow'),
  )
  ctx.table(
    'tryck-oversikt',
    'Översiktens räknare',
    'Bolag|Tabell|Antal|Har rader|Median exakt ms|Median finns ms|Block exakt|Block finns',
    read('continuation/dashcost'),
  )
  ctx.table(
    'tryck-register',
    'Registerfrågor i SQL',
    'Register|Rader enligt SQL|Första svar|Sidstorlek i prov|JSON byte första svar|JSON byte provsida|Median SQL ms första svar|Median SQL ms provsida|Plan första svar|Plan provsida|Antal sidor|Lästa rader|Unika rader',
    read('continuation/listcost'),
  )
  const timings = ['clientmobile', 'clientdesktop'].flatMap((g, index) => {
    const times = read('continuation/' + g + '-times')
    return times.map(([i, list, change], n) => [
      index === 0 ? 390 : 1440,
      n + 1,
      i,
      n === 0 ? '' : list,
      change,
    ])
  })
  ctx.table('tryck-tider', 'Bolagsbyten för ägare', 'Bredd|Försök|Rad|Åter till listan ms|Byte ms', timings)
  return {
    ...roundTotals(rows, merged, names),
    overlap: { matched: both.matched, extra: both.extra },
    modes: by(matrix, 10),
    keyboard: by(keyboard, 10),
    fields: by(fields, 9),
    fieldStatus: by(fields, 10),
    periodPoll: read('continuation/periodpoll'),
    last: by(
      matrix.filter((r) => r[11]),
      11,
    ),
    repeated: matrix.filter((r) => r[12].includes(',')).length,
  }
}

export function fieldCoverage(prior, rows) {
  const visits = new Map()
  for (const row of rows) {
    if (!/^R\d{4}\b/.test(row.name)) continue
    const [code, mode, width, role, view] = row.name.split(' ')
    const entry = prior[Number(code.slice(1)) - 1]
    if (
      !entry ||
      !['Val', 'Flik', 'Meny', 'Växla', 'Inaktiv', 'Visning', 'Simulerat', 'Hinder'].includes(mode) ||
      entry[0] !== view ||
      entry[1] !== role ||
      entry[2] !== width
    )
      throw Error('Mismatched field ' + code)
    if ((row.status === 'BLOCKED') !== (mode === 'Hinder')) throw Error('Unclear field result ' + code)
    const list = visits.get(code) ?? []
    if (list.some((x) => x.group === row.group)) throw Error('Repeated field ' + code)
    list.push({ ...row, mode })
    visits.set(code, list)
  }
  return prior.map((r, n) => {
    const code = 'R' + String(n + 1).padStart(4, '0'),
      list = visits.get(code) ?? [],
      last = list.at(-1)
    if (!last) throw Error('No new observation ' + code)
    return [
      code,
      ...r.slice(0, 3),
      ...r.slice(4, 9),
      last.mode,
      last.status,
      list.map((t) => t.step).join(', '),
    ]
  })
}
