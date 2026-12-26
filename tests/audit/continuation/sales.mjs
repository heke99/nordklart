// Disposable synthetic lab. Real browser clicks pass through the same response recorder as API tests.
// Never transmit invoices or run the scheduler. Retain all issued numbers and posted entries.
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { suite, sql, fixture, uuid, origin } from './suite.mjs'
import { context, launch } from '../ui/lab.mjs'
const { owner, company } = fixture
const base = '/api/invoices'
const recurring = base + '/recurring'
const scope = `company_id='${company}'`
const tag = 'Prov' + randomUUID().replaceAll('-', '').slice(0, 12)
const customer = uuid(sql(`select id from customers where ${scope} and name='Kund 0001'`))
const count = (table, where) => Number(sql(`select count(*) from ${table} where ${where}`))
const invoice = (id, extra = 'true') => count('invoices', `${scope} and id='${uuid(id)}' and ${extra}`)
const invoiceItems = (id, extra = 'true') =>
  count(
    'invoice_items',
    `invoice_id in(select id from invoices where ${scope} and id='${uuid(id)}') and ${extra}`,
  )
const body = (r) => r?.json?.data
const registered = sql(`select vat_registered from company_settings where ${scope}`) === 't'
const http = (r) => r.http
const errorKind = (r) => {
  const message = JSON.stringify(r.json?.error || {})
  if (r.json?.code === 'INVOICE_CREATE_REVENUE_ACCOUNT_INVALID') return 'REVENUE_ACCOUNT_INVALID'
  if (r.http >= 400 && /^[A-Z0-9_]{2,35}$/.test(r.json?.code || '')) {
    const pg = r.json?.metadata?.pgCode
    return pg && /^[A-Z0-9_]{2,10}$/.test(pg) ? r.json.code + ' · ' + pg : r.json.code
  }
  const reason = [
    'ore_rounding',
    'invoice_items',
    'vat_rate',
    'vat_treatment',
    'moms_ruta',
    'revenue_account',
    'accrual_balance_account',
    'deduction_personnummer_last4',
    'deduction_personnummer_encrypted',
    'notes',
    'sale_type',
    'line_type',
    'terms',
    'INVOICE_CREATE_INSERT_FAILED',
    'INVOICE_CREATE_ITEMS_FAILED',
  ].find((v) => message.includes(v))
  return reason ?? (r.http >= 400 ? 'HTTP-fel' : 'OK')
}
const line = {
  description: 'Testtjanst',
  quantity: 1,
  unit: 'st',
  unit_price: 100,
  vat_rate: 25,
  revenue_account: '3001',
}
const data = {
  customer_id: customer,
  invoice_date: '2026-08-03',
  due_date: '2026-09-02',
  currency: 'SEK',
  notes: tag,
  items: [line],
}
const ownDraftIds = new Set()
const ownScheduleIds = new Set()
const known = (id, set) => {
  if (!set.has(uuid(id))) throw Error('Missing test record')
  return id
}
const draftClause =
  "status='draft' and invoice_number is null and journal_entry_id is null and not is_self_billed"
if (
  count('webhooks', 'true') ||
  count('webhook_endpoints', 'true') ||
  count('company_settings', scope + ' and logo_url is not null')
)
  throw Error('Requires isolated lab without integrations or remote logo')
function seed(docType = 'invoice') {
  const id = randomUUID()
  const product = docType === 'proforma'
  const amount = product ? 112 : 125,
    rate = product ? 12 : 25
  sql(`begin;
 insert into invoices(id,user_id,company_id,customer_id,invoice_date,due_date,delivery_date,status,subtotal,subtotal_sek,vat_amount,vat_amount_sek,total,total_sek,remaining_amount,vat_treatment,vat_rate,currency,notes,document_type,sale_type)
 values ('${id}','${owner}','${company}','${customer}',current_date,current_date+30,current_date,'draft',100,100,${rate},${rate},${amount},${amount},${product ? 0 : amount},'standard_${rate}',${rate},'SEK','${tag}','${docType}','${product ? 'goods' : 'services'}');
 insert into invoice_items(invoice_id,sort_order,description,quantity,unit,unit_price,line_total,vat_rate,vat_amount,revenue_account)
 values('${id}',0,'Testtjanst',1,'st',100,100,${rate},${rate},'3001'); commit;`)
  ownDraftIds.add(id)
  return id
}
function pdf(r) {
  if (r.http !== 200 || !r.bytes?.subarray(0, 5).equals(Buffer.from('%PDF-'))) return ''
  return execFileSync('pdftotext', ['-layout', '-', '-'], { input: r.bytes, encoding: 'utf8' })
    .replace(/[\s\u00a0]/g, '')
    .toLowerCase()
}
const pdf125 = (r) => {
  const t = pdf(r)
  return [
    r.http,
    r.type === 'application/pdf',
    t.includes('testtjanst'),
    t.includes('125,00') || t.includes('125.00'),
  ]
}
const standardPdf = [200, true, true, true]
const button = (root, name) => root.getByRole('button', { name, exact: true }).first()
const field = (p, name) => p.locator('main [name="' + name + '"]:visible').first()
const main = (p) => p.locator('main').first()
const dialog = (p) => p.locator('[role=dialog]:visible,[role=alertdialog]:visible').last()
const path = (p) => new URL(p.url()).pathname
async function go(p, route) {
  await p.goto(origin + route, { waitUntil: 'domcontentloaded' })
  await main(p).waitFor()
  if (path(p) !== route) throw Error('Unexpected page')
}
function uiCheck(s, p, name, url, method, click, extract = http, expected = 200) {
  return s.check('UI · ' + name, url, method, undefined, extract, expected, async () => {
    const start = performance.now()
    const [response] = await Promise.all([
      p.waitForResponse((r) => new URL(r.url()).pathname === url && r.request().method() === method, {
        timeout: 8500,
      }),
      click(),
    ])
    const type = response.headers()['content-type']?.split(';')[0]
    const bytes = await response.body()
    return {
      http: response.status(),
      type,
      bytes,
      json: type?.includes('json') ? JSON.parse(bytes.toString('utf8')) : null,
      ms: Math.round(performance.now() - start),
    }
  })
}
async function uiBlock(s, label, run) {
  try {
    await run()
  } catch (e) {
    s.blocked(
      'UI · ' + label,
      e.name === 'TimeoutError' ? 'Kontrollen nåddes inte inom tidsgränsen' : 'Kunde inte fortsätta i vyn',
    )
  }
}

async function previews(s) {
  const url = base + '/preview-pdf'
  await s.check('PDF kräver minst en rad', url, 'POST', { ...data, items: [] }, http, 400)
  await s.check(
    'PDF kräver kund när kundregistret innehåller poster',
    url,
    'POST',
    { ...data, customer_id: null },
    http,
    400,
  )
  await s.check(
    'Fakturaförhandsvisning öppnar läsbar PDF med 125 kronor',
    url,
    'POST',
    data,
    pdf125,
    standardPdf,
  )
  await s.check(
    'Proforma visar dokumenttyp och belopp',
    url,
    'POST',
    { ...data, document_type: 'proforma' },
    (r) => [...pdf125(r), pdf(r).includes('proforma')],
    [...standardPdf, true],
  )
  await s.check(
    'Följesedel visar dokumenttyp och saknar pris',
    url,
    'POST',
    { ...data, document_type: 'delivery_note' },
    (r) => {
      const t = pdf(r)
      return [r.http, t.includes('följesedel'), t.includes('testtjanst'), !t.includes('125,00')]
    },
    [200, true, true, true],
  )
  await s.check(
    'Blandad moms i PDF ger 125 plus 112 kronor',
    url,
    'POST',
    { ...data, items: [line, { ...line, vat_rate: 12, description: 'Testvara' }] },
    (r) => {
      const t = pdf(r)
      return [r.http, t.includes('testvara'), t.includes('237,00'), t.includes('12%'), t.includes('25%')]
    },
    [200, true, true, true, true],
  )
  s.compare(
    'SQL visar inga sparade testfakturor efter PDF',
    count('invoices', scope + ` and notes='${tag}'`),
    0,
  )
}

async function scheduleApi(s) {
  const name = tag + '-API'
  const record = {
    name,
    customer_id: customer,
    day_of_month: 31,
    interval_months: 3,
    start_date: '2032-01-31',
    end_date: '2033-01-31',
    payment_terms_days: 20,
    items: [line],
    auto_send: false,
  }
  await s.check('Schema utan rader avvisas', recurring, 'POST', { ...record, items: [] }, http, 400)
  const response = await s.check(
    'Skapa kvartalsschema utan automatisk sändning',
    recurring,
    'POST',
    record,
    (r) => [
      r.http,
      body(r)?.status,
      body(r)?.auto_send,
      body(r)?.items?.length,
      body(r)?.next_run_date === record.start_date,
    ],
    [201, 'active', false, 1, true],
  )
  if (!body(response)?.id) {
    s.blocked('Schemalivscykel', 'Kunde inte skapa schema')
    return
  }
  const id = uuid(body(response).id)
  ownScheduleIds.add(id)
  const url = recurring + '/' + id,
    where = scope + ` and id='${id}'`
  const stored = (extra) => count('recurring_invoice_schedules', where + ' and ' + extra)
  const lineCount = (extra) => count('recurring_invoice_schedule_items', `schedule_id='${id}' and ${extra}`)
  s.compare(
    'SQL visar aktivt schema utan skapade fakturor',
    stored(
      "status='active' and not auto_send and generated_count=0 and interval_months=3 and payment_terms_days=20",
    ),
    1,
  )
  await s.check(
    'Schemalista med rätt kund och en rad',
    recurring,
    'GET',
    undefined,
    (r) => {
      const row = body(r)?.find((x) => x.id === id)
      return [r.http, row?.customer?.id === customer, row?.items?.length]
    },
    [200, true, 1],
  )
  await s.check(
    'Läs schema med tom körningshistorik',
    url,
    'GET',
    undefined,
    (r) => [r.http, body(r)?.name === name, r.json?.runs?.length],
    [200, true, 0],
  )
  const patch = {
    day_of_month: 29,
    next_run_date: '2032-02-29',
    interval_months: 1,
    max_occurrences: 3,
    end_date: null,
    items: [
      { ...line, quantity: 2 },
      {
        ...line,
        description: 'Tillval',
        vat_rate: 12,
        valid_from: '2032-02-01',
        valid_until: '2032-05-01',
        remaining_occurrences: 2,
      },
    ],
  }
  await s.check(
    'Byt till månadsvis på skottdag och två rader',
    url,
    'PATCH',
    patch,
    (r) => [
      r.http,
      body(r)?.next_run_date === patch.next_run_date,
      body(r)?.items?.length,
      body(r)?.max_occurrences,
      body(r)?.end_date === null,
    ],
    [200, true, 2, 3, true],
  )
  s.compare(
    'SQL visar giltighetsintervall och två återstående tillval',
    lineCount(
      "remaining_occurrences=2 and valid_from='2032-02-01' and valid_until='2032-05-01' and vat_rate=12",
    ),
    1,
  )
  await s.check(
    'Felvänd giltighetstid avvisas före ändring',
    url,
    'PATCH',
    { day_of_month: 11, items: [{ ...line, valid_from: '2032-05-01', valid_until: '2032-01-01' }] },
    http,
    400,
  )
  s.compare(
    'SQL bevarar schema och rader vid avvisat intervall',
    [stored('day_of_month=29'), lineCount('true')],
    [1, 2],
  )
  for (const [label, status] of [
    ['Pausa', 'paused'],
    ['Återaktivera', 'active'],
  ]) {
    await s.check(
      label + ' schema utan att ersätta rader',
      url,
      'PATCH',
      { status },
      (r) => [r.http, body(r)?.status, body(r)?.items?.length],
      [200, status, 2],
    )
    await s.check(
      label + ' och läs om lagrat schema',
      url,
      'GET',
      undefined,
      (r) => [r.http, body(r)?.status, body(r)?.auto_send, body(r)?.items?.length],
      [200, status, false, 2],
    )
  }
  await s.check(
    'Radera eget återkommande schema',
    url,
    'DELETE',
    undefined,
    (r) => [r.http, r.json?.success],
    [200, true],
  )
  s.compare('SQL visar att huvud och rader raderats', [stored('true'), lineCount('true')], [0, 0])
  await s.check('Borttaget schema kan inte läsas om', url, 'GET', undefined, http, 404)
}

async function scheduleUi(s, p) {
  const name = tag + '-UI'
  await go(p, '/invoices/recurring')
  await main(p).locator('a[href="/invoices/recurring/new"]:visible').first().click()
  const root = main(p)
  await p.locator('#name').fill(name)
  await p.locator('#customer_id').click()
  await p.getByRole('option', { name: 'Kund 0001', exact: true }).first().click()
  await p.locator('#day_of_month').fill('15')
  await p.locator('#first_run_date').fill('2031-02-15')
  await p.locator('#auto_send').uncheck()
  await field(p, 'items.0.description').fill('Testtjanst')
  await field(p, 'items.0.quantity').fill('3')
  await field(p, 'items.0.unit_price').fill('40')
  await button(root, 'Lägg till rad').click()
  await field(p, 'items.1.description').waitFor()
  const remove = root.getByRole('button', { name: 'Ta bort rad' }).last()
  await remove.click()
  s.compare('UI · lägg till och ta bort schemarad', await field(p, 'items.1.description').count(), 0)
  const r = await uiCheck(
    s,
    p,
    'skapa återkommande schema',
    recurring,
    'POST',
    () => button(root, 'Skapa schema').click(),
    (r) => [r.http, body(r)?.status, body(r)?.auto_send, body(r)?.items?.length],
    [201, 'active', false, 1],
  )
  if (!body(r)?.id) return
  const id = uuid(body(r).id)
  ownScheduleIds.add(id)
  const url = recurring + '/' + id
  const row = scope + ` and id='${id}'`
  await root.getByText(name, { exact: true }).first().click()
  await p.waitForURL((u) => u.pathname === '/invoices/recurring/' + id, {
    timeout: 10000,
    waitUntil: 'commit',
  })
  await button(root, 'Pausa').waitFor()
  s.compare('UI · eget schema öppnas från listan', path(p) === '/invoices/recurring/' + id, true)
  if (path(p) !== '/invoices/recurring/' + known(id, ownScheduleIds)) throw Error('Missing own record')
  await uiCheck(
    s,
    p,
    'pausa schema',
    url,
    'PATCH',
    () => button(root, 'Pausa').click(),
    (r) => [r.http, body(r)?.status],
    [200, 'paused'],
  )
  await button(root, 'Aktivera').waitFor()
  await button(root, 'Redigera').click()
  await p.locator('#payment_terms_days').fill('11')
  await field(p, 'items.0.unit_price').fill('67')
  await button(root, 'Avbryt').click()
  await button(root, 'Redigera').click()
  s.compare(
    'UI · avbryt ändring återställer priset',
    Number(await field(p, 'items.0.unit_price').inputValue()),
    40,
  )
  await p.locator('#payment_terms_days').fill('14')
  await field(p, 'items.0.unit_price').fill('60')
  await uiCheck(
    s,
    p,
    'ändra pris och villkor på pausat schema',
    url,
    'PATCH',
    () => button(root, 'Spara').click(),
    (r) => [r.http, body(r)?.payment_terms_days, body(r)?.status],
    [200, 14, 'paused'],
  )
  await p.reload({ waitUntil: 'domcontentloaded' })
  await button(root, 'Redigera').click()
  s.compare(
    'UI · pris och villkor efter omladdning',
    [
      Number(await field(p, 'items.0.unit_price').inputValue()),
      Number(await p.locator('#payment_terms_days').inputValue()),
    ],
    [60, 14],
  )
  await button(root, 'Avbryt').click()
  await uiCheck(
    s,
    p,
    'aktivera redigerat schema',
    url,
    'PATCH',
    () => button(root, 'Aktivera').click(),
    (r) => [r.http, body(r)?.status, body(r)?.auto_send],
    [200, 'active', false],
  )
  await button(root, 'Pausa').waitFor()
  s.compare(
    'SQL bekräftar ändrat aktivt schema utan körning',
    count(
      'recurring_invoice_schedules',
      row + " and payment_terms_days=14 and status='active' and generated_count=0 and not auto_send",
    ),
    1,
  )
  p.once('dialog', (d) => d.dismiss())
  await button(root, 'Ta bort').click()
  s.compare('UI · avbryt borttagning sparar schemat', count('recurring_invoice_schedules', row), 1)
  p.once('dialog', (d) => (d.message().includes(name) ? d.accept() : d.dismiss()))
  await uiCheck(s, p, 'bekräfta borttagning av schema', url, 'DELETE', () => button(root, 'Ta bort').click())
  await p.waitForURL((u) => u.pathname === '/invoices/recurring')
  s.compare('SQL efter radering av schemat i webbappen', count('recurring_invoice_schedules', row), 0)
}

async function newUi(s, p) {
  await go(p, '/invoices/new')
  const root = main(p)
  await root.getByRole('combobox').first().click()
  await p.getByRole('option', { name: 'Kund 0001', exact: true }).first().click()
  for (const [key, value] of [
    ['description', tag],
    ['quantity', '2'],
    ['unit_price', '50'],
  ])
    await field(p, 'items.0.' + key).fill(value)
  await button(root, 'Lägg till rad').click()
  s.compare(
    'UI · lägg till rad behåller första beloppet',
    Number(await field(p, 'items.0.unit_price').inputValue()),
    50,
  )
  await field(p, 'items.1.description').fill('Testtjanst')
  await field(p, 'items.1.quantity').fill('1')
  await field(p, 'items.1.unit_price').fill('50')
  const r = await uiCheck(
    s,
    p,
    'spara två rader som onumrerat utkast',
    base,
    'POST',
    () => button(root, 'Spara som utkast').click(),
    (r) => [r.http, body(r)?.status, body(r)?.invoice_number === null, errorKind(r)],
    [200, 'draft', true, 'OK'],
  )
  if (body(r)?.id) ownDraftIds.add(uuid(body(r).id))
  const n = count(
    'invoice_items',
    `invoice_id in(select id from invoices where ${scope}) and description='${tag}'`,
  )
  s.compare('SQL · sparade rader finns eller har rullats tillbaka vid fel', n, r?.http === 200 ? 1 : 0)
}

async function editUi(s, p, id) {
  const url = base + '/' + known(id, ownDraftIds)
  const pageUrl = '/invoices/' + id
  await go(p, pageUrl)
  const root = main(p)
  await uiCheck(
    s,
    p,
    'ladda ner PDF från utkast',
    url + '/pdf',
    'GET',
    () => button(root, 'Ladda ner PDF').click(),
    pdf125,
    standardPdf,
  )
  const link = root.locator('a[href="' + pageUrl + '/edit"]:visible').first()
  if (await link.count()) await link.click()
  else await go(p, pageUrl + '/edit')
  await field(p, 'items.0.description').waitFor()
  s.compare(
    'UI · redigering läser in den lagrade raden',
    (await field(p, 'items.0.description').inputValue()) === 'Testtjanst',
    true,
  )
  const submit = root.locator('form button[type=submit]:visible').first()
  const label = (await submit.innerText()).trim()
  s.compare(
    'UI · spara har svensk knapptext',
    /spara/i.test(label) ? 'svensk' : label.includes('save_changes') ? 'save_changes' : 'annan text',
    'svensk',
  )
  await field(p, 'items.0.quantity').fill('2')
  await field(p, 'items.0.unit_price').fill('88')
  await uiCheck(
    s,
    p,
    'spara ändrat utkast',
    url,
    'PATCH',
    () => submit.click(),
    (r) => [r.http, body(r)?.total, errorKind(r)],
    [200, registered ? 220 : 176, 'OK'],
  )
  s.compare(
    'SQL efter sparat UI-utkast',
    invoice(
      id,
      draftClause + (registered ? ' and total=220 and vat_amount=44' : ' and total=176 and vat_amount=0'),
    ),
    1,
  )
}
async function deleteUi(s, p, id) {
  const url = base + '/' + known(id, ownDraftIds)
  await go(p, '/invoices/' + id)
  const root = main(p)
  await button(root, 'Ta bort').click()
  await button(dialog(p), 'Avbryt').click()
  s.compare('UI · avbruten radering behåller fakturan', invoice(id, draftClause), 1)
  await button(root, 'Ta bort').click()
  await uiCheck(
    s,
    p,
    'ta bort onumrerat utkast',
    url,
    'DELETE',
    () => button(dialog(p), 'Ta bort').click(),
    (r) => [r.http, body(r)?.deleted],
    [200, true],
  )
  s.compare(
    'SQL visar borttaget utkast med rader',
    [invoice(id), count('invoice_items', `invoice_id='${id}'`)],
    [0, 0],
  )
}

async function editApi(s) {
  const id = seed()
  const url = base + '/' + id
  await s.check('Tom radlista avvisas vid redigering', url, 'PATCH', { ...data, items: [] }, http, 400)
  s.compare(
    'SQL visar orörd rad och total efter avslag',
    [invoiceItems(id, 'line_total=100'), invoice(id, 'total=125')],
    [1, 1],
  )
  const update = {
    ...data,
    items: [
      { ...line, quantity: 2 },
      { ...line, vat_rate: 12 },
    ],
  }
  if (!count('chart_of_accounts', scope + " and account_number='3002' and is_active")) {
    await s.check(
      'Ej upplagt intäktskonto ger valideringsfel',
      url,
      'PATCH',
      { ...data, items: [{ ...line, revenue_account: '3002' }] },
      (r) => [r.http, errorKind(r)],
      [400, 'REVENUE_ACCOUNT_INVALID'],
    )
    s.compare('SQL · avvisat konto ändrar inga belopp', invoice(id, 'total=125 and vat_amount=25'), 1)
  }
  await s.check(
    'Ändra utkast med blandad moms utan avrundningsval',
    url,
    'PATCH',
    update,
    (r) => [
      r.http,
      body(r)?.items?.length,
      body(r)?.subtotal,
      body(r)?.vat_amount,
      body(r)?.total,
      errorKind(r),
    ],
    [200, 2, 300, registered ? 62 : 0, registered ? 362 : 300, 'OK'],
  )
  s.compare(
    'SQL · moms enligt registreringsstatus och utestående belopp',
    [
      invoice(
        id,
        registered
          ? 'subtotal=300 and vat_amount=62 and total=362 and remaining_amount=362'
          : 'subtotal=300 and vat_amount=0 and total=300 and remaining_amount=300',
      ),
      invoiceItems(id, registered ? 'line_total=200 and vat_amount=50' : 'line_total=200 and vat_amount=0'),
    ],
    [1, 1],
  )
  s.compare(
    'SQL · avrundningsfält på fakturan finns',
    count(
      'information_schema.columns',
      "table_schema='public' and table_name='invoices' and column_name='ore_rounding'",
    ),
    1,
  )
  await s.check(
    'Ändra utkast med uttryckligt val av öresavrundning',
    url,
    'PATCH',
    { ...update, ore_rounding: true },
    (r) => [r.http, errorKind(r)],
    [200, 'OK'],
  )
  await s.check(
    'Vanligt utkast kan inte omvandlas som proforma',
    url + '/convert',
    'POST',
    undefined,
    http,
    400,
  )
  await s.check('Ta bort eget utkast via API', url, 'DELETE', undefined, (r) => [r.http, body(r)?.deleted], [
    200,
    true,
  ])
  s.compare(
    'SQL visar borttaget API-utkast',
    [invoice(id), count('invoice_items', `invoice_id='${id}'`)],
    [0, 0],
  )
  await s.check('Upprepad radering ger saknad faktura', url, 'DELETE', undefined, http, 404)
}

async function run(s) {
  const browser = await launch()
  try {
    await previews(s)
    await scheduleApi(s)
    await editApi(s)
    const ctx = await context(browser, 'owner', 1440)
    const p = await ctx.newPage()
    p.setDefaultTimeout(7500)
    // Block external resources, outbound invoice actions and incidental writes on unrelated pages.
    await p.route('**/*', (route) => {
      const req = route.request()
      const u = new URL(req.url())
      const method = req.method()
      if (![origin, 'http://127.0.0.1:58431'].includes(u.origin)) return route.abort()
      if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return route.continue()
      if (u.origin !== origin) return route.abort()
      if (method === 'POST' && [base, recurring, base + '/preview-pdf'].includes(u.pathname)) {
        const payload = req.postDataJSON()
        if (u.pathname === base && (!payload.save_as_draft || payload.items[0]?.description !== tag))
          return route.abort()
        if (u.pathname === recurring && (payload.auto_send || payload.name !== tag + '-UI'))
          return route.abort()
        return route.continue()
      }
      for (const id of ownDraftIds) {
        if (['PATCH', 'DELETE'].includes(method) && u.pathname === base + '/' + id) return route.continue()
        if (method === 'POST' && u.pathname === base + '/' + id + '/finalize') return route.continue()
      }
      for (const id of ownScheduleIds)
        if (
          ['PATCH', 'DELETE'].includes(method) &&
          u.pathname === recurring + '/' + id &&
          !(method === 'PATCH' && req.postDataJSON()?.auto_send)
        )
          return route.continue()
      return route.abort()
    })
    await uiBlock(s, 'livscykel för återkommande schema', () => scheduleUi(s, p))
    await uiBlock(s, 'nytt utkast', () => newUi(s, p))
    const id = seed()
    await uiBlock(s, 'redigera utkast', () => editUi(s, p, id))
    await uiBlock(s, 'ta bort utkast', () => deleteUi(s, p, id))
    await issueAndConvert(s, p)
    await selfBilling(s)
  } finally {
    await browser.close()
    for (const id of ownScheduleIds)
      if (count('recurring_invoice_schedules', scope + ` and id='${id}'`))
        await s.check('Rensa eget kvarvarande schema', recurring + '/' + id, 'DELETE', undefined, http, 200)
    for (const id of ownDraftIds)
      if (invoice(id, draftClause))
        await s.check('Rensa eget onumrerat utkast', base + '/' + id, 'DELETE', undefined, http, 200)
  }
}
await suite('sales', run)

async function issueAndConvert(s, p) {
  const id = seed()
  const url = base + '/' + id
  const issued = (r) => [r.http, !!body(r)?.invoice_number, body(r)?.status, body(r)?.total]
  const expected = [200, true, 'draft', 125]
  await uiBlock(s, 'granska och skapa utan utskick', async () => {
    await go(p, '/invoices/' + id)
    const open = button(main(p), 'Granska & skapa')
    await open.click()
    await button(dialog(p), 'Avbryt').click()
    s.compare('UI · avbruten granskning tilldelar inget nummer', invoice(id, draftClause), 1)
    await open.click()
    await uiCheck(
      s,
      p,
      'färdigställ från granskningsdialog utan utskick',
      url + '/finalize',
      'POST',
      () => button(dialog(p), 'Granska & skapa').click(),
      issued,
      expected,
    )
  })
  if (invoice(id, draftClause))
    await s.check(
      'Färdigställ utkast via API utan utskick',
      url + '/finalize',
      'POST',
      undefined,
      issued,
      expected,
    )
  if (invoice(id, 'invoice_number is not null')) {
    const number = sql(`select invoice_number from invoices where ${scope} and id='${id}'`)
    s.compare(
      'SQL · numrerat utkast utan sändning eller verifikation',
      invoice(id, "status='draft' and journal_entry_id is null and invoice_number is not null"),
      1,
    )
    await s.check('Färdigställ inte redan numrerat utkast', url + '/finalize', 'POST', undefined, http, 409)
    s.compare(
      'En enda skapandehändelse i händelseloggen',
      count('event_log', scope + ` and entity_id='${id}' and event_type='invoice.created'`),
      1,
    )
    await s.check(
      'PDF efter färdigställande innehåller fakturanumret',
      url + '/pdf',
      'GET',
      undefined,
      (r) => [r.http, !!number && pdf(r).includes(number.toLowerCase())],
      [200, true],
    )
    await s.check(
      'Bestridande av ej sänd faktura avvisas',
      url + '/resolution',
      'POST',
      { action: 'dispute' },
      http,
      400,
    )
    await s.check(
      'Makulera numrerat utkast',
      url,
      'DELETE',
      undefined,
      (r) => [r.http, body(r)?.cancelled, body(r)?.invoice_number === number],
      [200, true, true],
    )
    s.compare(
      'SQL · makulering behåller nummer och rad',
      [
        invoice(id, "status='cancelled'"),
        sql(`select invoice_number from invoices where ${scope} and id='${id}'`) === number,
        invoiceItems(id),
      ],
      [1, true, 1],
    )
  }
  const proforma = seed('proforma')
  const convert = base + '/' + proforma + '/convert'
  s.compare(
    'SQL · proforma har varuförsäljning, leveransdatum och specificerad rad',
    [
      invoice(proforma, "sale_type='goods' and delivery_date=current_date and remaining_amount=0"),
      invoiceItems(proforma, "vat_rate=12 and vat_amount=12 and revenue_account='3001'"),
    ],
    [1, 1],
  )
  const result = await s.check(
    'Omvandla proforma till numrerad kundfaktura',
    convert,
    'POST',
    undefined,
    (r) => [r.http, !!body(r)?.invoice_number, body(r)?.converted_from_id === proforma, body(r)?.total],
    [200, true, true, 112],
  )
  const target = body(result)
  if (!target?.id) {
    s.blocked('Kontroll av omvandlad faktura', 'Omvandlingen misslyckades')
    return
  }
  const invoiceId = uuid(target.id)
  s.compare(
    'SQL · ursprunglig proforma makulerad med raden kvar',
    [invoice(proforma, "status='cancelled'"), invoiceItems(proforma)],
    [1, 1],
  )
  s.compare(
    'SQL · ny faktura har samma total, skatt och kund',
    invoice(
      invoiceId,
      `subtotal=100 and total=112 and vat_amount=12 and customer_id='${customer}' and converted_from_id='${proforma}'`,
    ),
    1,
  )
  s.compare(
    'SQL · återstående belopp på omvandlad faktura i kronor',
    Number(sql(`select remaining_amount from invoices where ${scope} and id='${invoiceId}'`)),
    112,
  )
  s.compare(
    'SQL · omvandling behåller varuförsäljning och leveransdatum',
    [invoice(invoiceId, "sale_type='goods'"), invoice(invoiceId, 'delivery_date=current_date')],
    [1, 1],
  )
  s.compare(
    'SQL · omvandling behåller radens momssats, moms och intäktskonto',
    [
      invoiceItems(invoiceId, 'vat_rate=12'),
      invoiceItems(invoiceId, 'vat_amount=12'),
      invoiceItems(invoiceId, "revenue_account='3001'"),
    ],
    [1, 1, 1],
  )
  await s.check('Proforma kan bara omvandlas en gång', convert, 'POST', undefined, http, 400)
  s.compare(
    'SQL · endast en omvandlad faktura utan sändning',
    count('invoices', scope + ` and converted_from_id='${proforma}' and status='draft'`),
    1,
  )
  await s.check(
    'Makulera egen omvandlad kundfaktura med bevarat nummer',
    base + '/' + invoiceId,
    'DELETE',
    undefined,
    (r) => [r.http, body(r)?.cancelled, body(r)?.invoice_number === target.invoice_number],
    [200, true, true],
  )
}

async function selfBilling(s) {
  // Registration of an incoming self-billing document, not an outbound delivery. The ordinary route
  // creates the posting when accrual accounting applies. Posted rows and the source document are retained.
  const url = base + '/self-billed'
  const input = { ...data, external_invoice_number: tag, received_date: data.invoice_date }
  s.compare(
    'SQL · den syntetiska kunden finns inför självfakturering',
    count('customers', scope + ` and id='${customer}'`),
    1,
  )
  s.compare(
    'SQL · momsvalideringsfält som används för kunduppslag finns',
    count(
      'information_schema.columns',
      "table_schema='public' and table_name='customers' and column_name='vat_number_validated'",
    ),
    1,
  )
  await s.check(
    'Självfaktura kräver motpartens nummer',
    url,
    'POST',
    { ...input, external_invoice_number: '' },
    http,
    400,
  )
  const response = await s.check(
    'Registrera syntetisk mottagen självfaktura via ordinarie flöde',
    url,
    'POST',
    input,
    (r) => [
      r.http,
      body(r)?.is_self_billed,
      body(r)?.invoice_number === null,
      body(r)?.external_invoice_number === tag,
      body(r)?.total,
      errorKind(r),
    ],
    [200, true, true, true, 125, 'OK'],
  )
  if (!body(response)?.id) {
    s.compare(
      'Ingen halvregistrerad självfaktura efter avslag',
      count('invoices', scope + ` and external_invoice_number='${tag}'`),
      0,
    )
    return
  }
  const id = uuid(body(response).id)
  const invoicePath = base + '/' + id
  const posted = `select e.id from journal_entries e join invoices i on i.journal_entry_id=e.id and i.company_id=e.company_id where e.company_id='${company}' and i.id='${id}' and e.status='posted'`
  const sums = () =>
    sql(
      `select coalesce(sum(debit_amount),0)::int,coalesce(sum(credit_amount),0)::int from journal_entry_lines where journal_entry_id in (${posted})`,
    )
      .split('|')
      .map(Number)
  const accrual = sql(`select accounting_method from company_settings where ${scope}`) === 'accrual'
  s.compare(
    'SQL · självfaktura har extern referens och öppet belopp',
    invoice(
      id,
      `is_self_billed and invoice_number is null and external_invoice_number='${tag}' and remaining_amount=125`,
    ),
    1,
  )
  s.compare(
    'SQL · självfakturans verifikation balanserar eller väntar vid kontantmetoden',
    sums(),
    accrual ? [125, 125] : [0, 0],
  )
  await s.check(
    'Mottagen självfaktura tilldelas inte eget löpnummer',
    invoicePath + '/finalize',
    'POST',
    undefined,
    http,
    409,
  )
  const mode = sql(
    `select case when due_date<current_date then 'overdue' else 'sent' end from invoices where ${scope} and id='${id}'`,
  )
  for (const [label, action, status] of [
    ['Bestrid', 'dispute', 'disputed'],
    ['Återställ utan betalning', 'undispute', mode],
  ]) {
    await s.check(
      label + ' egen självfaktura',
      invoicePath + '/resolution',
      'POST',
      { action },
      (r) => [r.http, r.json?.success, r.json?.status],
      [200, true, status],
    )
    s.compare(
      'SQL · ' + label.toLowerCase() + ' behåller utestående belopp',
      invoice(id, `status='${status}' and remaining_amount=125 and paid_at is null`),
      1,
    )
  }
  s.compare('SQL · oförändrad bokföring efter återställning', sums(), accrual ? [125, 125] : [0, 0])
}
