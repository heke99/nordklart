// Disposable synthetic company A only. No emails, external lookups, journal entries or invoice issuance.
// New records only. Use SQL as a fallback for missing create paths, never to alter or remove data.
import { randomUUID } from 'node:crypto'
import { integration, root } from './client.mjs'
import { fixture, origin, sql, uuid } from './suite.mjs'
import { launch, context } from '../ui/lab.mjs'
const { owner, company } = fixture,
  scope = `company_id='${company}'`
const tag = 'CL' + randomUUID().replaceAll('-', '').slice(0, 8)
const prefix = 'AA' + tag
const web = '/api/customers',
  v1 = root + '/customers'
const fresh = (name) => ({ name, customer_type: 'swedish_business' })
const who = ['Prov', 'Arkiv', 'Mobil', 'Kopplad', 'Sist'].map(
  (suffix, i) => (i === 4 ? 'ZZ' + tag : prefix) + ' ' + suffix,
)
const clause = `${scope} and user_id='${owner}' and (name like '${prefix} %' or name like 'ZZ${tag} %')`
const count = (where) => Number(sql(`select count(*) from customers where ${clause} and (${where})`))
const own = (id, extra = 'true') => count(`id='${uuid(id)}' and (${extra})`)
const record = (name) => sql(`select id from customers where ${clause} and name='${name}'`)
const detail = (base, id) => base + '/' + uuid(id)
const state = (id) => [own(id), own(id, 'archived_at is null')]
const active = [1, 1],
  archived = [1, 0],
  absent = [0, 0]
const changedAt = (id) => sql(`select archived_at from customers where ${clause} and id='${uuid(id)}'`)
const fcount = (id, x = 'true') =>
  Number(
    sql(
      `select count(*) from invoices where ${scope} and user_id='${owner}' and id='${uuid(id)}' and notes='${tag}' and (${x})`,
    ),
  )
const status = (r) => r.http
const data = (r) => r?.json?.data
const code = (r) => [r.http, r.json?.error?.code]
const canRead = (r) => [r.http, !!data(r)?.id]
const fields = {
  email: tag.toLowerCase() + '@example.invalid',
  phone: 'LAB000',
  address_line1: 'Provvägen',
  postal_code: '00000',
  city: 'Åker' + tag,
  country: 'Sweden',
  notes: 'Övning ' + tag,
  language: 'en',
  peppol_id: '0007:' + tag,
  org_number: '000000-' + String(parseInt(tag.slice(-4), 16) % 10000).padStart(4, '0'),
}
const match = (row, vals = fields) => Object.entries(vals).every(([k, v]) => row?.[k] === v)
const saved = (id, vals = fields) =>
  own(
    id,
    Object.entries(vals)
      .map(([k, v]) => `${k}='${v}'`)
      .join(' and '),
  )
const ack = [204, 0]
const gone = (r) => [r.http, r.bytes?.length]
const checkApp = () => {
  if (
    sql(
      `select count(*) from user_preferences where user_id='${owner}' and active_company_id='${company}'`,
    ) !== '1' ||
    sql('select count(*) from webhooks') !== '0' ||
    sql('select count(*) from webhook_endpoints') !== '0'
  )
    throw Error('Local test company required')
}
checkApp()
await integration(
  'customerlife',
  ['customers:read', 'customers:write'],
  async ({ check, compare, blocked, call }) => {
    const patch = (label, id, b, read = status, expect = 200) =>
      check(label, detail(web, id), 'PATCH', b, read, expect)
    const read = (label, id, extract, expect) =>
      check(label, detail(web, id), 'GET', undefined, extract, expect)
    const list = (label, query, expect) =>
      call(
        label,
        v1 + '?' + new URLSearchParams(query),
        'GET',
        undefined,
        (r) => [r.http, (data(r)?.customers ?? data(r))?.length],
        [200, expect],
      )
    const exists = (id) => {
      if (!own(id)) throw Error('Missing synthetic record')
    }
    const draftGuard = `status='draft' and journal_entry_id is null and invoice_number is null`
    compare(
      'SQL det lokala kundschemat har alla tre fält som formulär och v1 behöver',
      Number(
        sql(
          "select count(*) from information_schema.columns where table_schema='public' and table_name='customers' and column_name in ('address_line2','default_payment_terms','vat_number_validated')",
        ),
      ),
      3,
    )
    if (count('true')) throw Error('Expected fresh tag')
    await check('Skapa svensk företagskund med enbart namn och typ', web, 'POST', fresh(who[0]), canRead, [
      200,
      true,
    ])
    await call(
      'v1 förhandsgranska en ny kund',
      v1 + '?dry_run=true',
      'POST',
      fresh(who[1]),
      (r) => [r.http, r.preview, data(r)?.preview?.default_payment_terms],
      [200, true, 30],
    )
    compare('SQL förhandsvisning skapar ingen post', count(`name='${who[1]}'`), 0)
    await call('v1 skapa samma kund som förhandsvisades', v1, 'POST', fresh(who[1]), canRead, [201, true])
    const seeded = who.filter((n) => !record(n))
    if (seeded.length)
      sql(
        'insert into customers(company_id,user_id,name,customer_type) values ' +
          seeded.map((n) => `('${company}','${owner}','${n}','swedish_business')`).join(','),
      )
    const [edit, archive, mobile, linked, tail] = who.map((n) => uuid(record(n)))
    const v = detail(v1, archive)
    compare(
      'SQL fem egna aktiva kunder inklusive reservdata för blockerad registrering',
      count('archived_at is null'),
      5,
    )
    await read(
      'Webb läs kundkort utan fakturor',
      edit,
      (r) => [r.http, data(r)?.name === who[0], data(r)?.invoices?.length],
      [200, true, 0],
    )
    for (const [title, body] of [
      ['tomt namn', { name: '' }],
      ['felaktig e-post', { email: 'ej-adress' }],
      ['okänd kundtyp', { customer_type: 'okand' }],
      ['noll dagars betalningstid', { default_payment_terms: 0 }],
      ['bruten Peppol-adress', { peppol_id: 'fel' }],
    ]) {
      await patch('Webb stoppar ' + title, edit, body, status, 400)
    }
    compare(
      'SQL avvisade uppdateringar lämnade den egna posten intakt',
      own(edit, `name='${who[0]}' and city is null and email is null and peppol_id is null`),
      1,
    )
    await patch(
      'Webb ändra kontakt, adress, anteckning, organisation, språk och Peppol utan betalningsvillkor',
      edit,
      fields,
      (r) => [r.http, match(data(r))],
      [200, true],
    )
    compare('SQL alla tio ändrade värden sparades', saved(edit), 1)
    await read(
      'Webb återläs de tio ändrade uppgifterna',
      edit,
      (r) => [r.http, match(data(r)), data(r)?.name === who[0]],
      [200, true, true],
    )
    await patch(
      'Webb komplettera enbart andra adressraden',
      edit,
      { address_line2: 'Proventré' },
      (r) => [r.http, data(r)?.address_line2 === 'Proventré'],
      [200, true],
    )
    await patch(
      'Webb byt enbart betalningsvillkor',
      edit,
      { default_payment_terms: 45 },
      (r) => [r.http, data(r)?.default_payment_terms],
      [200, 45],
    )
    await patch(
      'Webb godkänd namnändring efter andra fältfel',
      edit,
      { name: prefix + ' Nytt' },
      (r) => [r.http, data(r)?.name === prefix + ' Nytt', match(data(r))],
      [200, true, true],
    )
    compare('SQL deländring bevarade övriga fält', saved(edit, { ...fields, name: prefix + ' Nytt' }), 1)
    await patch(
      'Webb rensa och återläs Peppol',
      edit,
      { peppol_id: '' },
      (r) => [r.http, data(r)?.peppol_id],
      [200, null],
    )
    await patch(
      'Webb återställ Peppol utan att ändra språk',
      edit,
      { peppol_id: fields.peppol_id },
      (r) => [r.http, data(r)?.language, data(r)?.peppol_id === fields.peppol_id],
      [200, 'en', true],
    )
    await patch(
      'Webb växla till privatkund utan personuppgifter',
      mobile,
      { customer_type: 'individual' },
      (r) => [r.http, data(r)?.customer_type],
      [200, 'individual'],
    )
    await patch(
      'Webb växla tillbaka till svenskt företag',
      mobile,
      { customer_type: 'swedish_business' },
      (r) => [r.http, data(r)?.customer_type],
      [200, 'swedish_business'],
    )
    await patch('Webb avvisa namn som bara består av blanktecken', mobile, { name: '   ' }, status, 400)
    if (!own(mobile)) {
      if (
        sql(
          `select count(*) from customers where ${scope} and user_id='${owner}' and id='${mobile}' and btrim(name)=''`,
        ) !== '1'
      )
        throw Error('Missing own record')
      await patch('Återställ eget kundnamn med ordinarie webbmetod', mobile, { name: who[2] })
    }
    exists(mobile)
    await list('v1 filter med namn och kundtyp', { search: tag, customer_type: 'swedish_business' }, 5)
    await call(
      'v1 hämta eget kundkort och öppna fakturor',
      v + '?expand=invoices',
      'GET',
      undefined,
      (r) => [r.http, data(r)?.name === who[1], data(r)?.invoices?.length],
      [200, true, 0],
    )
    await call('v1 en tom ändring avvisas', v, 'PATCH', {}, status, 400)
    await call(
      'v1 otillåtet antal betalningsdagar avvisas',
      v,
      'PATCH',
      { default_payment_terms: -3 },
      status,
      400,
    )
    const proposal = { city: 'Provort' },
      patchKey = randomUUID()
    await call(
      'v1 förhandsgranska ny ort',
      v + '?dry_run=true',
      'PATCH',
      proposal,
      (r) => [r.http, r.preview, data(r)?.preview?.city === proposal.city],
      [200, true, true],
      patchKey,
    )
    compare('SQL förhandsgranskad ort har inte sparats', own(archive, 'city is null'), 1)
    await call(
      'v1 spara enbart ny ort',
      v,
      'PATCH',
      proposal,
      (r) => [r.http, data(r)?.city === proposal.city],
      [200, true],
      patchKey,
    )
    compare('SQL v1 har skrivit önskad ort', saved(archive, proposal), 1)
    await call(
      'v1 ändra enbart Peppol enligt uppdateringsschemat',
      v,
      'PATCH',
      { peppol_id: fields.peppol_id },
      (r) => [r.http, saved(archive, { peppol_id: fields.peppol_id })],
      [200, 1],
    )
    const key = randomUUID()
    await call(
      'v1 förhandsgranska arkivering',
      v + '?dry_run=true',
      'DELETE',
      undefined,
      (r) => [r.http, r.preview, !!data(r)?.preview?.archived_at],
      [200, true, true],
      key,
    )
    compare('SQL ingen arkivering före bekräftelse', state(archive), active)
    exists(archive)
    await call('v1 arkivera utan fakturor', v, 'DELETE', undefined, gone, ack, key)
    compare('SQL arkivering behåller raden och sätter tidsstämpel', state(archive), archived)
    const firstArchived = changedAt(archive)
    await call(
      'v1 återförsök med samma referens får inte arkivera en gång till',
      v,
      'DELETE',
      undefined,
      (r) => [r.http >= 200 && r.http < 300, r.replayed, firstArchived === changedAt(archive)],
      [true, true, true],
      key,
    )
    await call(
      'v1 omarkivering ska lämna arkiveringstiden oförändrad',
      v,
      'DELETE',
      undefined,
      (r) => [...gone(r), firstArchived === changedAt(archive)],
      [204, 0, true],
    )
    await read('Webb hämtar arkivflaggan för detaljvyn', archive, (r) => [r.http, !!data(r)?.archived_at], [
      200,
      true,
    ])
    await call(
      'v1 läs arkiverad kund enligt dokumenterat beteende',
      v,
      'GET',
      undefined,
      (r) => [r.http, !!data(r)?.archived_at],
      [200, true],
    )
    await list('v1 arkiverad kund ska saknas i standardfilter', { search: tag }, 4)
    await list('v1 sök inklusive arkiv', { search: tag, include_archived: true }, 5)
    await check(
      'Webblistans standardurval utesluter arkiverad kund',
      web,
      'GET',
      undefined,
      (r) => [r.http, data(r)?.some((x) => x.id === archive), data(r)?.some((x) => x.id === edit)],
      [200, false, true],
    )
    await check(
      'Webblistan når även den sist sorterade provkunden',
      web,
      'GET',
      undefined,
      (r) => [r.http, data(r)?.some((x) => x.id === tail)],
      [200, true],
    )
    await check(
      'Registerexporten innehåller även aktiv kund bortom första tusentalet',
      '/api/export/customers?format=csv',
      'GET',
      undefined,
      (r) => [r.http, r.bytes.toString().includes(who[4])],
      [200, true],
    )
    const draft = {
      customer_id: linked,
      invoice_date: '2026-09-11',
      due_date: '2026-10-11',
      currency: 'SEK',
      notes: tag,
      save_as_draft: true,
      items: [
        { description: tag, quantity: 1, unit: 'st', unit_price: 100, vat_rate: 25, revenue_account: '3001' },
      ],
    }
    await check(
      'Utkast för helt ny kund, utan fakturanummer eller utskick',
      '/api/invoices',
      'POST',
      draft,
      (r) => [r.http, data(r)?.status],
      [200, 'draft'],
    )
    let invoice = sql(
      `select id from invoices where ${scope} and customer_id='${linked}' and notes='${tag}' and ${draftGuard}`,
    )
    if (!invoice) {
      invoice = uuid(randomUUID())
      sql(`begin;
insert into invoices(id,user_id,company_id,customer_id,invoice_date,due_date,delivery_date,status,subtotal,subtotal_sek,vat_amount,vat_amount_sek,total,total_sek,remaining_amount,vat_treatment,vat_rate,currency,notes,document_type,sale_type)
 values ('${invoice}','${owner}','${company}','${linked}',current_date,current_date+30,current_date,'draft',100,100,25,25,125,125,125,'standard_25',25,'SEK','${tag}','invoice','services');
insert into invoice_items(invoice_id,sort_order,description,quantity,unit,unit_price,line_total,vat_rate,vat_amount,revenue_account)
 values('${invoice}',0,'${tag}',1,'st',100,100,25,25,'3001'); commit;`)
    }
    const tied = () => fcount(invoice, `customer_id='${linked}' and ${draftGuard}`)
    if (!tied()) throw Error('Missing isolated draft')
    compare('SQL eget utkast är kopplat men saknar verifikationsnummer', tied(), 1)
    await read(
      'Webb kundkort länkar till rätt utkast',
      linked,
      (r) => [r.http, data(r)?.invoices?.length, data(r)?.invoices?.[0]?.id === invoice],
      [200, 1, true],
    )

    const browser = await launch()
    try {
      const ctx = await context(browser, 'owner', 1440)
      await ctx.route('**/*', (route) => {
        const req = route.request(),
          u = new URL(req.url())
        if (
          ![origin, 'http://127.0.0.1:58431'].includes(u.origin) ||
          u.pathname.startsWith('/api/vat/') ||
          u.pathname.startsWith('/api/currency/')
        )
          return route.abort()
        if (u.pathname.startsWith('/api/customers') && req.method() !== 'GET') {
          if (req.method() === 'PATCH' && [detail(web, edit), detail(web, mobile)].includes(u.pathname))
            return route.continue()
          if (req.method() === 'DELETE' && u.pathname === detail(web, mobile)) return route.continue()
          return route.abort()
        }
        return route.continue()
      })
      const p = await ctx.newPage()
      p.on('dialog', (d) => (d.type() === 'beforeunload' ? d.accept() : d.dismiss()))
      p.setDefaultTimeout(11000)
      const main = p.locator('main').last()
      const search = main.getByPlaceholder('Sök kunder')
      const page = (id) => '/customers/' + uuid(id)
      const link = (id) => main.locator('a[href="' + page(id) + '"]:visible').first()
      const heading = main.locator('h1').first()
      const dialog = p.getByRole('dialog').last()
      const field = (id) => dialog.locator('#' + id)
      const button = (name, root = main) => root.getByRole('button', { name, exact: true }).first()
      const submit = dialog.locator('form button[type=submit]')
      const drop = button('Ta bort'),
        change = button('Redigera')
      const shown = async (el, timeout = 3000) =>
        el
          .first()
          .waitFor({ state: 'visible', timeout })
          .then(
            () => true,
            () => false,
          )
      const close = async () => {
        await dialog.waitFor()
        await p.keyboard.press('Escape')
        await dialog.waitFor({ state: 'hidden', timeout: 3300 })
      }
      const go = (url) => p.goto(origin + url, { waitUntil: 'domcontentloaded' })
      const card = async (id) => {
        await go(page(id))
        await change.waitFor()
        if (new URL(p.url()).pathname !== page(id)) throw Error('Missing customer')
      }
      const listPage = async () => {
        await go('/customers')
        await link(edit).waitFor({ timeout: 26000 })
      }
      const paint = () =>
        p.evaluate(
          () => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => res()))),
        )
      const pending = []
      p.on('request', (req) => {
        if (req.method() === 'PATCH' && req.url().includes(web + '/')) pending.push(req.postDataJSON())
      })
      const action = async (name, id, method, click, extract, expected) => {
        exists(id)
        if (new URL(p.url()).pathname !== page(id)) throw Error('Missing intended customer')
        const url = detail(web, id)
        return check(name, url, method, undefined, extract, expected, async () => {
          const start = performance.now()
          const [response] = await Promise.all([
            p.waitForResponse((r) => new URL(r.url()).pathname === url && r.request().method() === method, {
              timeout: 13000,
            }),
            click(),
          ])
          return {
            http: response.status(),
            ms: Math.round(performance.now() - start),
            json: await response.json().catch(() => null),
          }
        })
      }
      const section = async (name, fn) => {
        try {
          await fn()
        } catch (err) {
          console.log(
            'Klicksteg',
            name,
            err.stack?.split('customerlife.mjs:').at(1)?.split(':')[0]?.match(/^\d+/)?.[0],
          )
          blocked(name, err.name)
        }
      }
      await section('Dator sökning och navigering', async () => {
        await listPage()
        const visibleLinks = main.locator('a[href^="/customers/"]:visible')
        const n = Number(sql(`select count(*) from customers where ${scope} and archived_at is null`))
        compare('Dator hela det aktiva registret tillgängligt', await visibleLinks.count(), n)
        await search.fill(who[4])
        await paint()
        compare(
          'Sist sorterade provkunden går att söka upp trots fler än tusen rader',
          [await link(tail).isVisible(), await main.getByText('Inga träffar', { exact: true }).isVisible()],
          [true, false],
        )
        const names = [
          ['namn', '  ' + (prefix + ' Nytt').toLowerCase() + '  '],
          ['ort', fields.city.toUpperCase()],
          ['e-post', fields.email.toUpperCase()],
          ['anteckning', fields.notes.toLowerCase()],
          ['organisationsnummer', fields.org_number],
        ]
        for (const [label, term] of names) {
          await search.fill(term)
          await paint()
          compare(
            'Dator sök på ' + label,
            [await visibleLinks.count(), await link(edit).isVisible()],
            [1, true],
          )
        }
        await search.fill(prefix)
        await paint()
        compare(
          'Arkiverad kund ligger utanför den aktiva sökningen',
          [await visibleLinks.count(), await link(archive).isVisible()],
          [3, false],
        )
        await button('Namn').click()
        const sorted = await p
          .waitForURL((u) => u.searchParams.get('dir') === 'desc' && u.searchParams.get('sort') === 'name', {
            timeout: 8500,
          })
          .then(
            () => true,
            () => false,
          )
        await paint()
        compare(
          'Sortering efter namn bevarar sökningen och uppdaterar länken',
          [
            sorted,
            (await search.inputValue()) === prefix,
            (await visibleLinks.first().getAttribute('href')) === page(edit),
          ],
          [true, true, true],
        )
        await link(edit).click()
        await change.waitFor()
        compare(
          'Länk till rätt kundkort och kontaktuppgifter efter sortering',
          [
            new URL(p.url()).pathname === page(edit),
            (await heading.innerText()) === prefix + ' Nytt',
            await main.locator('a[href="mailto:' + fields.email + '"]').count(),
            (await main.innerText()).includes(fields.notes),
          ],
          [true, true, 1, true],
        )
        await main.getByRole('link', { name: 'Tillbaka till kunder' }).click()
        await link(edit).waitFor({ timeout: 25000 })
        compare(
          'Tillbaka till kunder bevarar filter och ordning',
          [(await search.inputValue()) === prefix, new URL(p.url()).searchParams.get('dir') === 'desc'],
          [true, true],
        )
        await search.fill(who[3])
        await paint()
        await link(linked).locator('xpath=ancestor::tr').locator('td').nth(1).click()
        await change.waitFor()
        compare(
          'Klick utanför länken i raden öppnar samma kund och visar fakturautkast',
          [
            new URL(p.url()).pathname === page(linked),
            await main.locator('a[href="/invoices/' + invoice + '"]').count(),
          ],
          [true, 1],
        )
        const invLink = main.locator('a[href="/invoices/' + invoice + '"]')
        const text = await invLink.innerText()
        compare(
          'Utkast på kundkortet förväxlas inte med obetald faktura',
          [/utkast/i.test(text), /obetald/i.test(text)],
          [true, false],
        )
        await drop.click()
        compare(
          'Raderingsdialogen för kopplat utkast anger konsekvens för fakturan',
          /utkast|faktur/i.test((await dialog.locator('p').allInnerTexts()).join(' ')),
          true,
        )
        await button('Avbryt', dialog).click()
        compare('Avbryt med utkast bevarar kundens fakturakoppling', tied(), 1)
      })
      await section('Dator ändra och återläs', async () => {
        await card(edit)
        await change.click()
        await field('name').waitFor()
        const combos = dialog.getByRole('combobox')
        compare(
          'Redigering återger e-post, ort och företagsuppgifter',
          [
            (await field('email').inputValue()) === fields.email,
            (await field('city').inputValue()) === fields.city,
            (await field('org_number').inputValue()) === fields.org_number,
          ],
          [true, true, true],
        )
        compare(
          'Redigering återger sparat engelskt fakturaspråk och Peppol-adress',
          [
            (await combos.last().innerText()).includes('Engelska'),
            (await field('peppol_id').inputValue()) === fields.peppol_id,
          ],
          [true, true],
        )
        await field('name').fill(prefix + ' Avbryt')
        await close()
        await change.click()
        compare(
          'Escape återställer kundnamnet utan att skicka ändring',
          [(await field('name').inputValue()) === prefix + ' Nytt', pending.length, saved(edit)],
          [true, 0, 1],
        )
        await field('name').fill('')
        await submit.click()
        compare(
          'Tomt namn ger fältfel före nätanrop',
          [await shown(dialog.getByText('Namn krävs', { exact: true })), pending.length],
          [true, 0],
        )
        await field('name').fill(prefix + ' Ändring')
        await field('peppol_id').fill('fel')
        await submit.click()
        compare(
          'Felaktig Peppol-adress ger synlig rättningshjälp',
          [await shown(dialog.getByText(/Ogiltig Peppol-adress/)), pending.length],
          [true, 0],
        )
        await field('peppol_id').fill(fields.peppol_id)
        await field('payment_terms').fill('0')
        await submit.click()
        await paint()
        compare(
          'Noll dagars betalningstid stoppas med synligt fältfel',
          [pending.length, (await dialog.locator('p.text-destructive:visible').count()) > 0],
          [0, true],
        )
        await field('payment_terms').fill('45')
        await field('phone').fill('LAB001')
        await field('city').fill('Provort')
        await field('email').fill('')
        await combos.last().click()
        await p.getByRole('option', { name: 'Engelska', exact: true }).click()
        const updated = await action(
          'Dator spara namn, kontakt och betalningsvillkor',
          edit,
          'PATCH',
          () => submit.click(),
          (r) => [r.http, data(r)?.default_payment_terms, data(r)?.language],
          [200, 45, 'en'],
        )
        const payload = pending.at(-1)
        compare(
          'Tom e-post skickas som en uttrycklig rensning',
          [Object.hasOwn(payload ?? {}, 'email'), payload?.email === null || payload?.email === ''],
          [true, true],
        )
        if (updated?.http >= 400) {
          compare(
            'Felbesked efter misslyckad ändring visar begriplig orsak och behåller texten',
            [
              await shown(p.getByText('Kunde inte uppdatera kund', { exact: true })),
              await p.getByText('Försök igen.', { exact: true }).first().isVisible(),
              (await field('name').inputValue()) === prefix + ' Ändring',
            ],
            [true, false, true],
          )
          compare(
            'SQL misslyckat formulärsparande lämnade föregående värden intakta',
            saved(edit, { ...fields, name: prefix + ' Nytt' }),
            1,
          )
        }
        await card(edit)
        compare(
          'Kundkortet återger ändrat namn och ort efter omladdning',
          [(await heading.innerText()) === prefix + ' Ändring', (await main.innerText()).includes('Provort')],
          [true, true],
        )
        await change.click()
        await field('notes').fill('Ny anteckning')
        await action(
          'Spara enbart anteckning via kundformuläret',
          edit,
          'PATCH',
          () => submit.click(),
          status,
          200,
        )
        const one = pending.at(-1)
        compare(
          'En redigerad anteckning ska inte byta språk eller radera Peppol',
          [one?.language === fields.language, one?.peppol_id === fields.peppol_id],
          [true, true],
        )
        compare(
          'Kontroll av betalningsvillkor som skickas även när fältet inte ändrats',
          one?.default_payment_terms,
          30,
        )
      })
      await section('Fakturaval och arkivstatus i gränssnittet', async () => {
        await card(archive)
        compare(
          'Kundkort visar tydligt när kunden är arkiverad',
          /arkiverad|återställ/i.test(await main.innerText()),
          true,
        )
        await go('/invoices/new')
        const picker = main.getByRole('combobox').first()
        await picker.click()
        await p.getByRole('option', { name: who[3], exact: true }).first().waitFor()
        compare(
          'Kundväljaren vid ny faktura döljer den arkiverade kunden',
          await p.getByRole('option', { name: who[1], exact: true }).count(),
          0,
        )
        compare(
          'Kundväljaren erbjuder även den aktiva sist sorterade provkunden',
          await p.getByRole('option', { name: who[4], exact: true }).count(),
          1,
        )
        const inactive = p.getByRole('option', { name: who[1], exact: true })
        if (await inactive.count()) {
          await inactive.first().click()
          compare(
            'Arkiverad kund går inte att välja för ny faktura',
            (await picker.innerText()).includes(who[1]),
            false,
          )
        } else await p.keyboard.press('Escape')
      })
      await section('Mobil kundkort och borttagning', async () => {
        await p.setViewportSize({ width: 390, height: 844 })
        await listPage()
        await search.fill(who[2])
        await paint()
        compare(
          'Mobil en träff i kompakt vy utan horisontell sidrullning',
          [
            await main.locator('a[href^="/customers/"]:visible').count(),
            await p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
          ],
          [1, 0],
        )
        await link(mobile).click()
        await change.waitFor()
        const controls = await Promise.all(
          [change, drop].map((b) =>
            b.evaluate((e) => {
              const box = e.getBoundingClientRect()
              return box.left >= 0 && box.right <= innerWidth
            }),
          ),
        )
        compare('Mobil båda åtgärdsknapparna ryms i kundkortet', controls, [true, true])
        await change.click()
        await field('name').waitFor()
        compare(
          'Mobil redigeringsdialogen ryms på skärmen',
          await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth),
          true,
        )
        await field('phone').fill('LAB999')
        await action(
          'Mobil spara via Enter i telefonfältet',
          mobile,
          'PATCH',
          () => field('phone').press('Enter'),
          (r) => [r.http, data(r)?.phone === 'LAB999'],
          [200, true],
        )
        await card(mobile)
        compare(
          'Mobil nytt telefonvärde finns i kundkort och SQL efter omladdning',
          [(await main.innerText()).includes('LAB999'), saved(mobile, { phone: 'LAB999' })],
          [true, 1],
        )
        await drop.click()
        await button('Avbryt', dialog).click()
        await dialog.waitFor({ state: 'hidden' })
        compare('Mobil avbryt permanent borttagning', state(mobile), active)
        await drop.click()
        await close()
        compare('Mobil stäng raderingsdialog med Escape', state(mobile), active)
        await drop.click()
        await action(
          'Mobil bekräfta permanent borttagning av egen kund utan faktura',
          mobile,
          'DELETE',
          () => button('Ta bort', dialog).click(),
          (r) => [r.http, r.json?.success],
          [200, true],
        )
        const returned = await p
          .waitForURL((u) => u.pathname === '/customers', { waitUntil: 'commit', timeout: 8500 })
          .then(
            () => true,
            () => false,
          )
        compare(
          'Mobil åter till listan och permanent borttagen rad',
          [returned, ...state(mobile)],
          [true, ...absent],
        )
        if (returned) {
          await link(edit).waitFor({ timeout: 22000 })
          await search.fill(who[2])
          await paint()
          compare(
            'Mobil sökning efter raderad kund visar inga träffar',
            await shown(main.getByText('Inga träffar', { exact: true })),
            true,
          )
        }
        await go(page(mobile))
        const missing = await shown(p.getByText('Kunde inte ladda kund', { exact: true }), 8500)
        const redirect = await p
          .waitForURL((u) => u.pathname === '/customers', { waitUntil: 'commit', timeout: 8500 })
          .then(
            () => true,
            () => false,
          )
        compare(
          'Mobil direktlänk till borttagen kund visar fel och leder tillbaka till listan',
          [missing, redirect],
          [true, true],
        )
      })
    } finally {
      await browser.close()
    }

    await call(
      'v1 återställ arkiverad kund med tomt arkiveringsdatum',
      v,
      'PATCH',
      { archived_at: null },
      (r) => [r.http, data(r)?.archived_at],
      [200, null],
    )
    compare('SQL återställd kund blir aktiv igen', state(archive), active)
    await list('v1 ny sökning efter återställning', { search: tag }, count('true'))
    exists(linked)
    if (!tied()) throw Error('Missing isolated draft')
    await check(
      'Webb neka borttagning av kund med fakturautkast',
      detail(web, linked),
      'DELETE',
      undefined,
      code,
      [409, 'CUSTOMER_HAS_INVOICES'],
    )
    compare(
      'SQL kund och utkast behåller länken vid raderingsförsök',
      [own(linked), tied(), fcount(invoice, 'customer_id is null')],
      [1, 1, 0],
    )
    exists(tail)
    await check(
      'Webb ta bort egen kund utan faktura även utanför listans första sida',
      detail(web, tail),
      'DELETE',
      undefined,
      (r) => [r.http, r.json?.success],
      [200, true],
    )
    compare('SQL webbens borttagning raderar raden permanent', state(tail), absent)
    await read('Direktlänk efter permanent borttagning ger saknad kund', tail, code, [
      404,
      'CUSTOMER_NOT_FOUND',
    ])
    await check('Webb upprepad borttagning ger saknad kund', detail(web, tail), 'DELETE', undefined, code, [
      404,
      'CUSTOMER_NOT_FOUND',
    ])
    await patch(
      'Webb försök att redigera en borttagen post ger saknad kund',
      tail,
      { city: 'Provort' },
      status,
      404,
    )
    compare('SQL redigering återskapade inte borttagen rad', state(tail), absent)
  },
)
