// Extract only direct literal writes. Spreads, helpers and computed keys need separate review.
import ts from 'typescript'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { repo } from './inventory.mjs'
import { join } from 'node:path'

const files = execFileSync('git', ['ls-files', 'app', 'components', 'lib', 'extensions', 'hooks'], { cwd: repo, encoding: 'utf8' })
const fields = []
for (const file of files.split('\n')) {
  if (!/\.tsx?$/.test(file) || /__tests__|\.(test|spec)\./.test(file)) continue
  const source = readFileSync(join(repo, file), 'utf8')
  if (!/\.(insert|update|upsert)\s*\(/.test(source)) continue
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
  function visit(node) {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const op = node.expression.name.text
      const from = node.expression.expression
      if (['insert', 'update', 'upsert'].includes(op) && ts.isCallExpression(from) &&
          ts.isPropertyAccessExpression(from.expression) && from.expression.name.text === 'from' &&
          from.arguments[0] && ts.isStringLiteral(from.arguments[0]) && node.arguments[0]) {
        const table = from.arguments[0].text
        const arg = node.arguments[0]
        for (const obj of ts.isArrayLiteralExpression(arg) ? arg.elements : [arg]) {
          if (!ts.isObjectLiteralExpression(obj)) continue
          for (const p of obj.properties) {
            if (!p.name || !(ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))) continue
            const key = p.name.text
            if ([table,key].every(x => /^[a-z_][a-z_0-9]*$/.test(x)))
              fields.push([table,key,op,file,tree.getLineAndCharacterOfPosition(p.getStart()).line + 1])
          }
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(tree)
}
console.log(JSON.stringify(fields))
