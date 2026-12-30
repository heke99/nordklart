// Disposable volume fixture only. Alter a synthetic account during a long
// balance query, then restore its name and verify a clean retry.
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { fixture, login, sql, uuid } from './local.mjs'
import { verify } from './sie-previous.mjs'

const account = "company_id='" + uuid(fixture.company) + "' and account_number='1930'"
const url = '/api/reports/sie-export?period_id=' + uuid(fixture.period)
assert.equal(sql('select account_name from chart_of_accounts where ' + account), 'Bank')
const session = await login()
try {
  let settled = false
  const download = session.send(url).finally(() => { settled = true })
  let changed = false
  try {
    for (let i = 0; i < 120 && !settled; i++) {
      await delay(100)
      if (sql(`select exists(select from pg_stat_activity where state='active'
          and datname=current_database() and pid<>pg_backend_pid()
          and query ilike 'with pgrst_source%' and (query like '%compute_prior_opening_balances%'
          or query like '%sie_comparative_result%'))`) !== 't') continue
      assert.equal(sql(`update chart_of_accounts set account_name='Bank test 122'
        where ${account} and account_name='Bank' returning account_number`), '1930')
      changed = true
      break
    }
    const result = await download
    console.log(JSON.stringify({changed, http: result.http, code: result.code, type: result.type, ms: result.ms}))
    assert(changed, 'Did not observe an overlapping balance query')
    assert.notEqual(result.type, 'application/octet-stream')
    assert.equal(result.http, 409)
    assert.equal(result.code, 'SIE_EXPORT_CHANGED')
  } finally {
    if (changed) assert.equal(sql(`update chart_of_accounts set account_name='Bank'
        where ${account} and account_name='Bank test 122' returning account_number`), '1930')
  }
  const retry = await session.send(url)
  assert.equal(retry.http, 200)
  const [vouchers, lines] = verify(retry.bytes)
  console.log(JSON.stringify({retry: retry.http, vouchers, lines, ms: retry.ms}))
} finally {
  await session.close()
}
