// Disposable 100-client fixture. Measure decoded content, not HTTP transfer size.
// A complete HTML table should travel only once, without an RSC copy of all cells.
import assert from 'node:assert/strict'
import { login } from './local.mjs'
import { completeAgencyTable } from './agency-table.mjs'

const session = await login('labconsultant247')
try {
  for (let run = 1; run <= 4; run++) {
    const response = await session.send('/agency/clients')
    assert.equal(response.http, 200)
    const html = response.bytes.toString()
    const scripts = html.match(/<script\b[^>]*>[\s\S]*?<\/script>/gi) ?? []
    const markup = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    assert(completeAgencyTable(markup))
    const scriptBytes = scripts.reduce((sum, script) => sum + Buffer.byteLength(script), 0)
    console.log({ run, ms: response.ms, bytes: response.bytes.length, scriptBytes })
    // The full table has 800 cells. Leave headroom for the shell and notices.
    const repeatedCells = (scripts.join('').replaceAll('\\"', '"').match(/"td",/g) ?? []).length
    assert(repeatedCells < 100, 'Repeated table cells in streamed page data: ' + repeatedCells)
  }
} finally {
  await session.close()
}
