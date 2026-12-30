// Run alone against the disposable agency fixture. Share AUDIT_LOOKUP_MARKER
// with the isolated gateway. A failed write must never change the selection.
import assert from 'node:assert/strict'
import { writeFileSync, unlinkSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { fixture, login, sql, uuid } from './local.mjs'
import { completeAgencyTable } from './agency-table.mjs'

const marker = process.env.AUDIT_LOOKUP_MARKER
assert(marker)
const company = uuid(fixture.company)
const period = uuid(sql(`select id from fiscal_periods where company_id='${company}' and period_start='2026-01-01'`))
const other = uuid(sql("select id from companies where name='Testkund 1'"))
const active = () => sql("select active_company_id from user_preferences p join auth.users u on u.id=p.user_id where u.email='labconsultant247@audit.example.org'")
assert.equal(active(), company)
const session = await login('labconsultant247')
const results = []
try {
  for (const [target, path, length] of [
    ['suppliers', '/api/supplier-invoices', 20],
    ['accounts', '/api/bookkeeping/accounts', 3],
    ['journal', '/api/bookkeeping/journal-entries?limit=10&include_related=false&period_id=' + period, 10],
    ['membership', '/agency/clients'],
    ['selection', '/agency/clients/switch'],
  ]) {
    const write = target === 'selection'
    for (const mode of write ? ['once', 'http'] : ['warmup', 'once', 'always', 'restored']) {
      const fault = mode !== 'warmup' && mode !== 'restored'
      if (fault) writeFileSync(marker, [randomUUID(), target, mode].join(':'), { flag: 'wx' })
      let result
      try {
        result = write ? await session.send(path, 'POST', { companyId: other }) : await session.send(path)
      } finally {
        if (fault) unlinkSync(marker)
      }
      const html = result.bytes.toString()
      const valid = write ? result.http === 503 && result.json?.code === 'switch_failed' && active() === company
        : target === 'membership' ? result.http === 200 && (mode === 'always'
          ? !completeAgencyTable(html) && html.includes('Vi kunde inte läsa din byråtillhörighet') && html.includes('Försök igen')
          : completeAgencyTable(html))
        : mode === 'always' ? result.http === 503 && !result.redirect && !result.json?.data
          : result.http === 200 && result.json?.data?.length === length &&
            result.json.data.every(row => row.company_id === company)
      console.log(target, mode, result.http, Boolean(valid))
      results.push(valid)
    }
  }
} finally {
  await session.close()
}
assert(results.every(Boolean))
