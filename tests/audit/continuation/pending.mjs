// Disposable lab only. Browser and API sessions belong to a fresh synthetic owner.
// BankID disabled. Only local synthetic companies. No registry lookups or purchases.
import { randomUUID, randomInt } from 'node:crypto'
import { chromium } from 'playwright'
import { suite, origin, sql } from './suite.mjs'
import { login, provision } from '../extended/local.mjs'

const newActor = () => 'labpending' + randomUUID().replaceAll('-', '').slice(0, 12)
const actor = newActor(),
  owner = await provision(actor),
  company = randomUUID()
const seedAdmin = await provision(newActor())
function syntheticOrg() {
  const digits = '556' + String(randomInt(100000, 1000000))
  const checksum = [...digits].reduce(
    (sum, d, i) => sum + (i % 2 ? Number(d) : ((Number(d) * 2) % 10) + Math.floor((Number(d) * 2) / 10)),
    0,
  )
  return digits + ((10 - (checksum % 10)) % 10)
}
const org = syntheticOrg()
const where = "company_id='" + company + "'"
const mine = "user_id='" + owner + "'"
const count = (query) => Number(sql('select count(*) from ' + query))
if (count('company_members where ' + mine) || count("companies where org_number='" + org + "'"))
  throw Error('Fresh lab data required')
// Same fixture as seed.mjs, separate local users and company for each run.
function createFixture() {
  sql(`begin;
insert into companies(id,name,entity_type,org_number,created_by) values('${company}','Lab Granskning','aktiebolag','${org}','${owner}');
insert into company_members(company_id,user_id,role) values('${company}','${owner}','owner');
insert into company_settings(company_id,company_name,accounting_method,org_number,entity_type) values('${company}','Lab Granskning','accrual','${org}','aktiebolag') on conflict(company_id) do update set company_name=excluded.company_name,org_number=excluded.org_number,entity_type=excluded.entity_type;
insert into user_preferences(user_id,active_company_id) values('${owner}','${company}') on conflict(user_id) do update set active_company_id=excluded.active_company_id;
insert into fiscal_periods(company_id,user_id,name,period_start,period_end) values('${company}','${owner}','2026','2026-01-01','2026-12-31');
insert into chart_of_accounts(user_id,company_id,account_number,account_name,account_class,account_type,normal_balance)
 values ('${owner}','${company}','1930','Bank',1,'asset','debit'),('${owner}','${company}','1940','Övriga bankkonton',1,'asset','debit') on conflict(company_id,account_number) do nothing;
insert into platform_roles(user_id,role) values('${seedAdmin}','platform_admin');
select set_config('request.jwt.claims','{"sub":"${seedAdmin}","role":"authenticated"}',true);
select set_config('request.jwt.claim.sub','${seedAdmin}',true);
select set_config('request.jwt.claim.role','authenticated',true);
select platform_grant_complimentary_full_access('${company}');
commit;`)
}

await suite(
  'pending',
  async ({ check, compare, blocked }) => {
    const legal = await login(actor)
    try {
      const docs = await legal.client.rpc('pending_legal_documents')
      if (docs.data?.length)
        await check(
          'Lokala testvillkor för ny användare',
          '/api/legal/accept',
          'POST',
          { versionIds: docs.data.map((d) => d.legal_text_version_id) },
          (r) => r.json?.data?.accepted,
          true,
        )
    } finally {
      await legal.close()
    }

    createFixture()
    const active = await check(
      'Aktiv testägare har enbart sitt nya företag',
      '/api/company/current',
      'GET',
      undefined,
      (r) => r.json?.companyId === company,
      true,
    )
    if (!active?.json?.companyId || active.json.companyId !== company) return
    const base = '/api/pending-operations',
      bulk = base + '/bulk-commit'
    const tx = randomUUID(),
      ids = Array.from({ length: 6 }, () => randomUUID())
    const table = 'pending_operations where ' + where
    const state = (i) => sql('select status from ' + table + " and id='" + ids[i] + "'")
    const row = (i) => base + '/' + ids[i]
    const sub = (i, action) => row(i) + '/' + action
    const customers = () => count('customers where ' + where)
    const suppliers = () => count('suppliers where ' + where)
    const journals = () => count('journal_entries where ' + where)
    const summary = (r) => {
      const s = r.json?.data?.summary
      return [r.http, s?.total, s?.committed, s?.failed, s?.skipped, s?.rejected]
    }
    const titles = [
      'Lab kategori',
      'Lab individuell',
      'Lab grupp ett',
      'Lab grupp två',
      'Lab separat',
      'Lab grupp tre',
    ]
    const risk = ['medium', 'low', 'low', 'low', 'high', 'medium']
    const programs = titles.map((title, i) => {
      const type = i === 0 ? 'categorize_transaction' : i === 5 ? 'create_supplier' : 'create_customer'
      const data =
        i === 0
          ? { transaction_id: tx, category: 'expense_office', vat_treatment: 'standard_25' }
          : i === 5
            ? { name: 'Leverantör ' + i, supplier_type: 'swedish_business', default_payment_terms: 0 }
            : { name: 'Kund ' + i, customer_type: 'swedish_business', payment_terms: 15 }
      const preview =
        i === 0
          ? {
              debit_account: '6110',
              credit_account: '1930',
              amount: 125,
              currency: 'SEK',
              category: 'expense_office',
              vat_lines: [
                { account_number: '2641', debit_amount: 25, credit_amount: 0, description: 'Ingående moms' },
              ],
            }
          : data
      return `('${ids[i]}','${owner}','${company}','${type}','${risk[i]}','${title}','${JSON.stringify(data)}','${JSON.stringify(preview)}',now()-interval '${i} seconds')`
    })
    // Only staged reference data and a transaction that will be rejected. No journal records are inserted.
    sql(`begin;
    insert into transactions(id,user_id,company_id,date,description,amount,currency) values('${tx}','${owner}','${company}','2026-03-16','Lab inköp',-125,'SEK');
    insert into pending_operations(id,user_id,company_id,operation_type,risk_level,title,params,preview_data,created_at) values ${programs.join(',')};
    commit;`)
    const list = async (status, n) =>
      check(
        'Antal i fliken ' + status + ' via API',
        base + '?status=' + status,
        'GET',
        undefined,
        (r) => [r.http, r.json?.count, r.json?.data?.length],
        [200, n, n],
      )
    compare(
      'SQL visar sex väntande och helt tomma register',
      [count(table + " and status='pending'"), customers(), suppliers(), journals()],
      [6, 0, 0, 0],
    )
    await list('pending', 6)
    await list('committed', 0)
    await list('rejected', 0)
    await check('Tom ändring avvisas', row(0), 'PATCH', {}, (r) => r.http, 400)
    await check(
      'Kundförslag kan inte ändras som transaktion',
      row(1),
      'PATCH',
      { category: 'expense_office' },
      (r) => r.http,
      400,
    )
    await check('Grupp utan val avvisas', bulk, 'POST', { ids: [] }, (r) => r.http, 400)
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
    try {
      const ctx = await browser.newContext({
        locale: 'sv-SE',
        timezoneId: 'Europe/Stockholm',
        viewport: { width: 1440, height: 900 },
        hasTouch: true,
        reducedMotion: 'reduce',
        serviceWorkers: 'block',
        proxy: { server: 'http://127.0.0.1:9', bypass: '127.0.0.1' },
      })

      const page = await ctx.newPage()
      page.setDefaultTimeout(7500)
      page.setDefaultNavigationTimeout(40000)
      await ctx.route('**/*', (route) => {
        const r = route.request(),
          u = new URL(r.url())
        if (
          ![origin, process.env.NEXT_PUBLIC_SUPABASE_URL].includes(u.origin) ||
          /^\/api\/(?:company-registry(?!\/bolagsverket\/snapshot$)|public\/company-lookup|bankid|cron|billing|agent)/.test(
            u.pathname,
          )
        )
          return route.abort()
        return route.continue()
      })
      const mobile = async (on) =>
        page.setViewportSize(on ? { width: 390, height: 844 } : { width: 1440, height: 900 })
      const press = (el) => (page.viewportSize().width < 500 ? el.tap() : el.click())
      const button = (name, root = page) => root.getByRole('button', { name, exact: typeof name === 'string' })
      const field = (s) => page.locator(s)
      const go = async (path) => {
        await page.goto(origin + path, { waitUntil: 'domcontentloaded' })
        await page.waitForTimeout(380)
      }
      const reload = async () => {
        await page.reload({ waitUntil: 'domcontentloaded' })
        await page.waitForTimeout(400)
      }
      const at = async (path, timeout = 14000) =>
        page
          .waitForURL((u) => u.pathname === path, { waitUntil: 'commit', timeout })
          .then(
            () => true,
            () => false,
          )
      const widthOK = async () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)
      const shown = async (el, timeout = 3800) =>
        el.waitFor({ state: 'visible', timeout }).then(
          () => true,
          () => false,
        )
      const observed = (label, endpoint, method, click, extract = (r) => r.http, expected = 200) =>
        check(label, endpoint, method, undefined, extract, expected, async () => {
          const start = performance.now()
          const [resp] = await Promise.all([
            page.waitForResponse((r) => new URL(r.url()).pathname === endpoint && r.request().method() === method, {
              timeout: 11000,
            }),
            click(),
          ])
          const json = await resp.json().catch(() => null)
          return { http: resp.status(), json, ms: Math.round(performance.now() - start) }
        })
      async function part(label, work) {
        try {
          await work()
        } catch (e) {
          console.log(label, e.name, e.stack?.match(/pending\.mjs:\d+/)?.[0])
          blocked(label, 'Kontrollen avbröts med ' + e.name)
        }
      }
      await go('/login?next=/pending')
      await field('[name=email]').fill(actor + '@audit.example.org')
      await field('[name=password]').fill(process.env.NKPW)
      await field('form button[type=submit]').last().click()
      compare('Inloggning öppnar Granskning', await at('/pending', 38000), true)
      const title = (i) => page.getByText(titles[i], { exact: true }).first()
      const line = (i) => title(i).locator('xpath=ancestor::div[contains(@class,"cursor-pointer")][1]')
      const dialog = page.getByRole('dialog')
      const action = (i, name) => press(button(name, line(i)))
      const chooseTab = async (name) => {
        await press(page.getByRole('tab', { name: new RegExp('^' + name) }))
        await page.waitForTimeout(360)
      }
      const categoryData = () => page.getByText('Momsrader', { exact: true }).first().locator('..').innerText()
      await part('Förhandsgranska och ändra en kategori', async () => {
        await title(0).waitFor()
        compare('Datorns lista visar alla sex förslag', await button('Avvisa').count(), 6)
        compare(
          'Låg och medelhög risk kan markeras',
          await page.getByRole('checkbox', { name: 'Välj operation' }).count(),
          5,
        )
        compare('Hög risk lämnas utanför gruppen', await line(4).getByRole('checkbox').count(), 0)
        compare('Listan ryms på dator', await widthOK(), true)
        await press(title(0))
        await page.waitForTimeout(300)
        const before = await categoryData()
        compare(
          'Före ändring visas ingående moms i debet på konto 2641',
          [before.includes('2641'), /D\s*25/.test(before)],
          [true, true],
        )
        await press(title(0))
        const patched = await check(
          'Ändra förslaget till momsfri bankavgift',
          row(0),
          'PATCH',
          { category: 'expense_bank_fees', vat_treatment: null },
          (r) => [r.http, r.json?.data?.preview_data?.debit_account, r.json?.data?.preview_data?.vat_lines?.length],
          [200, '6570', 0],
        )
        const changed = await check(
          'Ändra tillbaka till momspliktig programvara',
          row(0),
          'PATCH',
          { category: 'expense_software', vat_treatment: 'standard_25' },
          (r) => {
            const p = r.json?.data?.preview_data
            return [r.http, p?.debit_account, p?.credit_account, p?.amount, p?.vat_lines?.length]
          },
          [200, '5420', '1930', 125, 1],
        )
        compare(
          'SQL visar ändrad kategori och rätt momsbelopp',
          count(
            table +
              " and id='" +
              ids[0] +
              "' and params->>'category'='expense_software' and coalesce(preview_data#>>'{vat_lines,0,amount}',preview_data#>>'{vat_lines,0,debit_amount}')::numeric=25",
          ),
          1,
        )
        if (patched?.http === 500)
          compare(
            'Ändring stoppas av databasens låsning av ursprungliga parametrar',
            /params is frozen after insert/.test(patched.json?.error),
            true,
          )
        await go('/pending?operation=' + ids[0])
        await title(0).waitFor()
        await page.waitForTimeout(350)
        compare(
          'Direktlänk expanderar korrekt förslag',
          await page
            .getByText(changed?.http === 200 ? '5420' : '6110', { exact: true })
            .first()
            .evaluate((el) => el.closest('.overflow-hidden')?.clientHeight > 0),
          true,
        )
        const after = await categoryData()
        compare('Återläst förhandsgranskning visar momskonto 2641', after.includes('2641'), true)
        compare('Återläst förhandsgranskning visar debet 25 kronor', /D\s*25/.test(after), true)
        compare('Förhandsgranskningen visar enbart giltiga belopp', !/NaN|undefined/.test(after), true)
        await action(0, 'Godkänn')
        const approve = await dialog.innerText()
        compare(
          'Bekräftelsen visar moms på rätt konto och i debet',
          [approve.includes('2641'), /D\s*25/.test(approve), !/NaN|undefined/.test(approve)],
          [true, true, true],
        )
        await press(button('Tillbaka', dialog))
        compare('Tillbaka lämnar förslag och verifikationer orörda', [state(0), journals()], ['pending', 0])
      })
      await part('Avvisa med fritext och kategori', async () => {
        await go('/pending')
        await action(0, 'Avvisa')
        await field('#reject-reason').fill('Ångrat')
        await press(button('Avbryt', dialog))
        compare('Avbryt lämnar förslaget väntande', state(0), 'pending')
        await action(0, 'Avvisa')
        compare(
          'Avbruten notering följer inte med',
          await field('#reject-reason')
            .inputValue()
            .then((v) => v.length),
          0,
        )
        await press(field('#reject-category'))
        await press(page.getByRole('option', { name: 'Fel kategori / konto' }))
        await field('#reject-reason').fill('  Testnotering  ')
        await observed(
          'Dator avvisar kategoriseringsförslag',
          sub(0, 'reject'),
          'POST',
          () => press(button('Avvisa', dialog)),
          (r) => [r.http, r.json?.data?.status],
          [200, 'rejected'],
        )
        compare(
          'SQL lagrar kategori, trimmad notering och tidpunkt',
          count(
            table +
              " and id='" +
              ids[0] +
              "' and status='rejected' and rejection_category='wrong_category' and rejection_reason='Testnotering' and resolved_at is not null",
          ),
          1,
        )
        await chooseTab('Avvisade')
        compare('Avvisade visar noteringen', await shown(page.getByText(/Avvisad:.*Testnotering/)), true)
        await check(
          'Redigering av redan avvisat förslag stoppas',
          row(0),
          'PATCH',
          { category: 'expense_office' },
          (r) => r.http,
          409,
        )
        await check('Upprepad avvisning stoppas', sub(0, 'reject'), 'POST', undefined, (r) => r.http, 409)
        compare('Avvisad kategorisering är obokförd', journals(), 0)
      })
      await part('Mobilt beslut för en ny kund', async () => {
        await mobile(true)
        await go('/pending')
        await title(1).waitFor()
        compare('Granskning ryms på mobil', await widthOK(), true)
        await action(1, 'Godkänn')
        compare('Kundbekräftelsen visar rätt namn', await shown(dialog.getByText('Kund 1', { exact: true })), true)
        await press(button('Tillbaka', dialog))
        compare('Avbrutet godkännande skapar ingen kund', customers(), 0)
        await action(1, 'Godkänn')
        const created = await observed(
          'Mobil godkänner ett kundförslag',
          sub(1, 'commit'),
          'POST',
          () => press(button('Godkänn', dialog)),
          (r) => [r.http, !!r.json?.data?.customer_id],
          [200, true],
        )
        compare(
          'SQL binder beslut till en enda kund',
          count(
            'customers where ' +
              where +
              " and id::text=(select result_data->>'customer_id' from " +
              table +
              " and id='" +
              ids[1] +
              "' and status='committed' and resolved_at is not null)",
          ),
          1,
        )
        if (created?.http === 500) {
          compare(
            'Kundfelet gäller saknat fält för betalningsvillkor',
            String(created.json?.error).includes('default_payment_terms'),
            true,
          )
          compare(
            'SQL visar att kundtabellen kan lagra föreslaget betalningsvillkor',
            count(
              "information_schema.columns where table_schema='public' and table_name='customers' and column_name='default_payment_terms'",
            ),
            1,
          )
          compare('Tekniskt fel lämnar kundförslaget kvar för nytt försök', state(1), 'pending')
        }
        await check(
          'Upprepat godkännande ska inte duplicera kunden',
          sub(1, 'commit'),
          'POST',
          undefined,
          (r) => r.http,
          409,
        )
        await check(
          'Redan avgjort förslag kan inte avvisas',
          sub(1, 'reject'),
          'POST',
          undefined,
          (r) => r.http,
          409,
        )
        compare('Exakt en kund efter omförsök', customers(), 1)
        if (await dialog.isVisible()) await press(button('Tillbaka', dialog))
        await chooseTab('Avvisade')
        compare('Kundförslaget hamnar inte bland användarens avvisningar', !(await title(1).isVisible()), true)
      })
      await part('Gruppbeslut', async () => {
        const customersBefore = customers()
        await mobile(false)
        await go('/pending')
        await title(5).waitFor()
        const all = page.getByRole('checkbox', { name: 'Markera alla' })
        const selected = () =>
          page.locator('[role="checkbox"][aria-label="Välj operation"][aria-checked=true]').count()
        compare(
          'Leverantör visas med svensk typbeskrivning',
          !(await line(5).innerText()).includes('create_supplier'),
          true,
        )
        for (const i of [2, 3]) await press(line(i).getByRole('checkbox'))
        compare('Markera enbart de två kundförslagen', await selected(), 2)
        await press(button('Avmarkera'))
        compare('Avmarkera nollställer urvalet', await selected(), 0)
        await press(all)
        compare('Markera alla inkluderar tre tillåtna förslag', await selected(), 3)
        await press(button(/^Godkänn valda/))
        compare('Gruppdialogen sammanfattar två kunder', /2 nya kunder/.test(await dialog.innerText()), true)
        compare(
          'Gruppdialogen beskriver ny leverantör på svenska',
          /leverantör/i.test(await dialog.innerText()),
          true,
        )
        await press(button('Tillbaka', dialog))
        compare(
          'Tillbaka bevarar urvalet och skapar inga poster',
          [await selected(), customers(), suppliers()],
          [3, customersBefore, 0],
        )
        await press(button(/^Godkänn valda/))
        const multi = await observed(
          'Gruppbeslut skapar tre poster',
          bulk,
          'POST',
          () => press(button('Godkänn 3', dialog)),
          summary,
          [200, 3, 3, 0, 0, 0],
        )
        compare('SQL visar att gruppens båda kundförslag godkänts', [state(2), state(3)], ['committed', 'committed'])
        compare('Gruppens leverantör godkänd', state(5), 'committed')
        const after = [customers(), suppliers()]
        compare(
          'Gruppsvaret och SQL visar samma antal skapade poster',
          multi?.json?.data?.summary?.committed,
          after[0] - customersBefore + after[1],
        )
        compare('SQL visar exakt tre kunder och en leverantör', [customers(), suppliers()], [3, 1])
        compare(
          'SQL visar leverantörens uttryckliga noll dagars betalningsvillkor',
          count('suppliers where ' + where + ' and default_payment_terms=0'),
          1,
        )
        compare('Högriskposten väntar fortfarande', state(4), 'pending')
        await check(
          'Grupp med avgjorda och högriskförslag hoppas över',
          bulk,
          'POST',
          { ids: [ids[0], ids[1], ids[4]] },
          summary,
          [200, 3, 0, 0, 3, 0],
        )
        compare('SQL visar inga dubbletter efter upprepning', [customers(), suppliers()], after)
      })
      await part('Mobilens enskilda godkännande av leverantör', async () => {
        const uid = randomUUID(),
          before = suppliers()
        sql(
          `insert into pending_operations(id,user_id,company_id,operation_type,risk_level,title,params,preview_data) values ('${uid}','${owner}','${company}','create_supplier','medium','Lab mobil','{"name":"Lab mobil leverantör","supplier_type":"swedish_business","default_payment_terms":15}','{"name":"Lab mobil leverantör"}')`,
        )
        await mobile(true)
        await go('/pending')
        const item = page.getByText('Lab mobil', { exact: true })
        const parent = item.locator('xpath=ancestor::div[contains(@class,"cursor-pointer")][1]')
        await press(button('Godkänn', parent))
        await observed(
          'Godkänn en leverantör på mobil',
          base + '/' + uid + '/commit',
          'POST',
          () => press(button('Godkänn', dialog)),
          (r) => [r.http, !!r.json?.data?.supplier_id],
          [200, true],
        )
        compare(
          'En leverantör tillkommer med 15 dagars betalningsvillkor',
          [suppliers() - before, count('suppliers where ' + where + ' and default_payment_terms=15')],
          [1, 1],
        )
        await item.waitFor({ state: 'hidden' })
        await page.waitForTimeout(500)
        await chooseTab('Godkända')
        compare('Godkända visar den nya leverantören', await shown(item), true)
        await check(
          'Upprepat godkännande stoppas med konflikt',
          base + '/' + uid + '/commit',
          'POST',
          undefined,
          (r) => r.http,
          409,
        )
        compare('SQL visar ingen dubblerad leverantör', suppliers(), before + 1)
      })
      await part('Kontroll av långa listor', async () => {
        const n = count(table + " and status='pending'")
        const oldest = randomUUID()
        sql(`insert into pending_operations(id,user_id,company_id,operation_type,risk_level,title,params,created_at)
  select case when i=53 then '${oldest}'::uuid else gen_random_uuid() end,'${owner}','${company}','create_customer',case when i=53 then 'high' else 'low' end,'Volymtest '||i,jsonb_build_object('name','Volymkund '||i,'customer_type','swedish_business'),now()-i*interval '1 hour' from generate_series(1,53) i;`)
        const total = n + 53
        await check(
          'API räknar alla väntande och returnerar första sidan',
          base,
          'GET',
          undefined,
          (r) => [r.json?.count, r.json?.data?.length],
          [total, 50],
        )
        await check(
          'API kan läsa de återstående förslagen',
          base + '?offset=50',
          'GET',
          undefined,
          (r) => [r.json?.data?.length, r.json?.data?.at(-1)?.id === oldest],
          [total - 50, true],
        )
        await mobile(false)
        await go('/pending')
        await page.getByText('Volymtest 1', { exact: true }).waitFor()
        compare(
          'Fliken räknar alla väntande',
          await page
            .getByRole('tab', { name: /Väntande/ })
            .innerText()
            .then((s) => s.includes(String(total))),
          true,
        )
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
        await page.waitForTimeout(500)
        const more = button(/Nästa|Visa fler|Ladda fler/).first()
        if (await more.isVisible()) await press(more)
        compare(
          'Äldsta förslaget går att nå från listan',
          await page.getByText('Volymtest 53', { exact: true }).isVisible(),
          true,
        )
        await press(button(/Filter/i))
        await press(page.getByRole('menuitemradio', { name: 'Hög risk' }))
        compare(
          'Riskfiltret hittar alla väntande markerade för enskilt beslut',
          await button('Avvisa').count(),
          count(table + " and status='pending' and risk_level='high'"),
        )
        await go('/pending?operation=' + oldest)
        await page.getByText('Volymtest 1', { exact: true }).waitFor()
        compare(
          'Direktlänk till det äldsta förslaget visar rätt post',
          await page.getByText('Volymtest 53', { exact: true }).isVisible(),
          true,
        )
        await reload()
        await page.getByText('Volymtest 1', { exact: true }).waitFor()
        compare('Även efter omladdning finns alla väntande i SQL', count(table + " and status='pending'"), total)
        compare(
          'Slutkontroll utan verifikationer, fakturor eller låsta beslut',
          [journals(), count('invoices where ' + where), count(table + " and status='committing'")],
          [0, 0, 0],
        )
      })
    } finally {
      await browser.close()
    }
  },
  actor,
)
