// Disposable company only. All vouchers including the historical mismatch use the app.
// Synthetic invoice, payment and transaction fixtures represent previously imported data.
import { randomUUID } from 'node:crypto'
import { suite, sql, uuid, origin } from './suite.mjs'
import { makeK2 } from './k2lab.mjs'
import { launch, context } from '../ui/lab.mjs'
const { actor, owner, company, where } = await makeK2('labbatchbook', '556077')
const entry = '/api/bookkeeping/journal-entries',
  rec = '/api/reconciliation/bank',
  mark = rec + '/mark-opening-balance',
  txs = '/api/transactions',
  batch = txs + '/batch-match-invoices',
  fix = '/api/bookkeeping/fix-cash-mismatch'
const year = new Date().getUTCFullYear()
const day = (md) => year + '-' + md
const data = (r) => r?.json?.data
const code = (r) => r.http
const count = (table, filter = 'true') =>
  Number(sql('select count(*) from ' + table + ' where ' + where + ' and (' + filter + ')'))
const nums = (q) => sql(q).split('|').map(Number)
const by = (id) => "id='" + uuid(id) + "'"
const acct = (account_number, debit_amount = 0, credit_amount = 0) => ({
  account_number,
  debit_amount,
  credit_amount,
})
const sums = (accounts, filter = 'true') =>
  nums(
    'select ' +
      accounts
        .map((n) => "coalesce(sum(debit_amount-credit_amount) filter(where account_number='" + n + "'),0)")
        .join(',') +
      ' from journal_entry_lines where journal_entry_id in(select id from journal_entries where ' +
      where +
      " and status in('posted','reversed') and (" +
      filter +
      '))',
  )
const customer = uuid(
  sql(
    "insert into customers(company_id,user_id,name,customer_type) values('" +
      company +
      "','" +
      owner +
      "','Labkund','swedish_business') returning id",
  ),
)
const balances = () => sums(['1930', '1510', '3001', '2611'])
const filter = (id) =>
  "source_id='" +
  uuid(id) +
  "' or reverses_id in(select id from journal_entries where " +
  where +
  " and source_id='" +
  uuid(id) +
  "')"
const mismatchTotals = (inv) => sums(['1930', '1510', '3001', '2611'], filter(inv.id))
const paymentState = (inv) =>
  sql(
    'select status,paid_amount,remaining_amount,case when paid_at is not null then 1 else 0 end from invoices where ' +
      where +
      ' and ' +
      by(inv.id),
  )
    .split('|')
    .map((v, i) => (i ? Number(v) : v))
const matchInfo = (r) => [r.http, r.json?.processed, r.json?.matched]
const corrected = (r) => [r.http, r.json?.fixed, r.json?.failed ?? 0, r.json?.results?.length]
const retag = (r) => [r.http, data(r)?.retagged, data(r)?.previous_source_type]
const dayOne = day('01-01')
await suite(
  'batchbook',
  async ({ check, compare, blocked }) => {
    const post = (name, path, body = {}, extract = code, expected = 200) =>
      check(name, path, 'POST', body, extract, expected)
    const get = (name, path, extract, expected) => check(name, path, 'GET', undefined, extract, expected)
    const ensure = async (name, fn) => {
      try {
        await fn()
      } catch (e) {
        blocked(name, e.name)
      }
    }
    const period = await post(
      'Eget räkenskapsår i separat K2-bolag',
      '/api/bookkeeping/fiscal-periods',
      { name: 'Lab', period_start: dayOne, period_end: day('12-31') },
      code,
      201,
    )
    if (!data(period)?.id) return blocked('Verifikationer', 'Period saknas')
    const pid = uuid(data(period).id)
    async function book(name, date, lines, source_type = 'manual', source_id = undefined, draft = false) {
      const b = await post(
        name,
        entry + (draft ? '?as_draft=true' : ''),
        { fiscal_period_id: pid, entry_date: date, description: name, lines, source_type, source_id },
        (r) => [r.http, data(r)?.status],
        [200, draft ? 'draft' : 'posted'],
      )
      const id = uuid(data(b)?.id)
      if (!count('journal_entries', by(id))) throw Error('Missing local journal')
      return id
    }
    const status = (name, expected) =>
      get(
        name,
        rec + '/status?account_number=1930&date_from=' + dayOne + '&date_to=' + dayOne,
        (r) => [
          r.http,
          data(r)?.gl_1930_balance,
          data(r)?.gl_1930_opening_balance,
          data(r)?.gl_1930_period_movement,
          data(r)?.difference,
          data(r)?.unmatched_gl_line_count,
          data(r)?.is_reconciled,
        ],
        expected,
      )
    await ensure('Ingående balans', async () => {
      const opening = await book('Manuell startpost på banken', dayOne, [
        acct('1930', 1000.25),
        acct('2091', 0, 1000.25),
      ])
      const before = sql(
        'select voucher_series,voucher_number,entry_date,status from journal_entries where ' +
          where +
          ' and ' +
          by(opening),
      )
      compare('SQL startpost, bank och eget kapital', sums(['1930', '2091']), [1000.25, -1000.25])
      await status('Bankavstämning före märkning, ej matchad rörelse 1 000,25', [
        200,
        1000.25,
        0,
        1000.25,
        -1000.25,
        1,
        false,
      ])
      const candidates = (name) =>
        get(
          name,
          rec + '/unmatched-entries?account_number=1930',
          (r) => [r.http, data(r)?.filter((v) => v.journal_entry_id === opening)?.length],
          [200, 1],
        )
      if (!count('cash_accounts', "ledger_account='1930'")) {
        await candidates('Samma 1930 utan kassakoppling ska visa verifikatet som ingår i differensen')
        sql(
          "insert into cash_accounts(company_id,name,currency,ledger_account,enabled,is_primary,source) values('" +
            company +
            "','Lab bank','SEK','1930',true,true,'manual')",
        )
      }
      await candidates('Efter separat syntetisk koppling av 1930 visas verifikatet')
      await ensure('Bankrapportens knapp', async () => {
        const browser = await launch()
        try {
          const ctx = await context(browser, 'public', 1440)
          await ctx.route('**/*', (route) => {
            const req = route.request(),
              u = new URL(req.url())
            if (u.origin === 'http://127.0.0.1:58431') return route.continue()
            if (u.origin !== origin) return route.abort()
            if (
              req.method() === 'POST' &&
              u.pathname.startsWith('/api/') &&
              !u.pathname.startsWith('/api/auth/') &&
              !(u.pathname === mark && req.postDataJSON()?.journal_entry_id === opening)
            )
              return route.abort()
            return route.continue()
          })
          const p = await ctx.newPage(),
            path = '/reports/bank-reconciliation'
          await p.goto(origin + '/login?next=' + path)
          await p.locator('[name=email]').fill(actor + '@audit.example.org')
          await p.locator('[name=password]').fill(process.env.NKPW)
          await p.locator('form button[type=submit]').last().click()
          await p.waitForURL((u) => u.pathname !== '/login', { waitUntil: 'commit', timeout: 30000 })
          if (new URL(p.url()).pathname !== path) await p.goto(origin + path)
          const main = p,
            button = main.getByRole('button', { name: 'Märk som IB', exact: true })
          await button.waitFor({ timeout: 20000 })
          compare('UI ett märkbart verifikat på 1930', await button.count(), 1)
          const r = await check(
            'UI Märk som IB i bankavstämningen',
            mark,
            'POST',
            undefined,
            retag,
            [200, true, 'manual'],
            async () => {
              const start = performance.now()
              const [response] = await Promise.all([
                p.waitForResponse((v) => v.url() === origin + mark && v.request().method() === 'POST', {
                  timeout: 25000,
                }),
                button.click(),
              ])
              return {
                http: response.status(),
                ms: Math.round(performance.now() - start),
                json: await response.json(),
              }
            },
          )
          if (r?.http === 200) {
            await main
              .getByText(/räknas inte i avstämningen/)
              .first()
              .waitFor()
            compare('UI IB redovisas separat och knappen försvinner', await button.count(), 0)
          }
        } finally {
          await browser.close()
        }
      })
      const payload = { journal_entry_id: opening }
      if (count('journal_entries', by(opening) + " and source_type='manual'"))
        await post('Märk manuellt verifikat som IB direkt', mark, payload, retag, [200, true, 'manual'])
      compare(
        'SQL källan ändras till IB utan ändrat datum, nummer eller status',
        [
          count('journal_entries', by(opening) + " and source_type='opening_balance'"),
          sql(
            'select voucher_series,voucher_number,entry_date,status from journal_entries where ' +
              where +
              ' and ' +
              by(opening),
          ) === before,
        ],
        [1, true],
      )
      compare(
        'SQL spårbar märkning i revisionslogg',
        count(
          'audit_log',
          "table_name='journal_entries' and record_id='" +
            opening +
            "' and description like '%mark_entry_as_opening_balance%'",
        ),
        1,
      )
      await status('Bankavstämning behåller saldot och tar bort differensen', [
        200,
        1000.25,
        1000.25,
        0,
        0,
        0,
        true,
      ])
      await post('Samma IB kan inte märkas igen', mark, payload, code, 400)
      const draft = await book(
        'Nytt bankutkast',
        dayOne,
        [acct('1930', 999), acct('2091', 0, 999)],
        'manual',
        undefined,
        true,
      )
      await post('Utkast kan inte märkas som IB', mark, { journal_entry_id: draft }, code, 400)
      const nonBank = await book('Verifikat utan bankrad', dayOne, [acct('2091', 1), acct('2099', 0, 1)])
      await post('Verifikat utan bankkonto ska nekas', mark, { journal_entry_id: nonBank }, code, 400)
      compare(
        'SQL avvisade försök lämnar bankens saldo och en IB',
        [...sums(['1930']), count('journal_entries', "source_type='opening_balance'")],
        [1000.25, 1],
      )
    })
    // The original booking predates payment. Each synthetic old cash payment
    // mirrors the exact duplicated revenue and VAT described by the repair route.
    async function invoice(unit, legacy = false) {
      const id = uuid(randomUUID()),
        net = unit * 100,
        vat = unit * 25,
        total = unit * 125
      const revenue = (dr) => [acct(dr, total), acct('3001', 0, net), acct('2611', 0, vat)]
      const issued = await book(
        'Fordran ' + total + ' med moms',
        day('02-01'),
        revenue('1510'),
        'invoice_created',
        id,
      )
      const old = legacy
        ? await book(
            'Återskapa äldre kontantbokning ' + total,
            day('02-10'),
            revenue('1930'),
            'invoice_cash_payment',
            id,
          )
        : null
      const payment = uuid(randomUUID()),
        tx = uuid(randomUUID())
      sql(`begin;
    insert into invoices(id,user_id,company_id,customer_id,invoice_number,invoice_date,due_date,status,subtotal,subtotal_sek,vat_amount,vat_amount_sek,total,total_sek,remaining_amount,paid_amount,paid_at,currency,vat_treatment,vat_rate,journal_entry_id)
    values('${id}','${owner}','${company}','${customer}','LAB${unit}','${day('02-01')}','${day('03-01')}','${legacy ? 'paid' : 'sent'}',${net},${net},${vat},${vat},${total},${total},${legacy ? 0 : total},${legacy ? total : 0},${legacy ? "'" + day('02-10') + "'" : 'null'},'SEK','standard_25',25,'${issued}');
    insert into invoice_items(invoice_id,description,quantity,unit,unit_price,line_total,vat_rate,vat_amount,revenue_account) values('${id}','Lab',1,'st',${net},${net},25,${vat},'3001');
    ${
      legacy
        ? `insert into transactions(id,user_id,company_id,date,description,amount,amount_sek,currency,is_business,invoice_id,journal_entry_id) values('${tx}','${owner}','${company}','${day('02-10')}','Lab betalning',${total},${total},'SEK',true,'${id}','${old}');
    insert into invoice_payments(id,user_id,company_id,invoice_id,payment_date,amount,currency,journal_entry_id,transaction_id) values('${payment}','${owner}','${company}','${id}','${day('02-10')}',${total},'SEK','${old}','${tx}');`
        : ''
    }
    commit;`)
      return { id, total, net, vat, tx, old, issued, payment }
    }
    const known = (inv, je) => [
      count(
        'invoice_payments',
        by(inv.payment) +
          " and transaction_id='" +
          inv.tx +
          "' and invoice_id='" +
          inv.id +
          "' and journal_entry_id='" +
          uuid(je) +
          "'",
      ),
      count(
        'transactions',
        by(inv.tx) +
          " and invoice_id='" +
          inv.id +
          "' and is_business and journal_entry_id='" +
          uuid(je) +
          "'",
      ),
    ]
    await ensure('Kontanträttelse', async () => {
      const affected = (name, expected) =>
        get(name, fix, (r) => [r.http, r.json?.affected?.map((v) => v.amount).sort((a, b) => a - b)], [
          200,
          expected,
        ])
      await affected('Inga avvikelser i tomt betalningsregister', [])
      await post('Rätta tomt urval utan verifikation', fix, {}, corrected, [200, 0, 0, 0])
      const a = await invoice(3, true),
        b = await invoice(4, true)
      await affected('Hitta båda syntetiska dubbelbokningarna', [375, 500])
      for (const inv of [a, b]) {
        compare(
          'SQL ursprunglig kontantavvikelse ' + inv.total + ' bank, fordran, intäkt och moms',
          mismatchTotals(inv),
          [inv.total, inv.total, -2 * inv.net, -2 * inv.vat],
        )
        compare(
          'SQL betald faktura ' + inv.total + ' med betalningsrad och banklänk',
          [...paymentState(inv), ...known(inv, inv.old)],
          ['paid', inv.total, 0, 1, 1, 1],
        )
      }
      for (const inv of [a, b]) {
        const label = inv === a ? 'Enskild rättning' : 'Rätta alla kvarvarande'
        const r = await post(
          label,
          fix,
          inv === a ? { payment_id: a.payment } : {},
          corrected,
          [200, 1, 0, 1],
        )
        const item = r?.json?.results?.[0]
        if (!item?.new_journal_entry_id) {
          blocked(label + ' avstämning', 'Saknar rättelseverifikation')
          continue
        }
        const fresh = uuid(item.new_journal_entry_id)
        compare(
          label + ' motsvarande betalning, storno och ny kvittning',
          [
            item.payment_id === inv.payment,
            item.old_journal_entry_id === inv.old,
            count('journal_entries', by(item.storno_journal_entry_id) + " and reverses_id='" + inv.old + "'"),
            count('journal_entries', by(fresh) + " and source_type='invoice_paid' and status='posted'"),
          ],
          [true, true, 1, 1],
        )
        compare(label + ' SQL bank, fordran, intäkt och moms efter storno', mismatchTotals(inv), [
          inv.total,
          0,
          -inv.net,
          -inv.vat,
        ])
        compare(label + ' behåller betald faktura, belopp, rest och betalningsdatum', paymentState(inv), [
          'paid',
          inv.total,
          0,
          1,
        ])
        compare(
          label + ' bevarar betalningsrad och bankens fakturakoppling till rätt verifikation',
          known(inv, fresh),
          [1, 1],
        )
        compare(
          label + ' antal betalningsrader och länk endast till nytt verifikat',
          [
            count('invoice_payments', "invoice_id='" + inv.id + "'"),
            count('transactions', by(inv.tx) + " and journal_entry_id='" + fresh + "'"),
          ],
          [1, 1],
        )
        if (inv === a) await affected('Enskild rättning lämnar andra avvikelsen orörd', [500])
      }
      await affected('Inga kvarvarande kontantavvikelser', [])
      const before = count('journal_entries')
      await post('Kör rättningen på nytt', fix, {}, corrected, [200, 0, 0, 0])
      compare('SQL omförsök skapar inga extra verifikationer', count('journal_entries'), before)
      compare(
        'SQL bank, kundfordringar, intäkter och moms efter båda rättningarna',
        balances(),
        [1875.25, 0, -700, -175],
      )
      await get(
        'Resultat efter rättning, endast försäljning en gång',
        '/api/reports/resultatrapport?period_id=' + pid,
        (r) => data(r)?.net_result_current,
        700,
      )
    })
    await get(
      'Kundreskontra mot huvudbok efter båda rättningarna',
      '/api/reports/ar-ledger?period_id=' + pid,
      (r) => {
        const s = data(r)?.reconciliation
        return [
          r.http,
          data(r)?.ledger?.total_outstanding,
          s?.ar_ledger_total,
          s?.account_1510_balance,
          s?.difference,
          s?.is_reconciled,
        ]
      },
      [200, 0, 0, 0, 0, true],
    )
    await ensure('Matchningsförslag', async () => {
      const repaired = () =>
        count('transactions', "date='" + day('02-10') + "' and potential_invoice_id is not null")
      await post(
        'Kör matchning på bankrader som redan har betalningsverifikationer',
        batch,
        {},
        matchInfo,
        [200, 0, 0],
      )
      compare('Betalda bankrader ska inte föreslås på nytt', repaired(), 0)
      const first = await invoice(1),
        second = await invoice(2)
      const create = async (label, date, amount) => {
        const r = await post(
          'Ny bankrad ' + label,
          txs,
          { date: day(date), amount, currency: 'SEK', description: 'Labkund ' + label },
          code,
          201,
        )
        return uuid(data(r)?.id)
      }
      const ignored = await create('ignorerad', '04-06', 250)
      await post('Ignorera senaste inbetalningen', txs + '/' + ignored + '/ignore')
      const valid = await create('öppen betalning', '04-05', 250)
      const one = await create('första beloppsmatchning', '04-04', 125)
      const extra = await create('andra med samma belopp', '04-03', 125)
      const neg = await create('utgift', '04-02', -125)
      const unmatched = await create('annan summa', '04-01', 3000)
      const suggestions = (tx, inv) =>
        count(
          'transactions',
          by(tx) +
            (inv ? " and potential_invoice_id='" + inv.id + "'" : ' and potential_invoice_id is not null'),
        )
      const before = balances(),
        n = count('journal_entries')
      await post(
        'Massmatcha öppna inkomster, exkludera ignorerad och utgift',
        batch,
        {},
        matchInfo,
        [200, 4, 2],
      )
      compare(
        'SQL ignorerad ska lämnas fri, rätt öppna rad ska få förslag',
        [suggestions(ignored), suggestions(valid, second)],
        [0, 1],
      )
      compare(
        'SQL endast senaste öppna raden på 125 får förslag i första omgången',
        [suggestions(one, first), suggestions(extra), suggestions(neg), suggestions(unmatched)],
        [1, 0, 0, 0],
      )
      await post(
        'Upprepa massmatchning med samma underlag',
        batch,
        {},
        (r) => [r.http, r.json?.matched],
        [200, 0],
      )
      const proposed = (inv) => count('transactions', "potential_invoice_id='" + inv.id + "'")
      compare(
        'SQL en aktiv reservation per kundfaktura över två körningar',
        [proposed(first), proposed(second), suggestions(ignored)],
        [1, 1, 0],
      )
      compare(
        'Förslag påverkar varken bokföring, betalningar eller fakturastatus',
        [...balances(), count('journal_entries'), paymentState(first)[0], paymentState(second)[0]],
        [...before, n, 'sent', 'sent'],
      )
      await post(
        'Bekräfta en av föreslagna matchningar',
        txs + '/' + one + '/match-invoice',
        { invoice_id: first.id },
        (r) => [r.http, r.json?.success, r.json?.invoice_status],
        [200, true, 'paid'],
      )
      compare(
        'SQL ordinarie matchning bokför bank mot fordran utan ny intäkt',
        mismatchTotals(first),
        [125, 0, -100, -25],
      )
      compare('SQL annan bankrad ska inte föreslå den slutbetalda fakturan', suggestions(extra, first), 0)
      const slow = await invoice(5)
      const earlier = await create('äldre exakt träff', '05-01', 625)
      sql(
        "insert into transactions(company_id,user_id,date,description,amount,currency) select '" +
          company +
          "','" +
          owner +
          "','" +
          day('05-02') +
          "','Lab volym '||i,9000+i,'SEK' from generate_series(1,50) i",
      )
      for (let i = 1; i <= 2; i++)
        await post(
          'Massmatchning med 50 nyare rader utan träff, försök ' + i,
          batch,
          {},
          (r) => [r.http, r.json?.processed >= 50],
          [200, true],
        )
      compare('SQL äldre exakt träff ska nås när massmatchning körs på nytt', suggestions(earlier, slow), 1)
    })
  },
  actor,
)
