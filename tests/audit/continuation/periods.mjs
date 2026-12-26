// Disposable local audit only. Bootstrap a new company as in extended/control.mjs.
// Every fiscal period and all accounting changes after bootstrap go through the app.
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright'
import { suite, sql, uuid, origin } from './suite.mjs'
import { provision, login } from '../extended/local.mjs'

let index = 0
while (
  sql("select count(*) from auth.users where email='labperiods" + (index || '') + "@audit.example.org'") !==
  '0'
)
  index++
const actor = 'labperiods' + (index || '')
const owner = await provision(actor)
const company = uuid(randomUUID())
const admin = uuid(sql("select user_id from platform_roles where role='platform_admin' limit 1"))
const where = "company_id='" + company + "'"
const org = '556061' + String(index).padStart(4, '0')
const fp = '/api/bookkeeping/fiscal-periods',
  journal = '/api/bookkeeping/journal-entries'
const gaps = '/api/bookkeeping/voucher-gaps',
  ib = '/api/import/opening-balance/'
const data = (r) => r?.json?.data
const code = (r) => r.http
const refusal = (r) => [400, 409, 422].includes(r.http)
const nums = (q) => sql(q).split('|').map(Number)
const body = (y) => ({ name: 'Lab ' + y, period_start: y + '-01-01', period_end: y + '-12-31' })
const ownPeriod = (id) => where + " and id='" + uuid(id) + "'"
const periodFor = (y) =>
  sql('select id from fiscal_periods where ' + where + " and period_start='" + body(y).period_start + "'")
const entries = (id) => where + " and fiscal_period_id='" + uuid(id) + "'"
const state = (id) =>
  nums(
    'select count(*),count(locked_at),count(*) filter(where is_closed),count(closing_entry_id),count(opening_balance_entry_id) from fiscal_periods where ' +
      ownPeriod(id),
  )
const counts = (id) =>
  nums(
    "select count(*),count(*) filter(where status='posted'),count(*) filter(where status='draft'),count(*) filter(where status='reversed') from journal_entries where " +
      entries(id),
  )
const totals = (id) =>
  nums(
    'select ' +
      ['1930', '2091', '2099', '2611', '3001']
        .map((n) => "coalesce(sum(debit_amount-credit_amount) filter(where account_number='" + n + "'),0)")
        .join(',') +
      ' from journal_entry_lines where journal_entry_id in(select id from journal_entries where ' +
      entries(id) +
      " and status in('posted','reversed'))",
  )
const url = (id, key) => fp + '/' + uuid(id) + (key ? '/' + key : '')
const line = (account_number, debit_amount = 0, credit_amount = 0) => ({
  account_number,
  debit_amount,
  credit_amount,
})
const book = (id, date, amount = 125) => ({
  fiscal_period_id: uuid(id),
  entry_date: date,
  voucher_series: 'L',
  description: 'Lab försäljning',
  source_type: 'manual',
  lines: [line('1930', amount), line('3001', 0, amount * 0.8), line('2611', 0, amount * 0.2)],
})
const reopen = {
  reason: 'Lab kontroll av rättelse efter bokslut',
  requested_changes: ['Bokför utebliven försäljning'],
  annual_report_already_filed: false,
  tax_return_already_filed: false,
  designated_approver_name: 'Lab granskare',
}
function file(text) {
  const f = new FormData()
  f.set('file', new Blob([text], { type: 'text/csv' }), 'ib.csv')
  return f
}
async function bootstrap(actor, owner, company, org) {
  sql(`begin;
insert into companies(id,name,entity_type,org_number,created_by) values('${company}','Lab perioder','aktiebolag','${org}','${owner}');
insert into company_members(company_id,user_id,role) values('${company}','${owner}','owner');
insert into company_settings(company_id,company_name,accounting_method,onboarding_complete,entity_type)
values('${company}','Lab perioder','accrual',true,'aktiebolag') on conflict(company_id) do nothing;
insert into user_preferences(user_id,active_company_id) values('${owner}','${company}') on conflict(user_id) do update set active_company_id=excluded.active_company_id;
select set_config('request.jwt.claims','{"sub":"${admin}","role":"authenticated"}',true);
select set_config('request.jwt.claim.sub','${admin}',true);
select set_config('request.jwt.claim.role','authenticated',true);
select platform_grant_complimentary_full_access('${company}');
insert into chart_of_accounts(user_id,company_id,account_number,account_name,account_class,account_type,normal_balance)
 values ('${owner}','${company}','1930','Bank',1,'asset','debit'),('${owner}','${company}','2091','Eget kapital',2,'equity','credit'),('${owner}','${company}','2099','Resultat',2,'equity','credit'),('${owner}','${company}','3001','Försäljning',3,'revenue','credit'),('${owner}','${company}','2611','Utgående moms',2,'liability','credit')
 on conflict(company_id,account_number) do nothing;
commit;`)
  const ctx = await login(actor)
  try {
    const docs = await ctx.client.rpc('pending_legal_documents')
    if (docs.data?.length)
      await ctx.send('/api/legal/accept', 'POST', {
        versionIds: docs.data.map((d) => d.legal_text_version_id),
      })
  } finally {
    await ctx.close()
  }
}
await bootstrap(actor, owner, company, org)

async function newPeriodDialog({ check, compare, blocked }, year, expectBlocked) {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
  try {
    const ctx = await browser.newContext({
      locale: 'sv-SE',
      timezoneId: 'Europe/Stockholm',
      serviceWorkers: 'block',
      viewport: { width: 1440, height: 960 },
    })
    const p = await ctx.newPage()
    p.setDefaultTimeout(7500)
    p.setDefaultNavigationTimeout(30000)
    await ctx.route('**/*', (route) => {
      const req = route.request(),
        u = new URL(req.url())
      if (![origin, 'http://127.0.0.1:58431'].includes(u.origin) || u.pathname === '/api/currency/rate')
        return route.abort()
      if (u.pathname.startsWith('/api/bookkeeping/') && req.method() !== 'GET') {
        if (
          u.pathname !== fp ||
          req.method() !== 'POST' ||
          req.postDataJSON()?.period_start !== body(year).period_start
        )
          return route.abort()
      }
      return route.continue()
    })
    await p.goto(origin + '/login')
    await p.locator('[name=email]').fill(actor + '@audit.example.org')
    await p.locator('[name=password]').fill(process.env.NKPW)
    await p.locator('form button[type=submit]').last().click()
    await p.waitForURL((u) => u.pathname !== '/login', { waitUntil: 'commit' })
    const main = p.locator('main').last(),
      dialog = p.getByRole('dialog').last()
    const role = (name, scope = main, type = 'button') =>
      scope.getByRole(type, { name, exact: typeof name === 'string' }).first()
    await p.goto(origin + '/bookkeeping', { waitUntil: 'domcontentloaded' })
    await role(/^Ny verifikation/, main, 'tab').click()
    const date = main.locator('input[type=date]:visible').first()
    await date.fill(year + '-02-20')
    const open = role('Skapa räkenskapsår')
    await open.click()
    const dates = dialog.locator('input[type=date]')
    compare(
      'UI föreslår kalenderår ' + year,
      [await dates.first().inputValue(), await dates.last().inputValue()],
      [body(year).period_start, body(year).period_end],
    )
    await role('Avbryt', dialog).click()
    await dialog.waitFor({ state: 'hidden' })
    compare('UI avbryt skapar ingen period ' + year, !periodFor(year), true)
    await open.click()
    const res = await check(
      'UI skapa år ' + year + ' från ny verifikation',
      fp,
      'POST',
      undefined,
      code,
      expectBlocked ? 409 : 201,
      async () => {
        const start = performance.now()
        const [response] = await Promise.all([
          p.waitForResponse((r) => r.request().method() === 'POST' && r.url() === origin + fp),
          role('Skapa', dialog).click(),
        ])
        return {
          http: response.status(),
          ms: Math.round(performance.now() - start),
          json: await response.json(),
        }
      },
    )
    if (res?.http === 409) {
      compare(
        'API anger blockorsak och blockerande år',
        [
          res.code === 'PERIOD_CREATE_BLOCKED_BY_OPEN_PERIODS' ||
            res.json.error?.code === 'PERIOD_CREATE_BLOCKED_BY_OPEN_PERIODS',
          res.json.error?.details?.blockingPeriods?.length ?? 0,
        ],
        [true, 1],
      )
      await p.waitForTimeout(1250)
      compare(
        'UI förklarar öppet föregående år',
        await dialog.getByText('Föregående räkenskapsår är öppet', { exact: true }).isVisible(),
        true,
      )
      compare('UI visar Lås året och skapa', await role('Lås året och skapa', dialog).isVisible(), true)
      compare(
        'UI ger synlig återkoppling vid nekad period',
        await p
          .getByText(/låsa föregående räkenskapsår|Kunde inte skapa räkenskapsår/)
          .first()
          .isVisible(),
        true,
      )
    } else if (res?.http === 201) {
      await dialog.waitFor({ state: 'hidden' })
      await open.waitFor({ state: 'hidden' })
      compare('UI datum kvar efter periodskapande', await date.inputValue(), year + '-02-20')
    }
  } catch (e) {
    blocked('UI skapa period ' + year, e.name)
  } finally {
    await browser.close()
  }
}

await suite(
  'periods',
  async (tools) => {
    const { check, compare, blocked } = tools
    const get = (name, path, extract, expected) => check(name, path, 'GET', undefined, extract, expected)
    const post = (name, path, payload = {}, extract = code, expected = 200) =>
      check(name, path, 'POST', payload, extract, expected)
    const denied = (name, path, payload = {}) => post(name, path, payload, refusal, true)
    const patch = (name, id, payload, success = false) =>
      check(name, url(id), 'PATCH', payload, success ? code : refusal, success ? 200 : true)
    const testStatus = (name, id, date, status) =>
      get(
        name,
        fp + '/period-status?date=' + date,
        (r) => [r.http, data(r)?.period_id === id, data(r)?.status],
        [200, true, status],
      )
    const posted = (id, date, amount = 125) =>
      post('Bokför försäljning ' + date, journal, book(id, date, amount), (r) => [r.http, data(r)?.status], [
        200,
        'posted',
      ])
    const gapTest = (name, id, series = 'L') =>
      get(
        name,
        gaps + '?fiscal_period_id=' + id + '&voucher_series=' + series,
        (r) => [data(r)?.totalGaps, data(r)?.unexplainedGaps],
        [0, 0],
      )
    const gap = (id, from, to) => ({
      fiscal_period_id: id,
      voucher_series: 'L',
      gap_start: from,
      gap_end: to,
      explanation: 'Lab granskning av serien',
    })
    const reports = async (id, suffix, expected) => {
      await get(
        'Balansrapport ' + suffix,
        '/api/reports/balance-sheet?period_id=' + id,
        (r) => [data(r)?.total_assets, data(r)?.total_equity_liabilities],
        [expected[0], expected[0]],
      )
      await get(
        'Resultatrapport ' + suffix,
        '/api/reports/resultatrapport?period_id=' + id,
        (r) => data(r)?.net_result_current,
        expected[1],
      )
      await get(
        'Råbalans ' + suffix,
        '/api/reports/trial-balance?period_id=' + id,
        (r) => data(r)?.isBalanced,
        true,
      )
    }
    const opening = (label, id, expected) =>
      get(
        'Ingående balans ' + label,
        url(id, 'opening-balances'),
        (r) =>
          ['1930', '2091', '2099', '2611', '3001'].map(
            (n) => data(r)?.find((a) => a.account_number === n)?.balance ?? 0,
          ),
        expected,
      )
    const created = await get(
      'Nytt isolerat bolag utan perioder',
      fp,
      (r) => [r.http, data(r)?.length, r.json?.canCreateFiscalYear],
      [200, 0, true],
    )
    if (data(created)?.length !== 0) return blocked('Periodprov', 'Bolaget saknar tom utgångspunkt')
    await denied('Slut före start nekas', fp, { ...body(2025), period_end: '2024-12-31' })
    await denied('Nitton månaders räkenskapsår nekas', fp, { ...body(2025), period_end: '2026-07-31' })
    const initial = await post('Skapa första räkenskapsåret via API', fp, body(2025), code, 201)
    const id = periodFor(2025)
    if (!id || id !== data(initial)?.id) return blocked('Periodprov', 'Eget första år saknas')
    compare('SQL öppet och utan bokningar', state(id), [1, 0, 0, 0, 0])
    await post('Samma datumintervall igen ger samma år', fp, body(2025), (r) => data(r)?.id === id, true)
    await denied('Delvis överlappande år nekas', fp, { ...body(2026), period_start: '2025-12-01' })
    await denied('Nytt år med avbrott i datumföljden nekas', fp, body(2027))
    await patch('Namnbyte före bokföring', id, { name: 'Lab startår' }, true)
    await patch('Slut mitt i månad nekas', id, { period_end: '2025-11-29' })
    await patch('Första år kortare än sex månader nekas vid ändring', id, { period_end: '2025-05-31' })
    await patch('Ändra tom period till elva månader', id, { period_end: '2025-11-30' }, true)
    await patch('Återställ till tolv månader', id, { period_end: '2025-12-31' }, true)
    await testStatus('Månadsslut i öppen period', id, '2025-02-28', 'open')
    await get(
      'Ogiltig skottdag avvisas',
      fp + '/period-status?date=2026-02-29',
      (r) => [refusal(r), data(r)?.status === 'open'],
      [true, false],
    )
    await denied('Året kan inte stängas olåst', url(id, 'close'))
    await denied('Omöppning av öppet år ger klientfel', url(id, 'reopen'), reopen)
    await newPeriodDialog(tools, 2026, true)
    const csv = 'Konto;Kontonamn;Debet;Kredit\r\n1930;Bank;750,00;0,00\r\n2091;Kapital;0,00;750,00\r\n'
    await post(
      'Läs IB från svensk CSV med separata debet och kredit',
      ib + 'parse',
      file(csv),
      (r) => [
        r.http,
        data(r)?.rows?.length,
        data(r)?.is_balanced,
        data(r)?.total_debit,
        data(r)?.total_credit,
      ],
      [200, 2, true, 750, 750],
    )
    await post(
      'Läs IB med negativa nettobelopp och mellanslag',
      ib + 'parse',
      file('Konto;Saldo\n1930;1 250,50\n2091;-1 250,50\n'),
      (r) => [
        r.http,
        data(r)?.rows?.length,
        data(r)?.is_balanced,
        data(r)?.total_debit,
        data(r)?.total_credit,
      ],
      [200, 2, true, 1250.5, 1250.5],
    )
    const quoted = await post(
      'Citerade belopp i samma IB ger båda sidor',
      ib + 'parse',
      file(csv.replace(/(\d+,\d+)/g, '"$1"')),
      (r) => [
        r.http,
        data(r)?.rows?.length,
        data(r)?.is_balanced,
        data(r)?.total_debit,
        data(r)?.total_credit,
      ],
      [200, 2, true, 750, 750],
    )
    await post(
      'Citerade nettobelopp bevarar femtio öre',
      ib + 'parse',
      file('Konto;Saldo\n1930;"1 250,50"\n2091;"-1 250,50"\n'),
      (r) => [r.http, data(r)?.total_debit, data(r)?.total_credit],
      [200, 1250.5, 1250.5],
    )
    const ob = (lines) => ({ fiscal_period_id: id, lines })
    await denied(
      'IB med resultatkonto avvisas',
      ib + 'execute',
      ob([line('1930', 750), line('3001', 0, 750)]),
    )
    await denied('Obalanserad IB avvisas', ib + 'execute', ob([line('1930', 750), line('2091', 0, 749.99)]))
    compare('SQL inga spår efter avvisade IB', counts(id), [0, 0, 0, 0])
    const ibLines = [line('1930', 750), line('2091', 0, 750)]
    const listed = data(quoted)?.rows?.map(({ account_number, debit_amount, credit_amount }) =>
      line(account_number, debit_amount, credit_amount),
    )
    const imported = await post(
      'Importera balanserad IB',
      ib + 'execute',
      ob(JSON.stringify(listed) === JSON.stringify(ibLines) ? listed : ibLines),
      (r) => [r.http, data(r)?.success, data(r)?.lines_created, data(r)?.total_credit],
      [200, true, 2, 750],
    )
    compare('SQL kopplad IB och rätt tecken', totals(id), [750, -750, 0, 0, 0])
    if (!data(imported)?.success) return blocked('Bokslut', 'Import av IB misslyckades')
    await denied('Samma IB en andra gång avvisas', ib + 'execute', ob(ibLines))
    await opening('första året', id, [750, -750, 0, 0, 0])
    await posted(id, '2025-02-28')
    await patch('Namn efter bokföring kan uppdateras', id, { name: 'Lab starträkenskapsår' }, true)
    await patch('Datum efter bokföring kan inte ändras', id, { period_end: '2025-11-30' })
    await get('Två poster med IB och försäljning', url(id, 'entry-count'), (r) => data(r)?.posted_count, 2)
    await gapTest('Serie L saknar luckor', id)
    await post(
      'Omvänd lucka får inget sparat svar',
      gaps,
      gap(id, 3, 2),
      (r) => r.http >= 400 && r.http < 500,
      true,
    )
    const gapResponse = await post(
      'Försök att spara befintligt nummer som lucka avvisas',
      gaps,
      gap(id, 1, 1),
      (r) => r.http >= 400 && r.http < 500,
      true,
    )
    compare(
      'SQL inga förklaringar för nummer som finns',
      Number(sql('select count(*) from voucher_gap_explanations where ' + entries(id) + ' and gap_start=1')),
      0,
    )
    await gapTest('Visade luckor efter förklaringsförsök', id)
    if (gapResponse?.http === 403)
      blocked(
        'Validering av luckintervall och sparad förklaring',
        '403 för ägare i testbolag utan team och ingen faktisk lucka',
      )
    await reports(id, 'före bokslut', [875, 100])
    const ye = url(id, 'year-end')
    const preview = async (label, profit) =>
      get(
        'Bokslutsförslag ' + label,
        ye,
        (r) => [
          r.http,
          data(r)?.validation?.ready,
          !!data(r)?.preview?.previewId,
          data(r)?.preview?.netResult,
          data(r)?.preview?.closingAccount === '2099',
        ],
        [200, true, true, profit, true],
      )
    const cash = url(id, 'manual-cash-reconciliation')
    function evidence(amount) {
      const bytes = execFileSync('python3', [
        '-c',
        `import sys
from reportlab.pdfgen import canvas
f=canvas.Canvas(sys.stdout.buffer,invariant=1)
f.drawString(72,720,'Nordklart synthetic cash statement 2025-12-31 SEK ${amount}')
f.showPage()
f.save()`,
      ])
      const f = new FormData()
      f.set('file', new File([bytes], 'labperiods.pdf', { type: 'application/pdf' }))
      f.set('statement_balance', String(amount).replace('.', ','))
      return f
    }
    const cashStatus = (label, amount, matched) =>
      get(
        'Avstämning ' + label,
        cash,
        (r) => [data(r)?.length, Number(data(r)?.[0]?.ledger_balance), data(r)?.[0]?.is_reconciled],
        [1, amount, matched],
      )
    const reconcile = async (amount) => {
      const r = await post(
        'Stäm av bank med lokalt underlag ' + amount,
        cash,
        evidence(amount),
        (r) => [r.http, data(r)?.status?.[0]?.is_reconciled],
        [201, true],
      )
      const rid = data(r)?.status?.[0]?.reconciliation_id
      if (rid)
        await get(
          'Öppna underlag efter avstämning ' + amount,
          cash + '/' + uuid(rid) + '/evidence',
          code,
          307,
        )
    }
    const dbBlockers = () =>
      sql("select code from public.year_end_db_blockers('" + company + "','" + id + "')")
        .split('\n')
        .filter(Boolean)
    await cashStatus('före bokslut', 875, false)
    compare('SQL manuell avstämning krävs', dbBlockers().includes('manual_cash_reconciliation_missing'), true)
    await get(
      'Bokslutsförslag med saknad avstämning ger blockorsak',
      ye,
      (r) => [r.http, r.code === 'YEAR_END_READINESS_BLOCKED'],
      [409, true],
    )
    await denied('Balans med ett öres differens avvisas', cash, evidence(875.01))
    await reconcile(875)
    await cashStatus('korrekt saldo', 875, true)
    compare('SQL inga blockerande villkor efter avstämning', dbBlockers().length, 0)
    const first = await preview('första version', 100)
    await posted(id, '2025-11-01', 25)
    const exec = (pr) => ({ preview_id: uuid(data(pr).preview.previewId) })
    if (data(first)?.preview?.previewId)
      await denied('Äldre förslag efter ny bokföring avvisas', ye, exec(first))
    compare('SQL inaktuellt förslag lämnar perioden öppen', state(id), [1, 0, 0, 0, 1])
    compare('SQL aktuella saldon före bokslut', totals(id), [900, -750, 0, -30, -120])
    await cashStatus('efter ytterligare bokföring', 900, false)
    await reconcile(900)
    const fresh = await preview('uppdaterat efter försäljning', 120)
    const result = data(fresh)?.preview?.previewId
      ? await post('Genomför bokslut från aktuellt förslag', ye, exec(fresh))
      : null
    compare('SQL bokslut låser och stänger första året', state(id), [1, 1, 1, 1, 1])
    if (!data(result)?.runId) blocked('Årsslut', 'Inget genomfört bokslut')
    else {
      const next = periodFor(2026)
      compare(
        'SQL nollställt resultatkonto och årets resultat på eget kapital',
        totals(id),
        [900, -750, -120, -30, 0],
      )
      compare('SQL IB i efterföljande år', totals(next), [900, -750, -120, -30, 0])
      compare('SQL nästa period är öppen med länk till föregående år', state(next), [1, 0, 0, 0, 1])
      compare(
        'SQL länk till föregående år finns',
        sql('select previous_period_id from fiscal_periods where ' + ownPeriod(next)) === id,
        true,
      )
      await testStatus('Periodstatus efter bokslut', id, '2025-12-31', 'closed')
      const run = uuid(data(result).runId)
      await post(
        'Samma förslag genomförs bara en gång',
        ye,
        exec(fresh),
        (r) => [r.http, data(r)?.runId === run],
        [200, true],
      )
      compare('SQL en IB efter upprepat bokslut', counts(next), [1, 1, 0, 0])
      await denied('Stängning av stängt år nekas', url(id, 'close'))
      const beforeClosed = counts(id)
      await denied('Nya poster i stängt år ger klientfel', journal, book(id, '2025-12-31'))
      compare('SQL ingen ny post i det stängda året', counts(id), beforeClosed)
      await patch('Namnbyte i stängt år nekas', id, { name: 'Lab får inte sparas' })
      await reports(next, 'nästa år', [900, 0])
      await opening('nästa år', next, [900, -750, -120, -30, 0])
      const continuity = await get(
        'IB och UB stämmer mellan åren',
        '/api/reports/continuity-check?period_id=' + next,
        (r) => [data(r)?.valid, data(r)?.checked_accounts],
        [true, 4],
      )
      const runs = ye + '/runs'
      await get(
        'Exakt en genomförd bokslutskörning',
        runs,
        (r) => [data(r)?.filter((a) => a.status === 'closed').length, r.json?.committedResult?.runId === run],
        [1, true],
      )
      if (data(continuity)?.valid)
        await post('Kvittera kontrollerad IB mot UB', runs + '/' + run + '/acknowledge', {
          statement_version: 'ib-ub-review-v1',
          statement_text: 'Lab har kontrollerat utgående balans mot ingående balans.',
          continuity_snapshot: data(continuity),
        })
      await get(
        'Kvittens synlig i bokslutshistorik',
        runs,
        (r) => !!r.json?.committedResult?.acknowledgedAt,
        true,
      )
      const again = url(id, 'reopen')
      await post(
        'Simulerad redan inlämnad rapport blockerar omöppning',
        again,
        { ...reopen, annual_report_already_filed: true },
        (r) => [r.http, data(r)?.status],
        [409, 'blocked'],
      )
      const request = await post(
        'Begär omöppning av eget bokslut',
        again,
        reopen,
        (r) => [r.http, data(r)?.status],
        [201, 'requested'],
      )
      if (!data(request)?.id) {
        compare(
          'SQL antal sparade ansökningar om omöppning',
          Number(sql('select count(*) from fiscal_period_reopen_requests where ' + entries(id))),
          2,
        )
        compare('SQL misslyckad omöppning lämnar bokslut orört', state(id), [1, 1, 1, 1, 1])
        blocked('Godkännande och bokslut på nytt', 'Begäran om omöppning gav inget ärende')
      } else {
        const approve = again + '/' + uuid(data(request).id) + '/approve'
        const note = { approval_note: 'Granskning i isolerat labb' }
        const decision = await post(
          'Godkänn omöppning för testbolag',
          approve,
          note,
          (r) => [r.http, data(r)?.status],
          [200, 'reopened'],
        )
        await get(
          'Historik efter beslut',
          again,
          (r) => data(r)?.filter((a) => a.status === 'reopened').length,
          1,
        )
        if (data(decision)?.status === 'reopened') {
          compare('SQL öppet efter omöppning', state(id), [1, 0, 0, 0, 1])
          compare('SQL bortkopplad IB i följande år', state(next), [1, 0, 0, 0, 0])
          compare('SQL ursprungligt resultat återställt', totals(id), [900, -750, 0, -30, -120])
          compare('SQL IB och dess storno tar ut varandra', totals(next), [0, 0, 0, 0, 0])
          await denied('Upprepat godkännande avvisas', approve, note)
          await posted(id, '2025-12-10', 25)
          await reports(id, 'efter omöppning', [925, 140])
          await cashStatus('efter ny post i omöppnat år', 925, false)
          await reconcile(925)
          const third = await preview('efter omöppning', 140)
          if (data(third)?.preview?.previewId) {
            const closed = await post('Bokslut på nytt efter rättelse', ye, exec(third))
            if (data(closed)?.runId) {
              compare('SQL IB efter andra bokslutet', totals(next), [925, -750, -140, -35, 0])
              await opening('efter andra bokslutet', next, [925, -750, -140, -35, 0])
            }
          }
        }
      }
    }
    const next = periodFor(2026)
    if (!next) return blocked('Nästa period', 'Saknar 2026')
    const draft = async (pid, date) =>
      post(
        'Nytt utkast ' + date,
        journal + '?as_draft=true',
        book(pid, date),
        (r) => [r.http, data(r)?.status, data(r)?.voucher_number],
        [200, 'draft', 0],
      )
    const commit = (pid, draftId, label, ok = false) => {
      if (
        !draftId ||
        sql(
          'select count(*) from journal_entries where ' +
            entries(pid) +
            " and id='" +
            uuid(draftId) +
            "' and status='draft'",
        ) !== '1'
      )
        return blocked(label, 'Utkast saknas')
      return post(label, journal + '/' + draftId + '/commit', {}, ok ? code : refusal, ok ? 200 : true)
    }
    await get('Framtida bokslut stoppas före årets slut', url(next, 'year-end'), code, 409)
    const pending = await draft(next, '2026-09-10')
    const pendingId = data(pending)?.id
    const lock = url(next, 'lock')
    const beforeLock = counts(next)
    await post(
      'Periodlås med utkast ska ge PERIOD_LOCK_HAS_DRAFTS',
      lock,
      {},
      (r) => [r.http, r.code === 'PERIOD_LOCK_HAS_DRAFTS'],
      [400, true],
    )
    compare('SQL öppet så utkastet kan bokföras', state(next)[1], 0)
    if (state(next)[1] === 1) {
      await commit(next, pendingId, 'Utkast som låsts in ska ge begripligt klientfel')
      compare('SQL efter försök att bokföra inlåst utkast', counts(next), beforeLock)
    } else {
      await commit(next, pendingId, 'Bokför utkast före lås', true)
      await post('Lås 2026 efter bokföring', lock)
    }
    await testStatus('Periodstatus låst 2026', next, '2026-09-10', 'locked')
    await post('Upprepat lås', lock, {}, code, 409)
    await denied('Stängning utan bokslutsverifikation nekas', url(next, 'close'))
    await patch('Låst period kan inte byta namn', next, { name: 'Lab låst' })
    const lockedCounts = counts(next)
    await denied('Bokföring i låst period ger klientfel', journal, book(next, '2026-09-12'))
    compare('SQL lås förhindrar ny bokföring', counts(next), lockedCounts)
    await denied('Import av IB i låst period nekas', ib + 'execute', {
      fiscal_period_id: next,
      lines: ibLines,
    })
    await newPeriodDialog(tools, 2027, false)
    if (!periodFor(2027)) await post('År efter låst period via API', fp, body(2027), code, 201)
    const p27 = periodFor(2027)
    if (!p27) return blocked('Periodändring', 'Saknar 2027')
    compare(
      'SQL 2027 länkar föregående år',
      sql('select previous_period_id from fiscal_periods where ' + ownPeriod(p27)) === next,
      true,
    )
    await denied('Avbrott vid ny period nekas', fp, { ...body(2028), period_start: '2028-02-01' })
    await patch('Avbrott vid ändring av befintligt år nekas', p27, { period_start: '2027-02-01' })
    const january = () =>
      sql('select period_start from fiscal_periods where ' + ownPeriod(p27)) === '2027-01-01'
    compare('SQL obruten följd efter ändringsförsök', january(), true)
    if (!january()) await patch('Återställ januari i tomt år', p27, { period_start: '2027-01-01' }, true)
    const atStart = await draft(p27, '2027-01-10')
    await patch('Periodens start får inte flytta ut ett utkast', p27, { period_start: '2027-02-01' })
    const outside = (status) =>
      Number(
        sql(
          "select count(*) from journal_entries e join fiscal_periods f on f.id=e.fiscal_period_id where e.company_id='" +
            company +
            "' and f.id='" +
            p27 +
            "' and e.status='" +
            status +
            "' and e.entry_date not between f.period_start and f.period_end",
        ),
      )
    compare('SQL inget utkast före periodens nya start', outside('draft'), 0)
    if (!january() && outside('draft') === 1) {
      await commit(p27, data(atStart)?.id, 'Bokföring av utkast utanför aktuella datumgränser avvisas')
      compare('SQL inga bokförda verifikationer utanför räkenskapsåret', outside('posted'), 0)
      if (outside('posted')) {
        await testStatus('Bokförd dags period kan hittas', p27, '2027-01-10', 'open')
        await reports(p27, 'år med bokning utanför datumgräns', [1025, 100])
        await get(
          'Årets SIE innehåller inga verifikationsdatum utanför perioden',
          '/api/reports/sie-export?period_id=' + p27,
          (r) => [
            r.http,
            Array.from(r.bytes.toString('latin1').matchAll(/^#VER "[A-Z]" [0-9]+ (\d{8}) /gm)).filter(
              (m) => m[1] < '20270201',
            ).length,
          ],
          [200, 0],
        )
      } else await patch('Återställ start efter flyttat utkast', p27, { period_start: '2027-01-01' }, true)
    }
    if (counts(p27)[2] && january())
      await commit(p27, data(atStart)?.id, 'Bokför utkast när datumet ryms', true)
    await post('Lås eget 2027 utan utkast', url(p27, 'lock'))
    compare('SQL låst 2027 utan bokslut', state(p27), [1, 1, 0, 0, 0])
    const same = await Promise.all(
      [1, 2].map((n) => post('Samtidigt skapande av skottår ' + n, fp, body(2028), code, 201)),
    )
    compare(
      'Dubbla anrop får samma period',
      Boolean(data(same[0])?.id && data(same[0]).id === data(same[1])?.id),
      true,
    )
    const p28 = periodFor(2028)
    if (!p28) return blocked('Skottår', 'Saknar 2028')
    await testStatus('Skottdag kan användas', p28, '2028-02-29', 'open')
    await posted(p28, '2028-02-29')
    await denied('Årets sista dag i föregående period avvisas', journal, book(p28, '2027-12-31'))
    await denied('Första dagen året efter avvisas', journal, book(p28, '2029-01-01'))
    compare('SQL endast skottdagen bokförd 2028', counts(p28), [1, 1, 0, 0])
    await gapTest('Ingen nummerserielucka efter två felaktiga datum', p28)
    await get(
      'Fyra år i fallande ordning med unika rader',
      fp,
      (r) => data(r)?.map((a) => Number(a.period_start.slice(0, 4))),
      [2028, 2027, 2026, 2025],
    )
    compare(
      'SQL antal perioder, stängda och låsta år',
      nums(
        'select count(*),count(*) filter(where is_closed),count(locked_at) from fiscal_periods where ' +
          where,
      ),
      [4, 1, 3],
    )
    // Independent SQL controls: sum each of the first two years including its
    // linked opening voucher once. Neither year contains a date outside its bounds.
    const bank = (pid) =>
      Number(
        sql(
          "select coalesce(sum(l.debit_amount-l.credit_amount),0) from journal_entries e join journal_entry_lines l on l.journal_entry_id=e.id where e.company_id='" +
            company +
            "' and e.fiscal_period_id='" +
            pid +
            "' and e.status in ('posted','reversed') and l.account_number='1930'",
        ),
      )
    const exportBalances = async (pid, label, expected) => {
      await get(
        'SIE bankkonto IB och UB ' + label,
        '/api/reports/sie-export?period_id=' + pid,
        (r) => {
          const text = r.bytes.toString('latin1')
          const amount = (key) =>
            Number(text.match(new RegExp('^#' + key + ' 0 1930 (-?[0-9.]+)', 'm'))?.[1] ?? 0)
          return [r.http, amount('IB'), amount('UB')]
        },
        [200, ...expected],
      )
    }
    for (const [year, pid, expected] of [
      [2025, id, 750],
      [2026, next, 900],
    ]) {
      compare('SQL bankkonto inklusive IB en gång ' + year, bank(pid), 900)
      compare(
        'SQL samtliga bokningar ryms inom datum ' + year,
        Number(
          sql(
            "select count(*) from journal_entries e join fiscal_periods f on f.id=e.fiscal_period_id where e.company_id='" +
              company +
              "' and f.id='" +
              pid +
              "' and e.entry_date not between f.period_start and f.period_end",
          ),
        ),
        0,
      )
      await get(
        'Huvudbok bankkonto IB och UB ' + year,
        '/api/reports/general-ledger?account_from=1930&account_to=1930&period_id=' + pid,
        (r) => [data(r)?.accounts?.[0]?.opening_balance, data(r)?.accounts?.[0]?.closing_balance],
        [expected, bank(pid)],
      )
      await exportBalances(pid, year, [expected, bank(pid)])
    }
    if (outside('posted')) {
      compare(
        'SQL bankräkning 2026 plus alla bokade rörelser en gång',
        [bank(next), bank(p27), bank(p28)],
        [900, 125, 125],
      )
      await opening('2027 mot föregående års UB', p27, [900, -750, -120, -30, 0])
      await exportBalances(p27, 2027, [bank(next), bank(next) + bank(p27)])
      await get(
        'Kontinuitetskontrollen varnar 2027',
        '/api/reports/continuity-check?period_id=' + p27,
        (r) => [r.http, data(r)?.valid, data(r)?.discrepancies?.length],
        [200, false, 2],
      )
      await get(
        'Kontinuitetskontrollen följer felet till 2028',
        '/api/reports/continuity-check?period_id=' + p28,
        (r) => [r.http, data(r)?.valid, data(r)?.discrepancies?.length],
        [200, false, 2],
      )
      await exportBalances(p28, 2028, [bank(next) + bank(p27), bank(next) + bank(p27) + bank(p28)])
      await get(
        'Råbalans 2028 balanserar',
        '/api/reports/trial-balance?period_id=' + p28,
        (r) => [data(r)?.isBalanced, data(r)?.totalDebit, data(r)?.totalCredit],
        [true, 1150, 1150],
      )
    }

    // Independent control, no shifted dates, no drafts and no earlier balances.
    const controlActor = actor + 'control'
    if (sql("select count(*) from auth.users where email='" + controlActor + "@audit.example.org'") !== '0')
      return blocked('Kontroll med obrutna år', 'Eget kontonamn upptaget')
    const controlOwner = await provision(controlActor)
    const controlCompany = uuid(randomUUID())
    await bootstrap(controlActor, controlOwner, controlCompany, '556062' + String(index).padStart(4, '0'))
    const control = await login(controlActor)
    try {
      const call = (name, path, method, payload, extract, expected) =>
        check('Kontroll ' + name, path, method, payload, extract, expected, control.send)
      for (const year of [2025, 2026]) {
        const response = await call('nytt obrutet kalenderår ' + year, fp, 'POST', body(year), code, 201)
        const pid = uuid(data(response)?.id)
        if (
          sql(
            "select count(*) from fiscal_periods where company_id='" +
              controlCompany +
              "' and id='" +
              pid +
              "'",
          ) !== '1'
        )
          throw Error('Control period required')
        await call('bokför 125 kr ' + year, journal, 'POST', book(pid, year + '-06-01'), code, 200)
        const amount = year === 2025 ? 125 : 250
        await call(
          'råbalans ' + year,
          '/api/reports/trial-balance?period_id=' + pid,
          'GET',
          undefined,
          (r) => [data(r)?.isBalanced, data(r)?.totalDebit, data(r)?.totalCredit],
          [true, amount, amount],
        )
        await call(
          'balansräkning ' + year,
          '/api/reports/balance-sheet?period_id=' + pid,
          'GET',
          undefined,
          (r) => [data(r)?.total_assets, data(r)?.total_equity_liabilities],
          [amount, amount],
        )
        if (year === 2025) await call('lås utan utkast och bokslut', url(pid, 'lock'), 'POST', {}, code, 200)
        else
          await call(
            'kontinuitetskontroll visar om jämförbara balanskonton stämmer',
            '/api/reports/continuity-check?period_id=' + pid,
            'GET',
            undefined,
            (r) => [data(r)?.valid, data(r)?.discrepancies?.length],
            [true, 0],
          )
      }
      compare(
        'SQL två bokningar, inga utkast eller datumfel i kontrollbolag',
        nums(
          "select count(*),count(*) filter(where e.status='draft'),count(*) filter(where e.entry_date not between f.period_start and f.period_end) from journal_entries e join fiscal_periods f on f.id=e.fiscal_period_id where e.company_id='" +
            controlCompany +
            "'",
        ),
        [2, 0, 0],
      )
    } finally {
      await control.close()
    }
  },
  actor,
)
