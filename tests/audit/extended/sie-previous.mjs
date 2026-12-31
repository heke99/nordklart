// Disposable volume.mjs fixture only. Measure the complete authenticated download.
// The previous 100k vouchers supply balances. Only current vouchers belong in #VER.
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { fixture, login, sql, uuid } from './local.mjs'
const company = uuid(fixture.company)
const period = uuid(fixture.period)
const readLines = () => sql(`select j.voucher_series,j.voucher_number,to_char(j.entry_date,'YYYYMMDD'),
  l.account_number,round((l.debit_amount-l.credit_amount)*100)::bigint
  from journal_entries j join journal_entry_lines l on l.journal_entry_id=j.id
  join fiscal_periods f on f.id=j.fiscal_period_id
  where j.company_id='${company}' and f.id='${period}' and j.status in ('posted','reversed')
  and j.id is distinct from f.opening_balance_entry_id`).split('\n').sort()
const expected = readLines()
const prior = process.argv.includes('--previous-journal')
const priorCount = () => Number(sql(`select count(*) from journal_entries where company_id='${company}'
  and fiscal_period_id='${uuid(fixture.previous)}' and voucher_series='Z' and status='posted'`))
const initial = prior ? priorCount() : 0
assert.equal(sql(`select count(*) from journal_entries where company_id='${company}'
  and fiscal_period_id='${uuid(fixture.previous)}' and status='posted'`), String(100000 + initial))
// A later copy of the lab already includes the exact 1.23 SEK posting
// made by sie-concurrent. Count it once and still compare every line.
const postedLines = ['Z|1|20260601|1930|123', 'Z|1|20260601|3001|-123']
const alreadyPosted = expected.some(row => row.startsWith('Z|'))
const journal = process.argv.includes('--journal')
if (alreadyPosted && !journal) assert.deepEqual(expected.filter(row => row.startsWith('Z|')), postedLines)
const stats = () => sql(`select coalesce(sum(total_exec_time) filter(where query like '%compute_prior_opening_balances%'),0),
  coalesce(sum(total_exec_time) filter(where query like '%sie_comparative_result%'),0),sum(calls)
  from extensions.pg_stat_statements where query ilike 'with pgrst_source%'
  and (query like '%compute_prior_opening_balances%' or query like '%sie_comparative_result%')`).split('|').map(Number)
export function verify(bytes, postedDuringExport = false, leg = 0) {
  assert(!(alreadyPosted && postedDuringExport), 'Expected a fresh lab before concurrent posting')
  const current = journal ? readLines() : expected
  const count = journal ? current.filter(line => line.startsWith('Z|')).length / 2 : Number(alreadyPosted || postedDuringExport)
  if (journal) {
    assert(Number.isInteger(count) && (prior ? count >= 0 : count > 0))
    assert.deepEqual(current.filter(line => line.startsWith('Z|')), Array.from({length: count}, (_, i) =>
      postedLines.map(line => line.replace('Z|1|', 'Z|' + (i+1) + '|'))).flat().sort())
  }
  if (prior) {
    assert(journal && (leg === 1 || leg === 2))
    assert.equal(priorCount(), initial + leg)
    assert.deepEqual(current, expected)
    const actualPrevious = sql(`select j.voucher_number, l.account_number, round((l.debit_amount-l.credit_amount)*100)::bigint
      from journal_entries j join journal_entry_lines l on l.journal_entry_id=j.id
      where j.company_id='${company}' and j.fiscal_period_id='${uuid(fixture.previous)}'
      and j.voucher_series='Z' and j.entry_date='2025-06-01' and j.status='posted'
      order by j.voucher_number, l.account_number`).split('\n')
    assert.deepEqual(actualPrevious, Array.from({ length: initial + leg }, (_, i) =>
      [`${i+1}|1930|123`, `${i+1}|3001|-123`]).flat())
  }
  const priorOre = prior ? (initial + leg) * 123 : 0
  const lines = bytes.toString('latin1').split(/\r?\n/)
  assert(lines.includes('#FORMAT PC8'))
  assert.deepEqual(lines.filter(l => /^#(?:RAR|RES|IB|UB) /.test(l)).sort(), [
    '#RAR 0 20260101 20261231', '#RAR -1 20250101 20251231',
    `#RES -1 3001 -${((1000000000 + priorOre) / 100).toFixed(2)}`, `#IB 0 1930 ${((1250000000 + priorOre) / 100).toFixed(2)}`, '#IB 0 2611 -2500000.00',
    `#UB -1 1930 ${((1250000000 + priorOre) / 100).toFixed(2)}`, '#UB -1 2611 -2500000.00',
    `#UB 0 1930 ${((1251512500 + priorOre + count * 123) / 100).toFixed(2)}`,
    '#UB 0 2611 -2503025.00',
    `#RES 0 3001 -${((1210000 + count * 123) / 100).toFixed(2)}`,
  ].sort())
  const actual = []
  let voucher
  const ids = new Set()
  for (const l of lines) {
    if (l.startsWith('#VER ')) {
      voucher = l.match(/^#VER "([^"]+)" (\d+) (\d{8}) /).slice(1).join('|')
      assert(!ids.has(voucher))
      ids.add(voucher)
    }
    if (l.trim().startsWith('#TRANS ')) {
      const [,number,amount] = l.trim().match(/^#TRANS (\d+) \{\} (-?\d+\.\d{2}) /)
      actual.push([voucher,number,Number(amount.replace('.', ''))].join('|'))
    }
  }
  assert.equal(ids.size, 121 + count)
  const extra = postedDuringExport ? postedLines : []
  assert.deepEqual(actual.sort(), [...current, ...extra].sort())
  return [ids.size,actual.length]
}
export async function exportPrevious(session, n) {
  const start = stats()
  const time = Date.now()
  const r = await session.send('/api/reports/sie-export?period_id='+period)
  const delta = stats().map((v,i)=>Math.round(v-start[i]))
  assert.equal(r.http,200,r.code)
  assert.equal(r.type,'application/octet-stream')
  console.log([time,n,r.ms,...delta,r.bytes.length,...verify(r.bytes, false, n)].join('\t'))
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const session = await login()
  try {
    for (let n=1;n<=Number(process.argv[2] || 1);n++) await exportPrevious(session,n)
  } finally { await session.close() }
}
