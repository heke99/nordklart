// Disposable volume fixture only. Alter a synthetic account during a long
// balance query, then restore its name and verify a clean retry.
import pg from 'pg'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { fixture, login, sql, uuid } from './local.mjs'
import { verify } from './sie-previous.mjs'

const account = "company_id='" + uuid(fixture.company) + "' and account_number='1930'"
const url = '/api/reports/sie-export?period_id=' + uuid(fixture.period)
assert.equal(sql('select account_name from chart_of_accounts where ' + account), 'Bank')
const session = await login()
// --post commits a real voucher. Use only a fresh disposable copy of the lab.
const post = process.argv.includes('--post')
const late = post || process.argv.includes('--late')
const writer = new pg.Client({host: '127.0.0.1', port: 58433, database: 'postgres', user: 'postgres', ssl: false})
const update = "update chart_of_accounts set account_name='Bank test 122' where " + account +
  " and account_name='Bank' returning account_number"
let changed = false
try {
  if (late) {
    await writer.connect()
    await writer.query('BEGIN')
    if (post) {
      const { rows: [guard] } = await writer.query(
        "select current_setting('nordklart.disposable_copy', true) as purpose")
      assert.equal(guard.purpose, 'sie_journal')
      const { rows: [draft], rowCount } = await writer.query(`
        insert into journal_entries(user_id,company_id,fiscal_period_id,voucher_number,
          voucher_series,entry_date,description,source_type,status)
        select user_id,company_id,fiscal_period_id,0,'Z','2026-06-01','Test','manual','draft'
          from journal_entries where company_id=$1 and fiscal_period_id=$2 and voucher_series='A'
        returning id`, [fixture.company, fixture.period])
      assert.equal(rowCount, 1)
      await writer.query(`insert into journal_entry_lines
        (journal_entry_id,account_number,debit_amount,credit_amount)
        values ($1,'1930',1.23,0), ($1,'3001',0,1.23)`, [draft.id])
      const posted = await writer.query('select * from commit_journal_entry($1,$2)', [fixture.company, draft.id])
      assert.deepEqual(posted.rows, [{ voucher_number: 1 }])
    } else assert.equal((await writer.query(update)).rowCount, 1)
    // An intervening committed write advances the timestamp seen by the reader.
    // Avoid changing any balances or advancing the clock artificially.
    assert.equal(sql(`update chart_of_accounts set account_name=account_name
      where company_id='${uuid(fixture.company)}' and account_number='3001'
      returning account_number`), '3001')
  }
  let settled = false
  const download = session.send(url).finally(() => { settled = true })
  void download.catch(() => {}) // The assertion below awaits the original promise after polling.
  try {
    for (let i = 0; i < 120 && !settled; i++) {
      await delay(100)
      if (sql(`select exists(select from pg_stat_activity where state='active'
          and datname=current_database() and pid<>pg_backend_pid()
          and query ilike 'with pgrst_source%' and (query like '%compute_prior_opening_balances%'
          or query like '%sie_comparative_result%'))`) !== 't') continue
      if (late) await writer.query('COMMIT')
      else assert.equal(sql(update), '1930')
      changed = true
      break
    }
    const result = await download
    console.log(JSON.stringify({changed, late, post, http: result.http, code: result.code, type: result.type, ms: result.ms}))
    assert(changed, 'Did not observe an overlapping balance query')
    assert.notEqual(result.type, 'application/octet-stream')
    assert.equal(result.http, 409)
    assert.equal(result.code, 'SIE_EXPORT_CHANGED')
  } finally {
    if (changed && !post) assert.equal(sql(`update chart_of_accounts set account_name='Bank'
        where ${account} and account_name='Bank test 122' returning account_number`), '1930')
  }
  const retry = await session.send(url)
  assert.equal(retry.http, 200)
  const [vouchers, lines] = verify(retry.bytes, post)
  console.log(JSON.stringify({retry: retry.http, vouchers, lines, ms: retry.ms}))
} finally {
  if (late) await writer.end()
  await session.close()
}
