import { execFileSync } from 'node:child_process'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve, dirname } from 'node:path'
import ts from 'typescript'

export const here = dirname(fileURLToPath(import.meta.url))
export const repo = resolve(here, '../..')
export const out = resolve(here, 'results')
export const read = (path) => readFileSync(resolve(repo, path), 'utf8')
export function save(name, value) {
  mkdirSync(out, { recursive: true })
  writeFileSync(resolve(out, name), JSON.stringify(value, null, 2) + '\n')
}
export function webPath(file) {
  return (
    '/' +
    file
      .split('/')
      .slice(1, -1)
      .filter((x) => !/^\(.+\)$/.test(x) && !x.startsWith('@'))
      .map((x) => x.replace(/^\(\.\)/, ''))
      .join('/')
  )
}
export function inspect(file, text) {
  const src = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
  const exported = new Set(),
    controls = [],
    calls = []
  const isServer = (n) => ts.isExpressionStatement(n) && n.expression.text === 'use server'
  function walk(n) {
    const line = () => src.getLineAndCharacterOfPosition(n.getStart(src)).line + 1
    if (ts.isExportDeclaration(n)) {
      for (const e of n.exportClause?.elements || []) if (!e.isTypeOnly) exported.add(e.name.text)
    }
    if (n.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) {
      if (ts.isFunctionDeclaration(n) && n.name) exported.add(n.name.text)
      if (ts.isVariableStatement(n))
        for (const d of n.declarationList.declarations) exported.add(d.name.getText(src))
    }
    if (ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n)) {
      const tag = n.tagName.getText(src)
      const attrs = n.attributes.properties.filter(ts.isJsxAttribute).map((a) => a.name.getText(src))
      const events = attrs.filter((a) => /^on[A-Z]|^action$|^href$/.test(a))
      if (
        events.length ||
        /^(a|button|form|input|label|textarea|select|summary|.*(Button|Link|Form|Input|Dialog|Select|Checkbox|Switch|MenuItem|TabsTrigger|Sheet))$/.test(
          tag,
        )
      ) {
        const { character } = src.getLineAndCharacterOfPosition(n.getStart(src))
        controls.push({ line: line(), column: character + 1, tag, events })
      }
    }
    if (ts.isCallExpression(n)) {
      const method = n.expression.getText(src).split('.').pop()
      const arg = n.arguments[0]
      if (
        ['from', 'rpc', 'fetch'].includes(method) &&
        arg &&
        (ts.isStringLiteralLike(arg) || ts.isTemplateExpression(arg))
      ) {
        calls.push({ line: line(), method, target: arg.text ?? arg.head.text + '…' })
      }
    }
    ts.forEachChild(n, walk)
  }
  walk(src)
  return {
    methods: [...exported].filter((k) => /^(GET|HEAD|PUT|POST|DELETE|PATCH|OPTIONS)$/.test(k)),
    actions: src.statements.some(isServer) ? [...exported] : [],
    controls,
    calls,
  }
}
export function inventory() {
  const git = (...args) =>
    execFileSync('git', args, { cwd: repo, encoding: 'utf8', maxBuffer: 16777216 }).trim()
  const files = git('ls-files').split('\n')
  const config = JSON.parse(read('vercel.json')).crons
  const routes = [],
    pages = [],
    actions = [],
    controls = [],
    calls = []
  for (const file of files) {
    if (
      !/^(app|lib|extensions|components|contexts)\/.*\.tsx?$/.test(file) ||
      /__tests__|\.test\.ts$/.test(file)
    )
      continue
    const unit = inspect(file, read(file))
    if (file.startsWith('app/') && file.endsWith('/page.tsx')) pages.push({ file, path: webPath(file) })
    if (file.startsWith('app/') && file.endsWith('/route.ts')) {
      const path = webPath(file)
      routes.push({
        file,
        path,
        methods: unit.methods,
        schedule: config.find((c) => c.path === path)?.schedule,
      })
    }
    for (const name of unit.actions) actions.push({ file, name })
    for (const c of unit.controls) controls.push({ file, ...c })
    for (const c of unit.calls) calls.push({ file, ...c })
  }
  const migrations = files.filter((f) => /^supabase\/migrations\/[^/]+\.sql$/.test(f))
  const tests = files.filter((f) => f.endsWith('.test.ts'))
  const jobs = routes.filter((r) => r.path.endsWith('/cron'))
  const summary = {
    pages: pages.length,
    apiFiles: routes.filter((r) => r.path.startsWith('/api/')).length,
    routeFiles: routes.length,
    methods: routes.reduce((a, r) => a + r.methods.length, 0),
    actions: actions.length,
    controls: controls.length,
    calls: calls.length,
    cronRoutes: jobs.length,
    scheduled: config.length,
    migrations: migrations.length,
    unit: tests.filter((f) => !f.endsWith('.pg.test.ts')).length,
    pg: tests.filter((f) => f.endsWith('.pg.test.ts')).length,
  }
  return {
    commit: git('rev-parse', 'HEAD'),
    summary,
    pages,
    routes,
    actions,
    controls,
    calls,
    migrations,
    tests,
    extensions: JSON.parse(read('extensions.config.json')).extensions,
    unscheduled: jobs.filter((r) => !r.schedule).map((r) => r.path),
    missing: config.filter((c) => !routes.some((r) => r.path === c.path)),
    unresolved: routes.filter((r) => !r.methods.length).map((r) => r.file),
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const data = inventory()
  save('inventory.json', data)
  console.log(data.summary, data.unscheduled, data.missing, data.unresolved)
  if (data.missing.length || data.unresolved.length) process.exitCode = 1
}
