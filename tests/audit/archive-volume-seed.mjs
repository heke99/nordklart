// Disposable local PG only. Run archive-volume.spec.ts against the returned IDs.
import { randomUUID } from 'node:crypto'
import { strict as assert } from 'node:assert'
import pg from 'pg'
const { PGHOST, PGPORT, PGUSER, PGDATABASE } = process.env
assert(PGHOST?.startsWith('/') && PGPORT && PGUSER && PGDATABASE)
const db = new pg.Client({ host: PGHOST, port: Number(PGPORT), user: PGUSER, database: PGDATABASE })
const company = randomUUID(),
  owner = randomUUID(),
  period = randomUUID(),
  other = randomUUID()
await db.connect()
try {
  const query = (sql, args) => db.query(sql, args)
  const [{ addr, port }] = (await query("select inet_server_addr() addr,current_setting('port') port")).rows
  assert.equal(addr, null)
  assert.equal(port, PGPORT)
  await query('SET max_parallel_workers_per_gather=0')
  await query(`BEGIN;
 insert into auth.users(id,email) values ('${owner}','${owner}@test.invalid');
 insert into companies(id,name,entity_type,org_number,created_by) values ('${company}','Arkiv F69 AB','aktiebolag','5560000001','${owner}');
 insert into company_members(company_id,user_id,role) values ('${company}','${owner}','owner');
 insert into company_settings(company_id,company_name,entity_type,org_number) values ('${company}','Arkiv F69 AB','aktiebolag','5560000001');
 insert into fiscal_periods(id,company_id,user_id,name,period_start,period_end) values
 ('${period}','${company}','${owner}','2025','2025-01-01','2025-12-31'),
 ('${other}','${company}','${owner}','2026','2026-01-01','2026-12-31');
 insert into chart_of_accounts(company_id,user_id,account_number,account_name,account_class,account_type,normal_balance) values
 ('${company}','${owner}','1930','Bank',1,'asset','debit'),
 ('${company}','${owner}','3001','Försäljning',3,'revenue','credit');
 commit;`)
  console.log(JSON.stringify({ company, owner, period, other }))
  const start = Date.now()
  for (let n = 0; n < 100000; n += 1000) {
    await query(
      `with e as (
    insert into journal_entries(company_id,user_id,fiscal_period_id,entry_date,description,source_type,status,voucher_number,voucher_series)
    select $1,$2,$3,'2025-03-01','Arkivprov '||i,'manual','posted',i,'A' from generate_series($4::int,$5::int) i returning id
   )
   insert into journal_entry_lines(journal_entry_id,account_number,debit_amount,credit_amount)
    select id,'1930',10.25,0 from e union all select id,'3001',0,10.25 from e`,
      [company, owner, period, n + 1, n + 1000],
    )
    if (!n || (n + 1000) % 10000 === 0) console.log(n + 1000, Date.now() - start)
  }
  await query(
    `insert into document_attachments(company_id,user_id,journal_entry_id,storage_path,file_name,sha256_hash,file_size_bytes)
   select company_id,user_id,id,gen_random_uuid()::text,'bilaga.pdf',lpad(to_hex(voucher_number),64,'0'),voucher_number
   from journal_entries where company_id=$1 and fiscal_period_id=$2 and voucher_number<=1001`,
    [company, period],
  )
  console.log('ready')
} finally {
  await db.end()
}
