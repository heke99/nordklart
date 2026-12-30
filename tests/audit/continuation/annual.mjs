// Disposable Lab D. All writes use the ordinary app. Both synthetic vouchers stay posted.
// No submission, signature, signing-provider call or fiscal-period change.
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { suite, sql, uuid, origin } from './suite.mjs'
import { launch, context } from '../ui/lab.mjs'
const actor = 'labbalanced'
const company = uuid(
  sql(
    "select c.id from companies c join auth.users u on u.id=c.created_by join user_preferences p on p.user_id=u.id and p.active_company_id=c.id where c.name='Lab D' and c.accounting_framework='k2' and u.email='labbalanced@audit.example.org'",
  ),
)
const scope = `company_id='${company}'`
const period = (year) =>
  uuid(
    sql(
      `select id from fiscal_periods where ${scope} and period_start='${year}-01-01' and period_end='${year}-12-31' and not is_closed and not ledger_locked`,
    ),
  )
const prior = period(2024),
  current = period(2025)
const where = `${scope} and fiscal_period_id='${current}'`
const n = (table, extra = 'true') =>
  Number(sql(`select count(*) from ${table} where ${where} and (${extra})`))
const list = (query) => JSON.parse(sql(query))
const tag = 'ARLAB' + randomUUID().replaceAll('-', '').slice(0, 7)
const api = (id) => '/api/bookkeeping/fiscal-periods/' + id + '/arsredovisning'
const base = api(current)
const path = '/bookkeeping/year-end/arsredovisning'
const form = base + '/narrative',
  rec = base + '/reclassifications',
  comp = base + '/comparatives',
  versions = base + '/versions'
const narr = 'arsredovisning_narratives'
const logs = 'arsredovisning_narrative_confirmations'
const snapshots = 'annual_report_comparative_snapshots'
const reclass = 'annual_report_presentation_reclassifications'
const source = 'OvrigaKortfristigaSkulder',
  target = 'OvrigaFordringarKortfristiga'
const snapshotWhere = `${scope} and source_fiscal_period_id='${prior}'`
const snapshotCount = () => Number(sql(`select count(*) from ${snapshots} where ${snapshotWhere}`))
const status = (r) => r.http
const count = (r) => [r.http, r.json?.data?.length]
const clientError = (r) => (r.http >= 400 && r.http < 500 ? '4xx' : r.http)
const pdfText = (r) =>
  execFileSync('pdftotext', ['-layout', '-', '-'], { input: r.bytes, encoding: 'utf8' })
    .normalize('NFC')
    .replace(/\s+/g, ' ')
const sums = () =>
  list(
    `select json_build_array(count(distinct j.id),count(*),sum(l.debit_amount),sum(l.credit_amount),sum(l.debit_amount-l.credit_amount) filter(where account_number='2611'),sum(l.debit_amount-l.credit_amount) filter(where account_number='1930')) from journal_entries j join journal_entry_lines l on l.journal_entry_id=j.id where j.company_id='${company}' and j.fiscal_period_id='${current}' and j.status='posted'`,
  )
const br = (r) => r.json?.data?.formal_report?.br
const issue = (r, code) => r.json?.lifecycle?.preflight?.issues?.some((i) => i.code === code)
const marker = (k) => tag + k
const fields = {
  'registered-office': marker('Ort'),
  description: marker('Drift'),
  events: marker('Event'),
  'after-balance': marker('Efter'),
  rd: marker('Balans'),
  'agm-date': '2026-03-16',
  ltd: '12345,67',
  securities: marker('Pant'),
  contingent: marker('Ansvar'),
}
const checks = (d) => [
  d?.description === fields.description,
  d?.important_events === fields.events,
  d?.events_after_balance_sheet === fields['after-balance'],
  d?.resultatdisposition === fields.rd,
  d?.report_registered_office === fields['registered-office'],
  d?.agm_date === fields['agm-date'],
  d?.long_term_debt_over_five_years,
  d?.securities_pledged === fields.securities,
  d?.contingent_liabilities === fields.contingent,
  d?.in_liquidation,
]
const expected = [true, true, true, true, true, true, 12345.67, true, true, false]
const narrativeState = () =>
  list(
    `select json_build_array(description='${fields.description}',important_events='${fields.events}',events_after_balance_sheet='${fields['after-balance']}',resultatdisposition='${fields.rd}',report_registered_office='${fields['registered-office']}',agm_date='2026-03-16',long_term_debt_over_five_years,securities_pledged='${fields.securities}',contingent_liabilities='${fields.contingent}',in_liquidation) from ${narr} where ${where}`,
  )
const record = 'ARLAB Årsredovisning prov av debetsaldo'
const safe = () =>
  n(narr, `coalesce(description,'') not like 'ARLAB%'`) === 0 &&
  n(reclass, 'revoked_at is null') === 0 &&
  n('annual_report_versions') === 0 &&
  n('arsredovisning_signature_requests') === 0 &&
  sql(`select count(*) from ${snapshots} where ${snapshotWhere} and source_label not like 'ARLAB%'`) === '0'
await suite(
  'annual',
  async ({ check, compare, blocked }) => {
    if (!safe()) throw Error('Fresh Lab D required')
    const get = (title, url, test, expect) => check(title, url, 'GET', undefined, test, expect)
    const post = (title, url, body, test, expect) => check(title, url, 'POST', body, test, expect)
    const beforePrior = Number(
      sql(
        `select count(*) from journal_entries where ${scope} and fiscal_period_id='${prior}' and status='posted' and description='${record}'`,
      ),
    )
    await get(
      'Föregående års K2-modell stämmer med ingående kapital',
      api(prior),
      (r) => [r.http, br(r)?.KassaBankExklRedovisningsmedel?.current, br(r)?.BalanseratResultat?.current],
      [200, beforePrior ? 105 : 125, 125],
    )
    const opening = await get(
      'Öppet år i utkast, spärrat slutdokument och rätt jämförelseperiod',
      base,
      (r) => [
        r.http,
        r.json?.lifecycle?.status,
        r.json?.lifecycle?.ledger_locked,
        r.json?.lifecycle?.annual_report_locked,
        issue(r, 'LEDGER_NOT_LOCKED'),
        r.json?.data?.prior_period?.id === prior,
        r.json?.lifecycle?.final_pdf_url,
        r.json?.lifecycle?.final_ixbrl_url,
      ],
      [200, 'draft', false, false, true, true, null, null],
    )
    if (!issue(opening, 'LEDGER_NOT_LOCKED') || opening.json.data.prior_period?.id !== prior)
      throw Error('Unexpected report')
    const initialComparatives = snapshotCount(),
      initialConfirmations = n(logs, "field='description'")
    await get('Signerare saknas på öppet utkast', base + '/signatures', count, [200, 0])
    await get('Inga slutversioner före redigering', versions, count, [200, 0])
    await get('Jämförelseunderlag vid start', comp, count, [200, initialComparatives ? 1 : 0])
    await get('Sparade texter före redigering', form, (r) => [r.http, Boolean(r.json?.data)], [
      200,
      n(narr) > 0,
    ])
    for (const [title, body] of [
      ['Omöjligt stämmodatum', { agm_date: '2026-02-31' }],
      ['Negativ skuld', { long_term_debt_over_five_years: -1 }],
      ['För lång verksamhetsbeskrivning', { description: 'A'.repeat(4001) }],
    ])
      await post(title + ' avvisas', form, body, status, 400)
    compare(
      'SQL avvisade texter skapar inga bekräftelser',
      n(logs, "field='description'"),
      initialConfirmations,
    )
    await post('Ny version kräver motivering', versions, { reason: 'kort' }, status, 400)
    const reason = marker(' Test av nytt utkast')
    await post('Ny utkastversion för öppet år', versions, { reason }, (r) => [r.http, r.json?.data?.status], [
      201,
      'draft',
    ])
    compare(
      'SQL versionshändelse är spårbar och påverkar inte huvudboken',
      n(
        'annual_report_audit_events',
        `event_type='annual_report_new_draft_created' and reason='${reason}' and not affects_ledger`,
      ),
      1,
    )
    compare(
      'SQL rapportprojekt förblir olåst utkast utan slutversion',
      n(
        'annual_report_projects',
        "status='draft' and not annual_report_locked and submission_blocked and current_version_id is null",
      ),
      1,
    )
    const seen = n('journal_entries', `description='${record}' and status='posted'`)
    if (seen) compare('SQL återanvänd tidigare egen provverifikation för 2025', seen, 1)
    else {
      if (sums()[4] !== -25) throw Error('Unexpected VAT balance')
      await post(
        'Skapa en balanserad verifikation som ger ett debetsaldo för omklassificering',
        '/api/bookkeeping/journal-entries',
        {
          fiscal_period_id: current,
          entry_date: '2025-02-17',
          description: record,
          lines: [
            { account_number: '2611', debit_amount: 42.55, credit_amount: 0 },
            { account_number: '1930', debit_amount: 0, credit_amount: 42.55 },
          ],
        },
        (r) => [r.http, r.json?.data?.status],
        [200, 'posted'],
      )
    }
    const ledger = sums()
    compare(
      'SQL en bokförd provverifikation, huvudsummor i balans, moms och bank i debet',
      [
        n('journal_entries', `description='${record}' and status='posted'`),
        ledger[2] === ledger[3],
        ledger[4],
        ledger[5],
      ],
      [1, true, 17.55, 207.45],
    )
    await get(
      'K2-källrad och målrad före presentation',
      base,
      (r) => [r.http, br(r)?.[source]?.current, br(r)?.[target]?.current],
      [200, -18, 0],
    )
    const browser = await launch()
    try {
      const ctx = await context(browser, actor, 1440)
      const p = await ctx.newPage()
      const requests = []
      p.on('request', (req) => {
        if (req.method() === 'POST') requests.push(new URL(req.url()).pathname)
      })
      const btn = (name) => p.getByRole('button', { name, exact: true }).first()
      const loc = (id) => p.locator('#' + id)
      const field = (id) => loc('ar-' + id)
      const save = btn('Spara texten')
      const ready = () => field('description').waitFor()
      const reload = async () => {
        await p.reload({ waitUntil: 'domcontentloaded' })
        await ready()
      }
      const visible = async (l) =>
        l
          .first()
          .waitFor({ state: 'visible', timeout: 3000 })
          .then(
            () => true,
            () => false,
          )
      const load = async () => {
        await p.goto(origin + path + '?period=' + current, { waitUntil: 'domcontentloaded' })
        await ready()
      }
      async function press(title, url, action, test, expect, method = 'POST', reply) {
        return check(title, url, method, undefined, test, expect, async () => {
          const start = performance.now()
          if (reply) p.once('dialog', (d) => d.accept(reply))
          const [response] = await Promise.all([
            ctx.waitForEvent('response', {
              predicate: (r) => new URL(r.url()).pathname === url && r.request().method() === method,
              timeout: 14000,
            }),
            action.click({ noWaitAfter: true }),
          ])
          return {
            http: response.status(),
            ms: Math.round(performance.now() - start),
            json: method === 'GET' ? null : await response.json().catch(() => null),
            draft: response.headers()['x-annual-report-status'],
            mime: response.headers()['content-type']?.split(';')[0],
          }
        })
      }
      try {
        await p.goto(origin + path, { waitUntil: 'domcontentloaded' })
        await ready()
        compare(
          'Årsväljaren finns kvar för byte mellan två öppna räkenskapsår i rapporten',
          (await p.locator('main [role=combobox]').count()) > 0,
          true,
        )
        compare(
          'Sidan utan årsparameter öppnar automatiskt senaste period',
          new URL(p.url()).searchParams.get('period') === current,
          true,
        )
      } catch (e) {
        blocked('Årsväljare i årsredovisningen', e.name)
        await load()
      }
      compare(
        'Spara, färdigställ och lägg till undertecknare utan indata är spärrade',
        [
          await save.isDisabled(),
          await btn('Färdigställ årsredovisning').isDisabled(),
          await loc('annual-report-signatures')
            .getByRole('button', { name: 'Lägg till', exact: true })
            .isDisabled(),
        ],
        [true, true, true],
      )
      if (!initialComparatives) {
        for (const label of [
          'Registrera verifierade jämförelsetal',
          'Importera fastställd årsredovisning',
          'Komplettera flerårsöversikten',
        ]) {
          await btn(label).click()
          const toast = await visible(p.getByText('Verifierade jämförelsetal krävs', { exact: true }))
          const destination =
            new URL(p.url()).pathname !== path ||
            (await p.getByRole('dialog').isVisible()) ||
            (await p.locator('input[type=file], [id*="comparativ"] input').count()) > 0
          compare(
            'Klick leder till inmatning eller import, ' + label,
            [toast && !destination, destination],
            [false, true],
          )
        }
      }
      for (const [name, id] of [
        ['Hantera undertecknare', 'annual-report-signatures'],
        ['Komplettera årsstämman', 'annual-report-narrative'],
      ]) {
        await btn(name).click()
        const found = await p
          .waitForFunction(
            (id) => {
              const box = document.getElementById(id)?.getBoundingClientRect()
              return box && box.top < window.innerHeight && box.bottom > 0
            },
            id,
            { timeout: 2200 },
          )
          .then(
            () => true,
            () => false,
          )
        compare('Kontrollknappen rullar till relevant avsnitt, ' + name, found, true)
      }
      for (const [id, value] of Object.entries(fields)) await field(id).fill(value)
      await field('in-liquidation').selectOption('false')
      compare(
        'Ändringar indikeras och går att spara',
        [
          await save.isEnabled(),
          await p.getByText('Ändringar sparas inte automatiskt.', { exact: true }).isVisible(),
        ],
        [true, true],
      )
      await field('ltd').fill('-1')
      await save.click()
      compare(
        'Negativ skuld visar fel före nätanrop',
        [
          await visible(p.getByText('Ogiltigt belopp', { exact: true })),
          requests.filter((x) => x === form).length,
        ],
        [true, 0],
      )
      await field('ltd').fill(fields.ltd)
      const result = await press(
        'Spara texten med svenskt decimalkomma och likvidationsbesked',
        form,
        save,
        (r) => [r.http, ...checks(r.json?.data)],
        [200, ...expected],
      )
      if (result?.http === 200) {
        compare('SQL sparad berättelse, datum, säte och noter', narrativeState(), expected)
        compare(
          'SQL ny textbekräftelse med versionsnummer',
          n(
            logs,
            `field='description' and confirmed_text='${fields.description}' and text_version=${initialConfirmations + 1}`,
          ),
          1,
        )
        await get('Återläs samtliga sparade uppgifter', form, (r) => [r.http, ...checks(r.json?.data)], [
          200,
          ...expected,
        ])
        await reload()
        compare(
          'Alla nio fält efter omladdning',
          await Promise.all(
            Object.entries(fields).map(
              async ([id, value]) =>
                (await field(id).inputValue()).replace(',', '.') === value.replace(',', '.'),
            ),
          ),
          Array(9).fill(true),
        )
        compare('Omladdad oförändrad text spärrar omsparning', await save.isDisabled(), true)
        await get(
          'PDF-utkast visar text, datumperiod, säkerheter, ansvar och skuld i kronor och ören',
          base + '/pdf',
          (r) => {
            if (r.http !== 200) return r.http
            const text = pdfText(r)
            return [
              r.type === 'application/pdf',
              /UTKAST/i.test(text),
              text.includes('2025'),
              ...['description', 'events', 'after-balance', 'rd', 'securities', 'contingent'].map((k) =>
                text.includes(fields[k]),
              ),
              /12\s?345,67/.test(text),
            ]
          },
          Array(10).fill(true),
        )
      }

      await press(
        'Klick på PDF-utkast levererar PDF märkt som utkast',
        base + '/pdf',
        p.getByRole('link', { name: 'Ladda ner PDF-utkast', exact: true }),
        (r) => [r.http, r.draft, r.mime],
        [200, 'draft', 'application/pdf'],
        'GET',
      )
      await press(
        'Klick på iXBRL-utkast ger fil eller rättningsbar validering',
        base + '/ixbrl',
        p.getByRole('link', { name: 'Ladda ner iXBRL-utkast', exact: true }),
        (r) => (r.http === 200 && r.draft === 'draft') || clientError(r) === '4xx',
        true,
        'GET',
      )
      await get(
        'Lokal iXBRL-validering ska ge resultat eller förklarad spärr',
        base + '/ixbrl/validate',
        (r) => (r.http === 200 && typeof r.json?.data?.ok === 'boolean') || clientError(r) === '4xx',
        true,
      )
      const revised = marker('Ny')
      await post(
        'Ändra en text och rensa en annan, behåll övriga noter',
        form,
        { description: revised, events_after_balance_sheet: null },
        (r) => [
          r.http,
          r.json?.data?.description === revised,
          r.json?.data?.events_after_balance_sheet,
          ...checks(r.json?.data).slice(3),
        ],
        [200, true, null, ...expected.slice(3)],
      )
      compare(
        'SQL två versioner av verksamhetsbeskrivningen',
        [
          n(
            logs,
            `field='description' and confirmed_text='${revised}' and text_version=${initialConfirmations + 2}`,
          ),
          n(logs, `field='description' and confirmed_text='${fields.description}'`),
        ],
        [1, 1],
      )
      await reload()
      compare(
        'Deländringen överlever omladdning och föregående text syns inte',
        [
          (await field('description').inputValue()) === revised,
          (await field('events').inputValue()) === fields.events,
          (await field('after-balance').inputValue()).includes(fields['after-balance']),
        ],
        [true, true, false],
      )
      await get(
        'Nytt PDF-utkast återger ändringen utan tidigare eller rensade formuleringar',
        base + '/pdf',
        (r) => {
          if (r.http !== 200) return r.http
          const text = pdfText(r)
          return [
            text.includes(revised),
            text.includes(fields.description),
            text.includes(fields['after-balance']),
            text.includes(fields.events),
          ]
        },
        [true, false, false, true],
      )
      const add = btn('Spara presentationsomklassificering')
      await add.click()
      compare(
        'Ofullständig presentationsändring blockeras innan anrop',
        [
          await visible(p.getByText('Ofullständig omklassificering', { exact: true })),
          requests.filter((x) => x === rec).length,
        ],
        [true, 0],
      )
      const payload = {
        account_number: '2611',
        target_concept: target,
        target_presentation: 'Övriga kortfristiga fordringar',
        reason: marker(' Omklassificering'),
        amount: 17.55,
      }
      await post(
        'Ett öre över faktiskt debetsaldo avvisas med valideringsfel',
        rec,
        { ...payload, amount: 17.56 },
        clientError,
        '4xx',
      )
      compare('SQL överbelopp gav ingen aktiv omklassificering', n(reclass, 'revoked_at is null'), 0)
      async function fillRec(amount, reason) {
        await loc('reclass-account').fill('2611')
        await loc('reclass-amount').fill(amount)
        await loc('reclass-target').selectOption(target)
        await loc('reclass-reason').fill(reason)
      }
      await fillRec('17,55', payload.reason)
      const moved = await press(
        'Omklassificering i öppet år ger besked om lagring eller validering',
        rec,
        add,
        (r) => r.http === 201 || clientError(r) === '4xx',
        true,
      )
      if (moved?.http === 201) {
        const id = uuid(moved.json.data.id)
        const rows = `id='${id}' and reason='${payload.reason}' and not creates_journal_entry`
        compare(
          'SQL omklassificeringen finns utan verifikation',
          n(reclass, rows + ' and revoked_at is null and amount=17.55'),
          1,
        )
        await get(
          'Aktiv omklassificering går att läsa i separat lista',
          rec,
          (r) => [r.http, r.json?.data?.filter((x) => x.id === id && !x.revoked_at).length],
          [200, 1],
        )
        const afterMove = await get(
          'Årsredovisning är fortsatt läsbar efter sparad presentationsändring',
          base,
        )
        await get('PDF fortsatt läsbar efter sparad presentationsändring', base + '/pdf')
        if (afterMove?.http !== 200) {
          await p.reload({ waitUntil: 'domcontentloaded' })
          await p
            .locator('#ar-description, main [role=alert], main .text-destructive')
            .first()
            .waitFor({ timeout: 3000 })
            .catch(() => {})
          compare('Återkalla kan nås även efter omladdning', await btn('Återkalla').isVisible(), true)
        }
        const revoke = { id, reason: marker(' Återkalla test') }
        await check(
          'Återkalla egen rad via API för öppet år',
          rec,
          'DELETE',
          revoke,
          (r) => [r.http, r.json?.data?.revoked],
          [200, true],
        )
        await check('Dubbelt återkallande avvisas', rec, 'DELETE', revoke, status, 404)
        compare(
          'SQL återkallandet sparas och ingen aktiv rad kvarstår',
          [
            n(reclass, rows + ` and revoked_at is not null and revocation_reason='${revoke.reason}'`),
            n(reclass, 'revoked_at is null'),
          ],
          [1, 0],
        )
        await get(
          'Årsredovisningen går att läsa efter återkallande',
          base,
          (r) => [
            r.http,
            br(r)?.[source]?.current,
            br(r)?.[target]?.current,
            r.json?.lifecycle?.presentation_reclassifications?.length,
          ],
          [200, -18, 0, 0],
        )
        await get('PDF åter tillgänglig efter återkallande', base + '/pdf')
      }
      compare('SQL årets huvudbok orörd av presentationsändringen', sums(), ledger)
      const earlier = api(prior),
        earlierRec = earlier + '/reclassifications'
      const priorScope = `${scope} and fiscal_period_id='${prior}'`
      const priorLedger = () =>
        list(
          `select json_build_array(count(distinct j.id),sum(l.debit_amount),sum(l.credit_amount),sum(l.debit_amount-l.credit_amount) filter(where account_number='2611'),sum(l.debit_amount-l.credit_amount) filter(where account_number='1930')) from journal_entries j join journal_entry_lines l on l.journal_entry_id=j.id where j.company_id='${company}' and j.fiscal_period_id='${prior}' and j.status='posted'`,
        )
      if (
        period(2024) !== prior ||
        sql(`select count(*) from ${reclass} where ${priorScope} and revoked_at is null`) !== '0'
      )
        throw Error('Clean prior period required')
      if (!beforePrior)
        await post(
          'Provverifikation i föregående öppna år med balanserad K2-rapport',
          '/api/bookkeeping/journal-entries',
          {
            fiscal_period_id: prior,
            entry_date: '2024-12-23',
            description: record,
            lines: [
              { account_number: '2611', debit_amount: 20, credit_amount: 0 },
              { account_number: '1930', debit_amount: 0, credit_amount: 20 },
            ],
          },
          (r) => [r.http, r.json?.data?.status],
          [200, 'posted'],
        )
      else compare('SQL återanvänd den tidigare egna provverifikationen för 2024', beforePrior, 1)
      const oldLedger = priorLedger()
      compare(
        'SQL föregående år i balans med 20 i debet på momskontot',
        [oldLedger[1] === oldLedger[2], oldLedger[3], oldLedger[4]],
        [true, 20, 105],
      )
      await p.goto(origin + path + '?period=' + prior, { waitUntil: 'domcontentloaded' })
      await ready()
      const previousReason = marker(' Jämförelse år')
      await fillRec('20', previousReason)
      const previousMove = await press(
        'Spara omklassificering med heltal i balanserat år',
        earlierRec,
        add,
        (r) => [r.http, r.json?.data?.amount],
        [201, 20],
      )
      if (previousMove?.http === 201) {
        const id = uuid(previousMove.json.data.id)
        const movedReport = await get(
          'Presentation flyttar hela avvikelsen från skuld till fordran',
          earlier,
          (r) => [
            r.http,
            br(r)?.[source]?.current,
            br(r)?.[target]?.current,
            r.json?.data?.formal_report?.totals?.tillgangar?.current,
          ],
          [200, 0, 20, 125],
        )
        compare(
          'Livscykeln innehåller källposten som visas före pilen',
          movedReport?.json?.lifecycle?.presentation_reclassifications?.[0]?.source_concept === source,
          true,
        )
        const undo = btn('Återkalla')
        if (await visible(undo)) {
          const card = loc('annual-report-reclassifications')
          compare(
            'Källan syns före pilen i formuläret',
            (await card.innerText()).includes(source + ' →'),
            true,
          )
          p.once('dialog', (d) => d.dismiss())
          await undo.click()
          compare(
            'Avbruten återkallelse bevarar tidigare omklassificering',
            sql(`select count(*) from ${reclass} where ${priorScope} and id='${id}' and revoked_at is null`),
            '1',
          )
          await press(
            'Återkalla i gränssnittet med motivering',
            earlierRec,
            undo,
            (r) => [r.http, r.json?.data?.revoked],
            [200, true],
            'DELETE',
            marker(' Återgång'),
          )
        } else
          await check(
            'Återkalla via API när knappen saknas',
            earlierRec,
            'DELETE',
            { id, reason: marker(' Återgång') },
            status,
            200,
          )
        compare(
          'Avslutad omklassificering ligger kvar i historiken utan verifikation',
          sql(
            `select count(*) from ${reclass} where ${priorScope} and id='${id}' and revoked_at is not null and not creates_journal_entry`,
          ),
          '1',
        )
      }
      compare('SQL föregående års huvudbok förblir identisk', priorLedger(), oldLedger)
      const priorReport = await get(
        'Tidigare års K2-modell återställd efter återkallande',
        earlier,
        (r) => [
          r.http,
          br(r)?.[source]?.current,
          br(r)?.[target]?.current,
          br(r)?.KassaBankExklRedovisningsmedel?.current,
        ],
        [200, -20, 0, 105],
      )

      const beforeRev = () =>
        Number(sql(`select document_revision from annual_report_projects where ${where}`))
      const newSnapshot = {
        source_fiscal_period_id: prior,
        source_type: 'manually_verified',
        source_label: marker(' Verifiering ett'),
        formal_report_snapshot: priorReport.json.data.formal_report,
        overview_snapshot: priorReport.json.data.forvaltningsberattelse.flerarsoversikt.at(-1),
      }
      const overview = newSnapshot.overview_snapshot
      await post(
        'Eget aktuellt år får inte utgöra sitt eget jämförelseår',
        comp,
        { ...newSnapshot, source_fiscal_period_id: current },
        clientError,
        '4xx',
      )
      await post(
        'Saknad K2-modell ger kontrollerat valideringsfel',
        comp,
        { ...newSnapshot, formal_report_snapshot: {} },
        clientError,
        '4xx',
      )
      compare('SQL felaktiga underlag lämnade historiken oförändrad', snapshotCount(), initialComparatives)
      const incorrect = await post(
        'Flerårsrad från fel år ska stoppas före verifiering',
        comp,
        {
          ...newSnapshot,
          source_label: marker(' Oförenligt år'),
          overview_snapshot: { ...overview, year: '2025' },
        },
        clientError,
        '4xx',
      )
      if (incorrect?.http === 201) {
        await get(
          'Verifierade tal ska ge en användbar flerårsrad för rätt år',
          base,
          (r) => [r.http, r.json?.data?.prior_period?.source_type, issue(r, 'MULTI_YEAR_DATA_MISSING')],
          [200, 'manually_verified', false],
        )
      }
      const start = beforeRev(),
        before = snapshotCount()
      const replaced = { ...newSnapshot, source_label: marker(' Verifiering två') }
      for (const [desc, body] of [
        ['Spara manuellt verifierade jämförelsetal från rätt år', newSnapshot],
        ['Ersätt jämförelsetalen med ny dokumenterad källa', replaced],
      ]) {
        await post(desc, comp, body, (r) => [r.http, r.json?.data?.source_label === body.source_label], [
          201,
          true,
        ])
      }
      compare(
        'SQL två nya underlag, exakt ett aktuellt, föregående historiserat',
        list(
          `select json_build_array(count(*)-${before},count(*) filter(where is_current and superseded_at is null),count(*) filter(where source_label='${newSnapshot.source_label}' and superseded_at is not null and not is_current),count(*) filter(where source_label='${replaced.source_label}' and is_current and superseded_at is null)) from ${snapshots} where ${snapshotWhere}`,
        ),
        [2, 1, 1, 1],
      )
      compare('SQL två nya jämförelser ökar dokumentrevision två steg', beforeRev() - start, 2)
      await get(
        'Historiserade källor visas inte i aktuell jämförelselista',
        comp,
        (r) => [
          ...count(r),
          r.json?.data?.[0]?.source_label === replaced.source_label,
          r.json?.data?.[0]?.overview_snapshot?.[0]?.soliditet_pct,
        ],
        [200, 1, true, overview.soliditet_pct],
      )
      await get(
        'Aktuell källa och ingående belopp i K2 samt inga saknade flerårstal',
        base,
        (r) => [
          r.http,
          r.json?.data?.prior_period?.source_label === replaced.source_label,
          br(r)?.KassaBankExklRedovisningsmedel?.previous,
          br(r)?.[source]?.previous,
          issue(r, 'COMPARATIVES_NOT_VERIFIED'),
          issue(r, 'MULTI_YEAR_DATA_MISSING'),
          r.json?.data?.forvaltningsberattelse?.flerarsoversikt?.[0]?.soliditet_pct,
        ],
        [200, true, 105, -20, false, false, overview.soliditet_pct],
      )
      await load()
      const years = p.locator('main table tbody tr').filter({ hasText: '2024' })
      compare(
        'Flerårsöversikten visar tidigare års soliditet och tar bort markeringen Saknas',
        [
          await years.count(),
          await years.filter({ hasText: overview.soliditet_pct.toFixed(1) + ' %' }).count(),
          await years.filter({ hasText: 'Saknas' }).count(),
        ],
        [1, 1, 0],
      )
      await get(
        'PDF jämför innevarande år med verifierad bankpost från tidigare år',
        base + '/pdf',
        (r) => {
          if (r.http !== 200) return r.http
          const text = pdfText(r)
          return [
            /Kassa och bank exklusive redovisningsmedel\s+207\s+105/.test(text),
            text.includes(revised),
            /UTKAST/.test(text),
          ]
        },
        [true, true, true],
      )
      for (const type of ['pdf', 'ixbrl'])
        await get(
          'Saknad slutversion av ' + type + ' ger valideringsfel',
          base + '/' + type + '?final=true',
          clientError,
          '4xx',
        )
      const last = await get(
        'Förkontrollen blockerar slutförande innan låsning',
        base,
        (r) => [
          r.http,
          r.json?.lifecycle?.preflight?.blocking_issue_count > 0,
          issue(r, 'LEDGER_NOT_LOCKED'),
          issue(r, 'SIGNATURES_INCOMPLETE'),
        ],
        [200, true, true, true],
      )
      if (
        issue(last, 'LEDGER_NOT_LOCKED') &&
        issue(last, 'SIGNATURES_INCOMPLETE') &&
        period(2025) === current
      ) {
        await post(
          'Färdigställning utan låst huvudbok och underskrift ger valideringsfel',
          base + '/finalize',
          {},
          clientError,
          '4xx',
        )
        compare(
          'SQL spärrat projekt saknar slutversion och registrerar blockerare',
          n(
            'annual_report_projects',
            'submission_blocked and not annual_report_locked and current_version_id is null and blocking_issue_count>0',
          ),
          1,
        )
      }
      await get('Avvisad färdigställning lämnar versionslistan tom', versions, count, [200, 0])
      compare(
        'SQL ingen slutversion, signatur, inlämning eller aktiv omklassificering',
        [
          n('annual_report_versions'),
          n('arsredovisning_signature_requests'),
          n('arsredovisning_submissions'),
          n(reclass, 'revoked_at is null'),
        ],
        [0, 0, 0, 0],
      )
      compare(
        'SQL inga ytterligare huvudboksposter, belopp oförändrade för båda åren',
        [sums(), priorLedger()],
        [ledger, oldLedger],
      )

      await p.setViewportSize({ width: 390, height: 844 })
      await reload()
      compare(
        'Smal skärm utan horisontell sidrullning efter verifierade tal',
        await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
        0,
      )
      compare(
        'Text och decimalbelopp återlästa i smal vy',
        [
          (await field('description').inputValue()) === revised,
          (await field('ltd').inputValue()).replace(',', '.') === '12345.67',
        ],
        [true, true],
      )
      await field('events').fill(marker('EjSparat'))
      await reload()
      compare(
        'Omladdning sparar inte utkastets osparade händelse',
        [(await field('events').inputValue()) === fields.events, await save.isDisabled()],
        [true, true],
      )
    } finally {
      await browser.close()
    }
  },
  actor,
)
