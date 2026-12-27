// Local pgflow9 and own new AB only. No imports, external services or sending.
import { suite, sql, origin, uuid } from './suite.mjs'
import { makeK2, evidence } from './k2lab.mjs'
import { launch, context } from '../ui/lab.mjs'
if (process.env.AUDIT_DOCUMENTS !== '1' || !sql('show data_directory').endsWith('/pgflow9'))
  throw Error('Local pgflow9 required')
const { actor, where } = await makeK2('labexpenseui', '556092')
const root = '/api/supplier-invoices',
  list = '/supplier-invoices',
  date = '2026-03-26'
const nums = (q) => sql(q).split('|').map(Number)
const count = (table, extra = 'true') =>
  Number(sql('select count(*) from ' + table + ' where ' + where + ' and ' + extra))
const totals = () =>
  ['suppliers', 'supplier_invoices', 'supplier_invoice_payments', 'journal_entries'].map((t) => count(t))
const attrs = (r) => [
  r.http,
  r.json?.data?.status,
  r.json?.data?.paid_with_private_funds,
  r.json?.data?.items?.length,
  r.json?.data?.subtotal,
  r.json?.data?.vat_amount,
  r.json?.data?.total,
  r.json?.data?.paid_amount,
  r.json?.data?.remaining_amount,
]
const ok = [200, 'paid', true, 4, 400, 43, 443, 443, 0]
await suite(
  'expenseui',
  async ({ check, compare, blocked }) => {
    await check(
      'Räkenskapsår i nytt testbolag',
      '/api/bookkeeping/fiscal-periods',
      'POST',
      { name: 'Test 2026', period_start: '2026-01-01', period_end: '2026-12-31' },
      (r) => r.http,
      201,
    )
    for (const [account_number, account_type, normal_balance] of [
      ['2893', 'liability', 'credit'],
      ['6210', 'expense', 'debit'],
      ['6071', 'expense', 'debit'],
    ]) {
      if (!count('chart_of_accounts', "account_number='" + account_number + "'"))
        await check(
          'Aktivera konto ' + account_number,
          '/api/bookkeeping/accounts',
          'POST',
          { account_number, account_name: 'Labkonto', account_type, normal_balance },
          (r) => r.http,
          200,
        )
    }
    const browser = await launch()
    try {
      for (const width of [1440, 390]) {
        const c = await context(browser, 'public', width),
          tag = width + ' px ',
          num = 'Kvitto' + width,
          supplier = 'Butik ' + width
        let stage = 'Inloggning'
        try {
          await c.route('**/*', (r) =>
            [origin, 'http://127.0.0.1:58431'].includes(new URL(r.request().url()).origin)
              ? r.continue()
              : r.abort(),
          )
          const p = await c.newPage()
          p.setDefaultTimeout(7500)
          p.on('dialog', (d) => d.accept())
          const main = p.locator('main').last(),
            dialog = p.getByRole('dialog').last()
          const role = (name, kind = 'button', scope = main) =>
            scope.getByRole(kind, { name, exact: true }).first()
          const link = (name) => role(name, 'link')
          const test = (title, actual, expected = true) => compare(tag + title, actual, expected)
          const ui = (title, url, click, extract = (r) => r.http, expected = 200) =>
            check(tag + title, url, 'POST', undefined, extract, expected, async () => {
              const start = performance.now()
              const [resp] = await Promise.all([
                p.waitForResponse((r) => r.request().method() === 'POST' && r.url() === origin + url, {
                  timeout: 14500,
                }),
                click(),
              ])
              return {
                http: resp.status(),
                ms: Math.round(performance.now() - start),
                json: await resp.json().catch(() => null),
              }
            })
          const go = (path) => p.goto(origin + path, { waitUntil: 'domcontentloaded' })
          await go('/login?next=/expenses')
          await p.locator('[name=email]').fill(actor + '@audit.example.org')
          await p.locator('[name=password]').fill(process.env.NKPW)
          await p.locator('form button[type=submit]').last().click()
          await p.waitForURL((u) => u.pathname !== '/login', { waitUntil: 'commit', timeout: 25000 })
          if (new URL(p.url()).pathname !== '/expenses') await go('/expenses')
          const priv = p.locator('#paid_with_private_funds'),
            ref = main.locator('[name=supplier_invoice_number]'),
            dt = main.locator('[name=invoice_date]')
          const add = role('Lägg till rad'),
            register = role('Registrera utlägg')
          const account = main.locator('input[placeholder="Sök konto…"]:visible'),
            amount = main.locator('input[placeholder="0,00"]:visible'),
            vat = main.locator('input[aria-label="Momssats"]:visible'),
            desc = main.locator('input[placeholder="Beskrivning"]:visible')
          const open = async (title) => {
            stage = title
            await link(title).click()
            await priv.waitFor({ timeout: 18000 })
            test(
              title + ' URL anger privat betalning',
              new URL(p.url()).searchParams.get('paid_with_private_funds') === 'true',
            )
            test(title + ' privat betalning förvald', await priv.isChecked())
          }
          const before = totals()
          await open('Nytt utlägg')
          await ref.fill(num)
          stage = 'Avbryt'
          await role('Avbryt').click()
          await p.waitForURL((u) => u.pathname === list)
          test('Avbryt sparar ingenting i SQL', totals(), before)
          await go('/receipts')
          await open('Skapa utlägg')
          stage = 'Privat betalning'
          if (!(await priv.isChecked())) await priv.click()
          await register.waitFor()
          test(
            'Privat döljer förfallodag och bankmatchning',
            [
              await main.locator('[name=due_date]').count(),
              await role('Registrera & markera som betald').count(),
            ],
            [0, 0],
          )
          await priv.click()
          test(
            'Företagsköp visar förfallodag och bankmatchning',
            [
              await main.locator('[name=due_date]').count(),
              await role('Registrera & markera som betald').count(),
            ],
            [1, 1],
          )
          await priv.click()
          await dt.fill('2025-12-02')
          await main
            .getByText(/räkenskapsår som inte finns/)
            .first()
            .waitFor()
          test('Bokning utanför år spärrad', await register.isDisabled())
          await dt.fill(date)
          await register.click()
          await p.getByText('Leverantör saknas', { exact: true }).first().waitFor()
          test('Leverantörskrav lämnar SQL orörd', totals(), before)
          stage = 'Leverantör'
          const select = main.locator('form button[role=combobox]').first()
          const newVendor = async () => {
            await select.click()
            await p.getByRole('option', { name: /Lägg till ny leverantör/ }).click()
            await dialog.getByPlaceholder('Leverantörens namn').fill(supplier)
          }
          await newVendor()
          await role('Avbryt', 'button', dialog).click()
          test('Avbryt i leverantörsdialog', totals(), before)
          await newVendor()
          const created = await ui('Ny leverantör utan standardkonto', '/api/suppliers', () =>
            role('Skapa leverantör', 'button', dialog).click(),
          )
          if (created?.http !== 200) continue
          await select.getByText(supplier).first().waitFor()
          test('Ny leverantör i SQL', count('suppliers'), before[0] + 1)
          await register.click()
          await p.getByText('Fakturanummer saknas', { exact: true }).first().waitFor()
          test('Fakturanummer krävs före bokning', count('supplier_invoices'), before[1])
          await ref.fill(num)
          stage = 'Rader'
          await add.click()
          await add.click()
          await add.click()
          test('Fyra synliga rader', await amount.count(), 4)
          await amount.nth(1).fill('900')
          await role('Ta bort rad 2').click()
          test(
            'Borttagen rad och belopp borta',
            [await amount.count(), await amount.nth(1).inputValue()],
            [3, ''],
          )
          await add.click()
          for (const i of [0, 1, 2, 3]) {
            stage = 'Kontering ' + (i + 1)
            await account.nth(i).fill('6110')
            if (i === 0) {
              const box = p.locator('[data-highlighted="true"]:visible').first()
              await box.waitFor()
              test(
                'Kontoförslag ryms i skärmbredden',
                await box.evaluate((el) => el.getBoundingClientRect().right <= innerWidth),
              )
              await box.click()
            }
            await account.nth(i).press('Escape')
            await desc.nth(i).fill('Rad ' + (i + 1))
            await amount.nth(i).fill('100')
            const rate = [25, 12, 6, 0][i]
            if (i === 2) {
              await vat.nth(i).fill('6,0')
              await vat.nth(i).blur()
            } else {
              await main.getByRole('button', { name: 'Välj momssats från lista' }).nth(i).click()
              await role(rate + ' %', 'menuitem', p).click()
            }
            test('Momssats ' + rate + ' procent', await vat.nth(i).inputValue(), String(rate))
          }
          test(
            'Summering 400 netto, 43 moms, 443 totalt',
            await main
              .innerText()
              .then((s) => ['400kr', '43kr', '443kr'].every((v) => s.replace(/\s/g, '').includes(v))),
          )
          stage = 'Övrigt'
          await main.getByText('Övrigt', { exact: true }).first().click()
          await main.locator('[name=delivery_date]').fill('2026-03-25')
          await main.locator('[name=notes]').fill('Kvitto antecknat')
          stage = 'Omvänd moms'
          await p.locator('#reverse_charge').click()
          test('Otillåten kombination med omvänd moms spärras i formuläret', await register.isDisabled())
          if (await register.isEnabled())
            await ui(
              'API stoppar privat och omvänd moms',
              root,
              () => register.click(),
              (r) => r.http,
              400,
            )
          await p.locator('#reverse_charge').click()
          test('Ingen faktura vid felaktig momskombination', count('supplier_invoices'), before[1])
          stage = 'Bokning'
          if (!count('chart_of_accounts', "account_number='2641'")) {
            await ui(
              'Saknat momskonto stoppar före bokning',
              root,
              () => register.click(),
              (r) => [r.http, r.json?.error?.code === 'ACCOUNTS_NOT_IN_CHART'],
              [400, true],
            )
            test(
              'Ingen föräldralös betalning eller bokning efter saknat konto',
              totals().slice(1),
              before.slice(1),
            )
            await check(
              'Lägg till 2641 i testbolaget',
              '/api/bookkeeping/accounts',
              'POST',
              {
                account_number: '2641',
                account_name: 'Ingående moms',
                account_type: 'liability',
                normal_balance: 'debit',
              },
              (r) => r.http,
              200,
            )
          }
          const inv = await ui('Registrera utlägg efter rättad moms', root, () => register.click(), attrs, ok)
          if (!inv?.json?.data?.id) {
            blocked(tag + 'Återläsning', 'Utlägg saknas')
            continue
          }
          const id = uuid(inv.json.data.id),
            je = uuid(inv.json.data.payment_journal_entry_id)
          await p.waitForURL((u) => u.pathname === list)
          test(
            'SQL egen bokning och betalning tillkom en gång',
            totals(),
            before.map((x) => x + 1),
          )
          await check(
            tag + 'Återläsning av huvud, status och belopp',
            root + '/' + id,
            'GET',
            undefined,
            attrs,
            ok,
          )
          await detail()

          async function detail() {
            stage = 'SQL'
            const owned = ' from supplier_invoices where ' + where + " and id='" + id + "'"
            const lines = " from journal_entry_lines where journal_entry_id='" + je + "'"
            test(
              'SQL utlägg betalt, inga leverantörsskulder',
              nums(
                "select count(*) filter(where paid_with_private_funds and status='paid'),sum(subtotal),sum(vat_amount),sum(paid_amount),sum(remaining_amount)" +
                  owned,
              ),
              [1, 400, 43, 443, 0],
            )
            test(
              'SQL betalning daterad som kvittot',
              nums(
                'select count(*),sum(amount) from supplier_invoice_payments where ' +
                  where +
                  " and supplier_invoice_id='" +
                  id +
                  "' and journal_entry_id='" +
                  je +
                  "' and payment_date='" +
                  date +
                  "'",
              ),
              [1, 443],
            )
            test(
              'SQL betaldatum i fakturahuvudet motsvarar betalningsraden',
              sql('select (paid_at::date=invoice_date)::int' + owned),
              '1',
            )
            test(
              'SQL förfallodatum följer kvittodatum vid privat betalning',
              sql('select (due_date-invoice_date)' + owned),
              '0',
            )
            test(
              'SQL radmoms i ordning',
              sql(
                "select string_agg(vat_amount::integer::text,',' order by sort_order) from supplier_invoice_items where supplier_invoice_id='" +
                  id +
                  "'",
              ),
              '25,12,6,0',
            )
            test(
              'SQL 6110 kostnad, 2641 ingående moms, 2893 skuld till ägare, 2440 leverantör, 1930 bank',
              nums(
                'select ' +
                  ['6110', '2641', '2893', '2440', '1930']
                    .map(
                      (a) =>
                        "coalesce(sum(debit_amount-credit_amount) filter(where account_number='" +
                        a +
                        "'),0)",
                    )
                    .join(',') +
                  lines,
              ),
              [400, 43, -443, 0, 0],
            )
            test(
              'SQL en aktiv verifikation på utläggets dag',
              count(
                'journal_entries',
                "source_id='" +
                  id +
                  "' and id='" +
                  je +
                  "' and status='posted' and entry_date='" +
                  date +
                  "'",
              ),
              1,
            )
            stage = 'Utläggsdetalj'
            await go('/expenses/' + id)
            await main.getByText('Kvitto antecknat', { exact: true }).waitFor()
            test('Detaljlänk till rätt utlägg', new URL(p.url()).pathname === list + '/' + id)
            const rendered = await main.innerText()
            test(
              'Återläsning betald, noter och leveransdatum',
              rendered.includes('Betald') &&
                rendered.includes('2026-03-25') &&
                rendered.includes('Kvitto antecknat'),
            )
            test(
              'Visar rätt bokföringsmetod, AB med faktureringsmetoden',
              !rendered.includes('kontantmetoden'),
            )
            test(
              'Ingen vanlig radering eller ny betalning av betalt kvitto',
              await main.getByRole('button', { name: /markera som betald|radera|ta bort faktura/i }).count(),
              0,
            )
            await check(
              tag + 'Ingen direktändring av betald faktura',
              root + '/' + id,
              'PUT',
              { notes: 'Efterhandsändring' },
              (r) => r.http,
              400,
            )
            await check(
              tag + 'Ingen direkt borttagning av betald faktura',
              root + '/' + id,
              'DELETE',
              undefined,
              (r) => r.http,
              400,
            )
            stage = 'Dublett'
            await go('/expenses')
            await open('Registrera utlägg')
            if (!(await priv.isChecked())) await priv.click()
            const populate = async () => {
              await dt.fill(date)
              await select.click()
              await p.getByRole('option', { name: supplier, exact: true }).click()
              await ref.fill(num)
              await account.first().fill('6110')
              await account.first().press('Escape')
              await desc.first().fill('Kvitto')
              await amount.first().fill('100')
            }
            await populate()
            const base = totals()
            await ui(
              'Dubblett stoppas med befintligt nummer',
              root,
              () => register.click(),
              (r) => r.http,
              409,
            )
            test('Dubblett skapar inga bokningar', totals(), base)
            const change = role('Använd ett annat nummer', 'button', dialog)
            await change.click()
            test('Byt nummer behåller beloppet', await amount.first().inputValue(), '100')
            await ref.fill(num)
            await ui(
              'Upprepad dubblett',
              root,
              () => register.click(),
              (r) => r.http,
              409,
            )
            await role('Visa befintlig faktura', 'button', dialog).click()
            await p.waitForURL((u) => u.pathname === list + '/' + id)
            test('Dublettdialog öppnar originalet', new URL(p.url()).pathname === list + '/' + id)
            stage = 'Förvalets bokning'
            await go('/expenses/new')
            await priv.waitFor()
            await populate()
            await ref.fill('Orig' + width)
            if (!(await priv.isChecked())) {
              await role('Granska & registrera').click()
              await role('Tillbaka', 'button', dialog).click()
              test('Avbryt granskning utan bokning', totals(), base)
              await role('Granska & registrera').click()
              const original = await ui(
                'Utlägg med orört förval bokas mot ägaren',
                root,
                () => role('Bekräfta & registrera', 'button', dialog).click(),
                attrs,
                [200, 'paid', true, 1, 100, 25, 125, 125, 0],
              )
              if (original?.json?.data?.id) {
                const oid = uuid(original.json.data.id)
                test(
                  'SQL orört utlägg, kredit 2893 och 2440',
                  nums(
                    "select coalesce(sum(credit_amount) filter(where account_number='2893'),0),coalesce(sum(credit_amount) filter(where account_number='2440'),0) from journal_entry_lines where journal_entry_id in(select id from journal_entries where " +
                      where +
                      " and source_id='" +
                      oid +
                      "')",
                  ),
                  [125, 0],
                )
                await p.waitForURL((u) => u.pathname === list + '/' + oid)
              }
            }
            stage = 'Betalfilter'
            await go('/expenses')
            await link('Se bokförda utlägg och kostnader').click()
            await link(num).waitFor()
            const paid = role('Betalda', 'tab')
            test('Betalfilter förvalt från utlägg', await paid.getAttribute('aria-selected'), 'true')
            test('Obetald faktura borta vid länk till betalda', await link('Orig' + width).count(), 0)
            await paid.click()
            test(
              'Manuellt valt betalfilter visar bara betalda',
              [await link(num).count(), await link('Orig' + width).count()],
              [1, 0],
            )
            await link(num).click()
            stage = 'Verifikation'
            await main
              .locator('a[href="/bookkeeping/' + je + '"]:visible')
              .first()
              .click()
            await role('Rätta').waitFor()
            test(
              'Privat utlägg länkar till rätt verifikation',
              new URL(p.url()).pathname === '/bookkeeping/' + je,
            )

            stage = 'Koppla kvitto'
            const name = 'Kvitto' + width + '.pdf'
            const buffer = Buffer.from(await evidence(443).get('file').arrayBuffer())
            await role('Välj från inkorgen').click()
            await dialog.waitFor()
            await p.keyboard.press('Escape')
            await dialog.waitFor({ state: 'hidden' })
            test(
              'Avbryt inkorg utan koppling',
              count('document_attachments', "journal_entry_id='" + je + "'"),
              0,
            )
            await role('Lägg till underlag').click()
            const zone = p.locator('input[type=file][multiple]').first().locator('..')
            const [chooser] = await Promise.all([p.waitForEvent('filechooser'), zone.click()])
            const doc = await ui(
              'Bifoga PDF via verifikationsvyn',
              '/api/documents',
              () => chooser.setFiles({ name, buffer, mimeType: 'application/pdf' }),
              (r) => [r.http, r.json?.data?.journal_entry_id === je],
              [200, true],
            )
            if (doc?.json?.data?.id) {
              const docid = uuid(doc.json.data.id)
              test(
                'SQL ett aktuellt kvitto på rätt verifikation',
                count(
                  'document_attachments',
                  "journal_entry_id='" + je + "' and id='" + docid + "' and is_current_version",
                ),
                1,
              )
              await check(
                tag + 'Exakt PDF från lokalt testlager',
                '/api/documents/' + docid,
                'GET',
                undefined,
                async (r) => {
                  const url = new URL(r.json.data.download_url)
                  if (
                    url.origin !== 'http://127.0.0.1:58431' ||
                    !url.pathname.startsWith('/storage/v1/object/sign/documents/')
                  )
                    throw Error('Local download required')
                  const res = await fetch(url, { redirect: 'error' })
                  return [res.status, Buffer.from(await res.arrayBuffer()).equals(buffer)]
                },
                [200, true],
              )
              await p.reload()
              await main.getByText(name, { exact: true }).first().waitFor()
              test(
                'Kvitto synligt efter omladdning',
                await main.getByText(name, { exact: true }).first().isVisible(),
              )
            }
            await correct()
            stage = 'Representation'
            await go('/expenses/new')
            await priv.waitFor()
            if (!(await priv.isChecked())) await priv.click()
            await populate()
            await ref.fill('Rep' + width)
            await account.first().fill('6071')
            await account.first().press('Escape')
            await amount.first().fill('1000')
            await desc.first().fill('Måltid för två')
            await vat.first().fill('12')
            await vat.first().blur()
            test(
              'Antal deltagare kan anges för representation',
              (await main.getByText(/antal deltagare/i).count()) > 0,
            )
            const rep = await ui(
              'Servern varnar för representation utan deltagarantal',
              root,
              () => register.click(),
              (r) => [r.http, r.json?.warnings?.some((w) => w.code === 'REPRESENTATION_VAT_CAP')],
              [200, true],
            )
            if (rep?.json?.data?.id) {
              await p.waitForURL((u) => u.pathname === list)
              test(
                'Varning om momsgräns når användaren',
                (await p.getByText(/300 kr|antal deltagare|momsavdraget/i).count()) > 0,
              )
              const repJE = uuid(rep.json.data.payment_journal_entry_id)
              test(
                'Ingående moms på måltid 1000 kr för två vid 12 procent och gräns 300 kr per person',
                Number(
                  sql(
                    "select sum(debit_amount) from journal_entry_lines where journal_entry_id='" +
                      repJE +
                      "' and account_number='2641'",
                  ),
                ),
                72,
              )
            }

            async function correct() {
              stage = 'Datumrättelse'
              await role('Rätta').click()
              await role('Rätta datum', 'menuitem', p).click()
              const changeDate = dialog.locator('#recordate-date')
              await changeDate.fill('2026-03-27')
              await dialog.getByText(/Flyttas till/).waitFor()
              await role('Avbryt', 'button', dialog).click()
              test(
                'Avbryt datumrättelse lämnar verifikation bokförd',
                count('journal_entries', "id='" + je + "' and status='posted'"),
                1,
              )
              stage = 'Radrättelse'
              await role('Rätta').click()
              await role('Rätta rader', 'menuitem', p).click()
              const accounts = dialog.getByPlaceholder('Sök konto…')
              await accounts.first().waitFor()
              const row = (await accounts.evaluateAll((els) => els.map((el) => el.value))).indexOf('6110')
              if (row < 0) return blocked(tag + 'Rader', 'Kostnad saknas')
              const debit = dialog.getByPlaceholder('Debet').nth(row)
              await debit.fill('400.01')
              const submit = role('Skapa ändringsverifikation', 'button', dialog)
              test('Obalanserad ändring spärrad', await submit.isDisabled())
              await debit.fill('400')
              await accounts.nth(row).fill('6210')
              await accounts.nth(row).blur()
              const res = await ui(
                'Rätta kostnadskonto i privat utlägg',
                '/api/bookkeeping/journal-entries/' + je + '/correct',
                () => submit.click(),
              )
              if (res?.http !== 200) return
              const next = uuid(res.json.data.corrected.id),
                storno = uuid(res.json.data.reversal.id)
              test(
                'Rättelse, saldon på 6110, 6210, 2641 och 2893 i hela kedjan',
                nums(
                  'select ' +
                    ['6110', '6210', '2641', '2893']
                      .map(
                        (a) =>
                          "coalesce(sum(debit_amount-credit_amount) filter(where account_number='" +
                          a +
                          "'),0)",
                      )
                      .join(',') +
                    " from journal_entry_lines where journal_entry_id in ('" +
                    je +
                    "','" +
                    next +
                    "','" +
                    storno +
                    "')",
                ),
                [0, 400, 43, -443],
              )
              test(
                'SQL ursprunget vänt och rättelsen aktiv',
                [
                  count('journal_entries', "id='" + je + "' and status='reversed'"),
                  count('journal_entries', "id='" + next + "' and status='posted'"),
                ],
                [1, 1],
              )
              await go('/expenses/' + id)
              await main.getByText('Kvitto antecknat', { exact: true }).waitFor()
              test(
                'Utlägg visar länk till aktuell rättelse eller uppgift om rättat konto',
                (await main.locator('a[href="/bookkeeping/' + next + '"]').count()) > 0 ||
                  /6210|rättad|korrigerad/i.test(await main.innerText()),
              )
              test(
                'Utlägg har kvar ursprunglig verifikationslänk',
                (await main.locator('a[href="/bookkeeping/' + je + '"]').count()) > 0,
              )
              await check(
                tag + 'Oförändrat totalbelopp efter rättelse',
                root + '/' + id,
                'GET',
                undefined,
                attrs,
                ok,
              )
            }
          }
        } catch (e) {
          blocked(tag + stage, e.name)
          console.log(
            stage,
            e.stack
              .split('\n')
              .filter((l) => l.includes('expenseui.mjs'))
              .slice(-2)
              .map((l) => l.match(/mjs:(\d+)/)?.[1]),
          )
        } finally {
          await c.close()
        }
      }
    } finally {
      await browser.close()
    }
  },
  actor,
)
