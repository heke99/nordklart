// After the mixed load has stopped, reconcile all pages (not only the
// first ten rows sampled under load) with the disposable local journal.
import assert from 'node:assert/strict'
import { fixture, login, sql, uuid } from './local.mjs'

const company = uuid(fixture.company)
const period = uuid(fixture.period)
assert.equal(sql("select current_setting('nordklart.agency_write', true)"), 'mixed_journal')
const expected = sql(`select id from journal_entries where company_id='${company}'
  and fiscal_period_id='${period}' and status<>'cancelled'
  order by voucher_series,voucher_number,id`).split('\n')
const session = await login()
try {
  const ids = []
  const numbers = []
  for (let offset = 0; offset < expected.length; offset += 50) {
    const result = await session.send(`/api/bookkeeping/journal-entries?limit=50&offset=${offset}&include_related=false&period_id=${period}`)
    assert.equal(result.http, 200)
    assert.equal(result.json.count, expected.length)
    assert.equal(result.json.data.length, Math.min(50, expected.length - offset))
    for (const entry of result.json.data) {
      assert.equal(entry.company_id, company)
      assert.equal(entry.fiscal_period_id, period)
      ids.push(entry.id)
      if (entry.voucher_series !== 'Z') continue
      assert.equal(entry.status, 'posted')
      numbers.push(entry.voucher_number)
      assert.deepEqual(entry.lines.map(line => [line.account_number,Number(line.debit_amount),Number(line.credit_amount)]).sort(),
        [['1930',1.23,0],['3001',0,1.23]])
    }
  }
  assert(ids.every((id,i) => id === expected[i]))
  assert(numbers.length > 1)
  assert.deepEqual(numbers, Array.from({length:numbers.length}, (_,i) => i+1))
  console.log(JSON.stringify({pages:Math.ceil(ids.length/50), entries:ids.length, seriesZ:numbers.length}))
} finally {
  await session.close()
}
