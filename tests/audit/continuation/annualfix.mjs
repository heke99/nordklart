// Disposable K2 lab only. No signing provider, submissions or external calls.
// All journal changes use app endpoints. Only one synthetic reopen request if ordinary creation fails.
import { suite, sql, origin, uuid } from './suite.mjs'
import { makeK2, evidence } from './k2lab.mjs'
import { chromium } from 'playwright'
import { execFileSync } from 'node:child_process'
const { actor, owner, where } = await makeK2('labannualfix', '556083')
const n = (table, cond = 'true') =>
  Number(sql('select count(*) from ' + table + ' where ' + where + ' and (' + cond + ')'))
const array = (q) => JSON.parse(sql('select json_build_array(' + q))
const fp = '/api/bookkeeping/fiscal-periods',
  jn = '/api/bookkeeping/journal-entries'
const d = (r) => r?.json?.data,
  http = (r) => r.http
const state = (r) => [r.http, d(r)?.status]
const bad = (r) => r.http >= 400 && r.http < 500
const sig = 'arsredovisning_signature_requests',
  req = 'fiscal_period_reopen_requests'
const line = (account_number, debit_amount = 0, credit_amount = 0) => ({
  account_number,
  debit_amount,
  credit_amount,
})
const book = (id, date, description, lines) => ({
  fiscal_period_id: uuid(id),
  entry_date: date,
  voucher_series: 'L',
  description,
  lines,
})
const marks = () => [
  n('journal_entries'),
  n('journal_entries', "status='reversed'"),
  n('journal_entries', "status='posted'"),
]
const sid = (id) => "id='" + uuid(id) + "'"
const per = (id) => "fiscal_period_id='" + uuid(id) + "'"
const issue = (r, k) => r?.json?.lifecycle?.preflight?.issues?.some((i) => i.code === k)
const numbers = (id, list) =>
  list.map((ac) =>
    Number(
      sql(
        'select coalesce(sum(debit_amount-credit_amount),0) from journal_entry_lines where journal_entry_id in(select id from journal_entries where ' +
          where +
          ' and ' +
          per(id) +
          " and status in('posted','reversed')) and account_number='" +
          ac +
          "'",
      ),
    ),
  )
if (['fiscal_periods', 'journal_entries', sig, req, 'webhook_endpoints', 'webhooks'].some((t) => n(t) !== 0))
  throw Error('Fresh fixture required')
await suite(
  'annualfix',
  async ({ check, compare, blocked }) => {
    const post = (title, path, body, extract = http, expected = 200) =>
      check(title, path, 'POST', body, extract, expected)
    const get = (title, path, extract = http, expected = 200) =>
      check(title, path, 'GET', undefined, extract, expected)
    const period = await post(
      'Eget syntetiskt år före årsredovisning',
      fp,
      { period_start: '2025-01-01', period_end: '2025-12-31', name: 'Lab 2025' },
      http,
      201,
    )
    if (!d(period)?.id) return blocked('Räkenskapsår', 'Period saknas')
    const id = uuid(d(period).id),
      base = fp + '/' + id,
      ar = base + '/arsredovisning',
      sg = ar + '/signatures',
      re = base + '/reopen',
      ye = base + '/year-end'
    const readYear = () =>
      array(
        'is_closed,ledger_locked,closing_entry_id is not null) from fiscal_periods where ' +
          where +
          ' and ' +
          sid(id),
      )
    const current = () => numbers(id, ['1930', '3001', '2611', '2099'])
    await post(
      'Försäljning med moms inför bokslut',
      jn,
      book(id, '2025-03-06', 'Provbokslut', [
        line('1930', 12500),
        line('3001', 0, 10000),
        line('2611', 0, 2500),
      ]),
      state,
      [200, 'posted'],
    )
    await post(
      'Bankavstämning med syntetiskt kontoutdrag',
      base + '/manual-cash-reconciliation',
      evidence(12500),
      http,
      201,
    )
    await post(
      'Lokal provbild av bolaget',
      base + '/historical-support',
      {
        action: 'create_company_snapshot',
        lock: true,
        business_description: 'Provbokslut',
        registered_office: 'Provort',
      },
      http,
      201,
    )
    const pre = await get(
      'Bokslutsförslag med periodens resultat',
      ye,
      (r) => [r.http, d(r)?.preview?.netResult],
      [200, 10000],
    )
    if (d(pre)?.preview?.previewId)
      await post('Stäng räkenskapsåret', ye, { preview_id: uuid(d(pre).preview.previewId) })
    compare('SQL stängt och låst år med länk till bokslut', readYear(), [true, true, true])
    const next = sql('select id from fiscal_periods where ' + where + " and previous_period_id='" + id + "'")
    const initial = marks(),
      cur = current()
    compare(
      'SQL bokslut registrerar resultat och behåller bank och moms',
      [cur[0], cur[2], cur[3]],
      [12500, -2500, -10000],
    )
    const ib = () => (next ? numbers(next, ['1930', '2611', '2099']) : [])
    const initialIb = ib()
    compare('SQL nästa års ingående balans', initialIb, [12500, -2500, -10000])
    await get('Årsredovisning saknar undertecknare', ar, (r) => [r.http, issue(r, 'SIGNATURES_INCOMPLETE')], [
      200,
      true,
    ])
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
    try {
      const ctx = await browser.newContext({
        locale: 'sv-SE',
        timezoneId: 'Europe/Stockholm',
        viewport: { width: 1440, height: 910 },
        serviceWorkers: 'block',
        proxy: { server: 'http://127.0.0.1:9', bypass: '127.0.0.1' },
      })
      let mockConnected = false,
        mockCount = 0
      await ctx.route('**/*', (route) => {
        const u = new URL(route.request().url())
        if (![origin, 'http://127.0.0.1:58431'].includes(u.origin)) return route.abort()
        if (u.pathname === '/api/extensions/ext/skatteverket/status') {
          mockCount++
          return route.fulfill({ json: { connected: mockConnected } })
        }
        if (
          /^\/api\/(extensions\/ext|skatteverket|bankid|currency|vat\/|tax-submissions)/i.test(u.pathname) ||
          /\/bankid\/|\/submit|\/submission/.test(u.pathname)
        )
          return route.abort()
        return route.continue()
      })
      const p = await ctx.newPage()
      p.setDefaultTimeout(7500)
      const path = '/bookkeeping/year-end/arsredovisning?period=' + id
      const loc = (k) => p.locator('#' + k)
      const btn = (name, root = p) => root.getByRole('button', { name, exact: true }).first()
      const seen = async (l, timeout = 4200) =>
        l
          .first()
          .waitFor({ timeout })
          .then(() => true)
          .catch(() => false)
      const annual = async () => {
        await p.goto(origin + path, { waitUntil: 'domcontentloaded' })
        await loc('signer-name').waitFor()
      }
      const click = async (title, url, button, extract = http, expect = 200, method = 'POST', answer) =>
        check(title, url, method, undefined, extract, expect, async () => {
          const t = performance.now()
          if (answer) p.once('dialog', (dlg) => dlg.accept(answer))
          const [r] = await Promise.all([
            p.waitForResponse((r) => new URL(r.url()).pathname === url && r.request().method() === method, {
              timeout: 8500,
            }),
            button.click({ noWaitAfter: true }),
          ])
          return {
            http: r.status(),
            json: await r.json().catch(() => null),
            ms: Math.round(performance.now() - t),
          }
        })
      await p.goto(origin + '/login?next=/bookkeeping/year-end/arsredovisning', {
        waitUntil: 'domcontentloaded',
      })
      await p.locator('[name=email]').fill(actor + '@audit.example.org')
      await p.locator('[name=password]').fill(process.env.NKPW)
      await p.locator('form button[type=submit]').last().click()
      await p.waitForURL((u) => u.pathname !== '/login', { waitUntil: 'commit', timeout: 18000 })
      await annual()
      const signCard = loc('annual-report-signatures'),
        add = btn('Lägg till', signCard),
        mark = btn('Markera som signerad', signCard)
      const patch = (name, signatureId, body, extract = http, expected = 200) =>
        check(name, sg + '/' + uuid(signatureId), 'PATCH', body, extract, expected)
      const synthetic = (suffix, role = 'VD') => ({ role, signer_name: 'LABPROV ' + suffix })
      const signed = (signed_at = '2026-03-18') => ({ status: 'signed', signed_at })
      const declined = { status: 'declined' }
      const pending = [200, 'pending']
      const initialSigner = synthetic('A', 'Styrelseordförande')
      const signerState = (id) =>
        array(
          'status,signed_at::date::text,bankid_signature_data is null) from ' +
            sig +
            ' where ' +
            where +
            ' and ' +
            sid(id),
        )
      await post('Validering av tomt namn', sg, { role: 'VD', signer_name: '' }, http, 400)
      await post('Validering av ej valbar befattning', sg, synthetic('A', 'Ekonomi'), http, 400)
      compare('SQL underkända försök skapar inga undertecknare', n(sig), 0)
      await loc('signer-name').fill('   ')
      compare('UI blanksteg aktiverar inte Lägg till', await add.isDisabled(), true)
      await loc('signer-role').selectOption(initialSigner.role)
      await loc('signer-name').fill(initialSigner.signer_name)
      const first = await click(
        'UI Lägg till syntetisk ordförande',
        sg,
        add,
        (r) => [
          ...state(r),
          d(r)?.role === initialSigner.role,
          d(r)?.signer_name === initialSigner.signer_name,
        ],
        [...pending, true, true],
      )
      if (d(first)?.id) {
        const s = uuid(d(first).id)
        await mark.waitFor()
        compare(
          'UI inväntar datum och tömmer namn',
          [
            await signCard.getByText('Väntar på underskrift').count(),
            (await loc('signer-name').inputValue()) === '',
          ],
          [1, true],
        )
        p.once('dialog', (dlg) => dlg.dismiss())
        await mark.click()
        compare('SQL avbryt datumfrågan lämnar förfrågan oförändrad', signerState(s), ['pending', null, true])
        await click('UI omöjligt kalenderdatum avvisas', sg + '/' + s, mark, http, 400, 'PATCH', '2026-02-29')
        compare('SQL ogiltigt datum lämnar ny möjlighet', signerState(s), ['pending', null, true])
        await click(
          'UI manuell testmarkering utan BankID',
          sg + '/' + s,
          mark,
          state,
          [200, 'signed'],
          'PATCH',
          signed().signed_at,
        )
        compare('SQL rätt dag och inga signaturbevis', signerState(s), ['signed', signed().signed_at, true])
        await annual()
        compare(
          'UI återläsning visar signerad och döljer knappen',
          [await seen(signCard.getByText('Signerad', { exact: true })), await mark.count()],
          [true, 0],
        )
        await patch('Oförändrat omförsök ger tydlig tillståndskonflikt', s, signed(), http, 409)
        await get(
          'En manuell markering tar bort ofullständig status',
          ar,
          (r) => [r.http, issue(r, 'SIGNATURES_INCOMPLETE')],
          [200, false],
        )
      }
      const make = (suffix) =>
        post('Skapa syntetisk datumkontroll ' + suffix, sg, synthetic(suffix), state, pending)
      const future = await make('B')
      if (d(future)?.id) {
        const s = uuid(d(future).id)
        await patch('Underskrift som ligger i framtiden ska avvisas', s, signed('2099-01-10'), bad, true)
        compare('SQL framtida underskrift förblir väntande', signerState(s), ['pending', null, true])
        await get(
          'Förkontroll godkänner inte en framtida underskriftsdag',
          ar,
          (r) => [
            r.http,
            r.json?.lifecycle?.preflight?.issues?.some(
              (i) => i.code.startsWith('SIGNATURE') && i.severity !== 'warning',
            ),
          ],
          [200, true],
        )
      }
      const old = await make('C')
      if (d(old)?.id) {
        const s = uuid(d(old).id)
        const inv = await patch(
          'Balansdagen ska avvisas före definitiv markering',
          s,
          signed('2025-12-31'),
          bad,
          true,
        )
        if (inv?.http === 200) {
          await get(
            'Förkontrollen hittar den lagrade felaktiga dagen',
            ar,
            (r) => [r.http, issue(r, 'SIGNATURE_DATE_NOT_AFTER_BALANCE_DATE')],
            [200, true],
          )
          await patch('Rätta underskriftsdagen enligt förkontrollens uppmaning', s, signed(), state, [
            200,
            'signed',
          ])
          await post(
            'Ny utkastversion efter felaktigt datum',
            ar + '/versions',
            { reason: 'Rätta datum i lokal provversion' },
            state,
            [201, 'draft'],
          )
          await get(
            'Nytt utkast ska kunna åtgärda tidigare datumfel',
            ar,
            (r) => [r.http, issue(r, 'SIGNATURE_DATE_NOT_AFTER_BALANCE_DATE')],
            [200, false],
          )
          compare(
            'SQL nytt utkast ärver inte ogiltig aktiv underskrift',
            n(sig, "status='signed' and signed_at::date='2025-12-31'"),
            0,
          )
        }
      }
      const deny = await make('D')
      if (d(deny)?.id) {
        const s = uuid(d(deny).id)
        await patch('Avböjd manuell markering', s, declined, state, [200, 'declined'])
        await patch('Avböjd förfrågan kan inte ändras direkt', s, signed(), http, 409)
        compare('SQL avböjd saknar datum och bevis', signerState(s), ['declined', null, true])
        await annual()
        compare(
          'UI visar avböjd efter omladdning',
          await seen(signCard.getByText('Avböjd', { exact: true })),
          true,
        )
        await get('Avböjd stoppar slutversion', ar, (r) => [r.http, issue(r, 'SIGNATURES_INCOMPLETE')], [
          200,
          true,
        ])
      }
      await get(
        'API återläser SQL-antal och inga BankID-bevis',
        sg,
        (r) => [
          r.http,
          d(r)?.length,
          d(r)?.every((s) => !s.bankid_signature_data && s.registry_verified === null),
        ],
        [200, n(sig), true],
      )
      compare(
        'SQL inga inlämningar, slutversioner eller förändrade verifikationer',
        [n('arsredovisning_submissions'), n('annual_report_versions'), marks()],
        [0, 0, initial],
      )
      await get(
        'PDF-utkast visar rätt provdag och ska inte ange framtida signeringsdatum',
        ar + '/pdf',
        (r) => {
          const text = execFileSync('pdftotext', ['-layout', '-', '-'], {
            input: r.bytes,
            encoding: 'utf8',
          }).normalize('NFC')
          return [r.http, text.includes(signed().signed_at), text.includes('2099-01-10')]
        },
        [200, true, false],
      )
      const reopen = {
        reason: 'Prov av omöppning i bokslutet',
        requested_changes: ['Rätta årsresultat'],
        annual_report_already_filed: false,
        tax_return_already_filed: false,
        designated_approver_name: 'LABPROV',
      }
      const approval = { approval_note: 'Lokal kontroll av bokslut' }
      const approve = btn('Godkänn och återöppna', loc('controlled-reopen'))
      await loc('reopen-reason').fill(reopen.reason)
      await loc('reopen-changes').fill(reopen.requested_changes[0])
      await loc('reopen-approver').fill(reopen.designated_approver_name)
      const applied = await click(
        'UI skapa giltig begäran om återöppning',
        re,
        btn('Skapa återöppningsbegäran'),
        state,
        [201, 'requested'],
      )
      compare('SQL väntande ärende efter ordinarie knapp', n(req, "status='requested'"), 1)
      if (applied?.http === 500) {
        compare(
          'UI felmeddelande efter avvisad begäran',
          await seen(p.getByText('Återöppningsbegäran kunde inte sparas', { exact: true })),
          true,
        )
        compare(
          'UI formuläret bevaras för nytt försök',
          (await loc('reopen-reason').inputValue()) === reopen.reason,
          true,
        )
      }
      await get('Ordinarie ärendet läsbart före reservprov', re, (r) => [r.http, d(r)?.length], [200, 1])
      const fixture = !n(req)
      if (fixture && readYear()[0] && next) {
        sql(`insert into fiscal_period_reopen_requests(company_id,fiscal_period_id,reason,requested_changes,
annual_report_already_filed,tax_return_already_filed,designated_approver_name,requested_by,status,period_snapshot,annual_report_snapshot,closing_entry_id,opening_balance_entry_id)
select f.company_id,f.id,'${reopen.reason}',to_jsonb(array['${reopen.requested_changes[0]}']::text[]),false,false,'LABPROV','${owner}','requested',to_jsonb(f)||jsonb_build_object('next_period_id',t.id,'next_period_opening_balance_entry_id',t.opening_balance_entry_id),to_jsonb(a),f.closing_entry_id,t.opening_balance_entry_id
from fiscal_periods f join fiscal_periods t on t.previous_period_id=f.id and t.company_id=f.company_id
left join annual_report_projects a on a.company_id=f.company_id and a.fiscal_period_id=f.id
where f.${where} and f.id='${id}' and f.is_closed and t.id='${uuid(next)}' and f.closing_entry_id is not null and t.opening_balance_entry_id is not null`)
        compare(
          'SQL eget separat reservärende med ursprungligt bokslut och IB',
          n(
            req,
            "status='requested' and closing_entry_id is not null and opening_balance_entry_id is not null and jsonb_typeof(requested_changes)='array'",
          ),
          1,
        )
      }
      const rid = sql('select id from ' + req + ' where ' + where + " and status='requested'")
      if (!rid) return blocked('Återöppning', 'Väntande ärende saknas')
      const approvalUrl = re + '/' + uuid(rid) + '/approve'
      const via = fixture ? 'SQL-reservärende' : 'ordinarie ärende'
      await get(
        'Hämta ' + via,
        re,
        (r) => [r.http, d(r)?.[0]?.status, d(r)?.[0]?.requested_changes?.length, d(r)?.[0]?.id === rid],
        [200, 'requested', 1, true],
      )
      await post('Kort motivering avvisas före beslut', approvalUrl, { approval_note: 'nej' }, http, 400)
      compare(
        'SQL ingen ändring av period eller ärende vid kort motivering',
        [marks(), n(req, "status='requested'"), readYear()],
        [initial, 1, [true, true, true]],
      )
      await annual()
      await approve.waitFor()
      p.once('dialog', (dlg) => dlg.dismiss())
      await approve.click()
      compare('UI avbruten beslutsdialog lämnar ärendet väntande', n(req, "status='requested'"), 1)
      const reloadOnSuccess = p
        .waitForEvent('framenavigated', { predicate: (f) => f === p.mainFrame(), timeout: 10000 })
        .catch(() => null)
      const approved = await click(
        'UI godkänn och återöppna ' + via,
        approvalUrl,
        approve,
        http,
        200,
        'POST',
        approval.approval_note,
      )
      if (approved?.http === 200) {
        await reloadOnSuccess
        await p.waitForLoadState('domcontentloaded')
      }
      const readReq = () =>
        array(
          'status,error_code,closing_reversal_entry_id is not null,opening_balance_reversal_entry_id is not null,approved_by is not null) from ' +
            req +
            ' where ' +
            where +
            ' and ' +
            sid(rid),
        )
      compare('SQL beslut och länkar till separata återföringar', readReq(), [
        'reopened',
        null,
        true,
        true,
        true,
      ])
      const success = readReq()[0] === 'reopened'
      if (success) {
        compare('SQL öppet och olåst tidigare år utan aktivt bokslut', readYear(), [false, false, false])
        compare(
          'SQL bokslut och IB återförda en gång',
          [marks(), current(), ib()],
          [
            [5, 2, 3],
            [12500, -10000, -2500, 0],
            [0, 0, 0],
          ],
        )
        compare(
          'SQL årskörning och årsredovisning inaktuella',
          [
            n('year_end_runs', "status='reopened'"),
            n(
              'annual_report_projects',
              "status='superseded' and annual_report_locked and submission_blocked",
            ),
            n('annual_report_audit_events', "event_type='fiscal_period_reopened' and affects_ledger"),
          ],
          [1, 1, 1],
        )
      } else {
        compare(
          'SQL inget partiellt öppnat år eller beloppsändring efter avslaget',
          [readYear(), marks(), current(), ib()],
          [[true, true, true], initial, cur, initialIb],
        )
        compare(
          'UI avslag ger synlig återkoppling',
          await seen(p.getByText('Räkenskapsåret kunde inte återöppnas', { exact: true })),
          true,
        )
        compare(
          'UI visar inte godkännandeknapp för avslutat ärende innan omladdning',
          await approve.isVisible(),
          readReq()[0] === 'requested',
        )
      }
      await get(
        'Ärendets status överensstämmer med SQL',
        re,
        (r) => [r.http, d(r)?.find((v) => v.id === rid)?.status],
        [200, readReq()[0]],
      )
      if (readReq()[0] !== 'requested') {
        const before = marks()
        await post('Omförsök får inte fatta samma beslut två gånger', approvalUrl, approval, bad, true)
        compare('SQL inga extra verifikationer efter omförsök', marks(), before)
        await annual()
        compare('UI efter omladdning döljs godkännandet', await approve.count(), 0)
      }
      if (approved?.http === 200 && success) {
        await get(
          'Resultatrapport efter återöppning jämfört med SQL',
          '/api/reports/resultatrapport?period_id=' + id,
          (r) => [r.http, d(r)?.net_result_current],
          [200, 10000],
        )
        compare(
          'SQL konto 3001 inklusive ursprung, bokslut och återföring',
          [
            current()[1],
            Number(
              sql(
                'select sum(l.debit_amount-l.credit_amount) from journal_entries j join journal_entry_lines l on l.journal_entry_id=j.id where j.' +
                  where +
                  ' and j.' +
                  per(id) +
                  " and j.status='posted' and l.account_number='3001'",
              ),
            ),
          ],
          [-10000, -20000],
        )
        const cycle = await get(
          'Nytt bokslutsförslag, resultat jämfört med faktisk rad på 2099',
          ye,
          (r) => [
            r.http,
            d(r)?.preview?.netResult,
            d(r)?.preview?.closingLines?.find((l) => l.account_number === '2099')?.credit_amount,
          ],
          [200, 10000, 10000],
        )
        if (d(cycle)?.preview?.previewId) {
          await post('Försök stänga på nytt med aktuell förhandsgranskning', ye, {
            preview_id: uuid(d(cycle).preview.previewId),
          })
          compare(
            'SQL ny stängning återställer exakt ett årsresultat och en IB',
            [readYear(), current(), ib()],
            [[true, true, true], cur, initialIb],
          )
        }
      }

      await get(
        'Resultatrapport efter andra stängningen',
        '/api/reports/resultatrapport?period_id=' + id,
        (r) => [r.http, d(r)?.net_result_current],
        [200, 10000],
      )
      await get(
        'Deklarationsprojekt INK2S rad 7670 efter omöppning och andra stängningen',
        base + '/tax-declaration',
        (r) => [r.http, d(r)?.declaration?.ink2s?.['7670']],
        [200, 10000],
      )
      await get(
        'INK2S rad 7670 i rapport efter ny stängning',
        '/api/reports/ink2?period_id=' + id,
        (r) => [r.http, d(r)?.ink2s?.['7670']],
        [200, 10000],
      )
      const file = await get(
        'Lokalt nedladdat SRU-utkast efter andra stängningen',
        '/api/reports/ink2?format=sru&allow_draft=1&period_id=' + id,
      )
      if (file?.http === 200) {
        const raw = execFileSync(
          'python3',
          [
            '-c',
            "import io,sys,zipfile;sys.stdout.buffer.write(zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())).read('BLANKETTER.SRU'))",
          ],
          { input: file.bytes },
        ).toString('latin1')
        compare(
          'SRU-utkast efter omöppning och nytt bokslut, överskott 7670 och 7104',
          ['7670', '7104'].map((x) =>
            Number(raw.match(new RegExp('^#UPPGIFT ' + x + ' ([-0-9]+)', 'm'))?.[1] ?? 0),
          ),
          [10000, 10000],
        )
      }
      compare(
        'SQL efter ny stängning, försäljning, gamla och nya bokslut, storno på 3001',
        array(
          "sum(l.credit_amount-l.debit_amount) filter(where j.source_type='manual'),sum(l.credit_amount-l.debit_amount) filter(where j.source_type='year_end_closing'),sum(l.credit_amount-l.debit_amount) filter(where j.source_type='storno')) from journal_entries j join journal_entry_lines l on l.journal_entry_id=j.id where j." +
            where +
            ' and j.' +
            per(id) +
            " and j.status in('posted','reversed') and l.account_number='3001'",
        ),
        [10000, -20000, 10000],
      )
      // Separate open period. The only simulated response is the connection status in Chromium.
      // A regular account creation, booking, reversal and corrected entry all use actual local app routes.
      if (!next) return blocked('Moms', 'Saknar öppet efterföljande år')
      const accounts = ['2614', '2624', '2634', '2645', '4535', '4516', '4427', '4598']
      for (const ac of accounts) {
        if (!n('chart_of_accounts', "account_number='" + ac + "'")) {
          const expense = ac.startsWith('4')
          await post('Komplettera provkontoplanen med ' + ac, '/api/bookkeeping/accounts', {
            account_number: ac,
            account_name: 'LAB ' + ac,
            account_type: expense ? 'expense' : 'liability',
            normal_balance: ac === '2645' || (expense && ac !== '4598') ? 'debit' : 'credit',
            plan_type: 'full_bas',
          })
        }
      }
      compare(
        'SQL alla konton aktiva',
        accounts.filter((ac) => n('chart_of_accounts', "account_number='" + ac + "' and is_active")).length,
        accounts.length,
      )
      const vat = '/api/reports/vat-declaration',
        gaps = vat + '/rc-basis-gaps',
        fix = gaps + '/fix'
      const params = (m) => '?periodType=monthly&year=2026&period=' + m
      const md = (m) => '2026-' + String(m).padStart(2, '0') + '-12'
      const purchase = async (m, title, lines) => {
        const result = await post('Bokför ' + title, jn, book(next, md(m), 'LABMOMS ' + m, lines), state, [
          200,
          'posted',
        ])
        return uuid(d(result)?.id)
      }
      const extract =
        (box = 21, out = 30) =>
        (r) => {
          const x = d(r)?.rutor
          return [r.http, x?.['ruta' + box], x?.['ruta' + out], x?.ruta48, x?.ruta49]
        }
      const boxes = (title, m, basis, amount, box = 21, out = 30) =>
        get(title, vat + params(m), extract(box, out), [200, basis, amount, amount, 0])
      const gap = (title, m, id, expected) =>
        get(
          title,
          gaps + params(m),
          (r) => [
            r.http,
            d(r)?.gaps?.every((g) => g.entryId === id),
            d(r)
              ?.gaps?.map((g) => g.expectedBasisAmount)
              .sort((a, b) => a - b),
          ],
          [200, true, expected],
        )
      const body = (entryId, supplierType = 'eu_business', supplyType = 'service') => ({
        entryId: uuid(entryId),
        supplierType,
        supplyType,
      })
      const amount = (r) => [r.http, d(r)?.basisAccount, d(r)?.basisAmount]
      const scope = (m) =>
        where + ' and ' + per(next) + " and entry_date='" + md(m) + "' and status in('posted','reversed')"
      const sums = (m, ac = '4535') =>
        array(
          "count(distinct j.id),sum(l.debit_amount-l.credit_amount),sum(l.debit_amount-l.credit_amount) filter(where l.account_number='" +
            ac +
            "'),sum(l.credit_amount-l.debit_amount) filter(where l.account_number='4598')) from journal_entries j join journal_entry_lines l on j.id=l.journal_entry_id where j.id in(select id from journal_entries where " +
            scope(m) +
            ')',
        )
      const sqlCheck = (m, basis, account = '4535') =>
        compare(
          'SQL månad ' + m + ' tre verifikationer, balans, korrekt bas och motkonto',
          sums(m, account),
          [3, 0, basis, basis],
        )
      const rowDetails = (m, basis, box = 21) =>
        get(
          'Verifikationsraderna bakom ruta ' + box + ' månad ' + m,
          vat + '/ruta/' + box + '/sources' + params(m),
          (r) => [r.http, d(r)?.lines?.reduce((a, l) => a + l.debit - l.credit, 0)],
          [200, basis],
        )
      compare(
        'SQL IB från tidigare år för 2611 utan ny försäljning',
        array(
          'sum(l.credit_amount-l.debit_amount) filter(where j.id=f.opening_balance_entry_id),coalesce(sum(l.credit_amount-l.debit_amount) filter(where j.id<>f.opening_balance_entry_id),0)) from journal_entries j join fiscal_periods f on f.id=j.fiscal_period_id and j.company_id=f.company_id join journal_entry_lines l on l.journal_entry_id=j.id where j.' +
            where +
            ' and j.' +
            per(next) +
            " and l.account_number='2611'",
        ),
        [2500, 0],
      )
      await get(
        'Januari före första köp, IB ska inte ge någon ny moms i ruta 10 eller 49',
        vat + params(1),
        (r) => [r.http, d(r)?.rutor?.ruta10, d(r)?.rutor?.ruta49],
        [200, 0, 0],
      )
      await get(
        'Ruta 10 får inte innehålla föregående års moms en gång till',
        vat + '/ruta/10/sources' + params(1),
        (r) => [r.http, d(r)?.lines?.reduce((sum, l) => sum + l.credit - l.debit, 0)],
        [200, 0],
      )
      const output = [line('2645', 250), line('2614', 0, 250)]
      const jan = await purchase(1, 'EU-tjänst utan underlag 25 procent', [
        line('6110', 1000),
        line('2440', 0, 1000),
        ...output,
      ])
      await boxes('Före rättning ruta 21, 30, 48, 49', 1, 0, 250)
      await gap('Upptäckt helt saknat underlag', 1, jan, [1000])
      const before = marks()
      await post(
        'Varuimport utanför EU ska hänvisas till importmoms med klientfel',
        fix,
        body(jan, 'non_eu_business', 'goods'),
        bad,
        true,
      )
      compare('SQL ingen ändring av avvisad varuimport', marks(), before)
      const fetchButton = btn('Hämta'),
        fixButton = btn('Korrigera')
      const openVat = async (m, connected) => {
        mockConnected = connected
        await p.goto(origin + '/reports/vat-declaration', { waitUntil: 'domcontentloaded' })
        const select = (value) => p.locator('select:has(option[value="' + value + '"])').first()
        await select('monthly').waitFor({ timeout: 18000 })
        await p.waitForTimeout(1000)
        await select('monthly').selectOption('monthly')
        const periodSelect = p.locator('select:has(option:text-is("Januari"))').first()
        await periodSelect.waitFor()
        await p
          .locator('select:has(option[value="2026"]):has(option[value="2025"])')
          .last()
          .selectOption('2026')
        await periodSelect.selectOption(String(m))
        await click(
          'UI Hämta månad ' +
            m +
            (connected ? ' med simulerad anslutningsstatus' : ' med simulerat frånkopplat läge'),
          vat,
          fetchButton,
          (r) => [r.http, d(r)?.period?.type, d(r)?.period?.year, d(r)?.period?.period],
          [200, 'monthly', 2026, m],
          'GET',
        )
      }
      let result
      try {
        await openVat(1, false)
        compare(
          'UI frånkopplat visar anslutning och saknar korrigeringsknapp',
          [await seen(btn('Anslut med BankID')), await fixButton.count()],
          [true, 0],
        )
        await openVat(1, true)
        await fixButton.waitFor()
        compare(
          'UI visar angiven moms och förväntat underlag',
          /250,00krfiktivmoms.*1000,00kr/.test((await p.locator('body').innerText()).replace(/\s/g, '')),
          true,
        )
        const supplier = p.locator('select:has(option[value="eu_business"])').first(),
          supply = p.locator('select:has(option[value="service"])').first()
        await supply.selectOption('goods')
        await supplier.selectOption('non_eu_business')
        compare(
          'UI begränsar utanför EU till tjänst',
          [await supply.inputValue(), await supply.locator('option[value="goods"]').count()],
          ['service', 0],
        )
        await supplier.selectOption('eu_business')
        result = await click(
          'UI Korrigera med simulerad anslutningsstatus och verklig lokal POST',
          fix,
          fixButton,
          amount,
          [200, '4535', 1000],
        )
        compare(
          'UI informerar om storno och ny verifikation',
          await seen(p.getByText(/Storno \+ ny verifikation skapad/)),
          true,
        )
        await click(
          'UI hämta på nytt efter rättning, ruta 21, 30, 48 och 49',
          vat,
          fetchButton,
          extract(),
          [200, 1000, 250, 250, 0],
          'GET',
        )
      } catch (e) {
        blocked('Korrigera i webbläsaren', e.name)
      }
      if (!result && n('journal_entries', sid(jan) + " and status='posted'"))
        result = await post('Rätta EU-tjänst via API', fix, body(jan), amount, [200, '4535', 1000])
      sqlCheck(1, 1000)
      if (d(result)?.correctedId) {
        const rev = uuid(d(result).reversalId),
          cor = uuid(d(result).correctedId)
        compare(
          'SQL riktiga länkar original, storno och rättelse',
          [
            n('journal_entries', sid(jan) + " and status='reversed' and reversed_by_id='" + rev + "'"),
            n('journal_entries', sid(rev) + " and reverses_id='" + jan + "'"),
            n('journal_entries', sid(cor) + " and correction_of_id='" + jan + "'"),
          ],
          [1, 1, 1],
        )
      }
      await gap('Efter rättning upptäcks ingen brist', 1, jan, [])
      await boxes('Efter rättning ruta 21, 30, 48, 49', 1, 1000, 250)
      await rowDetails(1, 1000)
      await post('Korrigera omvänt original igen ska inte ändra belopp', fix, body(jan), bad, true)
      compare('SQL återförsök lämnar samma tre verifikationer', sums(1), [3, 0, 1000, 1000])
      const feb = await purchase(2, 'delvis bokfört underlag på 400 av 1000', [
        ...output,
        line('4535', 400),
        line('4598', 0, 400),
      ])
      await boxes('Delvis bokat före korrigering', 2, 400, 250)
      await gap('Upptäckt delvis saknat underlag', 2, feb, [1000])
      await post('Korrigera återstående bas 600 av 1000', fix, body(feb), amount, [200, '4535', 600])
      sqlCheck(2, 1000)
      await boxes('Delvis bokat ska sluta på 1000 i ruta 21', 2, 1000, 250)
      await rowDetails(2, 1000)
      await gap('Efter korrigering av delbelopp är kontrollistan tom', 2, feb, [])
      const mar = await purchase(3, 'kredit 250 minus debet 50 på samma utgående momskonto', [
        line('2614', 0, 250),
        line('2614', 50),
        line('2645', 200),
      ])
      await gap('Upptäckt nettomoms 200 motsvarar bas 800', 3, mar, [800])
      await post('Korrigera enligt nettot per momskonto', fix, body(mar), amount, [200, '4535', 800])
      sqlCheck(3, 800)
      await boxes('Nettounderlag ska vara 800 i ruta 21', 3, 800, 200)
      for (const [m, title, ac, tax, expected, account, supplierType, supplyType, box, out] of [
        [5, 'EU-vara 12 procent', '2624', 120.03, 1000.25, '4516', 'eu_business', 'goods', 20, 31],
        [6, 'svensk tjänst 6 procent', '2634', 60.01, 1000.17, '4427', 'swedish_business', 'service', 24, 32],
      ]) {
        const orig = await purchase(m, title, [line(ac, 0, tax), line('2645', tax)])
        await gap('Identifiera ' + title, m, orig, [expected])
        await post('Korrigera ' + title, fix, body(orig, supplierType, supplyType), amount, [
          200,
          account,
          expected,
        ])
        sqlCheck(m, expected, account)
        await boxes('Momsrutor efter rättning av ' + title, m, expected, tax, box, out)
      }
      const apr = await purchase(4, 'två momssatser på samma verifikation', [
        line('2614', 0, 250),
        line('2624', 0, 60),
        line('2645', 310),
      ])
      await gap('Två momssatser ger två underlag på samma verifikation', 4, apr, [500, 1000])
      const unchanged = marks()
      try {
        const errors = []
        p.on('console', (ev) => {
          if (ev.type() === 'error' && /#31|objects are not valid/i.test(ev.text())) errors.push(true)
        })
        p.on('pageerror', (e) => errors.push(/#31|objects are not valid/i.test(e.message)))
        await openVat(4, true)
        await fixButton.waitFor()
        compare(
          'UI antal förslag vid flera skattesatser',
          await p.getByRole('button', { name: 'Korrigera', exact: true }).count(),
          2,
        )
        await click(
          'UI blandade skattesatser kräver manuell rättning och tydligt klientfel',
          fix,
          fixButton,
          (r) => [bad(r), typeof r.json?.error === 'object'],
          [true, true],
        )
        await p.waitForTimeout(1100)
        compare(
          'UI Momsdeklarationen kvar efter avslag utan React-fel',
          [
            await fetchButton.isVisible(),
            errors.some(Boolean),
            await p.locator('select:has(option[value="monthly"])').count(),
          ],
          [true, false, 1],
        )
        await openVat(4, true)
        compare('UI omladdning fungerar och visar kvarstående brist', await seen(fixButton), true)
      } catch (e) {
        blocked('UI flera momssatser', e.name)
      }
      compare('SQL blandade skattesatser utan ändringar', marks(), unchanged)
      compare('UI status simulerades lokalt vid momsprovet', mockCount > 0, true)
      compare(
        'SQL alla verifikationer balanserar',
        Number(
          sql(
            'select count(*) from (select j.id from journal_entries j join journal_entry_lines l on l.journal_entry_id=j.id where j.' +
              where +
              ' group by j.id having sum(l.credit_amount-l.debit_amount)<>0) t',
          ),
        ),
        0,
      )
      compare(
        'SQL inga inlämningar och inga ändringar av föregående års resultat',
        [n('arsredovisning_submissions'), current()],
        [0, cur],
      )
    } finally {
      await browser.close()
    }
  },
  actor,
)
