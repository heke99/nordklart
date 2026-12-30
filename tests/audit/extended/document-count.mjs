// Disposable agency fixture with manual entries. Run before and after the
// overlapping attachment and exemption examples described in omgång 99.
import { build } from 'esbuild'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { fixture, login, sql, uuid } from './local.mjs'

const result = await build({
  entryPoints: ['lib/worklist/categories.ts'], bundle: true, write: false, platform: 'node', format: 'cjs',
})
const compiled = { exports: {} }
new Function('module', 'exports', 'require', result.outputFiles[0].text)(
  compiled, compiled.exports, createRequire(import.meta.url),
)
const company = uuid(fixture.company)
const expected = Number(sql(`select count(*) from journal_entries e
  where e.company_id='${company}' and e.status='posted'
    and e.source_type in ('manual','bank_transaction','supplier_invoice_registered',
      'supplier_invoice_paid','supplier_invoice_cash_payment','import')
    and not exists (select from document_attachments d where d.company_id=e.company_id
      and d.journal_entry_id=e.id and d.is_current_version)
    and not exists (select from journal_entry_no_doc_required x where x.company_id=e.company_id
      and x.journal_entry_id=e.id)`))
assert(expected > 1000)
const s = await login('labconsultant247')
try {
  const started = performance.now()
  const actual = await compiled.exports.countVerifikatMissingDocument(s.client, company)
  assert.equal(actual, expected)
  console.log('SQL = PostgREST', actual, Math.round(performance.now()-started), 'ms')
} finally {
  await s.close()
}
