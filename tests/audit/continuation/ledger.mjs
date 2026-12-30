// Disposable audit fixture only. Run after the local web server and database are ready.
// The UI may write only new test accounts, named manual drafts, and notes on those drafts.
// A local owner login is used both in Playwright and in suite's independent HTTP client.
import { chromium } from 'playwright'
import { sumOre } from '../../../lib/money.ts'
import { suite, sql, fixture, uuid, origin } from './suite.mjs'
const { company, period } = fixture
const base = '/api/bookkeeping'
const accounts = base + '/accounts'
const journal = base + '/journal-entries'
const draftURL = journal + '?as_draft=true'
const skipDocs = base + '/no-doc-required'
const custom = '6957',
  second = '6958',
  bank = '1957',
  standard = '6940',
  extra = '6970'
const candidates = [custom, second, bank, standard, extra]
const accountPath = (n) => accounts + '/' + n
const day = '2026-12-22'
const series = 'Z'
const title = 'Lab kontroll manuellt utkast'
const copyTitle = title + ' kopia'
const titles = [title, copyTitle, title + ' API']
const seen = new Set()
const created = new Set()
const data = (r) => r?.json?.data
const code = (r) => r.http
const count = (q) => Number(sql('select count(*) from ' + q))
const nums = (q) =>
  sql(q)
    .split('|')
    .map((v) => (v === '' ? null : Number(v)))
const tenant = "company_id='" + company + "'"
const accountWhere = (n) => 'chart_of_accounts where ' + tenant + " and account_number='" + n + "'"
const accountCount = (n) => count(accountWhere(n))
const ownJournal =
  tenant +
  " and fiscal_period_id='" +
  period +
  "' and source_type='manual' and description in (" +
  titles.map((v) => "'" + v + "'").join(',') +
  ')'
const rowFilter = (id) => ownJournal + " and id='" + uuid(id) + "'"
const stillDraft = (id) =>
  count('journal_entries where ' + rowFilter(id) + " and status='draft' and voucher_number=0") === 1
const noAssignments = () =>
  count('journal_entries where ' + ownJournal + " and (status='posted' or voucher_number<>0)")
const accountBody = (n, name = 'Lab reservkonto') => ({
  account_number: n,
  account_name: name,
  account_type: n.startsWith('1') ? 'asset' : 'expense',
  normal_balance: 'debit',
})
const journalBody = (description = title + ' API') => ({
  fiscal_period_id: period,
  entry_date: day,
  voucher_series: series,
  description,
  source_type: 'manual',
  lines: [
    { account_number: custom, debit_amount: 123.45, credit_amount: 0, line_description: 'Debet lab' },
    { account_number: bank, credit_amount: 123.45, debit_amount: 0, line_description: 'Kredit lab' },
  ],
  notes: 'Lab intern',
})
const debit = () => journalBody().lines[0]
const credit = () => journalBody().lines[1]
const snapshot = (id) =>
  nums(`select count(*),coalesce(sum(l.debit_amount),0),coalesce(sum(l.credit_amount),0),
 count(*) filter(where l.account_number='${custom}' and l.debit_amount>0),
 count(*) filter(where l.account_number='${bank}' and l.credit_amount>0)
 from journal_entry_lines l join journal_entries e on e.id=l.journal_entry_id
 where e.company_id='${company}' and e.id='${uuid(id)}' and e.status='draft' and e.voucher_number=0`)
const saveDraft = (r) => {
  const id = data(r)?.id
  if (id && stillDraft(id)) {
    seen.add(id)
    return id
  }
  return null
}
const responseSummary = (r) => [
  r.http,
  data(r)?.status === 'draft',
  data(r)?.voucher_number === 0,
  data(r)?.lines?.length,
]
const activation = (r) => [
  r.http,
  r.json.activated,
  r.json.reactivated,
  r.json.skipped,
  r.json.unknown?.length,
]

await suite('ledger', async ({ check, compare, blocked }) => {
  if (candidates.some((n) => accountCount(n) !== 0) || count('journal_entries where ' + ownJournal) !== 0) {
    return blocked('Separat kontoplan och utkast', 'Upptagna testnummer eller befintligt testutkast')
  }
  const status = (name, path, method = 'GET', body, expected = 200) =>
    check(name, path, method, body, code, expected)
  const present = (name, number, suffix, expected) =>
    check(
      name,
      accounts + suffix,
      'GET',
      undefined,
      (r) => data(r).filter((x) => x.account_number === number).length,
      expected,
    )
  const hasActive = (n) => count(accountWhere(n) + ' and is_active')
  const activate = (name, numbers, expected) =>
    check(name, accounts + '/activate', 'POST', { account_numbers: numbers }, activation, expected)
  const markCreated = (n) => {
    if (accountCount(n) === 1) created.add(n)
  }
  const reference = await check(
    'BAS-uppslag skiljer två standardkonton från tre egna',
    accounts + '/reference',
    'GET',
    undefined,
    (r) =>
      data(r)
        .filter((a) => candidates.includes(a.account_number) && !a.is_activated)
        .map((a) => a.account_number)
        .sort()
        .join(',') === [standard, extra].sort().join(','),
    true,
  )
  if (!data(reference)) return blocked('Konton', 'Ingen kontoreferens i labbet')
  await check(
    'BAS-sökning av två nummer varav ett upprepat',
    accounts + '/bas-lookup?numbers=' + standard + ',' + custom + ',' + standard,
    'GET',
    undefined,
    (r) => data(r).map((x) => x.known),
    [true, false],
  )
  await status(
    'Tom lista av BAS-konton avvisas',
    accounts + '/activate',
    'POST',
    { account_numbers: [] },
    400,
  )
  await activate('Okänt nummer aktiverar inget konto', [custom], [200, 0, 0, 0, 1])
  compare('SQL okänt nummer saknas', accountCount(custom), 0)
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
  const ctx = await browser.newContext({
    locale: 'sv-SE',
    timezoneId: 'Europe/Stockholm',
    serviceWorkers: 'block',
    viewport: { width: 1440, height: 960 },
  })
  const p = await ctx.newPage()
  p.setDefaultTimeout(6000)
  p.setDefaultNavigationTimeout(30000)
  const main = p.locator('main').last()
  const dialog = p.getByRole('dialog').last()
  const role = (name, scope = main, type = 'button') =>
    scope.getByRole(type, { name, exact: typeof name === 'string' }).first()
  const tab = (name) => role(name, main, 'tab').click()
  const button = (name, scope = main) => role(name, scope).click()
  const waitText = (name, scope = main) =>
    scope
      .getByText(name, { exact: typeof name === 'string' })
      .first()
      .waitFor({ timeout: 18000 })
  const sleep = (ms) => p.waitForTimeout(ms)
  const ui = (name, actual, expected = true) => compare('UI ' + name, actual, expected)
  const accountSearch = main.getByPlaceholder('Sök konto (nummer eller namn)...')
  const accountRow = (n) => main.locator('tbody tr:visible').filter({ has: p.getByText(n, { exact: true }) })
  const load = async () => {
    await p.goto(origin + '/bookkeeping', { waitUntil: 'domcontentloaded' })
    await role('Kontoplan', main, 'tab').waitFor({ timeout: 20000 })
  }
  const chart = async () => {
    await load()
    await tab('Kontoplan')
    await waitText('Eget konto')
  }
  const search = async (n) => {
    await accountSearch.fill(n)
    await accountRow(n).waitFor({ timeout: 10000 })
  }
  const notes = 'Lab intern'
  const memo = 'Lab korrigerad notering'
  const name = 'Lab kostnad'
  const editedName = 'Lab kostnad ändrad'
  const titleInput = main.getByPlaceholder('Verifikationstext...')
  const internalNote = main.getByPlaceholder('T.ex. anledning till bokning, referens till mejl, etc.')
  const numberField = main.locator('input[placeholder="Sök konto…"]:visible')
  const tr = main
    .locator('table:visible tbody tr')
    .filter({ has: p.locator('input[placeholder="Sök konto…"]') })
  const amount = (index, side) => tr.nth(index).locator('input[type="number"]').nth(side)
  const lineNote = (index) => tr.nth(index).getByPlaceholder('Radtext...')
  const dateInput = main.locator('input[type="date"]:visible').first()
  const seriesInput = main.locator('input[maxlength="1"]:visible').first()
  const saveButton = role('Spara som utkast')
  const routeAllowed = (req) => {
    const u = new URL(req.url()),
      path = u.pathname
    if (![origin, 'http://127.0.0.1:58431'].includes(u.origin)) return false
    if (path === '/api/currency/rate') return false
    if (!path.startsWith('/api/bookkeeping/') || req.method() === 'GET') return true
    const body = req.postData() ? req.postDataJSON() : {}
    if (path === accounts && req.method() === 'POST') return candidates.includes(body.account_number)
    if (path === accounts + '/activate') return body.account_numbers?.every((n) => candidates.includes(n))
    if (path === journal)
      return (
        req.method() === 'POST' &&
        u.searchParams.get('as_draft') === 'true' &&
        body.fiscal_period_id === period &&
        titles.includes(body.description) &&
        body.lines.every((row) => created.has(row.account_number))
      )
    if ([...created].some((n) => path === accountPath(n))) return ['PUT', 'DELETE'].includes(req.method())
    return [...seen].some(
      (id) =>
        (path === journal + '/' + id + '/notes' && req.method() === 'PATCH') ||
        (path === journal + '/' + id && req.method() === 'DELETE'),
    )
  }
  await ctx.route('**/*', (route) => (routeAllowed(route.request()) ? route.continue() : route.abort()))
  const action = (name, path, method, click, extract = code, expected = 200) =>
    check('UI ' + name, path, method, undefined, extract, expected, async () => {
      const start = performance.now()
      const [response] = await Promise.all([
        p.waitForResponse((r) => r.request().method() === method && r.url() === origin + path, {
          timeout: 15000,
        }),
        click(),
      ])
      const json = await response.json().catch(() => null)
      return { http: response.status(), ms: Math.round(performance.now() - start), json }
    })
  const stage = async (label, fn) => {
    try {
      return await fn()
    } catch (err) {
      blocked(
        label,
        err.name === 'TimeoutError' ? 'Ingen synlig kontroll eller svar inom väntetiden' : err.name,
      )
      console.log('stage', label, err.name, err.stack?.match(/ledger\.mjs:\d+/)?.[0])
      return null
    }
  }
  const removeAccount = async (n) => {
    if (created.has(n) && accountCount(n) === 1) {
      await status('Ta bort eget testkonto ' + n, accountPath(n), 'DELETE')
      compare('SQL borttaget konto ' + n, accountCount(n), 0)
    }
  }
  const removeDraft = async (id) => {
    if (seen.has(id) && stillDraft(id)) {
      await check(
        'Ta bort eget utkast via API',
        journal + '/' + id,
        'DELETE',
        undefined,
        (r) => [r.http, data(r)?.was_draft, data(r)?.deleted],
        [200, true, true],
      )
    }
  }
  try {
    await p.goto(origin + '/login')
    await p.locator('[name=email]').fill('owner@audit.example.org')
    await p.locator('[name=password]').fill(process.env.NKPW)
    await p.locator('form button[type=submit]').last().click()
    await p.waitForURL((u) => u.pathname !== '/login', { waitUntil: 'commit' })
    await stage('Skapa eget konto och avbrytande av formulär', async () => {
      await chart()
      const add = async (n, label) => {
        await button('Eget konto')
        await dialog.getByPlaceholder('T.ex. 1935').fill(n)
        await dialog.getByPlaceholder('T.ex. Sparkonto företag').fill(label)
      }
      const desc = dialog.getByPlaceholder('Kort beskrivning av kontots användning')
      const sru = dialog.getByPlaceholder('T.ex. 7201')
      const vat = dialog.getByPlaceholder('T.ex. MP1')
      await add(second, 'Lab avbrutet')
      await desc.fill('Kasserad beskrivning')
      await sru.fill('7513')
      await vat.fill('MP1')
      await button('Avbryt', dialog)
      await dialog.waitFor({ state: 'hidden' })
      ui('Avbrutet konto skapas inte', accountCount(second), 0)
      await add(custom, name)
      ui(
        'Nytt konto efter Avbryt har tom beskrivning, SRU och moms',
        await Promise.all([desc, sru, vat].map(async (l) => (await l.inputValue()) === '')),
        [true, true, true],
      )
      // Save with only name and number entered on the second opening.
      const result = await action('Skapa eget konto', accounts, 'POST', () => button('Skapa konto', dialog))
      if (result?.http === 200) markCreated(custom)
      await dialog.waitFor({ state: 'hidden' })
      await search(custom)
      ui('Nytt kontonamn i listan', (await accountRow(custom).innerText()).includes(name))
      compare(
        'SQL eget konto aktivt i klass sex med rätt namn',
        count(
          accountWhere(custom) +
            " and account_class=6 and is_active and account_name='" +
            name +
            "' and normal_balance='debit'",
        ),
        1,
      )
      compare(
        'SQL inga kasserade värden för beskrivning, SRU eller momskod på nytt konto',
        nums(
          "select coalesce((description='Kasserad beskrivning')::int,0), coalesce((sru_code='7513')::int,0),coalesce((default_vat_code='MP1')::int,0) from " +
            accountWhere(custom),
        ),
        [0, 0, 0],
      )
    })
    if (!created.has(custom)) {
      const result = await status(
        'Skapa eget kostnadskonto via API',
        accounts,
        'POST',
        accountBody(custom, name),
      )
      if (result?.http === 200) markCreated(custom)
    }
    if (!created.has(custom)) return blocked('Utkast', 'Eget kostnadskonto saknas')
    await status('Dubblett av eget konto', accounts, 'POST', accountBody(custom), 409)
    await status('Kontonamn saknas', accountPath(custom), 'PUT', { account_name: '' }, 400)
    await stage('Kontoplanens redigering och reglage', async () => {
      await chart()
      await search(custom)
      const row = accountRow(custom)
      const edit = row.locator('td').last().getByRole('button').first()
      await edit.click()
      await waitText('Redigera konto ' + custom, dialog)
      const field = dialog.locator('input').first()
      await field.fill(editedName)
      await dialog.getByPlaceholder('T.ex. 7201').clear()
      await action('Spara namn och töm SRU', accountPath(custom), 'PUT', () => button('Spara', dialog))
      await dialog.waitFor({ state: 'hidden' })
      await waitText(editedName, row)
      compare(
        'SQL ändrat namn och nullställt SRU',
        count(accountWhere(custom) + " and account_name='" + editedName + "' and sru_code is null"),
        1,
      )
      await action('Inaktivera eget konto', accountPath(custom), 'PUT', () => row.getByRole('switch').click())
      await sleep(350)
      await chart()
      await accountSearch.fill(custom)
      await sleep(250)
      ui('Eget inaktivt konto går att hitta för återaktivering', await row.getByRole('switch').count(), 1)
      await tab('BAS-katalog')
      await sleep(250)
      ui('Antal träffar för eget inaktivt konto i BAS-katalog', await row.count(), 0)
    })
    compare('SQL eget konto inaktivt', hasActive(custom), 0)
    await present('Avstängt konto saknas i standardlista', custom, '', 0)
    await present('Avstängt konto finns med active=false', custom, '?active=false', 1)
    const rejected = await status(
      'Utkast med inaktivt konto kräver återaktivering',
      draftURL,
      'POST',
      { ...journalBody(), lines: [debit(), { ...credit(), account_number: custom }] },
      400,
    )
    const unexpected = saveDraft(rejected)
    if (unexpected) await removeDraft(unexpected)
    await activate('Återaktivera eget avstängt konto via API', [custom], [200, 0, 1, 0, 0])
    await present('Återaktiverat konto i klass sex', custom, '?class=6', 1)
    await present('Återaktiverat konto inte i klass ett', custom, '?class=1', 0)
    await stage('BAS-katalogens aktivering och reglage', async () => {
      await chart()
      await tab('BAS-katalog')
      await search(standard)
      const row = accountRow(standard)
      const result = await action(
        'Lägg till ur BAS-katalog',
        accounts + '/activate',
        'POST',
        () => button('Lägg till', row),
        activation,
        [200, 1, 0, 0, 0],
      )
      if (result?.json?.activated === 1) markCreated(standard)
      await waitText('Aktiverat', row)
      await tab(/^Mina konton/)
      await search(standard)
      await action('Inaktivera nyss aktiverat BAS-konto', accountPath(standard), 'PUT', () =>
        row.getByRole('switch').click(),
      )
      await chart()
      await accountSearch.fill(standard)
      ui('Inaktivt BAS-konto kan återställas från Mina konton', await row.getByRole('switch').count(), 1)
      await tab('BAS-katalog')
      await search(standard)
      ui(
        'Inaktivt BAS-konto visar Lägg till och saknar markering Aktiverat',
        [await role('Lägg till', row).isVisible(), (await row.innerText()).includes('Aktiverat')],
        [true, false],
      )
    })
    const bulk = await activate(
      'Grupp med inaktivt, aktivt, okänt och upprepat BAS-konto',
      [standard, custom, bank, extra, extra],
      [200, 1, 1, 1, 1],
    )
    if (bulk?.http === 200) {
      markCreated(standard)
      markCreated(extra)
    }
    compare(
      'SQL två aktiva BAS-konton och inget okänt konto',
      [hasActive(standard), hasActive(extra), accountCount(bank)],
      [1, 1, 0],
    )
    await check(
      'Katalogens aktiveringsstatus efter gruppoperation',
      accounts + '/reference',
      'GET',
      undefined,
      (r) =>
        data(r).filter((a) => [standard, extra].includes(a.account_number) && a.is_activated && a.is_active)
          .length,
      2,
    )
    const other = await status('Skapa eget motkonto', accounts, 'POST', accountBody(bank, 'Lab motkonto'))
    if (other?.http === 200) markCreated(bank)
    if (!created.has(bank)) return blocked('Utkast', 'Motkonto saknas')
    // Exercise DELETE both cancelled and accepted, always on a just-activated, unused BAS number.
    await stage('Radera konto från kontoplanen', async () => {
      if (!created.has(extra)) return blocked('Radera från kontoplanen', 'Testkontot kunde inte aktiveras')
      await chart()
      await search(extra)
      const trash = accountRow(extra).locator('td').last().getByRole('button').last()
      p.once('dialog', (d) => d.dismiss())
      await trash.click()
      ui('Avbruten kontoradering påverkar inte kontot', accountCount(extra), 1)
      p.once('dialog', (d) =>
        d.type() === 'confirm' && d.message().includes(extra) ? d.accept() : d.dismiss(),
      )
      await action('Bekräfta borttagning av oanvänt BAS-konto', accountPath(extra), 'DELETE', () =>
        trash.click(),
      )
      await accountRow(extra).waitFor({ state: 'hidden' })
      compare('SQL bekräftad borttagning av BAS-konto', accountCount(extra), 0)
    })
    if (!accountCount(extra))
      await status(
        'Uppdatering av nyss borttaget konto ger saknad resurs',
        accountPath(extra),
        'PUT',
        { account_name: 'Lab borttaget' },
        404,
      )
    const nextURL = base + '/voucher-sequences/next?period_id=' + period + '&series=' + series
    const next = () =>
      nums(
        'select coalesce(max(last_number),0)+1 from voucher_sequences where ' +
          tenant +
          " and fiscal_period_id='" +
          period +
          "' and voucher_series='" +
          series +
          "'",
      )[0]
    const before = next()
    await check(
      'Nästa nummer i egen serie före utkast',
      nextURL,
      'GET',
      undefined,
      (r) => data(r).next,
      before,
    )
    const malformed = [
      ['Verifikationsdatum utanför valt år', { entry_date: '2027-01-01' }],
      ['Saknad verifikationstext', { description: '' }],
      ['För lång anteckning', { notes: 'A'.repeat(2001) }],
      ['En ensam verifikationsrad', { lines: [debit()] }],
      ['Obalanserat med ett helt öre', { lines: [debit(), { ...credit(), credit_amount: 123.44 }] }],
      ['Konto som inte lagts till', { lines: [{ ...debit(), account_number: second }, credit()] }],
      ['Negativ debet', { lines: [{ ...debit(), debit_amount: -1 }, credit()] }],
    ]
    for (const [label, body] of malformed) {
      const r = await status(label, draftURL, 'POST', { ...journalBody(), ...body }, 400)
      const id = saveDraft(r)
      if (id) await removeDraft(id)
    }
    compare(
      'SQL inga övergivna utkast från ogiltiga försök',
      count('journal_entries where ' + ownJournal + " and status='draft'"),
      0,
    )
    const openEntry = async () => {
      // Reproduce a race observed without throttling. Delay only the local settings read,
      // keep its response unchanged and enter the intended series again after this check.
      let pending = 0
      const delayRead = async (route) => {
        pending++
        await sleep(1800)
        pending--
        await route.continue()
      }
      await p.route(origin + '/api/settings', delayRead)
      try {
        await load()
        await tab(/^Ny verifikation/)
        await titleInput.waitFor()
        await dateInput.fill(day)
        await titleInput.fill(title)
        await seriesInput.fill('z')
        ui('Serie görs om till versal', (await seriesInput.inputValue()) === series)
        const delayed = pending > 0
        await internalNote.fill(notes)
        await sleep(2700)
        if (delayed)
          ui(
            'Manuellt vald serie kvar när inställningsläsning fördröjs 1,8 sekunder',
            (await seriesInput.inputValue()) === series,
          )
        else blocked('Sen standardserie', 'Ingen väntande inställningsläsning vid manuell inmatning')
      } finally {
        await p.unroute(origin + '/api/settings', delayRead)
      }
      await seriesInput.fill(series)
      await numberField.first().fill(custom)
      await sleep(220)
    }
    let original = await stage('Manuell kontering och sparande i webbläsaren', async () => {
      await openEntry()
      ui(
        'Fyra siffror flyttar fokus till debet',
        await amount(0, 0).evaluate((e) => e === document.activeElement),
      )
      ui('Kontoval föreslår kontots namn', (await lineNote(0).inputValue()) === editedName)
      await lineNote(0).fill('Debet lab')
      await amount(0, 0).fill('123.45')
      ui('Enkel rad spärrar Spara som utkast', await saveButton.isDisabled())
      await numberField.nth(1).fill(bank)
      await sleep(150)
      ui('En ny tom rad tillkommer när sista kontot fylls', await tr.count(), 3)
      await lineNote(1).fill('Kredit lab')
      await amount(1, 1).fill('123.44')
      ui(
        'Differens på ett öre spärrar utkast och granskning',
        [await saveButton.isDisabled(), await role('Granska & skapa').isDisabled()],
        [true, true],
      )
      await amount(1, 1).dblclick()
      ui('Dubbelklick fyller exakt kredit', Number(await amount(1, 1).inputValue()), 123.45)
      await amount(2, 0).fill('10')
      ui('Belopp utan konto spärrar sparande', await saveButton.isDisabled())
      await amount(2, 0).clear()
      await dateInput.fill('2027-01-02')
      await sleep(250)
      ui('Datum utan öppet år spärrar sparande', await saveButton.isDisabled())
      await dateInput.fill(day)
      await sleep(350)
      ui('Balanserade rader med datum i öppet år får sparas', await saveButton.isEnabled())
      if (!(await saveButton.isEnabled())) return null
      return saveDraft(
        await action(
          'Spara som utkast utan slutbokföring',
          draftURL,
          'POST',
          () => saveButton.click(),
          responseSummary,
          [200, true, true, 2],
        ),
      )
    })
    if (!original) {
      const candidates = sql(
        'select id from journal_entries where ' +
          ownJournal +
          " and description='" +
          title +
          "' and status='draft'",
      )
      if (candidates) {
        original = uuid(candidates)
        seen.add(original)
      } else
        original = saveDraft(
          await check('Skapa manuellt utkast direkt', draftURL, 'POST', journalBody(title), responseSummary, [
            200,
            true,
            true,
            2,
          ]),
        )
    }
    if (!original) return blocked('Verifikationsdetalj', 'Inget eget utkast kunde sparas')
    const originalPath = journal + '/' + original
    compare('SQL två rader, debet, kredit och båda kontona', snapshot(original), [2, 123.45, 123.45, 1, 1])
    compare(
      'SQL rätt datum och serie, nummer noll',
      count(
        'journal_entries where ' +
          rowFilter(original) +
          " and entry_date='" +
          day +
          "' and voucher_series='" +
          series +
          "' and voucher_number=0",
      ),
      1,
    )
    await check(
      'Omläsning av eget utkast med noter och radtexter',
      originalPath,
      'GET',
      undefined,
      (r) => [
        data(r).notes === notes,
        data(r).lines.filter((l) => ['Debet lab', 'Kredit lab'].includes(l.line_description)).length,
      ],
      [true, 2],
    )
    await check(
      'Kedja för egen manuell verifikation',
      originalPath + '/chain',
      'GET',
      undefined,
      (r) => data(r).entry.id === original,
      true,
    )
    await check(
      'Manuellt utkast utan fakturareferens',
      originalPath + '/references',
      'GET',
      undefined,
      (r) => data(r).references.length,
      0,
    )
    await status('Nytt datum måste anges för datumrättelse', originalPath + '/recordate', 'POST', {}, 400)
    await status(
      'För lång anteckning nekas även vid ändring',
      originalPath + '/notes',
      'PATCH',
      { notes: 'A'.repeat(2001) },
      400,
    )
    compare(
      'SQL ursprungsanteckning kvar efter avvisning',
      count('journal_entries where ' + rowFilter(original) + " and notes='" + notes + "'"),
      1,
    )
    const detail = async (id) => {
      await p.goto(origin + '/bookkeeping/' + id, { waitUntil: 'domcontentloaded' })
      await waitText('Radera utkast')
    }
    await stage('Intern anteckning och detaljknappar', async () => {
      await detail(original)
      const detailText = await main.innerText()
      ui(
        'Detaljen visar båda konton och belopp',
        [custom, bank, '123,45'].every((x) => detailText.includes(x)),
      )
      await button('Redigera anteckning')
      const note = main.getByPlaceholder('Intern anteckning...')
      const controls = note.locator('..').getByRole('button')
      ui('Intern anteckning förifylld i detaljen', (await note.inputValue()) === notes)
      ui(
        'Avbryt och Spara anteckning har tillgängliga namn',
        await note.locator('..').getByRole('button', { name: '', exact: true }).count(),
        0,
      )
      await note.fill('Ej sparat')
      await controls.first().click()
      await waitText(notes)
      ui(
        'Avbruten redigering behåller anteckning',
        count('journal_entries where ' + rowFilter(original) + " and notes='" + notes + "'"),
        1,
      )
      await button('Redigera anteckning')
      await note.fill(memo)
      await action('Spara ändrad anteckning', originalPath + '/notes', 'PATCH', () => controls.last().click())
      await waitText(memo)
      compare(
        'SQL ändrad anteckning',
        count('journal_entries where ' + rowFilter(original) + " and notes='" + memo + "'"),
        1,
      )
      await button('Radera utkast')
      await waitText('Radera permanent', dialog)
      await button('Tillbaka', dialog)
      await dialog.waitFor({ state: 'hidden' })
      ui('Avbruten radering lämnar utkastet orört', stillDraft(original))
    })
    if (!count('journal_entries where ' + rowFilter(original) + " and notes='" + memo + "'")) {
      await status('Spara ny anteckning via API', originalPath + '/notes', 'PATCH', { notes: memo })
    }
    const list = async () => {
      await load()
      await waitText('Filtrera')
      await main.getByPlaceholder('Från YYYY-MM-DD').fill(day)
      await main.getByPlaceholder('Till YYYY-MM-DD').fill(day)
      const waiting = p.waitForResponse((r) => {
        const u = new URL(r.url())
        return u.pathname === journal && u.searchParams.get('date_from') === day
      })
      await button('Filtrera')
      await waiting
      const row = main.locator('[data-journal-header]:visible').filter({ hasText: title }).first()
      await row.waitFor()
      return row
    }
    const copy = await stage('Öppna och spara redigerad kopia av eget utkast', async () => {
      const row = await list()
      ui('Datumfiltrerat utkast har status Utkast', (await row.innerText()).toLowerCase().includes('utkast'))
      await row.click()
      await waitText('Kopiera')
      ui(
        'Detaljlänken hör till originalet',
        (await role('Visa detaljer', main, 'link').getAttribute('href')) === '/bookkeeping/' + original,
      )
      await button('Kopiera')
      await waitText(/Kopia av verifikat/)
      ui(
        'Kopians text och senaste anteckning',
        [(await titleInput.inputValue()) === title, (await internalNote.inputValue()) === memo],
        [true, true],
      )
      ui(
        'Kopians två rader, texter och belopp',
        [
          (await numberField.first().inputValue()) === custom,
          (await numberField.nth(1).inputValue()) === bank,
          (await lineNote(0).inputValue()) === 'Debet lab',
          (await lineNote(1).inputValue()) === 'Kredit lab',
          Number(await amount(0, 0).inputValue()),
          Number(await amount(1, 1).inputValue()),
        ],
        [true, true, true, true, 123.45, 123.45],
      )
      await titleInput.fill(copyTitle)
      await dateInput.fill(day)
      await sleep(1050)
      await seriesInput.fill(series)
      await amount(0, 0).fill('88.20')
      await amount(1, 1).dblclick()
      await sleep(200)
      ui('Ny summa efter ändrat belopp i kopian', Number(await amount(1, 1).inputValue()), 88.2)
      if (!(await saveButton.isEnabled())) return null
      return saveDraft(
        await action(
          'Spara fristående kopia som utkast',
          draftURL,
          'POST',
          () => saveButton.click(),
          responseSummary,
          [200, true, true, 2],
        ),
      )
    })
    if (copy) {
      compare(
        'SQL eget ID och rader med ny summa i kopian',
        [copy !== original, ...snapshot(copy)],
        [true, 2, 88.2, 88.2, 1, 1],
      )
      compare(
        'SQL originalets belopp oförändrade efter kopiering',
        snapshot(original),
        [2, 123.45, 123.45, 1, 1],
      )
    }
    // Compare full lists only within the isolated date/period/series and the new drafts.
    const selected = () => [...seen].filter(stillDraft)
    const query = '?period_id=' + period + '&series=' + series + '&date_from=' + day + '&date_to=' + day
    const listMatches = (r) => [data(r).filter((e) => seen.has(e.id)).length, Number(r.json.count)]
    const scoped =
      tenant +
      " and fiscal_period_id='" +
      period +
      "' and entry_date='" +
      day +
      "' and voucher_series='" +
      series +
      "'"
    const countDraft = count('journal_entries where ' + scoped + " and status='draft'")
    const scopedOwn = count('journal_entries where ' + scoped + " and status='draft' and " + ownJournal)
    await check(
      'Utkast med period, serie och datum',
      journal + query + '&status=draft',
      'GET',
      undefined,
      listMatches,
      [scopedOwn, countDraft],
    )
    await check(
      'Utkast med strikt periodfilter',
      journal + query + '&status=draft&include_related=false',
      'GET',
      undefined,
      listMatches,
      [scopedOwn, countDraft],
    )
    await check(
      'Utkast sorterade på nummer',
      journal + query + '&status=draft&sort_by=voucher_asc',
      'GET',
      undefined,
      listMatches,
      [scopedOwn, countDraft],
    )
    await check(
      'Endast bokförda utesluter egna utkast',
      journal + query + '&status=posted',
      'GET',
      undefined,
      (r) => data(r).filter((e) => seen.has(e.id)).length,
      0,
    )
    const page1 = await check(
      'Första sidan i serien med en rad per sida',
      journal + query + '&status=draft&limit=1',
      'GET',
      undefined,
      (r) => [data(r).length, r.json.count],
      [1, countDraft],
    )
    if (countDraft > 1) {
      const page2 = await check(
        'Andra sidan visar totalen för hela serien',
        journal + query + '&status=draft&limit=1&offset=1',
        'GET',
        undefined,
        (r) => [data(r).length, r.json.count],
        [1, countDraft],
      )
      compare('Olika utkast på första och andra sidan', data(page2)?.[0]?.id !== data(page1)?.[0]?.id, true)
    }
    await check(
      'Saldo före bokföring är fortsatt noll för båda kontona',
      base + '/account-balances?accounts=' + custom + ',' + bank + '&as_of=' + day,
      'GET',
      undefined,
      (r) => data(r).map((x) => Number(x.balance)),
      [0, 0],
    )
    await check(
      'Kontototaler omfattar inte utkast',
      base + '/account-totals?from=' + custom + '&to=' + custom + '&date_from=' + day + '&date_to=' + day,
      'GET',
      undefined,
      (r) => r.json.totals.length,
      0,
    )
    await check(
      'Oförändrat nästa nummer när utkast finns',
      nextURL,
      'GET',
      undefined,
      (r) => data(r).next,
      before,
    )
    const noDoc = originalPath + '/no-document-required'
    const ownDoc =
      'journal_entry_no_doc_required where ' + tenant + " and journal_entry_id='" + original + "'"
    await status('Underlagsskäl längre än 200 tecken nekas', noDoc, 'POST', { reason: 'A'.repeat(201) }, 400)
    await check(
      'Gruppundantag hoppar över egna utkast',
      skipDocs + '/batch',
      'POST',
      { journal_entry_ids: selected() },
      (r) => data(r).exempted,
      0,
    )
    compare('SQL inga undantag efter gruppbegäran', count(ownDoc), 0)
    const filter = { period_id: period, date_from: day, date_to: day, series, search: title, dry_run: true }
    await check(
      'Förhandsräkning av saknade underlag utesluter utkast',
      skipDocs + '/bulk-missing',
      'POST',
      filter,
      (r) => data(r).count,
      0,
    )
    await status(
      'Förhandsräkning avvisar ogiltigt kalenderdatum',
      skipDocs + '/bulk-missing',
      'POST',
      { ...filter, date_to: '2026-02-31' },
      400,
    )
    await check(
      'Enskilt undantag på utkast jämfört med gruppundantag',
      noDoc,
      'POST',
      { reason: ' Lab intern ' },
      (r) => data(r)?.exempted === true,
      false,
    )
    if (count(ownDoc) > 0) {
      compare(
        'SQL enskilt underlagsskäl sparat utan omgivande blanktecken',
        count(ownDoc + " and reason='Lab intern'"),
        1,
      )
      await status('Ändra enskilt underlagsskäl', noDoc, 'POST', { reason: 'Lab ny' })
      await check(
        'En enda post efter ändrat underlagsskäl',
        skipDocs,
        'GET',
        undefined,
        (r) => data(r).filter((x) => x.journal_entry_id === original && x.reason === 'Lab ny').length,
        1,
      )
    }
    await status('Återkalla undantag för eget utkast', noDoc, 'DELETE')
    compare('SQL återkallat undantag', count(ownDoc), 0)
    await status('Rensa intern anteckning', originalPath + '/notes', 'PATCH', { notes: null })
    compare(
      'SQL anteckningen borttagen på originalet',
      count('journal_entries where ' + rowFilter(original) + ' and notes is null'),
      1,
    )
    if (copy)
      compare(
        'SQL kopians anteckning opåverkad',
        count('journal_entries where ' + rowFilter(copy) + " and notes='" + memo + "'"),
        1,
      )
    const resource = await status(
      'Radering av konto som används av utkast spärras',
      accountPath(custom),
      'DELETE',
      undefined,
      400,
    )
    compare('SQL kontot bevarat medan utkast finns', accountCount(custom), 1)
    compare(
      'Feltexten påstår inte att det finns bokförda verifikationer',
      /bokförda verifikationer/i.test(resource?.json?.error ?? ''),
      false,
    )
    const checkDelete = async (id) => {
      if (!id) return
      compare(
        'SQL utkast med samtliga rader borta',
        [
          count('journal_entries where ' + rowFilter(id)),
          count("journal_entry_lines where journal_entry_id='" + id + "'"),
        ],
        [0, 0],
      )
      compare(
        'SQL raderat utkast med två rader dokumenterat i revisionslogg',
        count(
          'audit_log where ' +
            tenant +
            " and table_name='journal_entries' and action='DELETE' and record_id='" +
            id +
            "' and old_state->>'status'='draft' and jsonb_array_length(old_state->'lines')=2",
        ),
        1,
      )
      await status('Borttaget utkast ger 404', journal + '/' + id, 'GET', undefined, 404)
    }
    if (copy && stillDraft(copy)) {
      await stage('Bekräfta borttagning av egen kopia i detaljvyn', async () => {
        await detail(copy)
        await button('Radera utkast')
        await waitText('Radera permanent', dialog)
        await action(
          'Bekräfta radering av kopian',
          journal + '/' + copy,
          'DELETE',
          () => button('Radera permanent', dialog),
          (r) => [r.http, data(r)?.was_draft, data(r)?.deleted],
          [200, true, true],
        )
        await p.waitForURL((u) => u.pathname === '/bookkeeping', { timeout: 15000 })
        ui('Åter på verifikationslistan efter radering', new URL(p.url()).pathname === '/bookkeeping')
      })
      if (stillDraft(copy)) await removeDraft(copy)
      await checkDelete(copy)
      compare('SQL radering av kopia lämnade originalet kvar', stillDraft(original), true)
    }
    await removeDraft(original)
    await checkDelete(original)
    await status(
      'Anteckning på nyss borttaget eget utkast ger 404',
      originalPath + '/notes',
      'PATCH',
      { notes: 'Lab inaktuellt' },
      404,
    )
    await status('Underlagsundantag på borttaget eget utkast ger 404', noDoc, 'POST', { reason: 'Lab' }, 404)
    // A richer manual draft supplies dimensions and the source currency directly to the local API.
    // Do not request exchange rates. Compare the copy in the UI with the actual amounts stored.
    const richBody = {
      ...journalBody(),
      lines: [
        { ...debit(), cost_center: 'K1', project: 'P1', tax_code: 'MP1' },
        { ...credit(), currency: 'EUR', amount_in_currency: 10, exchange_rate: 12.345 },
      ],
    }
    const rich = saveDraft(
      await check(
        'Skapa manuellt utkast med raddimensioner och valutaunderlag',
        draftURL,
        'POST',
        richBody,
        responseSummary,
        [200, true, true, 2],
      ),
    )
    if (rich) {
      const metadata = (id) =>
        nums(
          "select count(*) filter(where cost_center='K1' and project='P1' and tax_code='MP1'), count(*) filter(where currency='EUR' and amount_in_currency=10 and exchange_rate=12.345) from journal_entry_lines where journal_entry_id='" +
            uuid(id) +
            "'",
        )
      compare(
        'SQL original med kostnadsställe, projekt, skattekod och valutauppgifter',
        metadata(rich),
        [1, 1],
      )
      const twin = await stage('Kopiera utkast med valuta och dimensioner', async () => {
        const row = await list()
        await row.click()
        await waitText('Kopiera')
        if ((await role('Visa detaljer', main, 'link').getAttribute('href')) !== '/bookkeeping/' + rich)
          throw Error('Different row')
        await button('Kopiera')
        await waitText(/Kopia av verifikat/)
        await titleInput.fill(copyTitle)
        await dateInput.fill(day)
        await seriesInput.fill(series)
        await sleep(350)
        ui(
          'Kopiering av valuta visar EUR i formuläret',
          await main.locator('[role="combobox"]:visible').filter({ hasText: 'EUR' }).count(),
          1,
        )
        await saveButton.waitFor()
        return saveDraft(
          await action(
            'Spara kopian med oförändrade kontorader',
            draftURL,
            'POST',
            () => saveButton.click(),
            responseSummary,
            [200, true, true, 2],
          ),
        )
      })
      if (twin) {
        compare('SQL kopians konton och SEK-belopp oförändrade', snapshot(twin), snapshot(rich))
        compare(
          'SQL kopian bevarar kostnadsställe, projekt och skattekod samt valuta, belopp och kurs',
          metadata(twin),
          metadata(rich),
        )
        await removeDraft(twin)
      }
      await removeDraft(rich)
    }
    // A valid persisted draft must still balance after individual lines are rounded to öre.
    const fractions = await check(
      'Halvören avvisas eller ger ett balanserat utkast',
      draftURL,
      'POST',
      {
        ...journalBody(),
        lines: [
          { ...debit(), debit_amount: 5.005 },
          { ...debit(), account_number: standard, debit_amount: 5.005 },
          { ...credit(), credit_amount: 10.01 },
        ],
      },
      (r) => {
        if ([400, 422].includes(r.http)) return true
        const lines = data(r)?.lines
        return (
          r.http === 200 &&
          lines?.length === 3 &&
          sumOre(lines.map((l) => Number(l.debit_amount) - Number(l.credit_amount))) === 0
        )
      },
      true,
    )
    const fractionId = saveDraft(fractions)
    if (fractionId) {
      const sums = snapshot(fractionId)
      compare('SQL debet mot kredit efter radvis öresavrundning', sums[1], sums[2])
      await removeDraft(fractionId)
    }
    compare('SQL nästa verifikationsnummer efter alla utkast', next(), before)
    await check(
      'Återbesök datum och serie efter borttagning',
      journal + query + '&status=draft',
      'GET',
      undefined,
      (r) => data(r).filter((e) => seen.has(e.id)).length,
      0,
    )
  } finally {
    await browser.close()
    for (const id of seen) await removeDraft(id)
    for (const n of created) await removeAccount(n)
    compare('SQL inga bokförda verifikationer från proven', noAssignments(), 0)
  }
})
