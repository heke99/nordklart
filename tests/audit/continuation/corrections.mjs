// K9. Disposable local lab only. Leaves the entire posted trail intact.
// A free series and three unused account numbers isolate every run.
import { chromium } from 'playwright'
import { suite, sql, fixture, uuid, origin } from './suite.mjs'
const { company, period } = fixture
const base = '/api/bookkeeping'
const journal = base + '/journal-entries'
const data = (r) => r?.json?.data
const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' })
const oldDay = '2024-12-19',
  day = '2026-03-19',
  missing = '2027-01-03'
const scope = "company_id='" + company + "'"
const series = [...'QWXUYVJTN'].find(
  (s) =>
    sql('select count(*) from journal_entries where ' + scope + " and voucher_series='" + s + "'") === '0',
)
const own = scope + " and voucher_series='" + series + "'"
const nums = (q) => sql(q).split('|').map(Number)
const suffix = [1, 2, 3, 4, 5, 6, 9, 0].find(
  (n) =>
    sql(
      'select count(*) from chart_of_accounts where ' +
        scope +
        " and account_number in ('695" +
        n +
        "','696" +
        n +
        "','195" +
        n +
        "')",
    ) === '0',
)
const cost = '695' + suffix,
  alt = '696' + suffix,
  cash = '195' + suffix,
  accounts = [cost, alt, cash]
const lines = [
  {
    account_number: cost,
    debit_amount: 125,
    credit_amount: 0,
    line_description: 'Kostnad',
    project: 'P1',
    cost_center: 'K1',
    tax_code: 'MP1',
  },
  {
    account_number: cash,
    debit_amount: 0,
    credit_amount: 125,
    line_description: 'Motkonto',
    project: 'P2',
    cost_center: 'K2',
    currency: 'EUR',
    amount_in_currency: 10,
    exchange_rate: 12.5,
  },
]
const changed = [{ ...lines[0], account_number: alt }, lines[1]]
const draft = (fiscal_period_id, entry_date, description, lines) => ({
  fiscal_period_id,
  entry_date,
  description,
  lines,
  voucher_series: series,
  source_type: 'manual',
})
const fromId = (id) => ' from journal_entries where ' + own + " and id='" + uuid(id) + "'"
const is = (id, status) =>
  Boolean(id) && sql('select count(*)' + fromId(id) + " and status='" + status + "'") === '1'
const state = () =>
  nums(
    "select count(*),count(*) filter(where status='posted'),count(*) filter(where status='reversed'),count(*) filter(where status='draft') from journal_entries where " +
      own,
  )
const links = (id, reverse, corrected) =>
  nums(
    "select count(*) filter(where id='" +
      id +
      "' and status='reversed' and reversed_by_id='" +
      reverse +
      "'),count(*) filter(where id='" +
      reverse +
      "' and status='posted' and source_type='storno' and reverses_id='" +
      id +
      "'),count(*) filter(where correction_of_id='" +
      id +
      "' and source_type='correction'" +
      (corrected ? " and id='" + corrected + "'" : '') +
      ') from journal_entries where ' +
      own,
  )
const dims = (id, sign = 1) =>
  nums(
    "select count(*) filter(where project='P2' and cost_center='K2'),count(*) filter(where currency='EUR' and amount_in_currency=" +
      sign * 10 +
      " and exchange_rate=12.5),count(*) filter(where project='P1' and cost_center='K1' and tax_code='MP1') from journal_entry_lines where journal_entry_id='" +
      uuid(id) +
      "'",
  )
const matrix = (year) =>
  accounts.map((n) =>
    nums(
      "select coalesce(sum(debit_amount),0),coalesce(sum(credit_amount),0),coalesce(sum(debit_amount-credit_amount),0) from journal_entry_lines where account_number='" +
        n +
        "' and journal_entry_id in(select id from journal_entries where " +
        own +
        " and fiscal_period_id='" +
        uuid(year) +
        "' and status in('posted','reversed'))",
    ),
  )
const z = [0, 0, 0],
  pair = [125, 125, 0]
const ok = (r) => r.http === 200 && Boolean(data(r)?.corrected?.id && data(r)?.reversal?.id)
const rejected = (r) => [400, 404, 409, 422].includes(r.http)
const path = (id, action) => journal + '/' + uuid(id) + '/' + action
await suite('corrections', async ({ check, compare, blocked }) => {
  if (!series || suffix == null) return blocked('K9', 'Saknar ledig serie eller konto')
  const post = (name, id, op, body = {}, extract = rejected, expected = true) =>
    check(name, path(id, op), 'POST', body, extract, expected)
  const periodAt = async (d) =>
    data(
      await check(
        'Period för ' + d,
        base + '/fiscal-periods/period-status?date=' + d,
        'GET',
        undefined,
        (r) => [r.http, data(r)?.status === 'open', !!data(r)?.period_id],
        [200, true, d !== missing],
      ),
    )?.period_id
  if (today < day || today > '2026-12-31')
    return blocked('K9', 'Storno kräver dagens datum inom labbets öppna målår')
  const old = uuid(await periodAt(oldDay))
  if ((await periodAt(day)) !== period || old === period || (await periodAt(missing)))
    return blocked('K9', 'Oförutsedda perioder')
  for (const n of accounts) {
    const r = await check(
      'Aktivera eget nytt ' + (n === cash ? 'tillgångskonto' : n === alt ? 'rättelsekonto' : 'kostnadskonto'),
      base + '/accounts',
      'POST',
      {
        account_number: n,
        account_name: 'Lab K9 ' + n,
        account_type: n === cash ? 'asset' : 'expense',
        normal_balance: 'debit',
      },
    )
    if (r?.http !== 200) return blocked('Konton', 'Kunde inte skapa egna konton')
  }
  const create = async (name, body) =>
    data(
      await check(name, journal + '?as_draft=true', 'POST', body, (r) => [r.http, data(r)?.status], [
        200,
        'draft',
      ]),
    )?.id
  const id = await create(
    'Nytt balanserat utkast med dimensioner och valuta',
    draft(old, oldDay, 'Lab K9 start', lines),
  )
  if (!is(id, 'draft')) return blocked('K9', 'Saknar eget utkast')
  compare('SQL dimensioner, valuta och momskod före bokföring', dims(id), [1, 1, 1])
  await post(
    'Bokför eget utkast',
    id,
    'commit',
    {},
    (r) => [r.http, data(r)?.status, data(r)?.voucher_number],
    [200, 'posted', 1],
  )
  if (!is(id, 'posted')) return blocked('K9', 'Original kunde inte bokföras')
  await post(
    'Upprepad bokföring ger klientfel eller samma verifikat',
    id,
    'commit',
    {},
    (r) => rejected(r) || (r.http === 200 && data(r)?.id === id),
  )
  await post('Samma datum avvisas', id, 'recordate', { new_entry_date: oldDay })
  await post('Datum utan period avvisas', id, 'recordate', { new_entry_date: missing })
  await post('Identiska rader avvisas', id, 'correct', { lines })
  await post('Obalanserade rader avvisas', id, 'correct', {
    lines: [{ ...lines[0], debit_amount: 125.01 }, lines[1]],
  })
  compare('SQL nekade försök lämnar endast original', state(), [1, 1, 0, 0])
  const report = async (label, year, expected) => {
    const y = year === old ? '2024' : '2026'
    const asOf = year === old ? '2024-12-31' : today
    const sqlMatrix = matrix(year)
    compare('SQL debet, kredit och netto per konto ' + label, sqlMatrix, expected)
    await check(
      'Kontosaldon mot SQL ' + label,
      base + '/account-balances?accounts=' + accounts.join(',') + '&as_of=' + asOf,
      'GET',
      undefined,
      (r) => accounts.map((n) => data(r)?.find((a) => a.account_number === n)?.balance),
      sqlMatrix.map((a) => a[2]),
    )
    await check(
      'Kontototaler mot SQL för båda kostnadskontona ' + label,
      base +
        '/account-totals?from=' +
        cost +
        '&to=' +
        alt +
        '&date_from=' +
        y +
        '-01-01&date_to=' +
        y +
        '-12-31&group_by=month',
      'GET',
      undefined,
      (r) =>
        [cost, alt].map((n) => {
          const t = r.json?.totals?.find((a) => a.account_number === n)
          return t ? [t.debit, t.credit, t.net] : r.json?.totals ? z : null
        }),
      sqlMatrix.slice(0, 2),
    )
    await check(
      'Huvudbok mot SQL för båda kostnadskontona ' + label,
      '/api/reports/general-ledger?period_id=' + year + '&account_from=' + cost + '&account_to=' + alt,
      'GET',
      undefined,
      (r) =>
        [cost, alt].map((n) => {
          const a = data(r)?.accounts?.find((a) => a.account_number === n)
          return a ? [a.total_debit, a.total_credit, a.closing_balance] : data(r)?.accounts ? z : null
        }),
      sqlMatrix.slice(0, 2),
    )
  }
  const chain = async (label, root, all, last) =>
    check(
      'Kedja ' + label,
      path(root, 'chain'),
      'GET',
      undefined,
      (r) => [
        data(r)?.entry?.id === root,
        data(r)?.chain?.length,
        all.filter((i) => i !== root).every((i) => data(r)?.chain?.some((e) => e.id === i)),
        data(r)?.is_last_in_series,
      ],
      [true, all.length - 1, true, last],
    )
  await report('före flytt', old, [[125, 0, 125], z, [0, 125, -125]])
  const ui = async (target, op) => {
    if (!is(target, 'posted')) return
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
    const url = path(target, op)
    try {
      const ctx = await browser.newContext({
        locale: 'sv-SE',
        timezoneId: 'Europe/Stockholm',
        serviceWorkers: 'block',
        viewport: { width: 1440, height: 960 },
      })
      const p = await ctx.newPage()
      p.setDefaultTimeout(5800)
      p.setDefaultNavigationTimeout(30000)
      await ctx.route('**/*', (route) => {
        const req = route.request(),
          u = new URL(req.url())
        if (![origin, 'http://127.0.0.1:58431'].includes(u.origin) || u.pathname === '/api/currency/rate')
          return route.abort()
        if (
          u.pathname.startsWith(base + '/') &&
          req.method() !== 'GET' &&
          !(u.pathname === url && req.method() === 'POST')
        )
          return route.abort()
        return route.continue()
      })
      await p.goto(origin + '/login')
      await p.locator('[name=email]').fill('owner@audit.example.org')
      await p.locator('[name=password]').fill(process.env.NKPW)
      await p.locator('form button[type=submit]').last().click()
      await p.waitForURL((u) => u.pathname !== '/login', { waitUntil: 'commit' })
      const main = p.locator('main').last(),
        dialog = p.getByRole('dialog').last()
      const role = (name, scope = main, type = 'button') =>
        scope.getByRole(type, { name, exact: true }).first()
      await p.goto(origin + '/bookkeeping/' + target, { waitUntil: 'domcontentloaded' })
      await role('Rätta').click()
      const move = op === 'recordate'
      await role(move ? 'Rätta datum' : 'Rätta rader', p, 'menuitem').click()
      const submit = role(move ? 'Flytta verifikationen' : 'Skapa ändringsverifikation', dialog)
      if (move) {
        const date = dialog.locator('#recordate-date')
        await date.waitFor()
        compare('UI oförändrat datum spärras', await submit.isDisabled(), true)
        await date.fill(missing)
        await dialog.getByText(/Det finns ingen räkenskapsperiod/).waitFor()
        compare('UI datum utan period spärras', await submit.isDisabled(), true)
        await date.fill(day)
        await dialog.getByText(/Flyttas till/).waitFor()
      } else {
        const fields = dialog.getByPlaceholder('Sök konto…')
        await fields.nth(1).waitFor()
        const index = (await fields.first().inputValue()) === cost ? 0 : 1
        if ((await fields.nth(index).inputValue()) !== cost) throw Error('Missing line')
        const debit = dialog.getByPlaceholder('Debet').nth(index)
        await debit.fill('125.01')
        compare('UI ändring med ett öres differens spärras', await submit.isDisabled(), true)
        await debit.fill('125')
        await fields.nth(index).fill(alt)
        await fields.nth(index).blur()
      }
      return await check(
        move ? 'UI flytta verifikation mellan två öppna år' : 'UI rätta enbart kostnadskonto',
        url,
        'POST',
        undefined,
        ok,
        true,
        async () => {
          const start = performance.now()
          const [response] = await Promise.all([
            p.waitForResponse((r) => r.request().method() === 'POST' && r.url() === origin + url, {
              timeout: 15000,
            }),
            submit.click(),
          ])
          return {
            http: response.status(),
            ms: Math.round(performance.now() - start),
            json: await response.json(),
          }
        },
      )
    } catch (e) {
      blocked('UI rättelse ' + op, e.name)
    } finally {
      await browser.close()
    }
  }
  const attempt = async (target, op, body) => {
    let r = await ui(target, op)
    if (!data(r)?.corrected && is(target, 'posted'))
      r = await post('API reserv för ' + op, target, op, body, ok)
    return data(r)
  }
  const moved = await attempt(id, 'recordate', { new_entry_date: day })
  const mid = moved?.corrected?.id
  if (!is(mid, 'posted')) return blocked('Fortsatt rättelse', 'Datumrättelse saknas')
  const r1 = uuid(moved.reversal.id)
  compare('SQL original, storno och rättelse länkade', links(id, r1, mid), [1, 1, 1])
  compare(
    'SQL storno på originaldagen, rättelse på måldagen',
    nums(
      "select count(*) filter(where id='" +
        r1 +
        "' and entry_date='" +
        oldDay +
        "' and fiscal_period_id='" +
        old +
        "'),count(*) filter(where id='" +
        mid +
        "' and entry_date='" +
        day +
        "' and fiscal_period_id='" +
        period +
        "') from journal_entries where " +
        own,
    ),
    [1, 1],
  )
  compare('SQL storno bevarar dimensioner och vänder EUR', dims(r1, -1), [1, 1, 1])
  compare('SQL datumflytt behåller dimensioner, EUR och momskod', dims(mid), [1, 1, 1])
  await post('Upprepad datumflytt avvisas', id, 'recordate', { new_entry_date: day })
  await chain('från datumrättelsen', mid, [id, r1, mid], true)
  await report('ursprungsår efter flytt', old, [pair, z, pair])
  await report('målår efter flytt', period, [[125, 0, 125], z, [0, 125, -125]])
  const corrected = await attempt(mid, 'correct', { lines: changed })
  const last = corrected?.corrected?.id
  if (!is(last, 'posted')) return blocked('Storno', 'Radrättelse saknas')
  const r2 = uuid(corrected.reversal.id)
  compare('SQL länkning efter radrättelse', links(mid, r2, last), [1, 1, 1])
  compare('SQL oförändrad motrad behåller projekt, kostnadsställe och valuta', dims(last).slice(0, 2), [1, 1])
  compare('SQL kostnadsrad behåller dimensioner och momskod vid kontobyte', dims(last)[2], 1)
  await post('Upprepad radrättelse avvisas', mid, 'correct', { lines: changed })
  await chain('från original efter kontobyte', id, [id, r1, mid, r2, last], false)
  await report('målår efter kontobyte', period, [pair, [125, 0, 125], [125, 250, -125]])
  const ends = await Promise.all(
    [1, 2].map((n) =>
      post('Samtidigt storno, försök ' + n, last, 'reverse', {}, (r) => r.http === 200 || rejected(r)),
    ),
  )
  compare('Exakt ett av två samtidiga storno lyckas', ends.filter((r) => r?.http === 200).length, 1)
  const r3 = ends.map((r) => data(r)?.id).find(Boolean)
  if (!is(r3, 'posted')) return blocked('Slutkontroll', 'Storno saknas')
  compare('SQL endast ett slutstorno utan ny rättelse', links(last, r3), [1, 1, 0])
  await post('Ytterligare storno avvisas', last, 'reverse')
  compare('SQL full kedja, antal totalt, bokförda, vända och utkast', state(), [6, 3, 3, 0])
  await chain('från sista storno', r3, [id, r1, mid, r2, last, r3], true)
  await report('målår efter slutstorno', period, [pair, pair, [250, 250, 0]])
  const chainRows = 'select id from journal_entries where ' + own
  compare(
    'SQL loggen har ett COMMIT per verifikation och ett REVERSE per vändning',
    nums(
      "select count(*) filter(where action='COMMIT'),count(distinct record_id) filter(where action='COMMIT'),count(*) filter(where action='REVERSE'),count(distinct record_id) filter(where action='REVERSE') from audit_log where table_name='journal_entries' and record_id in(" +
        chainRows +
        ')',
    ),
    [6, 6, 3, 3],
  )
  compare(
    'SQL årens nummerföljder är sammanhängande från ett',
    [old, period].map((pid) =>
      sql(
        "select string_agg(voucher_number::text,',' order by voucher_number) from journal_entries where " +
          own +
          " and fiscal_period_id='" +
          pid +
          "'",
      ),
    ),
    ['1,2', '1,2,3,4'],
  )
  compare(
    'SQL oförändrad motrad saknar inga enskilda fält efter radrättelse',
    nums(
      "select count(project),count(cost_center),count(*) filter(where currency='EUR'),count(amount_in_currency),count(exchange_rate) from journal_entry_lines where journal_entry_id='" +
        last +
        "' and account_number='" +
        cash +
        "'",
    ),
    [1, 1, 1, 1, 1],
  )
  compare(
    'SQL kostnadsrad saknar inga enskilda fält efter radrättelse',
    nums(
      "select count(project),count(cost_center),count(tax_code) from journal_entry_lines where journal_entry_id='" +
        last +
        "' and account_number='" +
        alt +
        "'",
    ),
    [1, 1, 1],
  )
  await check(
    'Månadstotaler visar noll i mars på det rättade kontot och senare storno på det nya',
    base +
      '/account-totals?from=' +
      cost +
      '&to=' +
      alt +
      '&date_from=2026-01-01&date_to=2026-12-31&group_by=month',
    'GET',
    undefined,
    (r) =>
      [cost, alt].map((n) =>
        ['2026-03', today.slice(0, 7)].map(
          (month) => r.json?.monthly?.find((a) => a.account_number === n && a.month === month)?.net ?? 0,
        ),
      ),
    today.slice(0, 7) === '2026-03'
      ? [
          [0, 0],
          [0, 0],
        ]
      : [
          [0, 0],
          [125, -125],
        ],
  )
  const fractional = [
    { account_number: cost, debit_amount: 5.005 },
    { account_number: alt, debit_amount: 5.005 },
    { account_number: cash, credit_amount: 10.01 },
  ]
  const bad = await create(
    'Precisionstest två debetrader om 5,005 och kredit 10,01',
    draft(period, day, 'Lab K9 avrundning', fractional),
  )
  if (!is(bad, 'draft')) return blocked('Avrundning', 'Saknar testutkast')
  compare(
    'SQL debet och kredit efter lagring i ören',
    nums(
      "select sum(debit_amount),sum(credit_amount) from journal_entry_lines where journal_entry_id='" +
        bad +
        "'",
    ),
    [10.01, 10.01],
  )
  await post('Bokföring av obalanserat utkast ger klientfel', bad, 'commit')
  compare('SQL enbart tidigare kedja har bokförts', state(), [7, 3, 3, 1])
  compare(
    'SQL avvisad bokföring tar inget nummer från målåret',
    Number(
      sql(
        'select last_number from voucher_sequences where ' + own + " and fiscal_period_id='" + period + "'",
      ),
    ),
    4,
  )
  if (is(bad, 'draft')) await check('Ta bort eget obokfört provutkast', journal + '/' + bad, 'DELETE')
  compare('SQL efter provet återstår bara rättelsekedjan', state(), [6, 3, 3, 0])
})
