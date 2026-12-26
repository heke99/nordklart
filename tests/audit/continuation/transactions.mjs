// Disposable lab only. No booking endpoints, live exchange-rate lookups or settings writes.
import { randomUUID } from 'node:crypto'
import { suite, sql, fixture, uuid } from './suite.mjs'

const stamp = 'TXLAB' + randomUUID().replaceAll('-', '').slice(0, 12)
const { owner, company } = fixture
const base = '/api/transactions'
const d = '2026-04-15'
const scope = `company_id='${company}'`
const own = `${scope} and user_id='${owner}'`
const count = (table, where) => Number(sql(`select count(*) from ${table} where ${scope} and ${where}`))
const tx = (id, where = 'true') => count('transactions', `id='${uuid(id)}' and (${where})`)
const code = (r) => r.http
const money = (r, side, account) =>
  r.json?.lines?.find((l) => l.account_number === account)?.[side + '_amount'] ?? null
const balance = (r, side) =>
  r.json?.lines?.reduce((sum, l) => sum + Math.round(l[side + '_amount'] * 100), 0) / 100
const route = (id) => base + '/' + uuid(id)
const raw = (description, amount, currency = 'SEK') => ({ description, date: d, amount, currency })
const manual = (suffix, amount, currency = 'SEK') => raw(stamp + suffix, amount, currency)
const sample = (suffix, amount, ccy = 'SEK', rate = 1) => {
  const label = stamp + suffix
  return uuid(
    sql(`insert into transactions(company_id,user_id,date,description,original_description,amount,currency,amount_sek,exchange_rate)
 values('${company}','${owner}','${d}','${label}','${label}',${amount},'${ccy}',${amount}*${rate},${rate}) returning id`),
  )
}
await suite('transactions', async ({ check, compare, blocked }) => {
  const get = (title, path, read, expected) => check(title, path, 'GET', undefined, read, expected)
  const post = (title, path, body, read = code, expected = 200) =>
    check(title, path, 'POST', body, read, expected)
  const remove = (title, path, read = code, expected = 200) =>
    check(title, path, 'DELETE', undefined, read, expected)
  const mapping = '/api/bookkeeping/mapping-rules'
  const accounting = '/api/accounting-rules'
  const decisions = accounting + '/evaluate'
  const purchase = {
    description: 'Dator',
    amount_ex_vat: 29600,
    vat_rate: 25,
    purchase_date: d,
    expected_useful_life_months: 60,
  }
  const rowId = (r) => r?.json?.data?.id
  async function create(title, body) {
    const res = await post(
      title,
      base,
      body,
      (r) => [
        r.http,
        r.json?.data?.amount,
        r.json?.data?.currency === body.currency,
        r.json?.data?.description === body.description,
      ],
      [201, body.amount, true, true],
    )
    const id = rowId(res)
    if (!id || tx(id, `${own} and description='${body.description}'`) !== 1)
      throw Error('Missing local transaction')
    return uuid(id)
  }
  const out = await create('Registrera manuellt inköp med kategori och notering', {
    ...manual('K', -125),
    notes: stamp,
    category: 'expense_office',
  })
  const incoming = await create('Registrera manuell inbetalning', manual('IN', 125))
  const partial = await create('Registrera delbetalning med ören', manual('DEL', 41.27))
  compare(
    'SQL bekräftar köpets kategori, notering och öppna status',
    tx(
      out,
      `category='expense_office' and amount=-125 and notes='${stamp}' and is_business is null and journal_entry_id is null and not is_ignored`,
    ),
    1,
  )
  const invalid = manual('OGILTIG', 1)
  for (const [name, changes] of [
    ['Nollbelopp', { amount: 0 }],
    ['Tom beskrivning', { description: '' }],
    ['För lång beskrivning', { description: stamp + 'x'.repeat(500) }],
    ['Ogiltig valuta', { currency: 'kronor' }],
    ['Ogiltigt kalenderdatum', { date: '2026-02-31' }],
  ])
    await post(name + ' avvisas vid registrering', base, { ...invalid, ...changes }, code, 400)
  compare(
    'SQL inga rader vid avvisade formulär',
    count('transactions', `description like '${stamp}OGILTIG%'`),
    0,
  )
  const spaces = await post(
    'Enbart blanksteg avvisas även vid registrering',
    base,
    { ...invalid, description: '   ', notes: stamp + 'tom' },
    code,
    400,
  )
  if (rowId(spaces) && tx(rowId(spaces), `${own} and notes='${stamp}tom'`) === 1)
    await remove(
      'Rensa egen tom rad och kontrollera SQL',
      route(rowId(spaces)),
      (r) => [r.http, tx(rowId(spaces))],
      [200, 0],
    )

  // Simulate imported original titles. No bank provider or synchronization is used.
  const bank = sample('BANK', -125)
  const foreign = sample('EUR', -125, 'EUR', 11)
  const ids = [out, incoming, partial, bank, foreign]
  const dated = base + '?date_from=' + d + '&date_to=' + d
  const selection = (title, query, selected) =>
    get(
      title,
      dated + query,
      (r) => {
        const list = r.json?.data?.filter((x) => ids.includes(x.id))
        return [r.http, list?.length, selected.every((id) => list?.some((x) => x.id === id))]
      },
      [200, selected.length, true],
    )
  await selection('Datumgränser inkluderar alla fem testbetalningar', '', ids)
  await selection('Valutafilter skiljer EUR från SEK', '&currency=EUR', [foreign])
  await selection(
    'Primärt bankkonto omfattar ej kopplade SEK-rader',
    '&account_number=1930',
    ids.slice(0, -1),
  )
  await selection('Avstämda rader utesluter obokförda köp', '&reconciled=true', [])
  await selection('Ej matchade prioriteras vid dubbla filter', '&reconciled=true&unmatched=true', ids)
  await get('Ogiltig valutakod i filter avvisas', dated + '&currency=Kronor', code, 400)
  await get(
    'Listans belopp med ören, gräns och avkortningsflagga',
    dated,
    (r) => [r.http, r.json?.data?.find((x) => x.id === partial)?.amount, r.json?.limit, r.json?.has_more],
    [200, 41.27, 500, count('transactions', `date='${d}'`) > 500],
  )
  await get(
    'Datum före köpet utesluter alla fem betalningar',
    base + '?date_to=2026-04-14',
    (r) => [r.http, r.json?.data?.filter((x) => ids.includes(x.id)).length],
    [200, 0],
  )
  await post(
    'Kursuppdatering i SEK lämnar köpet oförändrat',
    route(bank) + '/refresh-exchange-rate',
    {},
    (r) => [r.http, r.json?.data?.amount, tx(bank, 'amount=-125')],
    [200, -125, 1],
  )
  if (tx(foreign, 'exchange_rate=11 and amount_sek=-1375') === 1)
    await post(
      'Redan omräknad EUR-betalning använder sparad kurs',
      route(foreign) + '/refresh-exchange-rate',
      {},
      (r) => [r.http, r.json?.data?.amount_sek, r.json?.data?.exchange_rate],
      [200, -1375, 11],
    )

  const edit = (title, description, read, expected) =>
    check(title, route(bank), 'PATCH', { description }, read, expected)
  await edit(
    'Byt rubrik med inledande och avslutande blanksteg',
    '  ' + stamp + 'ny  ',
    (r) => [r.http, r.json?.data?.description === stamp + 'ny', Boolean(r.json?.data?.title_edited_at)],
    [200, true, true],
  )
  const unchanged = `original_description='${stamp}BANK' and description='${stamp}ny' and title_edited_at is not null`
  compare('SQL ändrad rubrik, tidsstämpel och oförändrat bankoriginal', tx(bank, unchanged), 1)
  await edit('Blank rubrik avvisas vid redigering', '   ', code, 400)
  await edit('Rubrik med 501 tecken avvisas', 'å'.repeat(501), code, 400)
  compare('SQL rubrik bevarad efter valideringsfel', tx(bank, unchanged), 1)
  await edit(
    'Exakt 500 tecken accepteras',
    stamp.padEnd(500, 'ö'),
    (r) => [r.http, r.json?.data?.description?.length],
    [200, 500],
  )
  await edit(
    'Återställ banktext och nollställ ändringsmärke',
    stamp + 'BANK',
    (r) => [r.http, r.json?.data?.title_edited_at === null],
    [200, true],
  )
  compare(
    'SQL originaltext och ingen redigeringstid efter ångra',
    tx(bank, `description=original_description and description='${stamp}BANK' and title_edited_at is null`),
    1,
  )
  const ignore = route(bank) + '/ignore'
  await post(
    'Ignorera bankrad utan bokning',
    ignore,
    {},
    (r) => [r.http, r.json?.success, tx(bank, 'is_ignored and journal_entry_id is null')],
    [200, true, 1],
  )
  await post(
    'Ignorera samma rad igen ger redan ignorerad',
    ignore,
    {},
    (r) => [r.http, r.json?.already_ignored],
    [200, true],
  )
  await selection(
    'Ignorerad rad försvinner från ej matchade',
    '&unmatched=true',
    ids.filter((id) => id !== bank),
  )
  await selection('Endast ignorerade visar exakt vald testpost', '&only_ignored=true', [bank])
  await selection(
    'Ångralista visar ignorerad rad även med ej matchade',
    '&unmatched=true&only_ignored=true',
    [bank],
  )
  await remove(
    'Ångra ignorering och verifiera databasstatus',
    ignore,
    (r) => [r.http, r.json?.success, tx(bank, 'not is_ignored and journal_entry_id is null')],
    [200, true, 1],
  )
  await selection('Efter ångra syns raden bland obokförda', '&unmatched=true', ids)
  await selection('Ångralistan töms för testposterna', '&only_ignored=true', [])
  await remove(
    'Upprepad ångra lämnar bankraden aktiv',
    ignore,
    (r) => [r.http, tx(bank, 'not is_ignored')],
    [200, 1],
  )

  // Compare the closest eligible duplicate against SQL. This lab also contains
  // posted vouchers from earlier test runs, which are only read here.
  for (const [id, amount] of [
    [incoming, 125],
    [partial, 41.27],
  ]) {
    const best =
      sql(`select min(abs(j.entry_date-date '${d}')) from journal_entries j join journal_entry_lines l on l.journal_entry_id=j.id
    where j.company_id='${company}' and j.status='posted' and j.entry_date between date '${d}'-7 and date '${d}'+7
    and l.account_number between '1910' and '1949' and l.debit_amount=${amount}
    and coalesce(j.source_type,'') not in ('storno','correction')
    and not exists(select 1 from transactions t where t.journal_entry_id=j.id)
    and not exists(select 1 from invoice_payments i where i.journal_entry_id=j.id)`)
    await get(
      'Dubblettkontroll för ' + amount + ' kr mot SQL inom sju dagar',
      route(id) + '/duplicate-payment-check',
      (r) => {
        const candidate = r.json?.candidate
        return [
          r.http,
          candidate === null,
          candidate?.amount ?? null,
          candidate ? Math.abs(Date.parse(candidate.entry_date) - Date.parse(d)) / 86400000 : null,
        ]
      },
      [200, !best, best ? amount : null, best ? Number(best) : null],
    )
  }
  const automation = route(bank) + '/automation'
  await get(
    'Ny bankrad saknar matchning och tidigare automationsbeslut',
    automation,
    (r) => {
      const a = r.json?.data
      return [
        r.http,
        a?.transaction?.booked,
        a?.decisions?.length,
        a?.pending_operations?.length,
        a?.match_log?.length,
      ]
    },
    [200, false, 0, 0, 0],
  )
  const settings = sql(`select row_to_json(s) from company_automation_settings s where ${scope}`)
  const expected = settings
    ? JSON.parse(settings)
    : {
        bank_transaction_mode: 'suggest',
        min_auto_confidence: 0.95,
        min_suggestion_confidence: 0.7,
        allow_auto_category_booking: false,
      }
  await get(
    'Läs automationsläge och trösklar mot SQL eller standardvärden',
    '/api/automation/settings',
    (r) => {
      const s = r.json?.data
      return [
        r.http,
        s?.bank_transaction_mode === expected.bank_transaction_mode,
        s?.min_auto_confidence,
        s?.min_suggestion_confidence,
        s?.allow_auto_category_booking,
      ]
    },
    [
      200,
      true,
      expected.min_auto_confidence,
      expected.min_suggestion_confidence,
      expected.allow_auto_category_booking,
    ],
  )
  // Preload a trace, not an instruction to run automation.
  const traced = sample('LOG', -23)
  sql(`begin;
  insert into automation_decisions(company_id,transaction_id,decision,confidence,risk_level,reason_codes,status,decided_at)
  select '${company}','${traced}','review',80-i,'normal',array['mapping_requires_review','mapping_rule_match'],'superseded',now()-i*interval '1 minute'
  from generate_series(0,5) as i;
  insert into pending_operations(company_id,user_id,operation_type,title,params,status)
  values('${company}','${owner}','categorize_transaction','${stamp}',jsonb_build_object('transaction_id','${traced}'::text),'rejected');
  insert into payment_match_log(company_id,user_id,transaction_id,action)
  values('${company}','${owner}','${traced}','evaluated');
  commit;`)
  const trail = await get(
    'Historik visar de fem senaste besluten i fallande ordning',
    route(traced) + '/automation',
    (r) => [r.http, r.json?.data?.decisions?.map((x) => x.confidence)],
    [200, [80, 79, 78, 77, 76]],
  )
  const detail = trail?.json?.data
  if (detail) {
    compare(
      'Båda beslutsskälen översätts till svenska',
      detail.decisions?.[0]?.reasons?.map((x) => /granskning|bokföringsregel/.test(x.explanation_sv)),
      [true, true],
    )
    compare(
      'Avvisat förslag och matchlogg tillhör rätt bankrad',
      [
        detail.pending_operations?.length,
        detail.pending_operations?.[0]?.status === 'rejected',
        detail.match_log?.length,
        detail.match_log?.[0]?.action === 'evaluated',
      ],
      [1, true, 1, true],
    )
  }
  await remove(
    'Radering med matchhistorik stoppas med förklaring',
    route(traced),
    (r) => [r.http, r.json?.error?.code === 'TRANSACTION_DELETE_HAS_AUDIT_TRAIL'],
    [409, true],
  )
  compare(
    'SQL bevarar både bankrad och matchhistorik',
    [tx(traced), count('payment_match_log', `transaction_id='${traced}'`)],
    [1, 1],
  )

  const rule = {
    rule_name: stamp,
    rule_type: 'combined',
    description_pattern: '^' + stamp + 'K$',
    priority: 2,
    debit_account: '6110',
    credit_account: '1930',
    amount_min: 125,
    amount_max: 250,
    requires_review: true,
    confidence_score: 0.75,
  }
  await post(
    'Felaktigt kontonummer stoppar konteringsregel',
    mapping,
    { ...rule, debit_account: '61' },
    code,
    400,
  )
  const added = await post(
    'Spara regel för egen köptext och beloppsintervall',
    mapping,
    rule,
    (r) => [r.http, r.json?.data?.priority, r.json?.data?.requires_review],
    [200, 2, true],
  )
  const ruleId = rowId(added)
  if (ruleId) {
    uuid(ruleId)
    compare(
      'SQL sparad intervallregel med båda kontona',
      count(
        'mapping_rules',
        `id='${ruleId}' and ${own} and amount_min=125 and amount_max=250 and is_active and credit_account='1930' and debit_account='6110'`,
      ),
      1,
    )
    await get(
      'Aktiva regler innehåller egen regel och är prioriterade',
      mapping,
      (r) => {
        const rows = r.json?.data
        return [
          r.http,
          rows?.some((x) => x.id === ruleId),
          rows?.every((x, i) => x.is_active && (!i || x.priority >= rows[i - 1].priority)),
        ]
      },
      [200, true, true],
    )
    await post(
      'Sparat köp vid undre beloppsgränsen träffar regeln',
      mapping + '/evaluate',
      { transaction_id: out },
      (r) => {
        const m = r.json?.data
        return [
          r.http,
          m?.rule?.id === ruleId,
          m?.confidence,
          m?.debit_account === '6110',
          m?.credit_account === '1930',
          m?.requires_review,
        ]
      },
      [200, true, 0.75, true, true, true],
    )
    for (const [name, amount, match] of [
      ['Ett öre under', -124.99, false],
      ['På övre gränsen', -250, true],
      ['Ett öre över', -250.01, false],
    ])
      await post(
        name + ' med gemener i köptext',
        mapping + '/evaluate',
        raw((stamp + 'K').toLowerCase(), amount),
        (r) => [r.http, r.json?.data?.rule?.id === ruleId],
        [200, match],
      )
    await post(
      'Återläsning med annan köptext ger ingen träff på regeln',
      mapping + '/evaluate',
      { transaction_id: bank },
      (r) => [r.http, r.json?.data?.rule?.id === ruleId],
      [200, false],
    )
  } else blocked('Regelutvärdering på sparad rad', 'Ingen sparad konteringsregel')
  // The schema explicitly accepts zero for all four fields.
  const zero = await post(
    'Nollvärden för prioritet, säkerhet och beloppsgränser bevaras',
    mapping,
    {
      ...rule,
      rule_name: stamp + 'Z',
      description_pattern: '^' + stamp + 'Z$',
      priority: 0,
      confidence_score: 0,
      amount_min: 0,
      amount_max: 0,
    },
    (r) => {
      const z = r.json?.data
      return [r.http, z?.priority, z?.confidence_score, z?.amount_min, z?.amount_max]
    },
    [200, 0, 0, 0, 0],
  )
  if (rowId(zero)) {
    const id = uuid(rowId(zero))
    compare(
      'SQL sparad nollprioritet, nollsäkerhet och två nollgränser',
      JSON.parse(
        sql(
          `select json_build_array(priority,confidence_score,amount_min,amount_max) from mapping_rules where ${own} and id='${id}'`,
        ),
      ),
      [0, 0, 0, 0],
    )
    await post(
      'Regel med övre gräns noll ska inte föreslås för 125 kr',
      mapping + '/evaluate',
      manual('Z', -125),
      (r) => [r.http, r.json?.data?.rule?.id === id],
      [200, false],
    )
  }
  for (const [title, values, decision] of [
    ['Dator strax under ett halvt prisbasbelopp', { amount_ex_vat: 29599.99 }, 'expense'],
    ['Dator exakt på beloppsgränsen', {}, 'asset'],
    [
      'Sammanhörande inköp prövas med totalvärdet',
      { amount_ex_vat: 12000, natural_bundle_total_ex_vat: 36000 },
      'asset',
    ],
    ['Blandad användning vid låg kostnad', { amount_ex_vat: 1000, private_use_percent: 25 }, 'mixed'],
    ['Privat inköp ger spärrad avdragsrätt', { is_company_purchase: false }, 'private'],
    ['Personbil kräver manuell granskning', { description: 'Personbil' }, 'review_required'],
    ['Fastighetsarbete kräver manuell granskning', { description: 'Takbyte' }, 'review_required'],
  ]) {
    await post(
      title,
      decisions,
      { ...purchase, ...values },
      (r) => {
        const choice = r.json?.data?.decision
        return [
          r.http,
          choice?.decision === decision,
          r.json?.data?.stored_decision_id === null,
          choice?.privatePercentage,
          choice?.deductiblePercentage,
        ]
      },
      [200, true, true, values.private_use_percent ?? (decision === 'private' ? 100 : 0), 0],
    )
  }
  for (const [product, wrong] of [
    ['Mobiltelefon', 'vehicle'],
    ['Taklampa', 'building'],
  ])
    await post(
      product + ' skiljs från fordon och fastighet',
      decisions,
      { ...purchase, amount_ex_vat: 800, description: product },
      (r) => [r.http, r.json?.data?.decision?.suggestedAsset?.category === wrong],
      [200, false],
    )
  const source = { source_type: 'bank_transaction', source_id: out }
  const stored = await post(
    'Spara beslut för privat andel och lägg i granskningskö',
    decisions,
    {
      ...purchase,
      ...source,
      description: 'Kontorsmaterial',
      amount_ex_vat: 100,
      private_use_percent: 25,
      persist: true,
    },
    (r) => [r.http, r.json?.data?.decision?.privatePercentage, Boolean(r.json?.data?.stored_decision_id)],
    [200, 25, true],
  )
  if (stored?.json?.data?.stored_decision_id) {
    const key = uuid(stored.json.data.stored_decision_id)
    const ref = `rule_decision_id='${key}' and source_id='${out}'`
    compare(
      'SQL bekräftar ett delat beslut och en varning i kön',
      [
        count(
          'accounting_rule_decisions',
          `id='${key}' and source_id='${out}' and private_percentage=25 and decision='mixed'`,
        ),
        count('accounting_review_queue', ref + " and severity='warning'"),
      ],
      [1, 1],
    )
    const change = {
      ...source,
      rule_decision_id: key,
      field_name: 'private_percentage',
      old_value: 25,
      new_value: 40,
      risk_level: 'high',
    }
    await post(
      'Manuell högriskändring kräver motivering',
      accounting + '/overrides',
      change,
      (r) => [
        r.http,
        r.json?.error?.code === 'OVERRIDE_REASON_REQUIRED',
        count('accounting_manual_overrides', ref),
      ],
      [422, true, 0],
    )
    await post(
      'Spara motiverad ändring utan att skriva över ursprungsbeslut',
      accounting + '/overrides',
      { ...change, reason: stamp },
      (r) => [r.http, r.json?.data?.new_value],
      [200, 40],
    )
    compare(
      'SQL bekräftar en ändringslogg samt orört beslutsvärde',
      [
        count('accounting_manual_overrides', ref + " and new_value::text='40' and old_value::text='25'"),
        count('accounting_rule_decisions', `id='${key}' and private_percentage=25`),
      ],
      [1, 1],
    )
  }

  const suggest = base + '/suggest-categories'
  await post('Kategoriförslag kräver minst en vald bankrad', suggest, { transaction_ids: [] }, code, 400)
  await post(
    'Förslagslistor för samtliga fem valda bankrader',
    suggest,
    { transaction_ids: ids },
    (r) => [
      r.http,
      ...['suggestions', 'template_suggestions'].map(
        (key) => ids.filter((id) => Array.isArray(r.json?.[key]?.[id])).length,
      ),
    ],
    [200, 5, 5],
  )

  // Only metadata is needed for document links, no storage or OCR.
  function document(suffix) {
    const file = stamp + suffix + '.pdf'
    const doc = uuid(
      sql(`insert into document_attachments(company_id,user_id,storage_path,file_name,sha256_hash)
   values('${company}','${owner}','local/${file}','${file}',replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','')) returning id`),
    )
    const item = uuid(
      sql(
        `insert into invoice_inbox_items(company_id,user_id,document_id,extracted_data) values('${company}','${owner}','${doc}','{"invoice":{"currency":"EUR"}}') returning id`,
      ),
    )
    return { doc, item }
  }
  const first = document('A'),
    second = document('B'),
    third = document('C')
  const inbox = (entry, id) =>
    count(
      'invoice_inbox_items',
      `id='${entry.item}' and document_id='${entry.doc}' and matched_transaction_id ${id ? "='" + uuid(id) + "'" : 'is null'}`,
    )
  const connect = route(out) + '/attach-document'
  await post(
    'Koppla underlag och verifiera båda riktningarna',
    connect,
    { document_id: first.doc },
    (r) => [r.http, tx(out, `document_id='${first.doc}'`), inbox(first, out)],
    [200, 1, 1],
  )
  await remove(
    'Ångra koppling på obokförd bankrad',
    connect,
    (r) => [r.http, r.json?.data?.document_id === null, tx(out, 'document_id is null')],
    [200, true, 1],
  )
  compare('Inkorgspost är åter ledig efter ångrad koppling', [inbox(first, null), inbox(first, out)], [1, 0])
  await post(
    'Koppla samma underlag till annan testbetalning',
    route(partial) + '/attach-document',
    { document_id: first.doc },
    (r) => [r.http, tx(partial, `document_id='${first.doc}'`), inbox(first, partial)],
    [200, 1, 1],
  )
  await post(
    'Byt underlag på bankrad och återläs båda länkar',
    route(partial) + '/attach-document',
    { document_id: second.doc },
    (r) => [
      r.http,
      r.json?.data?.previous_document_id === first.doc,
      tx(partial, `document_id='${second.doc}'`),
      inbox(second, partial),
    ],
    [200, true, 1, 1],
  )
  // The previous document might have an old link from the failed detach.
  // Repeat with a fresh document and the verified two-way link above.
  const fourth = document('D')
  await post(
    'Utbyte av korrekt länkat underlag frigör det förra i inkorgen',
    route(partial) + '/attach-document',
    { document_id: fourth.doc },
    (r) => [
      r.http,
      r.json?.data?.previous_document_id === second.doc,
      tx(partial, `document_id='${fourth.doc}'`),
      inbox(fourth, partial),
      inbox(second, null),
      inbox(second, partial),
    ],
    [200, true, 1, 1, 1, 0],
  )
  const fromDocument = base + '/create-from-document'
  const details = {
    inbox_item_id: third.item,
    amount: -42.5,
    transaction_date: d,
    description: stamp + 'KVITTO',
  }
  const receipt = await post(
    'Skapa manuell transaktion från valutaunderlag',
    fromDocument,
    details,
    (r) => [r.http, r.json?.data?.document_id === third.doc, r.json?.data?.inbox_item_id === third.item],
    [200, true, true],
  )
  if (receipt?.json?.data?.transaction_id) {
    const id = uuid(receipt.json.data.transaction_id)
    compare(
      'SQL kvittot, datum, valuta och belopp lagrades på obokförd rad',
      [
        inbox(third, id),
        tx(
          id,
          `date='${d}' and currency='EUR' and amount=-42.5 and document_id='${third.doc}' and journal_entry_id is null`,
        ),
      ],
      [1, 1],
    )
    await post(
      'Samma kvitto kan inte skapa ytterligare en bankrad',
      fromDocument,
      details,
      (r) => [r.http, count('transactions', `document_id='${third.doc}'`)],
      [409, 1],
    )
    await remove(
      'Ta bort underlag från manuellt registrerad transaktion',
      route(id) + '/attach-document',
      (r) => [r.http, tx(id, 'document_id is null')],
      [200, 1],
    )
    if (tx(id, 'document_id is null') === 1) {
      await post(
        'Återanvänd frigjort kvitto efter bortkoppling',
        fromDocument,
        details,
        (r) => [r.http, count('transactions', `document_id='${third.doc}'`)],
        [200, 1],
      )
    }
  }
  // Isolated fixture documents. They are never issued through an application action.
  // Use the same currency on both sides so customer preview never calls Riksbanken.
  const buyer = uuid(
    sql(
      `insert into customers(company_id,user_id,name) values('${company}','${owner}','${stamp}') returning id`,
    ),
  )
  const seller = uuid(
    sql(
      `insert into suppliers(company_id,user_id,name) values('${company}','${owner}','${stamp}') returning id`,
    ),
  )
  const sale = uuid(
    sql(`insert into invoices(company_id,user_id,customer_id,invoice_number,status,invoice_date,due_date,currency,subtotal,vat_amount,total,total_sek,remaining_amount)
 values('${company}','${owner}','${buyer}','${stamp}','sent','2026-04-01','2026-04-30','SEK',100,25,125,125,125) returning id`),
  )
  function bill(currency, rate) {
    return uuid(
      sql(`insert into supplier_invoices(company_id,user_id,supplier_id,arrival_number,supplier_invoice_number,invoice_date,due_date,currency,exchange_rate,subtotal,vat_amount,total,total_sek,remaining_amount)
    select '${company}','${owner}','${seller}',coalesce(max(arrival_number),0)+1,'${stamp}${currency}','2026-04-01','2026-04-30','${currency}',${rate},100,25,125,125*${rate},125 from supplier_invoices where ${scope} returning id`),
    )
  }
  const sek = bill('SEK', 1)
  const eur = bill('EUR', 11)
  const supplierPreview = (payment, invoice) =>
    route(payment) + '/match-supplier-invoice/preview?supplier_invoice_id=' + invoice
  const salePreview = (payment) => route(payment) + '/match-invoice/preview?invoice_id=' + sale
  const debit = (r, acct) => money(r, 'debit', acct)
  const credit = (r, acct) => money(r, 'credit', acct)
  const sums = (r) => [balance(r, 'debit'), balance(r, 'credit')]
  if (sql(`select accounting_method from company_settings where ${scope}`) === 'accrual') {
    for (const [name, id, amount, full] of [
      ['Full inbetalning', incoming, 125, true],
      ['Delbetalning med ören', partial, 41.27, false],
    ]) {
      await get(
        name + ' mot kundfaktura ger balanserade rader',
        salePreview(id),
        (r) => [
          r.http,
          r.json?.is_fully_paid,
          r.json?.fx_conversion?.required,
          debit(r, '1930'),
          credit(r, '1510'),
          ...sums(r),
        ],
        [200, full, false, amount, amount, amount, amount],
      )
    }
    for (const [name, id, invoice, sekAmount] of [
      ['SEK', out, sek, 125],
      ['EUR med lagrad kurs 11', foreign, eur, 1375],
    ]) {
      await get(
        'Leverantörsbetalning i ' + name + ' visar korrekta belopp i kronor',
        supplierPreview(id, invoice),
        (r) => [r.http, debit(r, '2440'), credit(r, '1930'), ...sums(r)],
        [200, sekAmount, sekAmount, sekAmount, sekAmount],
      )
    }
    compare(
      'SQL bank, faktura och kurs ger samma förväntade SEK-belopp',
      [
        tx(foreign, "currency='EUR' and amount=-125 and exchange_rate=11 and amount_sek=-1375"),
        count(
          'supplier_invoices',
          `id='${eur}' and currency='EUR' and total=125 and exchange_rate=11 and total_sek=1375`,
        ),
      ],
      [1, 1],
    )
    compare(
      'SQL förhandsvisningarna saknar bokningar, betalningar och transaktionslänkar',
      [
        count(
          'invoices',
          `id='${sale}' and remaining_amount=125 and payment_journal_entry_id is null and journal_entry_id is null`,
        ),
        count(
          'supplier_invoices',
          `id in ('${eur}','${sek}') and remaining_amount=125 and payment_journal_entry_id is null and transaction_id is null and registration_journal_entry_id is null`,
        ),
        ids.filter((id) =>
          tx(id, 'journal_entry_id is null and invoice_id is null and supplier_invoice_id is null'),
        ).length,
      ],
      [1, 2, ids.length],
    )
  } else blocked('Förhandsvisningar enligt faktureringsmetoden', 'Annan metod vald i testbolaget')
  // Unbooked, newly created staging rows. Keep the trace and review records intact.
  await remove('Radera egen obokförd bankrad', route(bank), (r) => [r.http, r.json?.success, tx(bank)], [
    200,
    true,
    0,
  ])
  await remove(
    'Upprepad radering ger saknad rad',
    route(bank),
    (r) => [r.http, r.json?.error?.code === 'TRANSACTION_NOT_FOUND'],
    [404, true],
  )
  await get('Historik efter borttagning ger saknad rad', automation, code, 404)
  await selection(
    'Omladdad lista saknar raderad betalning',
    '&unmatched=true',
    ids.filter((id) => id !== bank),
  )
})
