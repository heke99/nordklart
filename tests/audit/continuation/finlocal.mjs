// Disposable loopback lab. Use only the bundled sandbox provider and an isolated company.
// Synthetic sent invoices represent imported data. All vouchers use the application engine.
import { randomUUID } from 'node:crypto'
import { integration } from './client.mjs'
import { sql, uuid, origin } from './suite.mjs'
import { makeK2 } from './k2lab.mjs'
import { launch, context } from '../ui/lab.mjs'
const { actor, owner, company, where } = await makeK2('labfin', '556081')
const root = '/api/v1/companies/' + company
const appPath = root + '/invoice-financing/applications'
const bank = root + '/bankgiro-applications'
const applications = 'invoice_financing_applications',
  offers = 'invoice_financing_offers',
  settlements = 'invoice_financing_settlements',
  events = 'invoice_financing_events'
const scopes = ['financing:read', 'financing:write', 'bankgiro:read', 'bankgiro:write']
const data = (r) => r?.json?.data
const code = (r) => r.http
const date = (offset = 0) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10)
const year = date().slice(0, 4)
const by = (id) => "id='" + uuid(id) + "'"
const invoiced = (id) => "invoice_id='" + uuid(id) + "'"
const belongs = (id) => "application_id='" + uuid(id) + "'"
const count = (table, filter = 'true') =>
  Number(sql('select count(*) from ' + table + ' where ' + where + ' and (' + filter + ')'))
const nums = (q) => sql(q).split('|').map(Number)
const balances = (id) =>
  nums(
    'select ' +
      ['1930', '6064', '1510', '1512', '2330', '3001', '2611']
        .map((n) => "coalesce(sum(debit_amount-credit_amount) filter(where account_number='" + n + "'),0)")
        .join(',') +
      ' from journal_entry_lines where journal_entry_id in(select id from journal_entries where ' +
      where +
      " and source_id='" +
      uuid(id) +
      "' and status='posted')",
  )
const web = (id) => '/api/invoices/' + uuid(id) + '/financing'
const action = (id, key) => '/api/invoice-financing/' + uuid(id) + '/' + key
const v1 = (id, key) => appPath + '/' + uuid(id) + (key ? '/' + key : '')
const status = (r) => [r.http, data(r)?.application?.status]
const quote = (r) => [
  ...status(r),
  data(r)?.offer?.offered_amount,
  data(r)?.offer?.fee_percent,
  data(r)?.offer?.fee_amount,
  data(r)?.offer?.payout_amount,
  data(r)?.offer?.recourse,
]
const accepted = (r) => [...status(r), !!data(r)?.journal_entry_id]
const reject = (r) => r.http >= 400 && r.http < 500
const latest = (invoice) =>
  uuid(
    sql(
      'select id from ' +
        applications +
        ' where ' +
        where +
        ' and ' +
        invoiced(invoice) +
        ' order by created_at desc limit 1',
    ),
  )
const exists = (id, s) => count(applications, by(id) + " and status='" + s + "'")
const postState = (id) => [
  count(offers, belongs(id) + " and status='accepted'"),
  count(settlements, belongs(id)),
  count(events, belongs(id) + " and event_type='paid_out'"),
]
const feeState = (id) =>
  nums(
    'select count(journal_entry_id),coalesce(sum(payout_amount),0),coalesce(sum(fee_amount),0) from ' +
      settlements +
      ' where ' +
      where +
      ' and ' +
      belongs(id),
  )
const line = (account_number, debit_amount = 0, credit_amount = 0) => ({
  account_number,
  debit_amount,
  credit_amount,
})
function customer(name, suffix) {
  return uuid(
    sql(
      "insert into customers(company_id,user_id,name,customer_type,org_number) values('" +
        company +
        "','" +
        owner +
        "','" +
        name +
        "','swedish_business','55608100" +
        suffix +
        "') returning id",
    ),
  )
}
const buyer = customer('Lab betalare', '11')
const denied = customer('Lab avslag', '12')
const more = customer('Lab komplettering', '00')
let number = 0
await integration(
  'finlocal',
  scopes,
  async ({ check, compare, blocked, call }) => {
    const get = (name, path, extract, expected) => check(name, path, 'GET', undefined, extract, expected)
    const post = (name, path, payload = {}, extract = code, expected = 200) =>
      check(name, path, 'POST', payload, extract, expected)
    const create = (name, path, payload = {}, extract = code, expected = 201, key) =>
      call('v1 ' + name, path, 'POST', payload, extract, expected, key)
    const read = (name, path, extract, expected) =>
      call('v1 ' + name, path, 'GET', undefined, extract, expected)
    const step = async (name, fn) => {
      try {
        await fn()
      } catch (e) {
        blocked(name, e.name)
      }
    }
    const details = (name, id, expected) =>
      read(
        name,
        v1(id),
        (r) => [
          ...status(r),
          data(r)?.offers?.[0]?.status ?? null,
          data(r)?.events?.length,
          data(r)?.settlements?.length,
        ],
        [200, ...expected],
      )
    const period = await post(
      'Eget räkenskapsår för finansiering',
      '/api/bookkeeping/fiscal-periods',
      { name: 'Lab', period_start: year + '-01-01', period_end: year + '-12-31' },
      code,
      201,
    )
    if (!data(period)?.id) return blocked('Finansiering', 'Period saknas')
    const pid = uuid(data(period).id)
    for (const [n, type] of [
      ['6064', 'expense'],
      ['1512', 'asset'],
      ['2330', 'liability'],
    ]) {
      if (!count('chart_of_accounts', "account_number='" + n + "'"))
        await post('Lägg till konto ' + n, '/api/bookkeeping/accounts', {
          account_number: n,
          account_name: 'Lab ' + n,
          account_type: type,
          normal_balance: n === '2330' ? 'credit' : 'debit',
        })
    }
    async function invoice(total, net, vat, customerId = buyer, due = 25) {
      const id = uuid(randomUUID())
      const booked = await post(
        'Bokför provfordran ' + total + ' med moms',
        '/api/bookkeeping/journal-entries',
        {
          fiscal_period_id: pid,
          entry_date: date(),
          description: 'Lab fordran',
          source_type: 'invoice_created',
          source_id: id,
          lines: [line('1510', total), line('3001', 0, net), line('2611', 0, vat)],
        },
        (r) => [r.http, data(r)?.status],
        [200, 'posted'],
      )
      const je = uuid(data(booked)?.id)
      if (!count('journal_entries', by(je))) throw Error('Missing local journal')
      sql(`begin;
  insert into invoices(id,user_id,company_id,customer_id,invoice_number,invoice_date,due_date,status,subtotal,subtotal_sek,vat_amount,vat_amount_sek,total,total_sek,remaining_amount,paid_amount,currency,vat_treatment,vat_rate,journal_entry_id)
  values('${id}','${owner}','${company}','${uuid(customerId)}','LAB${++number}','${date()}','${date(due)}','sent',${net},${net},${vat},${vat},${total},${total},${total},0,'SEK','standard_25',25,'${je}');
  insert into invoice_items(invoice_id,description,quantity,unit,unit_price,line_total,vat_rate,vat_amount,revenue_account) values('${id}','Lab',1,'st',${net},${net},25,${vat},'3001');
  commit;`)
      return id
    }
    const main = await invoice(1250.25, 1000.2, 250.05)
    const ready = await get(
      'Endast inbyggd finansiär i testläge',
      web(main),
      (r) => [r.http, data(r)?.readiness, data(r)?.provider?.slug, data(r)?.eligible],
      [200, 'sandbox_ready', 'sandbox', true],
    )
    if (data(ready)?.readiness !== 'sandbox_ready' || data(ready)?.provider?.slug !== 'sandbox')
      return blocked('Finansiering', 'Lokal simulering saknas')
    const browser = await launch()
    try {
      const ctx = await context(browser, 'public', 1440)
      const allow = new Set(['/payments/bankgiro', web(main)])
      await ctx.route('**/*', (route) => {
        const req = route.request(),
          u = new URL(req.url())
        if (u.origin === 'http://127.0.0.1:58431') return route.continue()
        if (u.origin !== origin) return route.abort()
        if (
          !['GET', 'OPTIONS', 'HEAD'].includes(req.method()) &&
          !allow.has(u.pathname) &&
          !u.pathname.startsWith('/api/auth/') &&
          u.pathname !== '/login'
        )
          return route.abort()
        return route.continue()
      })
      const p = await ctx.newPage()
      const button = (name, scope = p) => scope.getByRole('button', { name, exact: true }).first()
      const dialog = p.getByRole('dialog').last()
      const ui = (name, path, method, click, extract, expected) =>
        check('UI ' + name, path, method, undefined, extract, expected, async () => {
          const start = performance.now()
          const [response] = await Promise.all([
            p.waitForResponse((v) => v.url() === origin + path && v.request().method() === method, {
              timeout: 30000,
            }),
            click(),
          ])
          return {
            http: response.status(),
            ms: Math.round(performance.now() - start),
            json: await response.json().catch(() => null),
          }
        })
      await step('Lokal inloggning', async () => {
        await p.goto(origin + '/login?next=/payments/bankgiro')
        await p.locator('[name=email]').fill(actor + '@audit.example.org')
        await p.locator('[name=password]').fill(process.env.NKPW)
        await p.locator('form button[type=submit]').last().click()
        await p.waitForURL((u) => u.pathname !== '/login', { waitUntil: 'commit', timeout: 30000 })
      })
      const apply = 'Ansök om finansiering',
        accept = 'Acceptera erbjudandet',
        cancel = 'Avbryt ansökan',
        open = 'Erbjud fakturafinansiering'
      const expectedQuote = [200, 'offer_created', 1250.25, 3, 37.51, 1212.74, false]
      await step('Knapp för ansökan, avbrott och accept', async () => {
        await p.goto(origin + '/invoices/' + main)
        await button(open).waitFor()
        await ui(
          'Öppna finansieringsdialogen',
          web(main),
          'GET',
          () => button(open).click(),
          (r) => [r.http, data(r)?.eligible],
          [200, true],
        )
        await button(apply, dialog).waitFor()
        await p.keyboard.press('Escape')
        compare('Stäng dialogen utan ansökan', count(applications, invoiced(main)), 0)
        await button(open).click()
        const first = await ui(
          'Ansök med öresbelopp',
          web(main),
          'POST',
          () => button(apply, dialog).click(),
          quote,
          expectedQuote,
        )
        const id = uuid(data(first)?.application?.id)
        await button(cancel, dialog).waitFor()
        const text = (await dialog.innerText()).replace(/\s+/g, '')
        compare(
          'UI utbetalning och avgift visas i kronor med ören',
          [text.includes('1212,74'), text.includes('37,51'), text.includes('utanregress')],
          [true, true, true],
        )
        await post('Samma faktura med öppet erbjudande nekas', web(main), {}, code, 409)
        allow.add(action(id, 'cancel'))
        await ui(
          'Avbryt öppet erbjudande',
          action(id, 'cancel'),
          'POST',
          () => button(cancel, dialog).click(),
          status,
          [200, 'cancelled'],
        )
        await button(apply, dialog).waitFor()
        compare(
          'Avbruten ansökan har avvisat erbjudande utan utbetalning',
          [
            exists(id, 'cancelled'),
            count(offers, belongs(id) + " and status='declined'"),
            count(settlements, belongs(id)),
          ],
          [1, 1, 0],
        )
        await post('Avbrutet erbjudande kan inte accepteras', action(id, 'accept'), {}, code, 409)
        await details('Läs det avbrutna webbärendet', id, ['cancelled', 'declined', 3, 0])
        const next = await ui(
          'Ansök igen efter avbrott',
          web(main),
          'POST',
          () => button(apply, dialog).click(),
          quote,
          expectedQuote,
        )
        const second = uuid(data(next)?.application?.id)
        allow.add(action(second, 'accept'))
        await button(accept, dialog).waitFor()
        const r = await ui(
          'Acceptera fakturaförsäljning i testläget',
          action(second, 'accept'),
          'POST',
          () => button(accept, dialog).click(),
          accepted,
          [200, 'paid_out', true],
        )
        if (data(r)?.application?.status === 'paid_out') {
          await dialog.getByText('Utbetald', { exact: true }).waitFor()
          compare(
            'UI utbetald saknar nya åtgärder',
            [
              await button(accept, dialog).count(),
              await button(cancel, dialog).count(),
              await button(apply, dialog).count(),
            ],
            [0, 0, 0],
          )
        }
      })
      await step('Försäljning utan regress', async () => {
        if (!count(applications, invoiced(main) + " and status in ('offer_created','paid_out')"))
          await post('Webb-API ansök direkt', web(main), {}, quote, expectedQuote)
        const id = latest(main)
        if (exists(id, 'offer_created'))
          await post('Webb-API acceptera direkt', action(id, 'accept'), {}, accepted, [200, 'paid_out', true])
        compare('SQL försäljning, utbetalt, avgift och kopplat verifikat', feeState(id), [1, 1212.74, 37.51])
        compare(
          'SQL bank, avgift, fordran, pantsättning, skuld, försäljning och moms',
          balances(main),
          [1212.74, 37.51, 0, 0, 0, -1000.2, -250.05],
        )
        await details('Läs slutligt webberbjudande', id, ['paid_out', 'accepted', 4, 1])
        await post('Acceptera inte utbetalt erbjudande igen', action(id, 'accept'), {}, code, 409)
        await post('Avbryt inte utbetalt erbjudande', action(id, 'cancel'), {}, code, 409)
        compare('SQL bara ett accepterat erbjudande, utbetalning och händelse', postState(id), [1, 1, 1])
        await get(
          'Kundreskontra och 1510 efter överlåten fordran',
          '/api/reports/ar-ledger?period_id=' + pid,
          (r) => {
            const s = data(r)?.reconciliation
            return [
              data(r)?.ledger?.total_outstanding,
              s?.account_1510_balance,
              s?.difference,
              s?.is_reconciled,
            ]
          },
          [0, 0, 0, true],
        )
        compare(
          'SQL såld faktura ska inte stå som vanlig öppen kundfordran',
          count('invoices', by(main) + " and status='sent' and remaining_amount>0"),
          0,
        )
      })
      await step('Efterföljande betalning', async () => {
        if (!exists(latest(main), 'paid_out')) return blocked('Betala överlåten fordran', 'Ingen utbetalning')
        await post(
          'Samma sålda fordran ska inte registreras som vanlig kundinbetalning',
          '/api/invoices/' + main + '/mark-paid',
          { payment_date: date() },
          reject,
          true,
        )
        compare(
          'SQL ingen dubbel bank eller negativ 1510 efter erbjudande och betalning',
          balances(main),
          [1212.74, 37.51, 0, 0, 0, -1000.2, -250.05],
        )
      })
      await step('v1 belåning och omförsök', async () => {
        const loan = await invoice(2500, 2000, 500)
        const input = { invoice_id: loan, recourse: true, provider: 'sandbox' }
        const requestId = randomUUID()
        const first = await create(
          'Belåning med regress',
          appPath,
          input,
          quote,
          [201, 'offer_created', 2500, 3, 75, 2425, true],
          requestId,
        )
        const id = uuid(data(first)?.application?.id)
        await create(
          'Upprepa samma ansökan',
          appPath,
          input,
          (r) => [r.http, r.replayed, data(r)?.application?.id === id],
          [200, true, true],
          requestId,
        )
        await create('Ny referens till samma aktiva faktura nekas', appPath, input, code, 409)
        await details('Första belåningserbjudandet', id, ['offer_created', 'open', 2, 0])
        const cancelRef = randomUUID()
        await create('Avbryt belåning', v1(id, 'cancel'), {}, status, [200, 'cancelled'], cancelRef)
        await create(
          'Upprepa avbrott med samma referens',
          v1(id, 'cancel'),
          {},
          (r) => [...status(r), r.replayed],
          [200, 'cancelled', true],
          cancelRef,
        )
        await create('Avbruten belåning kan inte accepteras', v1(id, 'accept'), {}, code, 409)
        await details('Avbrott gav exakt en avbrottshändelse', id, ['cancelled', 'declined', 3, 0])
        const next = await create('Ny belåning efter avbrott', appPath, input, quote, [
          201,
          'offer_created',
          2500,
          3,
          75,
          2425,
          true,
        ])
        const second = uuid(data(next)?.application?.id)
        const acceptRef = randomUUID()
        const took = await create(
          'Acceptera ny belåning',
          v1(second, 'accept'),
          {},
          accepted,
          [200, 'paid_out', true],
          acceptRef,
        )
        await create(
          'Upprepa accept med samma referens',
          v1(second, 'accept'),
          {},
          (r) => [...accepted(r), r.replayed, data(r)?.journal_entry_id === data(took)?.journal_entry_id],
          [200, 'paid_out', true, true, true],
          acceptRef,
        )
        await create('Ny accept på utbetald belåning nekas', v1(second, 'accept'), {}, code, 409)
        await create('Avbryt utbetald belåning nekas', v1(second, 'cancel'), {}, code, 409)
        await details('Utbetald belåning har exakt en slutpost', second, ['paid_out', 'accepted', 4, 1])
        compare(
          'SQL regress, utbetalning och avgift',
          [count(settlements, belongs(second) + ' and recourse'), ...feeState(second)],
          [1, 1, 2425, 75],
        )
        compare(
          'SQL 1930, 6064, 1510, 1512, 2330, 3001 och moms vid belåning',
          balances(loan),
          [2425, 75, 0, 2500, -2500, -2000, -500],
        )
        compare('SQL upprepad accept ändrar inte antalet betalningshändelser', postState(second), [1, 1, 1])
        await read(
          'Filtrera utbetalda över båda kanalerna',
          appPath + '?status=paid_out',
          (r) => [r.http, data(r)?.length, data(r)?.every((x) => x.status === 'paid_out')],
          [200, 2, true],
        )
        await p.goto(origin + '/invoices/' + loan)
        await button(open).click()
        await dialog.getByText('Utbetald', { exact: true }).waitFor()
        const text = await dialog.innerText()
        compare(
          'UI belåning anges som lån eller regress och inte som såld fordran',
          [/belånad|regress|pantsatt/i.test(text), text.includes('Kundfordran är överlåten')],
          [true, false],
        )
      })
      await step('Redan betald vid accept', async () => {
        const before = await invoice(1875, 1500, 375)
        const issued = await post(
          'Erbjudande på obetald faktura före kundbetalning',
          web(before),
          {},
          quote,
          [200, 'offer_created', 1875, 3, 56.25, 1818.75, false],
        )
        const id = uuid(data(issued)?.application?.id)
        const paid = await post(
          'Full betalning medan erbjudandet ännu är öppet',
          '/api/invoices/' + before + '/mark-paid',
          { payment_date: date() },
          (r) => [r.http, r.json?.status, r.json?.remaining_amount],
          [200, 'paid', 0],
        )
        if (paid?.json?.status !== 'paid') return blocked('Gammalt erbjudande', 'Fakturan betalades inte')
        compare('SQL efter kundbetalning', balances(before), [1875, 0, 0, 0, 0, -1500, -375])
        await get(
          'Webb omprövar fakturan som icke godkänd efter betalning',
          web(before),
          (r) => [r.http, data(r)?.eligible],
          [200, false],
        )
        await create(
          'Acceptera inte erbjudande som blivit inaktuellt efter betalning',
          v1(id, 'accept'),
          {},
          reject,
          true,
        )
        compare(
          'SQL ingen finansieringsutbetalning på redan betald fordran',
          count(settlements, belongs(id)),
          0,
        )
        compare(
          'SQL bank, avgift, fordran och moms efter betalning och försök till accept',
          balances(before),
          [1875, 0, 0, 0, 0, -1500, -375],
        )
      })
      await step('Avslag, komplettering och gränsvärden', async () => {
        const low = await invoice(999.99, 799.99, 200)
        await get(
          'En öre under minimibeloppet',
          web(low),
          (r) => [r.http, data(r)?.eligible, data(r)?.issues?.some((x) => x.code === 'BELOW_MINIMUM')],
          [200, false, true],
        )
        await post('Webb avslår lågt belopp', web(low), {}, code, 422)
        await create('Avslå lågt belopp', appPath, { invoice_id: low }, reject, true)
        compare('SQL inga ansökningar under gränsen', count(applications, invoiced(low)), 0)
        const info = await invoice(1000, 800, 200, more)
        const moreInfo = await create(
          'Exakt minimibelopp och begärd komplettering',
          appPath,
          { invoice_id: info },
          status,
          [201, 'needs_more_info'],
        )
        const infoId = uuid(data(moreInfo)?.application?.id)
        await create('Komplettering får inte accepteras', v1(infoId, 'accept'), {}, code, 409)
        await post('Webb avbryter komplettering från integrationen', action(infoId, 'cancel'), {}, status, [
          200,
          'cancelled',
        ])
        const decline = await invoice(2000, 1600, 400, denied)
        const no = await post('Lokal simulator avslår ansökan', web(decline), {}, status, [200, 'rejected'])
        const noId = uuid(data(no)?.application?.id)
        await details('Avslagen ansökan utan erbjudande eller utbetalning', noId, ['rejected', null, 2, 0])
        await create('Avslagen ansökan kan inte accepteras', v1(noId, 'accept'), {}, code, 409)
        const far = await invoice(2000, 1600, 400, buyer, 91)
        await get(
          'Förfall om 91 kalenderdagar ska vara utanför 90-dagarsgränsen',
          web(far),
          (r) => [r.http, data(r)?.eligible, data(r)?.issues?.some((x) => x.code === 'DUE_TOO_FAR')],
          [200, false, true],
        )
        const far2 = await invoice(2000, 1600, 400, buyer, 92)
        await get('Kontroll med förfall om 92 kalenderdagar', web(far2), (r) => [r.http, data(r)?.eligible], [
          200,
          false,
        ])
      })
      await step('Utgånget erbjudande', async () => {
        const invoiceId = await invoice(3000, 2400, 600)
        const submitted = await post(
          'Offert inför prov av passerad giltighetstid',
          web(invoiceId),
          {},
          status,
          [200, 'offer_created'],
        )
        const id = uuid(data(submitted)?.application?.id)
        // Only the clock fixture is backdated. App controls statuses, payouts and journals.
        sql(
          "update invoice_financing_offers set valid_until=now()-interval '1 minute' where " +
            where +
            ' and ' +
            belongs(id) +
            " and status='open'",
        )
        await post(
          'Webb nekas accept efter giltighetstid',
          action(id, 'accept'),
          {},
          (r) => [r.http, r.json?.code === 'OFFER_EXPIRED'],
          [409, true],
        )
        compare(
          'SQL utgånget erbjudande utan utbetalning',
          [count(offers, belongs(id) + " and status='expired'"), count(settlements, belongs(id))],
          [1, 0],
        )
        await post('Ny ansökan enligt felmeddelandets anvisning efter utgång', web(invoiceId), {}, status, [
          200,
          'offer_created',
        ])
        compare(
          'SQL en ny öppen offert finns efter omstart',
          count(
            offers,
            "status='open' and application_id in(select id from " +
              applications +
              ' where ' +
              where +
              ' and ' +
              invoiced(invoiceId) +
              ')',
          ),
          1,
        )
        if (exists(id, 'offer_created'))
          await post(
            'Avbryt den kvarstående ansökan efter utgånget erbjudande',
            action(id, 'cancel'),
            {},
            status,
            [200, 'cancelled'],
          )
      })
      await step('Felaktigt angett finansieringssätt', async () => {
        const bad = await invoice(4000, 3200, 800)
        await create('Avvisa regress som text', appPath, { invoice_id: bad, recourse: 'true' }, reject, true)
        await post(
          'Webb avvisar samma feltyp i stället för att ändra till försäljning',
          web(bad),
          { recourse: 'true' },
          reject,
          true,
        )
        compare(
          'SQL ingen ansökan utan regress efter ogiltig begäran',
          count(applications, invoiced(bad) + ' and not recourse'),
          0,
        )
        if (count(applications, invoiced(bad)))
          await post('Avbryt offert från felaktigt formulär', action(latest(bad), 'cancel'), {}, status, [
            200,
            'cancelled',
          ])
      })
      // Bankgiro is a database-only application in these routes. The provider is a
      // local catalog reference, no payment-provider setup or transmission is invoked.
      await step('Bankgiro', async () => {
        const path = '/payments/bankgiro'
        const bg = 'bankgiro_applications'
        const provider = uuid(
          sql(
            "select id from payment_providers where status='active' and code='leslie' and sandbox_supported limit 1",
          ),
        )
        const payload = {
          provider_id: provider,
          status: 'submitted',
          expected_monthly_volume: 250000.75,
          use_case: 'Lab fakturor',
          company_questions: { activity: 'Lab' },
          volume_answers: { expected_monthly_volume: 250000.75 },
        }
        const before = count('journal_entries')
        await step('Bankgiro före tillägg', async () => {
          await p.goto(origin + path)
          const activate = p.getByRole('link', { name: 'Aktivera Bankgiro' }).first()
          await p.locator('h1').first().waitFor()
          compare(
            'UI länkar till tillägg och visar inget formulär när Bankgiro saknas',
            [
              new URL(p.url()).pathname === '/settings/billing' ||
                ((await activate.count()) > 0 &&
                  (await activate.getAttribute('href')) === '/settings/billing'),
              await p.locator('#bankgiro-application-form').count(),
            ],
            [true, 0],
          )
        })
        await create('Ansökan utan separat Bankgirotillägg nekas', bank, payload, code, 403)
        compare('SQL inga ansökningar utan tillägg', count(bg), 0)
        // Same local fixture mechanism as makeK2. Add only the test company's
        // separate complimentary Bankgiro product, without billing or provider setup.
        const admin = uuid(sql("select user_id from platform_roles where role='platform_admin' limit 1"))
        sql(`begin;
      select set_config('request.jwt.claims','{"sub":"${admin}","role":"authenticated"}',true);
      select set_config('request.jwt.claim.sub','${admin}',true);
      select set_config('request.jwt.claim.role','authenticated',true);
      select platform_grant_complimentary_bankgiro('${company}');
      commit;`)
        compare(
          'SQL provbolaget har separat lokalt Bankgirotillägg',
          count('commercial_access_grants', "grant_type='complimentary_bankgiro' and status='active'"),
          1,
        )
        await create(
          'Negativ månadsvolym nekas',
          bank,
          { ...payload, expected_monthly_volume: -1 },
          reject,
          true,
        )
        await create(
          'Kund kan inte skapa godkänd ansökan',
          bank,
          { ...payload, status: 'approved' },
          reject,
          true,
        )
        const previewKey = randomUUID()
        await create(
          'Förhandsgranska Bankgiro utan att spara',
          bank + '?dry_run=true',
          payload,
          (r) => [r.http < 300, r.preview, data(r)?.id === 'dry_run', data(r)?.expected_monthly_volume],
          [true, true, true, 250000.75],
          previewKey,
        )
        compare('SQL inga poster efter validering och förhandsgranskning', count(bg), 0)
        await step('Bankgiroutkast i webben', async () => {
          const loaded = await p.goto(origin + path)
          const form = p.locator('#bankgiro-application-form')
          const start = p.getByRole('link', { name: 'Påbörja ansökan' }).first()
          const broken = p.getByRole('heading', { name: 'Något gick fel', exact: true }).first()
          await form.or(broken).first().waitFor({ timeout: 9000 })
          compare(
            'UI Bankgiro efter aktivt tillägg. HTTP, formulär och generell felsida',
            [loaded.status(), await form.isVisible(), await broken.isVisible()],
            [200, true, false],
          )
          if (await broken.isVisible())
            return blocked('UI Bankgiro spara och fortsätt', 'Formuläret ersätts av generell felsida')
          await start.click()
          compare('UI gå till Bankgiroformulär', new URL(p.url()).hash === '#bankgiro-application-form', true)
          const save = button('Spara utkast', form)
          await save.click()
          compare(
            'UI kräver val av betalpartner utan att spara',
            [await form.locator('#provider_id').evaluate((el) => el.validity.valueMissing), count(bg)],
            [true, 0],
          )
          await form.locator('#provider_id').selectOption(provider)
          await form.locator('#expected_monthly_volume').fill('12 345,67')
          await form.locator('#company_activity').fill('Lab')
          await form.locator('#use_case').fill('Lab fakturor')
          await Promise.all([
            p.waitForURL(
              (u) => u.pathname === path && (u.searchParams.has('notice') || u.searchParams.has('error')),
              { timeout: 25000 },
            ),
            save.click(),
          ])
          compare(
            'UI sparat utkast med svensk decimal och tusentalsmellanrum',
            [
              new URL(p.url()).searchParams.get('notice') === 'application_created',
              count(bg, "status='draft' and expected_monthly_volume=12345.67 and submitted_at is null"),
            ],
            [true, 1],
          )
          await p.goto(origin + path)
          await form.waitFor()
          const edit = p
            .getByRole('link', { name: /fortsätt|redigera|öppna utkast/i })
            .or(p.getByRole('button', { name: /fortsätt|redigera|öppna utkast/i }))
          compare(
            'UI sparat utkast går att fortsätta eller skicka vid återbesök',
            (await button('Skicka in ansökan', form).isEnabled()) || (await edit.count()) > 0,
            true,
          )
          compare(
            'UI återbesök visar inmatad volym i listan',
            /12345[.,]67/.test((await p.locator('body').innerText()).replace(/\s+/g, '')),
            true,
          )
          compare(
            'UI formuläret är inte helt låst för ett enda utkast',
            [
              await save.isDisabled(),
              await form.locator('#provider_id').isDisabled(),
              await button('Skicka in ansökan', form).isDisabled(),
            ],
            [false, false, false],
          )
        })
        if (!count(bg))
          await create(
            'Spara separat utkast när webbformulär saknas',
            bank,
            {
              ...payload,
              status: 'draft',
              expected_monthly_volume: 12345.67,
              volume_answers: { expected_monthly_volume: 12345.67 },
            },
            (r) => [r.http, data(r)?.status, data(r)?.expected_monthly_volume],
            [201, 'draft', 12345.67],
          )
        const seen = count(bg)
        await read(
          'Läs sparat Bankgiroutkast',
          bank,
          (r) => [
            r.http,
            data(r)?.length,
            data(r)?.some((x) => x.status === 'draft' && x.expected_monthly_volume === 12345.67),
          ],
          [200, 1, true],
        )
        const shape = (r) => [
          r.http,
          !!data(r)?.id && data(r)?.id !== 'dry_run',
          data(r)?.status,
          data(r)?.expected_monthly_volume,
        ]
        const submitted = [201, true, 'submitted', 250000.75]
        let key = previewKey
        let record = await create(
          'Spara Bankgiro med samma referens som förhandsvisningen',
          bank,
          payload,
          shape,
          submitted,
          key,
        )
        compare('SQL faktisk ansökan efter förhandsvisning', count(bg, "status='submitted'"), 1)
        if (!count(bg, "status='submitted'")) {
          key = randomUUID()
          record = await create(
            'Ny referens för intern Bankgiroansökan',
            bank,
            payload,
            shape,
            submitted,
            key,
          )
        }
        const createdId = data(record)?.id
        if (!createdId || createdId === 'dry_run') return blocked('Bankgiro', 'Ingen sparad ansökan')
        const recorded = uuid(createdId)
        await create(
          'Upprepa sparad Bankgiroansökan med samma referens',
          bank,
          payload,
          (r) => [r.http, r.replayed, data(r)?.id === recorded],
          [200, true, true],
          key,
        )
        await create('Ny aktiv ansökan nekas med ny referens', bank, payload, code, 409)
        compare(
          'SQL en aktiv ansökan med två decimaler och utan påbörjad betalpartnerkoppling',
          [
            count(bg),
            count(
              bg,
              by(recorded) +
                " and status='submitted' and expected_monthly_volume=250000.75 and provider_setup_status='not_started' and documents_status='not_started' and submitted_at is not null and provider_reference is null",
            ),
          ],
          [seen + 1, 1],
        )
        await read(
          'Läs alla Bankgiroansökningar och jämför med SQL',
          bank,
          (r) => [
            r.http,
            data(r)?.length,
            data(r)?.filter((a) => a.status === 'submitted' && a.expected_monthly_volume === 250000.75)
              .length,
          ],
          [200, seen + 1, 1],
        )
        await p.goto(origin + path)
        await p.locator('h1,h2').first().waitFor()
        compare(
          'UI återbesök utan generell felsida efter sparat API-ärende',
          await p.getByRole('heading', { name: 'Något gick fel', exact: true }).count(),
          0,
        )
        compare(
          'UI visar månadsvolymen från v1',
          /250000[.,]75/.test((await p.locator('body').innerText()).replace(/\s+/g, '')),
          true,
        )
        compare(
          'SQL inga bankuppkopplingar, mandat eller bokningar vid ansökan',
          [count('bank_connections'), count('payment_mandates'), count('journal_entries') - before],
          [0, 0, 0],
        )
      })
    } finally {
      await browser.close()
    }
  },
  { actor, company },
)
