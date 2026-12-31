// Only for a disposable copy of the synthetic 100k lab. One committed
// voucher per direction. Never erase a posted voucher to reset the lab.
import pg from 'pg'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { fixture, uuid } from './local.mjs'
import { exportPrevious } from './sie-previous.mjs'

export async function overlapJournal(session, leg, added) {
  const writer = new pg.Client({host: '127.0.0.1', port: 58433, database: 'postgres', user: 'postgres', ssl: false})
  const company = uuid(fixture.company)
  const period = uuid(fixture.period)
  const prior = process.argv.includes('--previous-journal')
  const target = prior ? uuid(fixture.previous) : period
  const date = prior ? '2025-06-01' : '2026-06-01'
  await writer.connect()
  try {
    const { rows: [guard] } = await writer.query("select current_setting('nordklart.agency_write', true) as purpose")
    assert.equal(guard.purpose, 'mixed_journal')
    await writer.query('BEGIN')
    const { rows: [draft], rowCount } = await writer.query(`
      insert into journal_entries(user_id,company_id,fiscal_period_id,voucher_number,
        voucher_series,entry_date,description,source_type,status)
      select j.user_id,j.company_id,$3,0,'Z',$4,'Mixed lab','manual','draft'
      from journal_entries j join companies c on c.id=j.company_id
      where j.company_id=$1 and j.fiscal_period_id=$2 and j.voucher_series='A' and c.name='Testbolag A'
      returning id`, [company, period, target, date])
    assert.equal(rowCount, 1)
    await writer.query(`insert into journal_entry_lines
      (journal_entry_id,account_number,debit_amount,credit_amount)
      values ($1,'1930',1.23,0), ($1,'3001',0,1.23)`, [draft.id])
    const result = await writer.query('select * from commit_journal_entry($1,$2)', [company, draft.id])
    const number = result.rows[0].voucher_number
    assert.equal(number, added.next)
    const download = session.send('/api/reports/sie-export?period_id=' + period)
    void download.catch(() => {})
    let overlap = false
    for (let i=0; i<200; i++) {
      await delay(50)
      await writer.query('select pg_stat_clear_snapshot()')
      const {rowCount} = await writer.query(`select 1 from pg_stat_activity
        where state='active' and datname=current_database() and query ilike 'with pgrst_source%'
        and (query like '%compute_prior_opening_balances%' or query like '%sie_comparative_result%')`)
      if (!rowCount) continue
      await writer.query('COMMIT')
      // A prior-year posting must never appear in the current-year list.
      if (!prior) added.ids.add(draft.id)
      added.next++
      overlap = true
      break
    }
    const response = await download
    console.log(JSON.stringify({leg, number, overlap, prior, status:response.http, ms:response.ms, code:response.code}))
    assert(overlap)
    assert.equal(response.http,409)
    assert.equal(response.code,'SIE_EXPORT_CHANGED')
    assert.notEqual(response.type,'application/octet-stream')
    await exportPrevious(session,leg)
  } finally {
    await writer.end()
  }
}
