// Disposable Nordklart lab only. All vouchers go through the ordinary application.
// Restrict every mutation to the transactions, invoices and counterparties created here.
import { randomInt, randomUUID } from 'node:crypto'
import { suite, sql, fixture, uuid, origin } from './suite.mjs'
import { launch, context } from '../ui/lab.mjs'
const { owner, company } = fixture
const stamp = 'BANKLAB' + randomUUID().replaceAll('-', '').slice(0, 12)
const scope = `company_id='${company}'`
const tag = randomInt(61000, 89000)
const api = '/api/transactions'
const je = '/api/bookkeeping/journal-entries'
const rec = '/api/reconciliation/bank'
const bulk = api + '/bulk-book'
const path = (tx, action) => api + '/' + uuid(tx.id) + '/' + action
const code = (r) => r.http
const success = (r) => [r.http, r.json?.success]
const count = (table, where) => Number(sql(`select count(*) from ${table} where ${scope} and (${where})`))
const byId = (id) => `id='${uuid(id)}'`
const posts = (where) => count('journal_entries', "status='posted' and " + where)
const txState = (tx, where) => count('transactions', byId(tx.id) + ' and ' + where)
const linked = (tx, id) => txState(tx, `journal_entry_id='${uuid(id)}' and is_business`)
const free = (tx) => txState(tx, 'journal_entry_id is null and is_business is null')
const dates =
  sql(`select d::date from generate_series(date '2026-02-01',date '2026-11-30',interval '1 day') as d
 where not exists(select 1 from transactions where ${scope} and date=d::date)
 and not exists(select 1 from journal_entries where ${scope} and entry_date=d::date)
 order by random() limit 16`).split('\n')
if (dates.length < 16 || dates.some((d) => !/^2026-\d\d-\d\d$/.test(d)))
  throw Error('Missing isolated lab dates')
const period = uuid(
  sql(
    `select id from fiscal_periods where ${scope} and period_start='2026-01-01' and period_end='2026-12-31' and not is_closed and locked_at is null and not ledger_locked`,
  ),
)
const pair = (dr, cr, amount) => [
  { account_number: dr, debit_amount: amount, credit_amount: 0 },
  { account_number: cr, debit_amount: 0, credit_amount: amount },
]
const book = (date, description, lines) => ({
  fiscal_period_id: period,
  entry_date: date,
  description,
  lines,
})
const query = (d) => '?date_from=' + d + '&date_to=' + d + '&account_number=1930'
const total = (id, account) =>
  Number(
    sql(
      `select coalesce(sum(l.debit_amount-l.credit_amount),0) from journal_entries j join journal_entry_lines l on l.journal_entry_id=j.id where j.company_id='${company}' and j.id='${uuid(id)}' and j.status='posted' and l.account_number='${account}'`,
    ),
  )
const posted = (id) => posts(byId(id)) === 1
const aggregate = (id) =>
  JSON.parse(
    sql(
      `select json_build_array(j.status='posted',j.voucher_number>0,count(l.id),sum(l.debit_amount),sum(l.credit_amount)) from journal_entries j join journal_entry_lines l on l.journal_entry_id=j.id where j.company_id='${company}' and j.id='${uuid(id)}' group by j.id`,
    ),
  )
const list = (ids) => ids.map((id) => "'" + uuid(id) + "'").join(',')
const allocated = (tx, id) =>
  count(
    'transaction_voucher_links',
    `journal_entry_id='${uuid(id)}' and transaction_id='${tx.id}' and allocated_amount=${tx.amount} and role='bank_line'`,
  )
const headof = (r) => r?.json?.journal_entry_id ?? r?.json?.data?.journal_entry_id
await suite('banking', async ({ check, compare, blocked }) => {
  const post = (title, url, payload, extract = code, expected = 200) =>
    check(title, url, 'POST', payload, extract, expected)
  const get = (title, url, extract, expected) => check(title, url, 'GET', undefined, extract, expected)
  async function step(title, fn) {
    try {
      await fn()
    } catch (e) {
      blocked(title, e.name === 'TimeoutError' ? 'Kontroll i webbläsaren tog för lång tid' : e.name)
    }
  }
  async function create(name, slot, amount) {
    const date = dates[slot],
      description = stamp + ' ' + name
    const r = await post(
      'Ny bankrad för ' + name,
      api,
      { description, date, amount, currency: 'SEK' },
      (r) => [r.http, r.json?.data?.amount, r.json?.data?.date === date],
      [201, amount, true],
    )
    const id = uuid(r?.json?.data?.id)
    const tx = { id, date, description, amount }
    if (
      !txState(
        tx,
        `description='${description}' and amount=${amount} and date='${date}' and user_id='${owner}' and journal_entry_id is null`,
      )
    )
      throw Error('Missing test fixture')
    return tx
  }
  async function manual(name, date, dr, cr, amount) {
    const r = await post(
      'Bokför manuellt för ' + name,
      je,
      book(date, stamp + ' ' + name, pair(dr, cr, amount)),
      (r) => [r.http, r.json?.data?.status === 'posted'],
      [200, true],
    )
    const id = uuid(r?.json?.data?.id)
    if (!posts(byId(id) + ` and description like '${stamp}%'`)) throw Error('Missing voucher')
    verify(name, id, dr, cr, amount)
    return id
  }
  function verify(label, id, dr, cr, amount, n = 2) {
    compare(
      'SQL verifikation för ' + label + ' med balans och rätt konton',
      [...aggregate(id), total(id, dr), total(id, cr)],
      [true, true, n, amount, amount, amount, -amount],
    )
  }
  async function state(label, txs, ids) {
    const d = txs[0].date
    const own = txs.map((t) => t.id)
    if (
      count('transactions', `date='${d}' and id not in (${list(own)})`) ||
      posts(`entry_date='${d}' and id not in (${list(ids)})`)
    ) {
      blocked('Avstämning ' + label, 'Andra rader finns samma dag')
      return
    }
    const bank = Number(sql(`select sum(amount) from transactions where ${scope} and id in (${list(own)})`))
    const gl = Number(
      sql(
        `select sum(debit_amount-credit_amount) from journal_entries j join journal_entry_lines l on l.journal_entry_id=j.id where j.company_id='${company}' and j.id in (${list(ids)}) and j.status='posted' and l.account_number='1930'`,
      ),
    )
    compare('SQL bank och huvudbok för ' + label, gl, bank)
    await get(
      'Avstämningsstatus för ' + label,
      rec + '/status' + query(d),
      (r) => {
        const s = r.json?.data
        return [
          r.http,
          s?.bank_transaction_total,
          s?.gl_1930_period_movement,
          s?.difference,
          s?.matched_count,
          s?.unmatched_transaction_count,
          s?.unmatched_gl_line_count,
          s?.is_reconciled,
        ]
      },
      [200, bank, gl, 0, own.length, 0, 0, true],
    )
    for (const [filter, want] of [
      ['unmatched', 0],
      ['reconciled', own.length],
    ]) {
      await get(
        (want ? 'Avstämda' : 'Öppna') + ' bankrader för ' + label,
        api + query(d) + '&' + filter + '=true',
        (r) => [r.http, r.json?.data?.filter((t) => own.includes(t.id)).length],
        [200, want],
      )
    }
  }
  await step('Enskild direktbokning', async () => {
    const cost = tag + 11.25
    const tx = await create('enskilt inköp', 0, -cost)
    await post(
      'Ångra före bokföring lämnar obokförd rad orörd',
      path(tx, 'uncategorize'),
      {},
      (r) => [r.http, free(tx)],
      [400, 1],
    )
    const payload = book(tx.date, tx.description, pair('6110', '1930', cost))
    const r = await post('Direktbokför köp med ören', path(tx, 'book'), payload, success, [200, true])
    const id = uuid(headof(r))
    verify('direktbokning', id, '6110', '1930', cost)
    compare(
      'SQL rätt bankrad och ursprung i verifikation',
      [linked(tx, id), posts(byId(id) + ` and source_id='${tx.id}' and source_type='bank_transaction'`)],
      [1, 1],
    )
    await post(
      'Samma direktbokning igen stoppas',
      path(tx, 'book'),
      payload,
      (r) => [r.http, posts(`source_id='${tx.id}'`)],
      [409, 1],
    )
    await post(
      'Avstämning kan inte bryta en direktbokning',
      rec + '/unlink',
      { transaction_id: tx.id },
      (r) => [r.http, linked(tx, id)],
      [400, 1],
    )
    await state('enskild direktbokning', [tx], [id])
  })
  await step('Kategorisering', async () => {
    const tx = await create('kontorsinköp', 1, -(tag + 12.37))
    const data = {
      is_business: true,
      category: 'expense_office',
      account_override: '6110',
      vat_treatment: 'exempt',
    }
    const r = await post(
      'Kategorisera kontorsinköp utan moms',
      path(tx, 'categorize'),
      data,
      (r) => [r.http, r.json?.journal_entry_created, r.json?.journal_entry_error === null],
      [200, true, true],
    )
    const id = uuid(headof(r))
    verify('kategorisering', id, '6110', '1930', -tx.amount)
    await post(
      'Samma kategori igen återanvänder verifikationen',
      path(tx, 'categorize'),
      data,
      (r) => [r.http, headof(r) === id, r.json?.already_had_journal_entry, r.json?.journal_entry_created],
      [200, true, true, false],
    )
    compare(
      'SQL kategorin lagrad en gång och rätt länk',
      [linked(tx, id), txState(tx, "category='expense_office'"), posts(`source_id='${tx.id}'`)],
      [1, 1, 1],
    )
    await state('kategorisering', [tx], [id])
  })
  await step('Manuell bankavstämning', async () => {
    const tx = await create('avstämning', 2, tag + 13.19)
    const id = await manual('avstämning', tx.date, '1930', '3001', tx.amount)
    const params = { transaction_id: tx.id, journal_entry_id: id, account_number: '1930' }
    const candidates = rec + '/unmatched-entries' + query(tx.date) + '&transaction_id=' + tx.id
    await get(
      'Belopp och datum ger rätt förslag i avstämningen',
      candidates,
      (r) => [r.http, r.json?.data?.[0]?.journal_entry_id === id, r.json?.data?.[0]?.confidence > 0],
      [200, true, true],
    )
    const options = { date_from: tx.date, date_to: tx.date, account_number: '1930', dry_run: true }
    await post(
      'Förhandsgranska avstämning utan att länka',
      rec + '/run',
      options,
      (r) => {
        const a = r.json?.data
        return [
          r.http,
          a?.dry_run,
          a?.applied,
          a?.matches?.some((x) => x.transaction_id === tx.id && x.journal_entry_id === id),
          free(tx),
        ]
      },
      [200, true, 0, true, 1],
    )
    await post(
      'Koppla manuellt mot vald verifikation',
      rec + '/link',
      params,
      (r) => [r.http, r.json?.data?.success, linked(tx, id), txState(tx, "reconciliation_method='manual'")],
      [200, true, 1, 1],
    )
    await get(
      'Kopplad verifikation försvinner bland förslagen',
      candidates,
      (r) => [r.http, r.json?.data?.filter((x) => x.journal_entry_id === id).length],
      [200, 0],
    )
    await get(
      'Visa redan matchade visar en kopplad bankrad',
      candidates + '&include_matched=true',
      (r) => [r.http, r.json?.data?.find((x) => x.journal_entry_id === id)?.linked_transaction_count],
      [200, 1],
    )
    await post(
      'Ångra manuell avstämning utan att ändra verifikation',
      rec + '/unlink',
      { transaction_id: tx.id },
      (r) => [r.http, free(tx), posted(id)],
      [200, 1, true],
    )
    await get(
      'Dubblettkontroll hittar den egna frikopplade verifikationen',
      path(tx, 'duplicate-payment-check'),
      (r) => [r.http, r.json?.candidate?.journal_entry_id === id, r.json?.candidate?.amount],
      [200, true, tx.amount],
    )
    await post(
      'Länka genom dubblettdialogens befintliga verifikation',
      path(tx, 'link-journal-entry'),
      { journal_entry_id: id },
      (r) => [r.http, headof(r) === id, linked(tx, id)],
      [200, true, 1],
    )
    await post(
      'Samma koppling igen avvisas',
      path(tx, 'link-journal-entry'),
      { journal_entry_id: id },
      code,
      400,
    )
    await state('återkopplat underlag', [tx], [id])
  })
  async function history(txs, id) {
    const browser = await launch()
    try {
      const ctx = await context(browser, 'owner', 1440)
      const page = await ctx.newPage()
      await page.goto(origin + '/transactions', { waitUntil: 'domcontentloaded' })
      const main = page.locator('main')
      await main
        .getByRole('button', { name: /^Att bokföra|^Alla transaktioner$/ })
        .first()
        .click()
      await page.getByRole('menuitemradio', { name: 'Alla transaktioner' }).click()
      await main.getByPlaceholder('Sök transaktioner…').fill(stamp + ' samling')
      const rows = txs.map((tx) => main.locator('[data-tx-id="' + tx.id + '"]'))
      await rows[0].waitFor()
      await main.getByRole('tab', { name: 'Företag', exact: true }).click()
      for (const row of rows) await row.waitFor()
      compare(
        'Klicka Alla transaktioner, sök och filtrera Företag',
        await main.locator('[data-tx-id]:visible').count(),
        2,
      )
      const tally = async (selector) =>
        (
          await Promise.all(rows.map((row) => selector(row).filter({ visible: true }).first().isVisible()))
        ).filter(Boolean).length
      const bookButton = (row) => row.getByRole('button', { name: 'Bokför', exact: true })
      const checkHistory = async (title) =>
        compare(
          title,
          [
            await tally((row) => row.getByText('Bokförd', { exact: true })),
            await tally((row) => row.getByText('Ej bokförd', { exact: true })),
            await tally((row) => row.locator('a[href="/bookkeeping/' + id + '"]')),
            await tally(bookButton),
          ],
          [2, 0, 2, 0],
        )
      await checkHistory('Historik visar två bokförda rader med länk och utan ny bokföringsknapp')
      await page.setViewportSize({ width: 390, height: 844 })
      await checkHistory('Mobil historik visar samma verifikationslänkar och status')
      await page.setViewportSize({ width: 1440, height: 900 })
      if (await bookButton(rows[0]).isVisible()) {
        await bookButton(rows[0]).click()
        const dialog = page.getByRole('dialog').last()
        const shown = await dialog.waitFor({ timeout: 3000 }).then(
          () => true,
          () => false,
        )
        compare('Redan samlingsbokförd rad öppnar inte ett nytt bokföringsformulär', shown, false)
        if (shown) await page.keyboard.press('Escape')
      }
    } finally {
      await browser.close()
    }
  }
  let grouped
  await step('Manuell samlingsbokning', async () => {
    const a = await create('samling A', 3, -(tag + 21.33))
    const b = await create('samling B', 3, -(tag + 22.67))
    const amount = tag * 2 + 44
    const body = {
      tx_ids: [a.id, b.id],
      entry_description: stamp + ' grupp',
      manual_lines: pair('6110', '1930', amount),
    }
    await post(
      'Samlingsbokning avvisar balanserade rader med fel banksumma',
      bulk,
      { ...body, manual_lines: pair('6110', '1930', amount + 1) },
      (r) => [r.http, free(a), free(b), posts(`description='${stamp} grupp'`)],
      [400, 1, 1, 0],
    )
    const r = await post(
      'Samla två inköp på ny verifikation',
      bulk,
      body,
      (r) => [
        r.http,
        r.json?.data?.linked_tx_count,
        r.json?.data?.tx_sum,
        r.json?.data?.mode === 'create_new',
      ],
      [200, 2, -amount, true],
    )
    const id = uuid(headof(r))
    verify('ny samlingsverifikation', id, '6110', '1930', amount)
    const links = [allocated(a, id), allocated(b, id)]
    compare('SQL båda belopp fördelade till rätt enskild bankrad', links, [1, 1])
    await post(
      'Upprepad samlingsbokning avvisas utan ny verifikation',
      bulk,
      body,
      (r) => [r.http, posts(`description='${stamp} grupp'`)],
      [409, 1],
    )
    await state('ny samlingsverifikation', [a, b], [id])
    if (links.every((n) => n === 1) && posted(id)) grouped = { a, b, id }
  })
  await step('Samlingslänk till befintlig verifikation', async () => {
    const a = await create('samlad intäkt A', 4, tag + 24.14)
    const b = await create('samlad intäkt B', 4, tag + 25.86)
    const sum = tag * 2 + 50
    const id = await manual('samlad intäkt', a.date, '1930', '3001', sum)
    const body = { tx_ids: [a.id, b.id], existing_journal_entry_id: id }
    await post(
      'Koppla två inbetalningar till samma existerande verifikation',
      bulk,
      body,
      (r) => [r.http, headof(r) === id, r.json?.data?.mode === 'link_existing', r.json?.data?.tx_sum],
      [200, true, true, sum],
    )
    compare(
      'SQL båda andelarna tillhör ett enda tidigare verifikat',
      [allocated(a, id), allocated(b, id), posts(`description='${stamp} samlad intäkt'`)],
      [1, 1, 1],
    )
    await state('samlingslänk till befintlig verifikation', [a, b], [id])
  })
  if (grouped) {
    const { a, b, id } = grouped
    await step('Webbkontroller för samlingsverifikation', () => history([a, b], id))
    const body = book(a.date, a.description, pair('6110', '1930', -a.amount))
    await post('Direktbokning stoppar redan gruppbokförd bankrad', path(a, 'book'), body, code, 409)
    compare(
      'SQL en bankrad ingår bara i en bokförd verifikation efter nytt försök',
      Number(
        sql(
          `select count(distinct j.id) from journal_entries j where j.company_id='${company}' and j.status='posted' and (j.source_id='${a.id}' or j.id='${id}')`,
        ),
      ),
      1,
    )
    await post(
      'Kategorisering skapar ingen ny verifikation för rad i grupp',
      path(b, 'categorize'),
      { is_business: true, category: 'expense_office', account_override: '6110', vat_treatment: 'exempt' },
      (r) => [
        r.http === 409 || (r.http === 200 && r.json?.journal_entry_created === false),
        posts(`source_id='${b.id}'`),
      ],
      [true, 0],
    )
    compare(
      'SQL gruppens bankbelopp motsvarar fortfarande huvudboken efter omförsök',
      Number(
        sql(
          `select sum(l.debit_amount-l.credit_amount) from journal_entries j join journal_entry_lines l on l.journal_entry_id=j.id where j.company_id='${company}' and j.status='posted' and l.account_number='1930' and (j.id='${id}' or j.source_id in ('${a.id}','${b.id}'))`,
        ),
      ),
      -(tag * 2 + 44),
    )
  }
  await step('Beloppskontroll av enskild bankrad', async () => {
    const tx = await create('beloppskontroll', 5, -(tag + 41))
    const payload = book(tx.date, tx.description, pair('6110', '1930', -tx.amount + 1))
    await post(
      'Enskilt köp kan inte markeras avstämt med en krona för stort bankbelopp',
      path(tx, 'book'),
      payload,
      (r) => [r.http >= 400 && r.http < 500, free(tx), posts(`source_id='${tx.id}'`)],
      [true, 1, 0],
    )
    compare(
      'SQL eventuell bankrad i verifikation avviker inte från köpet',
      Number(
        sql(
          `select count(*) from journal_entries j join journal_entry_lines l on l.journal_entry_id=j.id where j.company_id='${company}' and j.status='posted' and j.source_id='${tx.id}' and l.account_number='1930' and l.debit_amount-l.credit_amount<>${tx.amount}`,
        ),
      ),
      0,
    )
  })
  // Local synthetic invoicing records only. Use separate, ordinary app postings
  // for the original receivables and payables, then test the payment legs.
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
  const settled = []
  let number = 0
  async function invoice(label, slot, amount, supplier = false) {
    const d = dates[slot],
      num = stamp + ++number
    const registration = await manual(
      label + ' före betalning',
      d,
      supplier ? '6110' : '1510',
      supplier ? '2440' : '3001',
      amount,
    )
    const id = uuid(
      supplier
        ? sql(`insert into supplier_invoices(company_id,user_id,supplier_id,arrival_number,supplier_invoice_number,invoice_date,due_date,currency,subtotal,subtotal_sek,vat_amount,total,total_sek,paid_amount,remaining_amount,registration_journal_entry_id)
    select '${company}','${owner}','${seller}',coalesce(max(arrival_number),0)+1,'${num}','${d}',date '${d}'+30,'SEK',${amount},${amount},0,${amount},${amount},0,${amount},'${registration}' from supplier_invoices where ${scope} returning id`)
        : sql(`insert into invoices(company_id,user_id,customer_id,invoice_number,status,invoice_date,due_date,currency,subtotal,subtotal_sek,vat_amount,total,total_sek,paid_amount,remaining_amount,journal_entry_id)
    values('${company}','${owner}','${buyer}','${num}','sent','${d}',date '${d}'+30,'SEK',${amount},${amount},0,${amount},${amount},0,${amount},'${registration}') returning id`),
    )
    return {
      id,
      supplier,
      amount,
      registration,
      table: supplier ? 'supplier_invoices' : 'invoices',
      payments: supplier ? 'supplier_invoice_payments' : 'invoice_payments',
      fk: supplier ? 'supplier_invoice_id' : 'invoice_id',
    }
  }
  const payCount = (inv, tx, filter = 'true') =>
    count(inv.payments, `${inv.fk}='${inv.id}' and transaction_id='${tx.id}' and ${filter}`)
  const invState = (inv, paid, remaining) =>
    count(
      inv.table,
      `id='${inv.id}' and status='${remaining ? 'partially_paid' : 'paid'}' and paid_amount=${paid} and remaining_amount=${remaining}`,
    )
  async function settle(title, inv, tx, paid, remaining) {
    const endpoint = path(tx, inv.supplier ? 'match-supplier-invoice' : 'match-invoice')
    const amount = Math.abs(tx.amount)
    const body = { [inv.fk]: inv.id }
    const dr = inv.supplier ? '2440' : '1930',
      cr = inv.supplier ? '1930' : '1510'
    await get(
      'Förhandsvisning för ' + title,
      endpoint + '/preview?' + inv.fk + '=' + inv.id,
      (r) => {
        const lines = r.json?.lines
        return [
          r.http,
          lines?.find((l) => l.account_number === dr)?.debit_amount,
          lines?.find((l) => l.account_number === cr)?.credit_amount,
          payCount(inv, tx),
        ]
      },
      [200, amount, amount, 0],
    )
    const result = await post(
      'Matcha ' + title,
      endpoint,
      body,
      (r) => [
        r.http,
        r.json?.success,
        r.json?.invoice_status === (remaining ? 'partially_paid' : 'paid'),
        r.json?.paid_amount,
        r.json?.remaining_amount,
      ],
      [200, true, true, paid, remaining],
    )
    const id = headof(result)
    if (!id) {
      compare('SQL ingen delvis genomförd matchning för ' + title, [payCount(inv, tx), free(tx)], [0, 1])
      return null
    }
    verify(title, uuid(id), dr, cr, amount)
    settled.push({ tx, id })
    compare(
      'SQL bank, betalning och fakturastatus för ' + title,
      [
        txState(tx, `journal_entry_id='${id}'`),
        txState(tx, `${inv.fk}='${inv.id}'`),
        payCount(inv, tx, `amount=${amount} and journal_entry_id='${id}'`),
        invState(inv, paid, remaining),
      ],
      [1, 1, 1, 1],
    )
    compare(
      'SQL företagsstatus efter ' + title,
      [txState(tx, 'is_business'), txState(tx, 'is_business is null')],
      [1, 0],
    )
    await post(
      'Samma betalning igen för ' + title,
      endpoint,
      body,
      (r) => [r.http, headof(r) === id, payCount(inv, tx), invState(inv, paid, remaining)],
      [200, true, 1, 1],
    )
    return id
  }
  await step('Kundfaktura med delbetalning', async () => {
    const slot = 6,
      full = tag + 452
    const inv = await invoice('kundfaktura', slot, full)
    const first = await create('kundens delbetalning', slot, tag + 101.45)
    const last = await create('kundens slutbetalning', slot, 350.55)
    const one = await settle('kundens delbetalning', inv, first, first.amount, last.amount)
    if (!one || !invState(inv, first.amount, last.amount))
      return blocked('Kundens slutbetalning', 'Delbetalning saknas')
    const two = await settle('kundens slutbetalning', inv, last, full, 0)
    if (two) {
      compare(
        'SQL kundfordran helt reglerad',
        Number(
          sql(
            `select sum(l.debit_amount-l.credit_amount) from journal_entries j join journal_entry_lines l on l.journal_entry_id=j.id where j.company_id='${company}' and j.id in (${list([inv.registration, one, two])}) and j.status='posted' and l.account_number='1510'`,
          ),
        ),
        0,
      )
      await state('kundens två betalningar', [first, last], [one, two, inv.registration])
    }
  })
  await step('Betalning av leverantörsfaktura', async () => {
    const slot = 7,
      amount = tag + 131
    const inv = await invoice('leverantörsfaktura', slot, amount, true)
    const tx = await create('leverantörsbetalning', slot, -amount)
    const id = await settle('leverantörsbetalning', inv, tx, amount, 0)
    if (id) {
      compare('SQL leverantörsskuld helt reglerad', total(inv.registration, '2440') + total(id, '2440'), 0)
      await state('leverantörsbetalning', [tx], [id, inv.registration])
    }
  })
  for (const supplier of [false, true]) {
    const slot = supplier ? 10 : 8
    const side = supplier ? 'leverantörsfakturor' : 'kundfakturor'
    await step('Fördela på två ' + side, async () => {
      const a = await invoice('första av två ' + side, slot, tag + 201 + slot, supplier)
      const b = await invoice('andra av två ' + side, slot, tag + 236 + slot, supplier)
      const sum = a.amount + b.amount
      const tx = await create('fördelning på två ' + side, slot, supplier ? -sum : sum)
      const url = path(tx, 'match-batch')
      const allocations = [a, b].map((inv) => ({
        kind: supplier ? 'supplier_invoice' : 'customer_invoice',
        [inv.fk]: inv.id,
        amount: inv.amount,
      }))
      const short = { allocations: [allocations[0], { ...allocations[1], amount: b.amount - 1 }] }
      await post(
        'En krona saknas i fördelningen på ' + side,
        url,
        short,
        (r) => [r.http, free(tx), payCount(a, tx), payCount(b, tx)],
        [400, 1, 0, 0],
      )
      const match = await post(
        'Fördela hela bankraden på två ' + side,
        url,
        { allocations },
        (r) => [
          r.http,
          r.json?.data?.total_allocated,
          r.json?.data?.leftover,
          r.json?.data?.allocations?.length,
        ],
        [200, sum, 0, 2],
      )
      const id = headof(match)
      if (!id) {
        compare(
          'SQL noll betalningar efter avvisad fördelning på ' + side,
          [free(tx), payCount(a, tx), payCount(b, tx)],
          [1, 0, 0],
        )
        return
      }
      verify(
        'samlingsbetalning av ' + side,
        id,
        supplier ? '2440' : '1930',
        supplier ? '1930' : '1510',
        sum,
        3,
      )
      compare(
        'SQL banklänk och två betalningar på ' + side,
        [
          linked(tx, id),
          ...[a, b].map((inv) => payCount(inv, tx, `journal_entry_id='${id}' and amount=${inv.amount}`)),
          invState(a, a.amount, 0),
          invState(b, b.amount, 0),
        ],
        [1, 1, 1, 1, 1],
      )
      await post(
        'Upprepad fördelning på ' + side + ' stoppas',
        url,
        { allocations },
        (r) => [r.http, payCount(a, tx), payCount(b, tx)],
        [409, 1, 1],
      )
      await state('fördelning på två ' + side, [tx], [id, a.registration, b.registration])
    })
  }

  if (settled.length > 0)
    await step('Betalda fakturor i transaktionsvyn efter omladdning', async () => {
      const browser = await launch()
      try {
        const ctx = await context(browser, 'owner', 1440)
        const page = await ctx.newPage()
        await page.goto(origin + '/transactions', { waitUntil: 'domcontentloaded' })
        const main = page.locator('main')
        const toggle = main.getByRole('button', { name: /^Att bokföra|^Alla transaktioner$/ }).first()
        await toggle.click()
        await page.getByRole('menuitemradio', { name: 'Alla transaktioner' }).click()
        const row = (tx) => main.locator('[data-tx-id="' + tx.id + '"]')
        for (const { tx } of settled) await row(tx).waitFor()
        const voucherLinks = await Promise.all(
          settled.map(({ tx, id }) =>
            row(tx)
              .locator('a[href="/bookkeeping/' + id + '"]')
              .isVisible(),
          ),
        )
        compare(
          'Alla betalningsrader visar verifikationslänk i historik',
          voucherLinks.filter(Boolean).length,
          settled.length,
        )
        await toggle.click()
        await page.getByRole('menuitemradio', { name: /^Att bokföra/ }).click()
        await main.getByRole('tab', { name: 'Företag', exact: true }).waitFor({ state: 'hidden' })
        await main.getByPlaceholder('Sök transaktioner…').fill(stamp)
        await page.waitForTimeout(500)
        const visible = await Promise.all(settled.map(({ tx }) => row(tx).isVisible()))
        compare(
          'Betalningsrader för bokförda fakturor ska inte återkomma i Att bokföra',
          visible.filter(Boolean).length,
          0,
        )
      } finally {
        await browser.close()
      }
    })
})
