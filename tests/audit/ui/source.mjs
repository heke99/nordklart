// Static indications are kept separate from browser observations.
import ts from 'typescript'
import { execFileSync } from 'node:child_process'
import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { out, read, repo } from '../inventory.mjs'
const folder = join(out, 'ui')
mkdirSync(folder, { recursive: true })
const messages = ['sv', 'en'].map((l) => JSON.parse(read('messages/' + l + '.json')))
const files = execFileSync('git', ['ls-files', '-z', 'app', 'lib', 'components', 'extensions', 'contexts'], {
  cwd: repo,
  encoding: 'utf8',
})
  .split('\0')
  .filter((f) => /\.tsx?$/.test(f) && !/__tests__|\.test\./.test(f))
const catalog = files.filter((f) => {
  const s = read(f)
  return s.includes('getTranslations(') || s.includes('useTranslations(') || /onClick\s*=/.test(s)
})
const program = ts.createProgram(
  catalog.map((f) => join(repo, f)),
  { noResolve: true, noLib: true, types: [], jsx: ts.JsxEmit.Preserve },
)
const checker = program.getTypeChecker()
const language = [],
  mouse = []
const counts = { files: files.length, inspected: catalog.length, literal: 0, dynamic: 0 }
function lookup(root, key) {
  return key.split('.').reduce((value, k) => (value && Object.hasOwn(value, k) ? value[k] : null), root)
}
for (const file of catalog) {
  const src = program.getSourceFile(join(repo, file))
  const loc = (n) => src.getLineAndCharacterOfPosition(n.getStart(src)).line + 1
  const names = new Map()
  function declarations(n) {
    if (ts.isVariableDeclaration(n) && n.initializer) {
      const f = ts.isAwaitExpression(n.initializer) ? n.initializer.expression : n.initializer
      if (
        ts.isCallExpression(f) &&
        ['useTranslations', 'getTranslations'].includes(f.expression.getText(src))
      ) {
        const ns = f.arguments[0]
        if (!ns || ts.isStringLiteralLike(ns)) names.set(checker.getSymbolAtLocation(n.name), ns?.text ?? '')
      }
    }
    ts.forEachChild(n, declarations)
  }
  declarations(src)
  function walk(n) {
    if (ts.isCallExpression(n)) {
      const e = n.expression
      const name =
        ts.isPropertyAccessExpression(e) && ['rich', 'raw', 'markup'].includes(e.name.text) ? e.expression : e
      const symbol = ts.isIdentifier(name) && checker.getSymbolAtLocation(name)
      if (symbol && names.has(symbol)) {
        const first = n.arguments[0]
        if (first && ts.isStringLiteralLike(first)) {
          const key = [names.get(symbol), first.text].filter(Boolean).join('.')
          counts.literal++
          const present = messages.map((root) => typeof lookup(root, key) === 'string')
          if (!present.every(Boolean))
            language.push({ file, line: loc(n), key, sv: present[0], en: present[1] })
        } else counts.dynamic++
      }
    }
    if (ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n)) {
      const tag = n.tagName.getText(src)
      const attrs = n.attributes.properties
      const get = (k) => attrs.find((a) => ts.isJsxAttribute(a) && a.name.getText(src) === k)
      if (
        /^(div|span|li|tr|td|th|p|section|article|h[1-6]|svg|img|ul|header|footer|aside|nav|a)$/.test(tag) &&
        get('onClick') &&
        !get('href')
      ) {
        const keyboard = Boolean(get('onKeyDown') || get('onKeyUp') || get('onKeyPress'))
        const focus = Boolean(
          get('tabIndex') &&
            !/^-1$/.test(
              get('tabIndex')
                .initializer?.getText(src)
                .replace(/[{}'"]/g, ''),
            ),
        )
        if (!keyboard || !focus)
          mouse.push({
            file,
            line: loc(n),
            tag,
            focus,
            keyboard,
            role: Boolean(get('role')),
            spread: attrs.some(ts.isJsxSpreadAttribute),
          })
      }
    }
    ts.forEachChild(n, walk)
  }
  walk(src)
}
console.log(counts, {
  language: language.length,
  unique: new Set(language.map((x) => x.key)).size,
  mouse: mouse.length,
})
writeFileSync(join(folder, 'source.json'), JSON.stringify({ counts, language, mouse }, null, 2))
