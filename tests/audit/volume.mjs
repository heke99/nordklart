import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { out, save } from './inventory.mjs'
import { randomUUID } from 'node:crypto'
const { PGHOST, PGPORT, PGDATABASE, PGUSER } = process.env
if (PGHOST !== '127.0.0.1' || PGPORT !== '58433' || PGDATABASE !== 'postgres' || PGUSER !== 'postgres')
  throw Error('Disposable browser fixture only')
const fixture = JSON.parse(readFileSync(out + '/fixture.json'))
const { owner, company, period } = fixture
const previous = fixture.previous || randomUUID()
const sql = (input) =>
  execFileSync('psql', ['-X', '-Atq', '-v', 'ON_ERROR_STOP=1'], { input, encoding: 'utf8' }).trim()
for (const id of [owner, company, period, previous])
  if (!/^[a-f0-9-]{36}$/.test(id)) throw Error('Invalid test id')
if (sql(`select count(*) from companies where id='${company}' and name='Testbolag A'`) !== '1')
  throw Error('Synthetic fixture missing')
if (!fixture.previous) {
  sql(`INSERT INTO fiscal_periods(id,company_id,user_id,name,period_start,period_end)
      VALUES ('${previous}','${company}','${owner}','2025','2025-01-01','2025-12-31');`)
  save('fixture.json', { ...fixture, previous })
}
// Synthetic historical data, using the same balanced fixture form as tests/pg/fixtures.ts.
// Do not use this fixture to infer the speed of the real posting workflow.
for (const [id, n, date] of [
  [period, 120, '2026-01-01'],
  [previous, 100000, '2025-01-01'],
]) {
  const count = Number(
    sql(`select count(*) from journal_entries where fiscal_period_id='${id}' and description='Audit series'`),
  )
  for (let offset = count; offset < n; offset += 1000) {
    sql(`WITH posted AS (
      INSERT INTO journal_entries(user_id,company_id,fiscal_period_id,entry_date,description,source_type,status,voucher_series,voucher_number)
      SELECT '${owner}','${company}','${id}',date '${date}'+(i%300),'Audit series','manual','posted',
        CASE WHEN i<=60 THEN 'B' ELSE 'C' END,CASE WHEN i<=60 THEN i ELSE i-60 END
        FROM generate_series(${offset + 1},${Math.min(n, offset + 1000)}) i RETURNING id
    )
    INSERT INTO journal_entry_lines(journal_entry_id,account_number,debit_amount,credit_amount)
    SELECT id,'1930',125,0 FROM posted UNION ALL SELECT id,'3001',0,100 FROM posted
    UNION ALL SELECT id,'2611',0,25 FROM posted;`)
    if (offset % 10000 === 0) console.log(date, offset)
  }
}
sql('ANALYZE journal_entries; ANALYZE journal_entry_lines')
