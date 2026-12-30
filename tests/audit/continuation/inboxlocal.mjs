// Local disposable documents only. No bytes, uploads, AI, bookings, external lookups or mail.
import { randomUUID as uid } from 'node:crypto'
import { chromium } from 'playwright'
import { suite, sql, origin } from './suite.mjs'
import { makeK2 } from './k2lab.mjs'

const { actor, owner, company, where } = await makeK2('labinbox', '556087')
const view = '/e/general/invoice-inbox',
  items = '/api/extensions/ext/invoice-inbox/items'
const a = uid(),
  b = uid(),
  c = uid(),
  d = uid(),
  e = uid(),
  f = uid(),
  doc = uid(),
  supplier = uid(),
  tx = uid(),
  alt = uid(),
  correlation = uid()
const url = (id) => items + '/' + id
const data = (r) => r?.json?.data
const extract = (r) => data(r)?.extracted_data
const count = (table, condition = 'true') =>
  Number(sql('select count(*) from ' + table + ' where ' + where + ' and ' + condition))
const inbox = (id, condition = 'true') => count('invoice_inbox_items', "id='" + id + "' and " + condition)
const attached = (id, present) =>
  count('transactions', "id='" + id + "' and document_id " + (present ? "='" + doc + "'" : 'is null'))
const linked = (id, transaction) =>
  inbox(id, 'matched_transaction_id ' + (transaction ? "='" + transaction + "'" : 'is null'))
const parsed = (name, number = 'LAB-100') => ({
  supplier: { name, orgNumber: null, vatNumber: null, address: null, bankgiro: null, plusgiro: null },
  invoice: {
    invoiceNumber: number,
    invoiceDate: '2026-03-16',
    dueDate: '2026-04-15',
    paymentReference: null,
    currency: 'SEK',
  },
  totals: { subtotal: 100, vatAmount: 25, total: 125 },
  lineItems: [
    {
      description: 'Prov',
      quantity: 1,
      unitPrice: 100,
      lineTotal: 100,
      vatRate: 25,
      accountSuggestion: null,
    },
  ],
  vatBreakdown: [{ rate: 25, base: 100, amount: 25 }],
})
const own = (id, name, no, status = 'received') =>
  "('" +
  id +
  "','" +
  company +
  "','" +
  owner +
  "','" +
  status +
  "','" +
  JSON.stringify(parsed(name, no)) +
  "')"
sql(
  "begin; insert into suppliers(id,company_id,user_id,name) values('" +
    supplier +
    "','" +
    company +
    "','" +
    owner +
    "','Lab Delta');" +
    "insert into transactions(id,user_id,company_id,date,description,amount,currency) values('" +
    tx +
    "','" +
    owner +
    "','" +
    company +
    "','2026-03-16','Lab Delta köp',-125,'SEK'),('" +
    alt +
    "','" +
    owner +
    "','" +
    company +
    "','2025-02-01','Lab Alternativ',-533,'SEK');" +
    "insert into document_attachments(id,company_id,user_id,storage_path,file_name,sha256_hash) values('" +
    doc +
    "','" +
    company +
    "','" +
    owner +
    "','local/" +
    doc +
    ".pdf','Labsyntet.pdf',replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''));" +
    'insert into invoice_inbox_items(id,company_id,user_id,status,extracted_data) values' +
    [
      own(a, 'Lab Test', 'LAB-100'),
      own(b, 'Lab Kopia', 'LAB-100'),
      own(c, 'Lab Fel', 'LAB-120', 'error'),
      own(d, 'Lab Reserv', 'LAB-125'),
    ].join(',') +
    ';' +
    "update invoice_inbox_items set correlation_id='" +
    correlation +
    "', document_id='" +
    doc +
    "' where " +
    where +
    " and id='" +
    a +
    "';" +
    "update invoice_inbox_items set duplicate_of_inbox_item_id='" +
    a +
    "', duplicate_reason='invoice_number_match' where " +
    where +
    " and id='" +
    b +
    "';commit;",
)
await suite(
  'inboxlocal',
  async ({ check, compare, blocked }) => {
    const companyTest = await check(
      'Aktiv testägare',
      '/api/company/current',
      'GET',
      undefined,
      (r) => r.json?.companyId === company,
      true,
    )
    if (companyTest?.json?.companyId !== company)
      return blocked('Väntar på eget företag', 'Nytt bolag saknas')
    const summary = (r) => [r.http, data(r)?.count, data(r)?.items?.length]
    const http = (r) => r.http
    await check('Hämta hela arbetskön', items, 'GET', undefined, summary, [200, 4, 4])
    await check(
      'Filtrera felaktiga underlag',
      items + '?status=error',
      'GET',
      undefined,
      summary,
      [200, 1, 1],
    )
    await check(
      'Avgränsa till två mottagna underlag',
      items + '?status=received&limit=2',
      'GET',
      undefined,
      summary,
      [200, 2, 2],
    )
    await check(
      'SQL-markerad dubblett syns i enskilt underlag',
      url(b),
      'GET',
      undefined,
      (r) => [r.http, data(r)?.duplicate_reason, data(r)?.duplicate_of_inbox_item_id === a],
      [200, 'invoice_number_match', true],
    )
    await check(
      'Dubblettflaggan följer med till inkorgens lista',
      items + '?limit=500',
      'GET',
      undefined,
      (r) => data(r)?.items?.find((i) => i.id === b)?.duplicate_reason ?? null,
      'invoice_number_match',
    )
    const history = () => url(a) + '/history'
    const events = (r) =>
      data(r)?.events?.filter((e) => e.event_type === 'DocumentExtractionOverridden').length
    await check('Inga tidigare omtolkningar för provdokumentet', history(), 'GET', undefined, events, 0)
    const put = url(a) + '/extracted-data',
      fields = url(a) + '/fields'
    await check('Ofullständig omtolkning avvisas', put, 'PUT', { totals: { total: 22 } }, http, 400)
    compare(
      'Ogiltigt försök lämnar fälten intakta',
      inbox(a, "extracted_data#>>'{supplier,name}'='Lab Test'"),
      1,
    )
    await check(
      'Egen fullständig tolkning hittar leverantören med namn',
      put,
      'PUT',
      parsed('Lab Delta'),
      (r) => [
        r.http,
        data(r)?.matched_supplier_id === supplier,
        extract(r)?.confidence,
        extract(r)?.lineItems?.length,
        extract(r)?.totals?.total,
      ],
      [200, true, 0.95, 1, 125],
    )
    compare(
      'SQL visar korrekt belopp och kopplad leverantör',
      inbox(a, "matched_supplier_id='" + supplier + "' and extracted_data#>>'{totals,total}'='125'"),
      1,
    )
    compare(
      'SQL innehåller händelse för omtolkningen',
      count(
        'processing_history',
        "event_type='DocumentExtractionOverridden' and aggregate_id::text='" + a + "'",
      ),
      1,
    )
    compare(
      'SQL knyter händelsen till ursprunglig dokumenthistorik',
      count(
        'processing_history',
        "event_type='DocumentExtractionOverridden' and correlation_id='" + correlation + "'",
      ),
      1,
    )
    await check('Dokumenthistoriken visar den sparade omtolkningen', history(), 'GET', undefined, events, 1)
    await check(
      'Ändra enbart betalningsreferens',
      fields,
      'PATCH',
      { invoice: { paymentReference: 'LABREF' } },
      (r) => [
        r.http,
        extract(r)?.invoice?.paymentReference === 'LABREF',
        extract(r)?.confidence,
        extract(r)?.lineItems?.length,
        extract(r)?.vatBreakdown?.[0]?.amount,
      ],
      [200, true, 0.95, 1, 25],
    )
    await check('Avvisa för kort valutakod', fields, 'PATCH', { invoice: { currency: 'SE' } }, http, 400)
    await check('Avvisa 30 februari', fields, 'PATCH', { invoice: { dueDate: '2026-02-30' } }, http, 400)
    compare(
      'SQL behåller ursprungligt förfallodatum',
      inbox(a, "extracted_data#>>'{invoice,dueDate}'='2026-04-15'"),
      1,
    )
    const badDateCount = inbox(a, "extracted_data#>>'{invoice,dueDate}'='2026-02-30'")
    await check(
      'Sätt korrekt datum inför UI',
      fields,
      'PATCH',
      { invoice: { dueDate: '2026-04-15' } },
      http,
      200,
    )
    await check(
      'Matcha egen leverantör manuellt',
      url(d) + '/match-supplier',
      'POST',
      { supplier_id: supplier },
      (r) => [r.http, data(r)?.matched_supplier_id === supplier],
      [200, true],
    )
    compare('SQL har rätt manuell leverantör', inbox(d, "matched_supplier_id='" + supplier + "'"), 1)
    await check(
      'Ny tolkning av annan leverantör tar bort gammal träff',
      url(d) + '/extracted-data',
      'PUT',
      parsed('Lab Reserv', 'LAB-125'),
      (r) => [r.http, data(r)?.matched_supplier_id],
      [200, null],
    )
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
    const part = async (label, work) => {
      try {
        await work()
      } catch (e) {
        console.log(label, e.name, e.stack?.match(/inboxlocal\.mjs:\d+/)?.[0])
        blocked(label, e.name)
      }
    }
    try {
      const context = await browser.newContext({
        locale: 'sv-SE',
        timezoneId: 'Europe/Stockholm',
        viewport: { width: 1440, height: 940 },
        hasTouch: true,
        serviceWorkers: 'block',
        reducedMotion: 'reduce',
        proxy: { server: 'http://127.0.0.1:9', bypass: '127.0.0.1' },
      })
      const allowed = [a, b, c, d, e, f].flatMap((id) => [
        url(id),
        url(id) + '/fields',
        url(id) + '/match-transaction',
        url(id) + '/unmatch-transaction',
      ])
      await context.route('**/*', (route) => {
        const req = route.request(),
          u = new URL(req.url())
        if (![origin, process.env.NEXT_PUBLIC_SUPABASE_URL].includes(u.origin)) return route.abort()
        if (
          u.origin === origin &&
          /^\/api\/(?:documents\/|company-registry|currency|agent|bank|billing|cron|platform|ai)/.test(
            u.pathname,
          )
        )
          return route.abort()
        if (
          u.origin === origin &&
          u.pathname.startsWith('/api/extensions/ext/') &&
          u.pathname !== items &&
          !allowed.includes(u.pathname)
        )
          return route.abort()
        return route.continue()
      })
      const p = await context.newPage()
      p.setDefaultTimeout(5800)
      p.setDefaultNavigationTimeout(31000)
      await p.goto(origin + '/login?next=' + view, { waitUntil: 'domcontentloaded' })
      await p.locator('[name=email]').fill(actor + '@audit.example.org')
      await p.locator('[name=password]').fill(process.env.NKPW)
      await p.locator('form button[type=submit]').last().click()
      await p.waitForURL((u) => u.pathname === view, { waitUntil: 'commit', timeout: 30000 })
      const btn = (name, root = p) => root.getByRole('button', { name, exact: typeof name === 'string' })
      const press = (el) => (p.viewportSize().width < 500 ? el.tap() : el.click())
      const shown = (el, timeout = 3500) =>
        el.waitFor({ state: 'visible', timeout }).then(
          () => true,
          () => false,
        )
      const field = (name) => p.locator('[id="field-' + name + '"]')
      const observed = (label, endpoint, method, click, extract = http, expected = 200) =>
        check(label, endpoint, method, undefined, extract, expected, async () => {
          const start = performance.now()
          const [res] = await Promise.all([
            p.waitForResponse(
              (r) => new URL(r.url()).pathname === endpoint && r.request().method() === method,
              {
                timeout: 8500,
              },
            ),
            click(),
          ])
          return {
            http: res.status(),
            json: await res.json().catch(() => null),
            ms: Math.round(performance.now() - start),
          }
        })
      const select = (label) =>
        observed(
          label,
          url(a),
          'GET',
          () => press(btn(/Lab Delta/)),
          (r) => [r.http, data(r)?.id === a],
          [200, true],
        )
      const reload = async () => {
        await p.reload({ waitUntil: 'domcontentloaded' })
        await btn(/Lab Delta/).waitFor()
      }

      await part('Listval och sökning', async () => {
        const search = p.getByPlaceholder('Sök i inkorgen…')
        await search.waitFor({ timeout: 18000 })
        compare(
          'Fyra markerbara provunderlag',
          await p.getByRole('checkbox', { name: 'Markera post' }).count(),
          4,
        )
        compare(
          'Listan varnar för möjlig dubblett',
          await btn(/Lab Kopia/)
            .getByText('Möjlig dubblett')
            .count(),
          1,
        )
        await search.fill('kOPia')
        compare(
          'Sök med blandat skiftläge ger en post',
          [await btn(/Lab Kopia/).count(), await btn(/Lab Delta/).count()],
          [1, 0],
        )
        await search.clear()
        await press(btn(/^Fel\s*1$/))
        compare(
          'Felfilter visar enbart problemraden',
          [await btn(/Lab Fel/).count(), await btn(/Lab Delta/).count()],
          [1, 0],
        )
        await press(btn(/^Bokförda$/))
        compare(
          'Bokförda saknar obokförda underlag',
          await shown(p.getByText('Inga poster matchar filtret.')),
          true,
        )
        await press(btn(/^Alla\s*4$/))
        await select('Öppna underlag på dator')
        await field('invoice.invoiceNumber').waitFor()
        compare(
          'Inlästa fakturafält',
          [
            (await field('invoice.invoiceNumber').inputValue()) === 'LAB-100',
            Number(await field('totals.total').inputValue()),
            Number(await field('totals.vatAmount').inputValue()),
          ],
          [true, 125, 25],
        )
        compare(
          'Samtliga tolv redigerbara fält har kopplad etikett',
          await p
            .locator('input[id^="field-"]')
            .evaluateAll((els) => els.filter((e) => e.labels?.length && !e.disabled).length),
          12,
        )
        const ref = field('invoice.paymentReference')
        await observed(
          'Spara ändrad referens med tabbtangenten',
          fields,
          'PATCH',
          async () => {
            await ref.fill('NYREF')
            await ref.press('Tab')
          },
          (r) => [r.http, extract(r)?.invoice?.paymentReference === 'NYREF'],
          [200, true],
        )
        await observed(
          'Autospara moms efter inmatningspaus',
          fields,
          'PATCH',
          () => field('totals.vatAmount').fill('24.75'),
          (r) => [r.http, extract(r)?.totals?.vatAmount],
          [200, 24.75],
        )
        compare(
          'SQL visar sparad referens och moms',
          inbox(
            a,
            "extracted_data#>>'{invoice,paymentReference}'='NYREF' and extracted_data#>>'{totals,vatAmount}'='24.75'",
          ),
          1,
        )
        await reload()
        await select('Läs om sparat underlag')
        compare(
          'Ändringarna överlever omladdning',
          [(await ref.inputValue()) === 'NYREF', Number(await field('totals.vatAmount').inputValue())],
          [true, 24.75],
        )
        await observed('Återställ moms', fields, 'PATCH', () => field('totals.vatAmount').fill('25'))
      })
      const match = url(a) + '/match-transaction',
        unmatch = url(a) + '/unmatch-transaction'
      const picker = p.getByRole('dialog', { name: 'Matcha mot transaktion' })
      const matchButton = btn('Matcha mot transaktion')
      const undo = btn('Avbryt matchning')
      await part('Matcha och ångra i arbetskön', async () => {
        await reload()
        await select('Öppna dokumentet inför matchning')
        await press(matchButton)
        await picker.waitFor()
        compare(
          'Beloppsträff och äldre alternativ syns',
          [await shown(btn(/Lab Delta köp/, picker)), await shown(btn(/Lab Alternativ/, picker))],
          [true, true],
        )
        await picker.getByPlaceholder('Sök i alla transaktioner…').fill('alternativ')
        await p.waitForTimeout(650)
        compare(
          'Transaktionssökning visar enbart det äldre alternativet',
          [await btn(/Lab Delta köp/, picker).count(), await btn(/Lab Alternativ/, picker).count()],
          [0, 1],
        )
        await p.keyboard.press('Escape')
        compare('Escape skapar ingen koppling', [linked(a, null), attached(tx, false)], [1, 1])
        await press(matchButton)
        await observed(
          'Välj transaktion i dialogen',
          match,
          'POST',
          () => press(btn(/Lab Delta köp/, picker)),
          (r) => [r.http, data(r)?.matched_transaction_id === tx],
          [200, true],
        )
        compare('SQL visar båda riktningarna efter matchning', [linked(a, tx), attached(tx, true)], [1, 1])
        compare('Tydligt val att avbryta efter matchning', await shown(undo), true)
        await press(btn(/^Kopplade\s*1$/))
        compare(
          'Filtret Kopplade visar enbart matchningen',
          [await btn(/Lab Delta/).count(), await btn(/Lab Kopia/).count()],
          [1, 0],
        )
        const remove = btn('Ta bort')
        compare(
          'Ta bort är spärrad enligt hjälpen om att koppla loss först',
          [/koppla loss/i.test(await remove.getAttribute('title')), await remove.isDisabled()],
          [true, true],
        )
        await p.setViewportSize({ width: 390, height: 844 })
        await reload()
        await select('Öppna det kopplade underlaget på mobil')
        await observed(
          'Mobil avbryt matchning',
          unmatch,
          'POST',
          () => press(undo),
          (r) => [r.http, data(r)?.matched_transaction_id],
          [200, null],
        )
        compare(
          'SQL båda länkarna borttagna utan bokföring',
          [linked(a, null), attached(tx, false), count('journal_entries')],
          [1, 1, 0],
        )
        compare('Matcha igen är tillgängligt', await shown(matchButton), true)
      })
      await part('Radera och avbryt i mobil', async () => {
        await p.setViewportSize({ width: 390, height: 844 })
        await reload()
        await observed('Öppna den fristående provposten', url(d), 'GET', () => press(btn(/Lab Reserv/)))
        const remove = btn('Ta bort')
        p.once('dialog', (dlg) => dlg.dismiss())
        await press(remove)
        compare('Mobil avbruten radering behåller posten', inbox(d), 1)
        p.once('dialog', (dlg) => dlg.accept())
        await observed(
          'Mobil bekräfta borttagning',
          url(d),
          'DELETE',
          () => press(remove),
          (r) => [r.http, data(r)?.id === d, data(r)?.deleted],
          [200, true, true],
        )
        compare('SQL enbart vald provpost är borta', [inbox(d), inbox(a), inbox(b), inbox(c)], [0, 1, 1, 1])
        await reload()
        compare('Raderad rad saknas efter omladdning', await btn(/Lab Reserv/).count(), 0)
      })
      await check('Läs borttaget provunderlag från tidigare vald post', url(d), 'GET', undefined, http, 404)
      await check('Historik för borttaget provunderlag', url(d) + '/history', 'GET', undefined, http, 404)
      await check(
        'Spara fält efter radering',
        url(d) + '/fields',
        'PATCH',
        { invoice: { paymentReference: null } },
        http,
        404,
      )
      await check(
        'Koppla leverantör på tidigare raderad post',
        url(d) + '/match-supplier',
        'POST',
        { supplier_id: supplier },
        http,
        404,
      )
      await check('Upprepad radering ger saknad post', url(d), 'DELETE', undefined, http, 404)
      const setTx = (label, id) =>
        check(
          label,
          match,
          'POST',
          { transaction_id: id },
          (r) => [r.http, data(r)?.matched_transaction_id === id],
          [200, true],
        )
      await setTx('Matcha mot transaktion före byte', tx)
      compare(
        'SQL aktiv första transaktion',
        [linked(a, tx), attached(tx, true), attached(alt, false)],
        [1, 1, 1],
      )
      await setTx('Byt transaktion för samma dokument', alt)
      compare(
        'SQL endast nya transaktionen har underlaget',
        [linked(a, alt), attached(tx, false), attached(alt, true)],
        [1, 1, 1],
      )
      await check('Ångra bytet av transaktion', unmatch, 'POST', {}, http, 200)
      compare(
        'Inget kvar på någon transaktion efter ånger',
        [linked(a, null), attached(tx, false), attached(alt, false)],
        [1, 1, 1],
      )
      compare(
        'Händelsetyp för omtolkning registrerad i databasen',
        Number(
          sql("select count(*) from processing_event_types where event_type='DocumentExtractionOverridden'"),
        ),
        1,
      )
      compare('SQL innehåller ingen omöjlig februaridag efter datumändringen', badDateCount, 0)
      await setTx('Välj ursprunglig transaktion inför återställning', tx)
      await check('Avbryt ursprunglig koppling', unmatch, 'POST', {}, http, 200)
      compare(
        'Fristående underlag och två okopplade transaktioner',
        [linked(a, null), attached(tx, false), attached(alt, false)],
        [1, 1, 1],
      )
      await part('Radering av kopplat provunderlag', async () => {
        await setTx('Koppla inför kontroll av radering', alt)
        await p.setViewportSize({ width: 390, height: 844 })
        await reload()
        await select('Läs det nyligen kopplade underlaget på mobil')
        await undo.waitFor()
        const remove = btn('Ta bort')
        if (await remove.isDisabled()) {
          compare('Kopplad post måste först frikopplas', await remove.isDisabled(), true)
          return
        }
        p.once('dialog', (dlg) => dlg.dismiss())
        await press(remove)
        compare('Avbryt radering lämnar kopplingen orörd', [linked(a, alt), attached(alt, true)], [1, 1])
        p.once('dialog', (dlg) => dlg.accept())
        await observed(
          'Radering med koppling bör kräva att kopplingen tas bort först',
          url(a),
          'DELETE',
          () => press(remove),
          http,
          409,
        )
        compare(
          'Ingen ensam dokumentlänk efter borttagningsförsök',
          [linked(a, alt), attached(alt, true)],
          [1, 1],
        )
        await reloadAfterDelete()
      })
      async function reloadAfterDelete() {
        await p.reload({ waitUntil: 'domcontentloaded' })
        await btn(/Lab Kopia/).waitFor()
        await press(btn(/^Kopplade/))
        compare(
          'Kopplade inkluderar dokumentet som fortfarande hör till transaktionen',
          await btn(/Lab Delta/).count(),
          1,
        )
      }
      await check(
        'Radera specifikt eget omatchat provunderlag',
        url(b),
        'DELETE',
        undefined,
        (r) => [r.http, data(r)?.deleted],
        [200, true],
      )
      compare(
        'Underliggande verifikationer och fakturor är oförändrade',
        [
          count('journal_entries'),
          count('supplier_invoices'),
          count('transactions'),
          count('document_attachments'),
        ],
        [0, 0, 2, 1],
      )

      const wrong = parsed('Lab Fel', 'LAB-120')
      wrong.invoice.currency = 'SE'
      await check(
        'Samma för korta valutakod avvisas även vid fullständig tolkning',
        url(c) + '/extracted-data',
        'PUT',
        wrong,
        http,
        400,
      )
      compare(
        'Ursprunglig SEK kvarstår efter felaktig valutakod',
        inbox(c, "extracted_data#>>'{invoice,currency}'='SEK'"),
        1,
      )
      await check(
        'Ersätt misslyckad tolkning med fullständigt underlag',
        url(c) + '/extracted-data',
        'PUT',
        parsed('Lab Fel', 'LAB-120'),
        http,
        200,
      )
      await check(
        'Posten lämnar felkön efter lyckad omtolkning',
        url(c),
        'GET',
        undefined,
        (r) => data(r)?.status,
        'received',
      )
      await part('Gruppval och gruppborttagning på mobil', async () => {
        sql(
          'insert into invoice_inbox_items(id,company_id,user_id,status,extracted_data) values' +
            [own(e, 'Lab Grupp Alfa', 'LAB-130'), own(f, 'Lab Grupp Beta', 'LAB-140')].join(','),
        )
        await p.reload({ waitUntil: 'domcontentloaded' })
        const target = (name) => btn(name).locator('xpath=ancestor::li[1]').getByRole('checkbox')
        const one = target(/Lab Grupp Alfa/),
          two = target(/Lab Grupp Beta/)
        await press(one)
        await press(two)
        compare('Mobil markerar två underlag', await shown(p.getByText('2 valda', { exact: true })), true)
        await press(btn('Avmarkera'))
        compare('Avmarkera nollställer båda', [await one.isChecked(), await two.isChecked()], [false, false])
        await press(one)
        await press(two)
        p.once('dialog', (dlg) => dlg.dismiss())
        await press(btn('Ta bort'))
        compare('Avbruten gruppradering behåller båda', [inbox(e), inbox(f)], [1, 1])
        p.once('dialog', (dlg) => dlg.accept())
        const both = await Promise.all([
          ...[e, f].map((id) =>
            p.waitForResponse(
              (r) => new URL(r.url()).pathname === url(id) && r.request().method() === 'DELETE',
              {
                timeout: 7600,
              },
            ),
          ),
          press(btn('Ta bort')),
        ])
        compare(
          'Båda DELETE-anropen lyckas',
          both.slice(0, 2).map((r) => r.status()),
          [200, 200],
        )
        compare(
          'Gruppborttagningen bekräftas i mobilen',
          await shown(p.getByText('2 borttagna', { exact: true }).first()),
          true,
        )
        compare('SQL endast de två markerade togs bort', [inbox(c), inbox(e), inbox(f)], [1, 0, 0])
      })
    } finally {
      await browser.close()
    }
  },
  actor,
)
