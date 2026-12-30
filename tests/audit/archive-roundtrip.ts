// Run only against a disposable migrated local PostgreSQL instance:
// PGHOST=/path/to/socket PGPORT=... PGUSER=postgres PGDATABASE=postgres \
// ARCHIVE_TEST_POSTGREST=/path/to/postgrest npx tsx tests/audit/archive-roundtrip.ts
// The isolated source remains in the disposable instance for inspection.
// The target is a new set of session-local typed tables, not a live company.
import { strict as assert } from 'node:assert'
import { spawn } from 'node:child_process'
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { Client } from 'pg'
import { createClient } from '@supabase/supabase-js'
import JSZip from 'jszip'
import { generateFullArchive } from '../../lib/reports/full-archive-export'

const { PGHOST, PGPORT, PGUSER, PGDATABASE, ARCHIVE_TEST_POSTGREST } = process.env
assert(PGHOST?.startsWith('/') && PGPORT && PGUSER && PGDATABASE && ARCHIVE_TEST_POSTGREST)
const db = new Client({ host: PGHOST, port: Number(PGPORT), user: PGUSER, database: PGDATABASE })
const company = randomUUID()
const user = randomUUID()
const period = randomUUID()
const files = new Map<string, Buffer>()
const tables = [
  'customers',
  'suppliers',
  'invoices',
  'invoice_items',
  'invoice_payments',
  'supplier_invoices',
  'supplier_invoice_items',
  'receipts',
  'receipt_line_items',
  'transactions',
  'mapping_rules',
  'categorization_templates',
  'bank_file_imports',
  'company_settings',
]
const parentFilter: Record<string, string> = {
  invoice_items: 'invoice_id in (select id from invoices where company_id=$1)',
  supplier_invoice_items: 'supplier_invoice_id in (select id from supplier_invoices where company_id=$1)',
  receipt_line_items: 'receipt_id in (select id from receipts where company_id=$1)',
}
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

async function seed() {
  const customer = randomUUID(),
    supplier = randomUUID(),
    invoice = randomUUID()
  const payable = randomUUID(),
    receipt = randomUUID()
  // All interpolated IDs are generated above. Each run has an independent company.
  await db.query(`begin;
    insert into auth.users(id,email) values ('${user}','${user}@test.invalid');
    insert into companies(id,name,entity_type,org_number,created_by)
      values ('${company}','Arkivprov AB','aktiebolag','5560000001','${user}');
    insert into company_members(company_id,user_id,role) values ('${company}','${user}','owner');
    insert into company_settings(company_id,company_name,entity_type,org_number)
      values ('${company}','Arkivprov AB','aktiebolag','5560000001');
    insert into fiscal_periods(id,company_id,user_id,name,period_start,period_end)
      values ('${period}','${company}','${user}','2026','2026-01-01','2026-12-31');
    insert into chart_of_accounts(company_id,user_id,account_number,account_name,account_class,account_type,normal_balance)
      select '${company}','${user}',n::text,'Tillgång '||n,1,'asset','debit' from generate_series(1000,1999) n;
    insert into chart_of_accounts(company_id,user_id,account_number,account_name,account_class,account_type,normal_balance)
      values ('${company}','${user}','3001','Försäljning',3,'revenue','credit');
    with e as (
      insert into journal_entries(company_id,user_id,fiscal_period_id,entry_date,description,source_type,status,voucher_number,voucher_series)
      select '${company}','${user}','${period}','2026-02-01','Post '||n,'manual','posted',n,'A'
        from generate_series(1,1001) n returning id
    )
    insert into journal_entry_lines(journal_entry_id,account_number,debit_amount,credit_amount)
      select id,'1930',10.25,0 from e union all select id,'3001',0,10.25 from e;
    insert into customers(id,company_id,user_id,name) values ('${customer}','${company}','${user}','Åkeri Ö AB');
    insert into suppliers(id,company_id,user_id,name) values ('${supplier}','${company}','${user}','Malmö AB');
    insert into invoices(id,company_id,user_id,customer_id,invoice_number,status,invoice_date,due_date,total,paid_amount,remaining_amount)
      values ('${invoice}','${company}','${user}','${customer}','2026-1','paid','2026-02-01','2026-02-28',10.25,10.25,0);
    insert into invoice_items(invoice_id,description,quantity,unit_price,line_total,vat_rate)
      values ('${invoice}','Återläsning',1,10.25,10.25,0);
    insert into invoice_payments(company_id,user_id,invoice_id,payment_date,amount)
      values ('${company}','${user}','${invoice}','2026-02-01',10.25);
    insert into supplier_invoices(id,company_id,user_id,supplier_id,arrival_number,supplier_invoice_number,invoice_date,due_date,total,remaining_amount)
      values ('${payable}','${company}','${user}','${supplier}',1,'L1','2026-02-01','2026-02-28',125.75,125.75);
    insert into supplier_invoice_items(supplier_invoice_id,description,quantity,unit_price,line_total,account_number,vat_rate)
      values ('${payable}','Tjänst',1,125.75,125.75,'6110',0);
    insert into receipts(id,company_id,user_id,image_url,receipt_date,total_amount)
      values ('${receipt}','${company}','${user}','test.png','2026-02-01',90.05);
    insert into receipt_line_items(receipt_id,description,quantity,unit_price,line_total)
      values ('${receipt}','Kontor',1,90.05,90.05);
    insert into transactions(company_id,user_id,date,description,amount,currency)
      select '${company}','${user}','2026-02-01','Bank '||n,10.25,'SEK' from generate_series(1,1001) n;
    insert into mapping_rules(company_id,user_id,rule_name,rule_type)
      values ('${company}','${user}','Regel','merchant_name');
    insert into categorization_templates(company_id,user_id,counterparty_name,debit_account,credit_account)
      values ('${company}','${user}','Åkeri','1930','3001');
    insert into bank_file_imports(company_id,user_id,filename,file_hash,file_format)
      values ('${company}','${user}','test.csv','${sha256(Buffer.from('test'))}','csv');`)
  const prefix = randomUUID().slice(0, 8)
  for (let i = 0; i < 3; i++) {
    const id = prefix + randomUUID().slice(8)
    const path = company + '/' + id
    const bytes = Buffer.from([0, 0xff, i, 0x7f])
    files.set(path, bytes)
    await db.query(
      `insert into document_attachments(id,company_id,user_id,journal_entry_id,storage_path,file_name,sha256_hash,file_size_bytes)
      select $1,company_id,user_id,id,$2,'Bilaga.bin',$3,$4 from journal_entries where company_id=$5 and voucher_number=1`,
      [id, path, sha256(bytes), bytes.length, company],
    )
  }
  await db.query('commit')
}

async function verify(zip: JSZip) {
  async function text(path: string) {
    const file = zip.file(path)
    assert(file, path)
    return file.async('text')
  }
  const register = JSON.parse(await text('revision/register.json'))
  assert.equal(register.length, tables.length)
  for (const table of tables) {
    const item = register.find((row: { file: string }) => row.file === table + '.json')
    assert(item && item.rows > 0, table)
    const raw = await text('data/' + item.file)
    assert.equal(Buffer.byteLength(raw), item.bytes)
    assert.equal(JSON.parse(raw).length, item.rows)
    await db.query(`create temp table restored_${table} as select * from public.${table} with no data`)
    const inserted = await db.query(
      `insert into restored_${table}
      select * from jsonb_populate_recordset(null::public.${table},$1::jsonb)`,
      [raw],
    )
    assert.equal(inserted.rowCount, item.rows)
    const { rows } = await db.query(
      `with src as (
        select to_jsonb(t) v from public.${table} t where ${parentFilter[table] ?? 'company_id=$1'}
      ), dst as (select to_jsonb(t) v from restored_${table} t)
      (select * from src except all select * from dst) union all (select * from dst except all select * from src)`,
      [company],
    )
    assert.equal(rows.length, 0, table)
  }
  const totals = await db.query(`select (select sum(amount) from restored_transactions)::text bank,
    (select sum(line_total) from restored_invoice_items r join restored_invoices i on i.id=r.invoice_id)::text invoice,
    (select sum(line_total) from restored_supplier_invoice_items r join restored_supplier_invoices i on i.id=r.supplier_invoice_id)::text supplier,
    (select sum(line_total) from restored_receipt_line_items r join restored_receipts i on i.id=r.receipt_id)::text receipt`)
  assert.deepEqual(totals.rows[0], {
    bank: '10260.25',
    invoice: '10.25',
    supplier: '125.75',
    receipt: '90.05',
  })
  console.log('14 typed registers agree with PostgreSQL', totals.rows[0])
  const sie = await text('sie/2026-01-01_2026-12-31.se')
  assert.equal(sie.match(/^#VER /gm)?.length, 1001)
  const manifest = JSON.parse(await text('dokument/manifest.json'))
  assert.equal(manifest.length, files.size)
  assert.equal(new Set(manifest.map((row: { zip_path: string }) => row.zip_path)).size, files.size)
  for (const row of manifest) {
    assert.equal(row.status, 'downloaded')
    assert.equal(row.fiscal_period_id, period)
    assert.equal(row.voucher_number, 'A1')
    const bytes = await zip.file(row.zip_path)!.async('nodebuffer')
    assert.deepEqual(bytes, files.get(row.storage_path))
    assert.equal(sha256(bytes), row.sha256_hash)
  }
  const system = JSON.parse(await text('revision/systemdokumentation.json'))
  assert.equal(system.kontoplan.accounts.length, 1001)
  console.log('1,001 vouchers, 1,001 accounts and 3 binary attachments verified')
}

async function run() {
  await db.connect()
  const secret = randomBytes(32).toString('hex')
  const base = 'http://127.0.0.1:50858'
  const server = spawn(ARCHIVE_TEST_POSTGREST!, [], {
    env: {
      NODE_ENV: 'test',
      GHCRTS: '-N1',
      PGHOST,
      PGPORT,
      PGUSER,
      PGDATABASE,
      PGRST_DB_URI: 'postgresql:///',
      PGRST_SERVER_HOST: '127.0.0.1',
      PGRST_SERVER_PORT: '50858',
      PGRST_JWT_SECRET: secret,
      PGRST_DB_MAX_ROWS: '1000',
      PGRST_DB_POOL: '3',
      PGRST_LOG_LEVEL: 'warn',
    },
    stdio: 'inherit',
  })
  try {
    await seed()
    const encode = (obj: object) => Buffer.from(JSON.stringify(obj)).toString('base64url')
    const claims =
      encode({ alg: 'HS256', typ: 'JWT' }) +
      '.' +
      encode({ sub: user, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 600 })
    const token = claims + '.' + createHmac('sha256', secret).update(claims).digest('base64url')
    const client = createClient(base, token, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: {
        fetch: async (input, init) => {
          const url = new URL(String(input))
          assert.equal(url.origin, base)
          if (url.pathname.startsWith('/storage/v1/object/documents/')) {
            const bytes = files.get(url.pathname.slice('/storage/v1/object/documents/'.length))
            assert(bytes)
            return new Response(new Uint8Array(bytes))
          }
          assert(url.pathname.startsWith('/rest/v1/'))
          url.pathname = url.pathname.slice('/rest/v1'.length)
          return fetch(url, { ...init, redirect: 'error' })
        },
      },
    })
    for (let i = 0; i < 30; i++) {
      const { data, error } = await client.from('companies').select('id').eq('id', company).single()
      if (data?.id === company) break
      if (i === 29) throw error ?? new Error('Local PostgREST did not start')
      await delay(100)
    }
    const archive = await generateFullArchive(client, company, { scope: 'all' })
    await verify(await JSZip.loadAsync(archive, { checkCRC32: true }))
  } finally {
    server.kill()
    await db.end()
  }
}
run().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
