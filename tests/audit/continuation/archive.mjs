// Check downloaded ZIP contents in memory. Persist counters and type flags only.
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { suite, sql, uuid, fixture } from './suite.mjs'
const company = uuid(
  sql(
    "select c.id from companies c join auth.users u on u.id=c.created_by where c.name='Lab D' and u.email='labbalanced@audit.example.org'",
  ),
)
const scope = "company_id='" + company + "'"
const path = '/api/reports/full-archive'
const period = (id, year) =>
  uuid(sql(`select id from fiscal_periods where company_id='${uuid(id)}' and period_start='${year}-01-01'`))
const size = (r) => [r.http, r.json?.data?.document_count, r.json?.data?.within_limit]
const inspect = (buf) =>
  JSON.parse(
    execFileSync(
      'python3',
      [
        '-c',
        `import io,zipfile,sys,json
with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as z:
 files=[n for n in z.namelist() if not n.endswith('/')]
 data={n:json.loads(z.read(n)) for n in files if n.endswith('.json')}
 rows={n[5:-5]:[type(v)==list,len(v) if type(v)==list else 0] for n,v in data.items() if n.startswith('data/')}
 print(json.dumps(dict(ok=z.testzip()==None,dups=len(files)-len(set(files)),docs=sum(n.startswith("dokument/") for n in files),sie=sum(n.endswith(".se") for n in files),entries=sum(sum(line.startswith(b"#VER ") for line in z.read(n).splitlines()) for n in files if n.endswith(".se")),reports=sum(n.startswith("rapporter/") and not n.endswith("momsdeklaration.json") for n in files),audit=sum(n.startswith("revision/") for n in files),rows=rows)))
`,
      ],
      { input: buf, encoding: 'utf8' },
    ),
  )
await suite(
  'archive',
  async ({ check, compare, blocked }) => {
    const p = period(company, 2025)
    const owner = uuid(sql("select created_by from companies where id='" + company + "'"))
    const registered = uuid(
      sql(
        'select id from supplier_invoices where ' +
          scope +
          " and status='registered' and total=350 and supplier_invoice_number ~ '^TESTFILE[a-f0-9]{8}2$'",
      ),
    )
    const invoice = randomUUID(),
      receipt = randomUUID()
    // A matching line for the synthetic header used only in transfers.mjs and one new draft and receipt.
    sql(`begin;
insert into invoices(company_id,user_id,id,status,invoice_date,due_date,subtotal,total,vat_amount,remaining_amount)
 values('${company}','${owner}','${invoice}','draft','2025-11-18','2025-11-30',10,10,0,10);
insert into invoice_items(invoice_id,description,quantity,unit_price,line_total,vat_rate) values('${invoice}','Lab ZIP',1,10,10,0);
insert into receipts(company_id,user_id,id,image_url,receipt_date) values('${company}','${owner}','${receipt}','lab/zip-test.png','2025-11-18');
insert into receipt_line_items(receipt_id,description,quantity,unit_price,line_total) values('${receipt}','Lab ZIP',1,22.50,22.50);
insert into supplier_invoice_items(supplier_invoice_id,description,quantity,unit_price,line_total,account_number,vat_rate)
select '${registered}','Lab ZIP',1,350,350,'6110',0 where not exists(select 1 from supplier_invoice_items where supplier_invoice_id='${registered}');
commit;`)
    const post = await check(
      'Skapa ej bokförd testrad för arkivkontroll',
      '/api/transactions',
      'POST',
      { date: '2025-11-18', amount: 12.45, currency: 'SEK', description: 'LAB ZIP' },
      (r) => r.http,
      201,
    )
    if (!post?.json?.data?.id) return blocked('Arkiv med transaktion', 'Saknar testpost')
    const id = uuid(post.json.data.id)
    const count = (q) => Number(sql('select count(*) from ' + q))
    compare('SQL provpost för arkiv', count(`transactions where ${scope} and id='${id}' and amount=12.45`), 1)
    await check(
      'Avvisa periodarkiv utan period',
      path + '?scope=period',
      'GET',
      undefined,
      (r) => r.http,
      400,
    )
    await check('Uppskatta hela testbolagets arkiv', path + '?scope=all&estimate=1', 'GET', undefined, size, [
      200,
      0,
      true,
    ])
    await check(
      'Uppskatta period 2025 i litet bolag',
      path + '?scope=period&period_id=' + p + '&estimate=1',
      'GET',
      undefined,
      size,
      [200, 0, true],
    )
    for (const all of [false, true]) {
      const title = all ? 'Hela bolaget' : 'En period'
      const route = path + '?include_documents=false&scope=' + (all ? 'all' : 'period&period_id=' + p)
      const r = await check(
        title + ' hämta ZIP utan bilagor',
        route,
        'GET',
        undefined,
        (r) => [r.http, r.type, r.bytes.length > 0],
        [200, 'application/zip', true],
      )
      if (!r?.bytes || r.type !== 'application/zip') {
        blocked(title + ' ZIP', 'Inget arkiv')
        continue
      }
      const f = inspect(r.bytes)
      const n = all ? count('fiscal_periods where ' + scope) : 1
      compare(title + ' läsbart, unikt, utan bilagor', [f.ok, f.dups, f.docs], [true, 0, 0])
      compare(
        title + ' SIE, fem rapporter per år och revisionsfiler',
        [f.sie, f.reports, f.audit],
        [n, n * 5, 2],
      )
      compare(
        title + ' antal VER mot SQL',
        f.entries,
        count(
          'journal_entries where ' +
            scope +
            " and status in ('posted','reversed')" +
            (all ? '' : " and fiscal_period_id='" + p + "'"),
        ),
      )
      if (!all) {
        compare('En period innehåller inga register', Object.keys(f.rows).length, 0)
        continue
      }
      const direct = [
        'customers',
        'suppliers',
        'invoices',
        'invoice_payments',
        'supplier_invoices',
        'receipts',
        'transactions',
        'mapping_rules',
        'categorization_templates',
        'bank_file_imports',
        'company_settings',
      ]
      for (const table of direct)
        compare('Registret ' + table + ' är en lista med rätt antal', f.rows[table], [
          true,
          count(table + ' where ' + scope),
        ])
      for (const [table, parent, fk] of [
        ['invoice_items', 'invoices', 'invoice_id'],
        ['supplier_invoice_items', 'supplier_invoices', 'supplier_invoice_id'],
        ['receipt_line_items', 'receipts', 'receipt_id'],
      ]) {
        const n = count(`${table} l join ${parent} h on l.${fk}=h.id where h.company_id='${company}'`)
        compare('Rader ' + table + ' är en lista med rätt antal', f.rows[table], [true, n])
      }
      compare('Alla datafiler innehåller listor', Object.values(f.rows).filter(([ok]) => !ok).length, 0)
    }
  },
  'labbalanced',
)
await suite('estimates', async ({ check }) => {
  for (const [y, n] of [
    [2026, 1],
    [2025, 2],
  ]) {
    const p = period(fixture.company, y)
    for (let i = 1; i <= n; i++)
      await check(
        'Storlekskontroll före export ' + y + ' försök ' + i,
        path + '?scope=period&period_id=' + p + '&estimate=1',
        'GET',
        undefined,
        (r) => [
          r.http,
          typeof r.json?.data?.total_bytes === 'number',
          /414|uri too long|header overflow|headers overflow|request header fields too large|431/i.test(
            r.json?.error ?? '',
          ),
        ],
        [200, true, false],
      )
  }
})
