// Set AUDIT_LOOKUP_MARKER to the same unused temporary file on the local
// gateway and driver. Run alone, without other traffic through that gateway.
import assert from 'node:assert/strict'
import { writeFileSync, unlinkSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { login, sql } from './local.mjs'
import { completeAgencyTable, completeCompanyChoices } from './agency-table.mjs'

const marker = process.env.AUDIT_LOOKUP_MARKER
assert(marker)
const companies = new Map(sql("select id,name from companies where name like 'Testkund %' or name='Testbolag A'").split('\n').map(line => line.split('|')))
assert.equal(companies.size, 100)
const session = await login('labconsultant247')
const results = []
try {
  for (const [view, target, path] of [
    ['directory', 'user', '/agency/clients'],
    ['invoices', 'user', '/api/invoices?limit=1000'],
    ['invoices', 'feature', '/api/invoices?limit=1000'],
  ]) {
    for (const mode of ['warmup', 'once', 'always', 'http', 'restored']) {
      const fault = ['once', 'always', 'http'].includes(mode)
      if (fault) writeFileSync(marker, [randomUUID(), target, mode].join(':'), { flag: 'wx' })
      let result
      try {
        result = await session.send(path)
      } finally {
        if (fault) unlinkSync(marker)
      }
      const expected = ['always', 'http'].includes(mode) ? 503 : 200
      const html = result.bytes.toString()
      const valid = expected === 503 ? !result.redirect : view === 'directory'
        ? completeAgencyTable(html) && completeCompanyChoices(html, companies)
        : result.json?.data?.length === 20 && result.json?.count === 20
      const pass = expected === result.http && valid
      console.log(view, target, mode, result.http, pass)
      results.push(pass)
    }
  }
} finally {
  await session.close()
}
assert(results.every(Boolean))
