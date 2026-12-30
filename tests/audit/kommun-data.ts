// AUDIT_KOMMUN_DIR=/tmp node_modules/.bin/tsx tests/audit/kommun-data.ts
// Replay the three public 2026 EntryScape pages offline. No network fallback.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fetchKommunTaxRates } from '../../lib/salary/tax-tables'

const directory = process.env.AUDIT_KOMMUN_DIR ?? '/tmp'
const offsets = [0, 500, 1000]
const dataset = 'https://skatteverket.entryscape.net/rowstore/dataset/c67b320b-ffee-4876-b073-dd9236cd2a99'

// Compare in thousandths of a percentage point, independent of floating point rounding.
function thousandths(raw: string) {
  assert.match(raw, /^\d+(?:[.,]\d{1,3})?$/)
  const [whole, fraction = ''] = raw.split(/[.,]/)
  return Number(whole) * 1000 + Number(fraction.padEnd(3, '0'))
}

async function main() {
  const pages = new Map<number, string>()
  const rows: Record<string, string>[] = []
  for (const offset of offsets) {
    const body = readFileSync(join(directory, `nk-66-${offset}.json`), 'utf8')
    const page = JSON.parse(body)
    assert.equal(page.offset, offset)
    assert.equal(page.limit, 500)
    assert.equal(page.resultCount, 1267)
    assert.equal(page.results.length, Math.min(500, 1267 - offset))
    rows.push(...page.results)
    pages.set(offset, body)
  }
  assert.equal(rows.length, 1267)

  const original = globalThis.fetch
  const calls: number[] = []
  globalThis.fetch = async (input) => {
    const url = new URL(input instanceof Request ? input.url : input)
    assert.equal(url.origin + url.pathname, dataset)
    assert.equal(url.searchParams.get('år'), '2026')
    assert.equal(url.searchParams.get('_limit'), '500')
    assert.equal(url.searchParams.get('_offset'), String(offsets[calls.length]))
    const offset = Number(url.searchParams.get('_offset'))
    const body = pages.get(offset)
    assert.ok(body)
    calls.push(offset)
    return new Response(body, { headers: { 'Content-Type': 'application/json' } })
  }

  try {
    const rates = await fetchKommunTaxRates(2026)
    assert.deepEqual(calls, offsets)
    assert.equal(rates.length, 290)
    const actual = new Map(rates.map(rate => [rate.kommun.toUpperCase(), rate]))
    assert.equal(actual.size, 290)
    assert.deepEqual(new Set(actual.keys()), new Set(rows.map(row => row.kommun)))
    let ties = 0
    for (const row of rows) {
      assert.equal(row.år, '2026')
      const rate = actual.get(row.kommun)
      assert.ok(rate, row.kommun)
      const sum = thousandths(row['kommunal-skatt']) + thousandths(row['landstings-skatt'])
        + thousandths(row['begravnings-avgift'])
      assert.equal(thousandths(row['summa, exkl. kyrkoavgift']), sum, row.kommun)
      assert.equal(thousandths(row['summa, inkl. kyrkoavgift']), sum + thousandths(row.kyrkoavgift), row.kommun)
      assert.equal(rate.totalRate, sum / 1000, row.kommun)
      if (sum % 1000 === 500) ties++
      const table = Math.floor(sum / 1000) + (sum % 1000 > 500 ? 1 : 0)
      assert.equal(rate.tableNumber, table, row.kommun)
    }
    console.log(JSON.stringify({ year: 2026, offsets: calls, rows: rows.length, municipalities: actual.size, ties }))
  } finally {
    globalThis.fetch = original
  }
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
