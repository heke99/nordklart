// Disposable local audit only. Bootstrap a new company as in extended/control.mjs.
// Every fiscal period and all accounting changes after bootstrap go through the app.
import { launch, context } from '../ui/lab.mjs'
import { computeInstallments } from '../../../lib/bookkeeping/accruals/compute.ts'
import { randomUUID } from 'node:crypto'
import { suite, sql, uuid, origin } from './suite.mjs'
import { provision, login } from '../extended/local.mjs'

let index = 0
while (
  sql(
    "select count(*) from auth.users where email='labaccrualcycle" + (index || '') + "@audit.example.org'",
  ) !== '0'
)
  index++
const actor = 'labaccrualcycle' + (index || '')
const owner = await provision(actor)
const company = uuid(randomUUID())
const admin = uuid(sql("select user_id from platform_roles where role='platform_admin' limit 1"))
const where = "company_id='" + company + "'"
const org = '556068' + String(index).padStart(4, '0')
const fp = '/api/bookkeeping/fiscal-periods'
const data = (r) => r?.json?.data
const code = (r) => r.http
const nums = (q) => sql(q).split('|').map(Number)
const body = (y) => ({ name: 'Lab ' + y, period_start: y + '-01-01', period_end: y + '-12-31' })
const periodFor = (y) =>
  sql('select id from fiscal_periods where ' + where + " and period_start='" + body(y).period_start + "'")
const url = (id, key) => fp + '/' + uuid(id) + (key ? '/' + key : '')
async function bootstrap(actor, owner, company, org) {
  sql(`begin;
insert into companies(id,name,entity_type,org_number,created_by) values('${company}','Lab periodisering','aktiebolag','${org}','${owner}');
insert into company_members(company_id,user_id,role) values('${company}','${owner}','owner');
insert into company_settings(company_id,company_name,accounting_method,vat_registered,onboarding_complete,entity_type,address_line1,postal_code,city,org_number)
values('${company}','Lab periodisering','accrual',true,true,'aktiebolag','Labgatan 1','11111','Labstad','${org}') on conflict(company_id) do nothing;
insert into user_preferences(user_id,active_company_id) values('${owner}','${company}') on conflict(user_id) do update set active_company_id=excluded.active_company_id;
select set_config('request.jwt.claims','{"sub":"${admin}","role":"authenticated"}',true);
select set_config('request.jwt.claim.sub','${admin}',true);
select set_config('request.jwt.claim.role','authenticated',true);
select platform_grant_complimentary_full_access('${company}');
insert into chart_of_accounts(user_id,company_id,account_number,account_name,account_class,account_type,normal_balance)
 values ('${owner}','${company}','1930','Bank',1,'asset','debit'),
 ('${owner}','${company}','2091','Eget kapital',2,'equity','credit'),
 ('${owner}','${company}','2099','Resultat',2,'equity','credit'),
 ('${owner}','${company}','3001','Försäljning',3,'revenue','credit'),
 ('${owner}','${company}','1510','Lab 1510',1,'asset','debit'),
 ('${owner}','${company}','8910','Lab 8910',8,'expense','debit'),
 ('${owner}','${company}','8999','Lab 8999',8,'expense','debit'),
 ('${owner}','${company}','8811','Lab 8811',8,'expense','debit'),
 ('${owner}','${company}','6110','Lab 6110',6,'expense','debit'),
 ('${owner}','${company}','2098','Lab 2098',2,'equity','credit'),
 ('${owner}','${company}','2898','Lab 2898',2,'liability','credit'),
 ('${owner}','${company}','2510','Lab 2510',2,'liability','credit'),
 ('${owner}','${company}','2512','Lab 2512',2,'liability','credit'),
 ('${owner}','${company}','2125','Lab 2125',2,'liability','credit'),
 ('${owner}','${company}','2440','Lab 2440',2,'liability','credit'),
 ('${owner}','${company}','1790','Lab 1790',1,'asset','debit'),
 ('${owner}','${company}','5010','Lab 5010',5,'expense','debit'),
 ('${owner}','${company}','2641','Lab 2641',2,'liability','credit'),
 ('${owner}','${company}','2970','Lab 2970',2,'liability','credit'),
 ('${owner}','${company}','2611','Utgående moms',2,'liability','credit')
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

const base = '/api/bookkeeping/accruals',
  due = base + '/post-due',
  supplierBase = '/api/supplier-invoices'
const today = new Date().toISOString().slice(0, 10)
const month = (offset, day = 1) =>
  new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1 + offset, day)).toISOString().slice(0, 10)
const current = +today.slice(0, 4)
const invoiceDate = month(0, Math.min(+today.slice(8), 10))
const own = (id) => where + " and id='" + uuid(id) + "'"
const scalar = (q) => Number(sql(q))
const count = (table, extra = 'true') =>
  scalar('select count(*) from ' + table + ' where ' + where + ' and ' + extra)
const balance = (...accounts) =>
  nums(
    'select ' +
      accounts
        .map((n) => "coalesce(sum(debit_amount-credit_amount) filter(where account_number='" + n + "'),0)")
        .join(',') +
      ' from journal_entry_lines where journal_entry_id in(select id from journal_entries where ' +
      where +
      " and status in ('posted','reversed'))",
  )
const planStatus = (id) => sql('select status from accrual_schedules where ' + own(id))
const distribution = (id) =>
  nums(
    "select count(*) filter(where status='pending'),count(*) filter(where status='posted'),count(distinct journal_entry_id),coalesce(sum(amount) filter(where status='posted'),0),count(*) filter(where last_error is not null) from accrual_schedule_installments where " +
      where +
      " and schedule_id='" +
      uuid(id) +
      "'",
  )
const summary = (r) => [r.http, data(r)?.posted, data(r)?.failed, data(r)?.skipped, data(r)?.errors?.length]
const listing = (r) => [r.http, data(r)?.length, r.json?.due_count]
const dissolve = (id) => base + '/' + uuid(id) + '/dissolve'
const result = (r) => [r.http, data(r)?.amount, !!data(r)?.journalEntryId]
const rejected = (r) => r.http >= 400 && r.http < 500
const billDetail = (r) => [r.http, data(r)?.status, !!data(r)?.registration_journal_entry_id]
const invoiceRef = (id) => "supplier_invoice_id='" + uuid(id) + "'"
// Separate downstream fixture. The app creates a real invoice booked to 1790.
// Install only schedule records via an authenticated lab client. No journal writes here.
async function seedPlan(invoice, description, amount, start, end, target = '6110') {
  const source = uuid(data(invoice).id)
  const originId = uuid(data(invoice).registration_journal_entry_id)
  if (
    count('supplier_invoices', "id='" + source + "' and registration_journal_entry_id='" + originId + "'") !==
    1
  )
    throw Error('Missing source')
  const item = uuid(sql('select id from supplier_invoice_items where ' + invoiceRef(source)))
  const plan = computeInstallments(amount, start, end)
  const ctx = await login(actor)
  try {
    const details = { user_id: owner, company_id: company }
    const row = await ctx.client
      .from('accrual_schedules')
      .insert({
        ...details,
        direction: 'expense',
        supplier_invoice_id: source,
        supplier_invoice_item_id: item,
        balance_account: '1790',
        target_account: target,
        total_amount: amount,
        period_start: start,
        period_end: end,
        months: plan.length,
        origin_journal_entry_id: originId,
        posting_floor_date: invoiceDate,
        status: 'active',
        description,
      })
      .select('id')
      .single()
    if (row.error) throw Error('Schedule ' + row.error.code)
    const id = uuid(row.data.id)
    const inserts = await ctx.client
      .from('accrual_schedule_installments')
      .insert(plan.map((p) => ({ ...details, ...p, schedule_id: id, status: 'pending' })))
    if (inserts.error) throw Error('Installments ' + inserts.error.code)
    return id
  } finally {
    await ctx.close()
  }
}
await suite(
  'accrualcycle',
  async ({ check, compare, blocked }) => {
    const get = (name, path, extract, expected) => check(name, path, 'GET', undefined, extract, expected)
    const post = (name, path, payload = {}, extract = code, expected = 200) =>
      check(name, path, 'POST', payload, extract, expected)
    const year = await post('Skapa eget räkenskapsår i nytt provbolag', fp, body(current), code, 201)
    const period = periodFor(current)
    if (!period || data(year)?.id !== period) return blocked('Periodisering', 'Räkenskapsår saknas')
    const fx = url(period, 'currency-revaluation')
    const report = (name, expected) =>
      get(
        name,
        '/api/reports/resultatrapport?period_id=' + period,
        (r) => data(r)?.net_result_current,
        expected,
      )
    const supplier = await post('Ny svensk leverantör', '/api/suppliers', {
      supplier_type: 'swedish_business',
      name: 'Lab hyra',
    })
    if (!data(supplier)?.id) return blocked('Leverantörsfaktura', 'Saknar leverantör')
    const bill = (name, tag, amount, account_number = '1790', extra = {}) =>
      post(
        name,
        supplierBase,
        {
          supplier_id: uuid(data(supplier).id),
          supplier_invoice_number: 'Lab-' + tag,
          invoice_date: invoiceDate,
          due_date: month(1),
          currency: 'SEK',
          items: [{ description: 'Lab ' + tag, account_number, amount, vat_rate: 0.25, ...extra }],
        },
        billDetail,
        [200, 'registered', true],
      )
    const interval = {
      accrual_period_start: month(1),
      accrual_period_end: month(4, 0),
      accrual_balance_account: '1790',
    }
    const direct = await bill(
      'Registrera leverantörsfaktura med tre framtida månader',
      'A',
      240,
      '6110',
      interval,
    )
    if (data(direct)?.id) {
      const original = uuid(data(direct).id)
      compare(
        'SQL registrerad rad har båda periodgränserna samt 1790',
        scalar(
          'select count(*) from supplier_invoice_items where ' +
            invoiceRef(original) +
            " and accrual_period_start='" +
            month(1) +
            "' and accrual_period_end='" +
            month(4, 0) +
            "' and accrual_balance_account='1790'",
        ),
        1,
      )
      compare(
        'SQL registreringen skapade en periodisering med tre månader',
        count('accrual_schedules', invoiceRef(original) + ' and months=3'),
        1,
      )
      compare(
        'SQL framtida kostnad ska ligga på 1790, inte 6110. Moms och skuld kvar',
        balance('1790', '6110', '2641', '2440'),
        [240, 0, 60, -300],
      )
      await report('Ingen resultatpåverkan före första månaden', 0)
      await get('Aktivt framtida schema syns direkt i listan', base, listing, [200, 1, 0])
      await get(
        'Endast SEK. Tom omvärdering vid öppna skulder',
        fx,
        (r) => [r.http, data(r)?.items?.length, data(r)?.totalGain, data(r)?.totalLoss, data(r)?.netEffect],
        [200, 0, 0, 0, 0],
      )
      const before = count('journal_entries')
      for (let n = 1; n <= 2; n++)
        await post(
          'Omvärdera SEK utan valutaposter, försök ' + n,
          fx,
          {},
          (r) => [r.http, data(r) === null],
          [200, true],
        )
      compare('SQL omvärderingar ger inga verifikationer', count('journal_entries'), before)
      await post('Kreditera hela den första fakturan', supplierBase + '/' + original + '/credit')
      compare(
        'SQL ursprungsfakturan och krediten nollar varandra',
        balance('1790', '6110', '2641', '2440'),
        [0, 0, 0, 0],
      )
    }
    await post('Bokför förfallna innan provschemat läggs upp', due, {}, summary, [200, 0, 0, 0, 0])
    const primary = await bill('Separat provunderlag bokfört på 1790, netto 400,01 kr', 'B', 400.01)
    if (!data(primary)?.registration_journal_entry_id) return blocked('Provschema', 'Ingen verifikation')
    const title = 'Lab periodrad'
    const id = await seedPlan(primary, title, 400.01, month(-1), month(3, 0))
    compare(
      'Syntetiskt schema. Fyra väntande delbelopp från förra månaden',
      distribution(id),
      [4, 0, 0, 0, 0],
    )
    await get(
      'Aktiva, kronologiska belopp och öresrest över fyra månader',
      base + '?status=active',
      (r) => [
        ...listing(r),
        data(r)
          ?.find((s) => s.id === id)
          ?.installments?.map((i) => i.amount),
      ],
      [200, 1, 2, [100.01, 100, 100, 100]],
    )
    compare(
      'SQL konto 1790, 6110, 2641 och 2440 före upplösning',
      balance('1790', '6110', '2641', '2440'),
      [400.01, 0, 100, -500.01],
    )
    const browser = await launch()
    try {
      const ctx = await context(browser, 'public', 1440)
      await ctx.route('**/*', (route) => {
        const req = route.request()
        const host = new URL(req.url())
        if (host.origin === 'http://127.0.0.1:58431') return route.continue()
        if (host.origin !== origin) return route.abort()
        if (
          !['GET', 'HEAD', 'OPTIONS'].includes(req.method()) &&
          host.pathname.startsWith('/api/') &&
          ![due, dissolve(id)].includes(host.pathname) &&
          !host.pathname.startsWith('/api/auth/')
        )
          return route.abort()
        return route.continue()
      })
      const p = await ctx.newPage()
      p.setDefaultTimeout(14000)
      const page = '/bookkeeping/periodiseringar'
      const main = p.locator('main').last()
      const label = (txt, scope = main) => scope.getByText(txt, { exact: true }).first()
      const button = (name, scope = main) => scope.getByRole('button', { name, exact: true }).first()
      const tab = (name) => main.getByRole('tab', { name, exact: true }).first()
      const dialog = p.getByRole('dialog').last()
      const row = label(title)
      const action = (name, path, method, click, extract, expected) =>
        check('UI ' + name, path, method, undefined, extract, expected, async () => {
          const start = performance.now()
          const [response] = await Promise.all([
            p.waitForResponse((r) => r.request().method() === method && r.url() === origin + path, {
              timeout: 45000,
            }),
            click(),
          ])
          const json = await response.json().catch(() => null)
          return { http: response.status(), ms: Math.round(performance.now() - start), json }
        })
      await p.goto(origin + '/login?next=' + page)
      await p.locator('[name=email]').fill(actor + '@audit.example.org')
      await p.locator('[name=password]').fill(process.env.NKPW)
      await p.locator('form button[type=submit]').last().click()
      await p.waitForURL((u) => u.pathname !== '/login', { waitUntil: 'commit', timeout: 30000 })
      if (new URL(p.url()).pathname !== page) await p.goto(origin + page)
      await row.waitFor({ timeout: 20000 })
      compare(
        'UI två månader väntar på att bokföras',
        await main.getByText(/2 månader väntar/).isVisible(),
        true,
      )
      compare(
        'UI länk pekar på provfakturan',
        (await main.getByRole('link', { name: 'Leverantörsfaktura' }).getAttribute('href')) ===
          '/supplier-invoices/' + data(primary).id,
        true,
      )
      await row.click()
      compare(
        'UI öppna rad med fyra väntande månader',
        await main.getByText('Väntar', { exact: true }).count(),
        4,
      )
      await row.click()
      compare('UI stäng raden', await main.getByText('Väntar', { exact: true }).count(), 0)
      await action(
        'Bokför förfallna',
        due,
        'POST',
        () => button('Bokför förfallna').click(),
        summary,
        [200, 2, 0, 0, 0],
      )
      await button('Bokför förfallna').waitFor({ state: 'hidden' })
      await row.waitFor()
      await row.click()
      compare(
        'UI två bokförda och två kvar med verifikationslänkar på bokförda',
        await Promise.all([labelCount('Bokförd'), labelCount('Väntar'), labelCount('Öppna verifikat')]),
        [2, 2, 2],
      )
      function labelCount(txt) {
        return main.getByText(txt, { exact: true }).count()
      }
      const targets = await main
        .getByRole('link', { name: 'Öppna verifikat' })
        .evaluateAll((els) => els.map((e) => e.getAttribute('href')))
      const targetIds = sql(
        'select journal_entry_id from accrual_schedule_installments where ' +
          where +
          " and schedule_id='" +
          id +
          "' and status='posted' order by period_month",
      ).split('\n')
      compare(
        'UI två länkar till rätt bokföringsposter i månadsordning',
        targets.length === 2 && targets.every((href, i) => href === '/bookkeeping/' + targetIds[i]),
        true,
      )
      compare(
        'SQL två bokförda, två kvar, två verifikat, summa och antal fel',
        distribution(id),
        [2, 2, 2, 200.01, 0],
      )
      compare(
        'SQL retroaktiv månad och aktuell månad bokförda tidigast på fakturadagen',
        count(
          'journal_entries',
          "source_id='" + id + "' and entry_date='" + invoiceDate + "' and status='posted'",
        ),
        2,
      )
      compare(
        'SQL 1790, 6110, moms och skuld efter två månader',
        balance('1790', '6110', '2641', '2440'),
        [200, 200.01, 100, -500.01],
      )
      await report('Rapport efter öresfördelning och bokföring av förfallna', -200.01)
      await post('Kör förfallna igen utan nya poster', due, {}, summary, [200, 0, 0, 0, 0])
      await button('Lös upp nu').click()
      compare(
        'UI bekräftelse visar återstående 200 kronor',
        /Återstående\s+200(?:,00)?\s+kr/.test(await dialog.innerText()),
        true,
      )
      await button('Tillbaka', dialog).click()
      compare('Avbryt upplösning behåller två väntande', distribution(id), [2, 2, 2, 200.01, 0])
      await button('Lös upp nu').click()
      await action(
        'Bekräfta Lös upp nu',
        dissolve(id),
        'POST',
        () => button('Lös upp nu', dialog).click(),
        result,
        [200, 200, true],
      )
      await label('Inga periodiseringar').waitFor()
      compare('UI aktiva töms efter bekräftelse', await row.isVisible(), false)
      await action(
        'Avslutade',
        base + '?status=completed',
        'GET',
        () => tab('Avslutade').click(),
        listing,
        [200, 1, 0],
      )
      await row.waitFor()
      compare('UI avslutad saknar åtgärd för att lösa upp igen', await button('Lös upp nu').count(), 0)
      if (!(await label('Bokförd').isVisible())) await row.click()
      compare('UI fyra bokförda delbelopp i avslutad rad', await labelCount('Bokförd'), 4)
      await action('Alla', base + '?status=all', 'GET', () => tab('Alla').click(), listing, [200, 1, 0])
      await action(
        'Aktiva',
        base + '?status=active',
        'GET',
        () => tab('Aktiva').click(),
        listing,
        [200, 0, 0],
      )
      await label('Inga periodiseringar').waitFor()
      await p.goto(origin + '/supplier-invoices/new')
      await main
        .getByText(/fakturanummer/i)
        .first()
        .waitFor()
      compare(
        'UI ny leverantörsfaktura erbjuder periodisering på rad som tomläget utlovar',
        (await main.getByText(/periodisera|periodisering/i).count()) > 0,
        true,
      )
    } catch (e) {
      blocked('Webbläsare för periodsidan', e.name)
    } finally {
      await browser.close()
    }
    if (distribution(id)[0] === 4)
      await post('API förfallna efter ej slutfört klick', due, {}, summary, [200, 2, 0, 0, 0])
    if (planStatus(id) === 'active')
      await post('API slutför eget aktivt schema', dissolve(id), {}, result, [200, 200, true])
    compare(
      'SQL alla rader bokförda. Två slutmånader delar samma sista verifikat',
      [planStatus(id), ...distribution(id)],
      ['completed', 0, 4, 3, 400.01, 0],
    )
    compare(
      'SQL slutverifikat daterat idag med debet 200 på 6110',
      scalar(
        'select count(*) from journal_entry_lines l join journal_entries j on l.journal_entry_id=j.id where j.' +
          where +
          " and source_id='" +
          id +
          "' and entry_date='" +
          today +
          "' and status='posted' and account_number='6110' and debit_amount=200",
      ),
      1,
    )
    await post('Upprepa upplösning av avslutat schema', dissolve(id), {}, rejected, true)
    compare(
      'SQL omförsök ger varken ny upplösning eller extra interimspost',
      balance('1790', '6110', '2641', '2440'),
      [0, 400.01, 100, -500.01],
    )
    await report('Rapport efter slutupplösning', -400.01)
    await post('Kreditera fullt upplöst faktura', supplierBase + '/' + data(primary).id + '/credit')
    compare('SQL krediteringen ska makulera avslutat schema', planStatus(id), 'cancelled')
    compare(
      'SQL krediterad upplöst faktura nollar 1790, 6110, moms och skuld',
      balance('1790', '6110', '2641', '2440'),
      [0, 0, 0, 0],
    )
    await report('Efter full kredit ska resultatet vara noll', 0)
    async function checkCustomer() {
      // Customer side. mark-sent records a delivery made outside the service.
      // Never call send. Use no recipient address, logos or integrations.
      const customer = await post('Ny svensk kund utan e-post', '/api/customers', {
        name: 'Lab tjänst',
        customer_type: 'swedish_business',
      })
      let customerId = data(customer)?.id
      if (!customerId && count('customers') === 0) {
        const ctx = await login(actor)
        try {
          const result = await ctx.client
            .from('customers')
            .insert({
              company_id: company,
              user_id: owner,
              name: 'Lab tjänst',
              customer_type: 'swedish_business',
              country: 'SE',
              language: 'sv',
            })
            .select('id')
            .single()
          if (result.error) return blocked('Intäktssidan', 'Provkund saknas')
          customerId = uuid(result.data.id)
          compare(
            'Separat syntetisk svensk kund utan adress för utskick',
            count('customers', "id='" + customerId + "' and email is null"),
            1,
          )
        } finally {
          await ctx.close()
        }
      }
      if (!customerId) return blocked('Intäktssidan', 'Kund saknas')
      const invoices = '/api/invoices'
      const head = { customer_id: customerId, invoice_date: invoiceDate, due_date: month(1), currency: 'SEK' }
      const line = {
        description: 'Lab löpande tjänst',
        quantity: 1,
        unit: 'st',
        unit_price: 360,
        vat_rate: 25,
        revenue_account: '3001',
        accrual_period_start: month(0),
        accrual_period_end: month(3, 0),
        accrual_balance_account: '2970',
      }
      for (const [name, invalid] of [
        ['Omvänd datumordning', { accrual_period_end: month(-1) }],
        ['Bara startdatum', { accrual_period_end: null }],
        ['Fel interimsklass', { accrual_balance_account: '1790' }],
        ['Negativ rad', { unit_price: -360 }],
      ]) {
        await post(
          'Kundfaktura nekas. ' + name,
          invoices,
          { ...head, items: [{ ...line, ...invalid }] },
          code,
          400,
        )
      }
      compare(
        'Ogiltiga kundunderlag påverkar varken kundfordran eller interimsbelopp',
        balance('1510', '2970'),
        [0, 0],
      )
      const invoice = await post(
        'Skapa tre månaders kundfaktura med förutbetald intäkt',
        invoices,
        { ...head, save_as_draft: true, items: [line] },
        (r) => [r.http, data(r)?.status, data(r)?.total],
        [200, 'draft', 450],
      )
      let draftId = data(invoice)?.id
      // Isolate bookkeeping from any previously established draft creation failure.
      if (!draftId && count('invoices') === 0) {
        const fixture = await login(actor)
        try {
          const draft = await fixture.client
            .from('invoices')
            .insert({
              ...head,
              user_id: owner,
              company_id: company,
              status: 'draft',
              subtotal: 360,
              subtotal_sek: 360,
              vat_amount: 90,
              vat_amount_sek: 90,
              total: 450,
              total_sek: 450,
              remaining_amount: 450,
              vat_treatment: 'standard_25',
              vat_rate: 25,
            })
            .select('id')
            .single()
          if (draft.error) return blocked('Provutkast', 'Kunde inte skapa provutkast')
          draftId = uuid(draft.data.id)
          const row = await fixture.client.from('invoice_items').insert({
            ...line,
            accrual_period_start: null,
            accrual_period_end: null,
            accrual_balance_account: null,
            invoice_id: draftId,
            line_total: 360,
            vat_amount: 90,
          })
          if (row.error) return blocked('Provutkast', 'Kunde inte skapa provrad')
          compare(
            'Separat syntetiskt kundutkast, obokfört',
            count('invoices', "id='" + draftId + "' and status='draft' and journal_entry_id is null"),
            1,
          )
        } finally {
          await fixture.close()
        }
      }
      if (!draftId) return blocked('Kundfaktura', 'Saknar entydigt utkast')
      const draft = uuid(draftId)
      const patch = await check(
        'Aktivera periodisering på kundutkast via ordinarie ändring',
        invoices + '/' + draft,
        'PATCH',
        { ...head, items: [line] },
        (r) => [r.http, data(r)?.items?.[0]?.accrual_balance_account === '2970', data(r)?.total],
        [200, true, 450],
      )
      if (patch?.http !== 200) return blocked('Intäktssidan', 'Periodiseringen sparades inte')
      compare(
        'SQL har radens period och 2970 före manuell markering',
        scalar(
          "select count(*) from invoice_items where invoice_id='" +
            draft +
            "' and accrual_period_start='" +
            month(0) +
            "' and accrual_period_end='" +
            month(3, 0) +
            "' and accrual_balance_account='2970'",
        ),
        1,
      )
      if (
        count('company_settings', 'logo_url is not null') ||
        count('invoices', "id='" + draft + "' and status='draft'") !== 1
      )
        return blocked('Manuell kundmarkering', 'Felaktiga lokala förutsättningar')
      const manual = invoices + '/' + draft + '/mark-sent'
      const response = await post(
        'Markera manuellt som levererad utan utskick',
        manual,
        {},
        (r) => [r.http, r.json?.status, !!r.json?.journal_entry_id],
        [200, 'sent', true],
      )
      if (!response?.json?.journal_entry_id) return blocked('Kundfaktura', 'Saknar bokföring')
      const originId = uuid(response.json.journal_entry_id)
      compare(
        'SQL första verifikatet på 1510, 2970, 2611',
        nums(
          "select sum(debit_amount-credit_amount) filter(where account_number='1510'),sum(debit_amount-credit_amount) filter(where account_number='2970'),sum(debit_amount-credit_amount) filter(where account_number='2611') from journal_entry_lines where journal_entry_id='" +
            originId +
            "'",
        ),
        [450, -360, -90],
      )
      compare(
        'SQL kundfakturan ska starta ett tremånadersschema vid manuell leveransmarkering',
        count('accrual_schedules', "invoice_id='" + draft + "' and direction='revenue' and months=3"),
        1,
      )
      await post(
        'Förfallna intäkter efter manuell leverans',
        due,
        {},
        (r) => [r.http, data(r)?.failed],
        [200, 0],
      )
      compare(
        'SQL aktuell månad intäktsför 120, lämnar 240 på 2970',
        balance('1510', '2970', '3001', '2611'),
        [450, -240, -120, -90],
      )
      await post('Manuell markering en andra gång nekas', manual, {}, rejected, true)
      compare('Manuellt omförsök fördubblar inte fordran eller momsen', balance('1510', '2611'), [450, -90])
    }
    await checkCustomer()
    // A separate synthetic expense plan checks partial failure and recovery.
    const missed = await bill('Tillfälligt saknat kostnadskonto, separat provunderlag', 'C', 120)
    if (!data(missed)?.registration_journal_entry_id) return blocked('Återhämtning', 'Underlag saknas')
    const missing = '6957'
    const badId = await seedPlan(missed, 'Lab saknat mål', 120, month(0), month(1, 0), missing)
    const normal = await bill('Samtidigt giltig månad på annat konto', 'D', 60)
    if (!data(normal)?.registration_journal_entry_id)
      return blocked('Återhämtning', 'Andra underlaget saknas')
    const validId = await seedPlan(normal, 'Lab annat mål', 60, month(0), month(1, 0), '5010')
    await post('Bokför förfallna med ett saknat och ett giltigt konto', due, {}, summary, [200, 1, 1, 0, 1])
    compare('SQL saknat konto har väntande månad med fel', distribution(badId), [1, 0, 0, 0, 1])
    compare(
      'SQL andra schemat bokförs trots felet',
      [planStatus(validId), ...distribution(validId)],
      ['completed', 0, 1, 1, 60, 0],
    )
    if (count('chart_of_accounts', "account_number='" + missing + "'") === 0)
      await post('Skapa saknat kostnadskonto i provbolaget', '/api/bookkeeping/accounts', {
        account_number: missing,
        account_name: 'Lab kostnad',
        account_type: 'expense',
        normal_balance: 'debit',
      })
    await post('Försök igen efter tillägg av konto', due, {}, summary, [200, 1, 0, 0, 0])
    compare(
      'Efter omförsök är felet rensat och beloppet bokfört en gång',
      [planStatus(badId), ...distribution(badId)],
      ['completed', 0, 1, 1, 120, 0],
    )
    compare('SQL bägge nya konton har exakt rätt belopp', balance(missing, '5010'), [120, 60])
    await post('Upprepa båda igen utan ombokning', due, {}, summary, [200, 0, 0, 0, 0])
  },
  actor,
)
