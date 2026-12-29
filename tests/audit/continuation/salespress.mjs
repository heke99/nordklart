// Button inventory, pgflow10 only. Every write is scoped to a newly tagged draft,
// article or future manual schedule. Issued invoices are opened read-only.
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { suite, sql, origin, uuid, fixture } from './suite.mjs'
import { context, launch } from '../ui/lab.mjs'
import { press } from './presslab.mjs'
const { owner, company } = fixture,
  scope = "company_id='" + company + "'"
const tag = 'AA' + randomUUID().replaceAll('-', '').slice(0, 9),
  prefix = tag + 'List',
  tail = 'ZZEnd' + tag
const count = (t, x = 'true') =>
  Number(sql('select count(*) from ' + t + ' where ' + scope + ' and (' + x + ')'))
const v = '/invoices',
  detail = v + '/[id]',
  edit = detail + '/edit',
  credit = detail + '/credit',
  fresh = v + '/new'
const rec = v + '/recurring',
  rd = rec + '/[id]',
  rn = rec + '/new'
const base = '/api' + v,
  rs = '/api' + rec,
  sch = 'recurring_invoice_schedules'
const paid = uuid(
  sql(
    'select i.id from invoices i join journal_entries j on i.journal_entry_id=j.id where i.' +
      scope +
      " and j.status='posted' and i.status='paid' and i.total=125 and i.vat_amount=25 and i.remaining_amount=0 and i.invoice_number is not null order by i.created_at limit 1",
  ),
)
const number = sql('select invoice_number from invoices where ' + scope + " and id='" + paid + "'")
const paidUrl = v + '/' + paid
const prior = () =>
  sql(
    'select i.status,i.total,i.vat_amount,i.remaining_amount,i.updated_at,j.status,j.updated_at from invoices i join journal_entries j on i.journal_entry_id=j.id where i.' +
      scope +
      " and i.id='" +
      paid +
      "'",
  )
const customer = uuid(sql('select id from customers where ' + scope + " and name='Kund 0001'"))
const links = (id) => "id='" + uuid(id) + "'"
const original = prior()
function seedDraft(w) {
  const id = randomUUID()
  sql(
    "begin; insert into invoices(id,user_id,company_id,customer_id,invoice_date,due_date,delivery_date,status,subtotal,subtotal_sek,vat_amount,vat_amount_sek,total,total_sek,remaining_amount,vat_treatment,vat_rate,currency,notes,document_type,sale_type) values ('" +
      id +
      "','" +
      owner +
      "','" +
      company +
      "','" +
      customer +
      "',current_date,current_date+30,current_date,'draft',100,100,25,25,125,125,125,'standard_25',25,'SEK','" +
      tag +
      w +
      "','invoice','services'); insert into invoice_items(invoice_id,sort_order,description,quantity,unit,unit_price,line_total,vat_rate,vat_amount,revenue_account) values('" +
      id +
      "',0,'" +
      tag +
      'Rad' +
      w +
      "',1,'st',100,100,25,25,'3001');commit;",
  )
  return id
}
// Two easily identified rows within the loaded portion of each register.
// The two rows deliberately differ in all sortable columns.
const registers = {}
function seedRegisters() {
  for (const table of ['customers', 'articles']) {
    const ids = [randomUUID(), randomUUID()]
    registers[table] = ids
    const values = ids.map((id, i) => {
      const start = "('" + id + "','" + owner + "','" + company + "','" + prefix + (i ? 'B' : 'A') + "',"
      if (table === 'customers')
        return (
          start +
          (i ? "'individual',null,'a" : "'swedish_business','000000-0000','z") +
          tag +
          "@audit.example.org','" +
          (i ? 'Beta' : 'Alfa') +
          "','2026-03-0" +
          (i ? 1 : 2) +
          "')"
        )
      return start + "'" + tag + (i ? "1','vara','kg',105,25)" : "2','tjanst','st',12,6)")
    })
    const last = randomUUID()
    const start = "('" + last + "','" + owner + "','" + company + "','" + tail + "',"
    values.push(
      start +
        (table === 'customers'
          ? "'swedish_business',null,null,'Prov','2026-03-03')"
          : "'" + tag + "3','vara','kg',105,25)"),
    )
    const cols =
      table === 'articles'
        ? 'article_number,type,unit,price_excl_vat,vat_rate'
        : 'customer_type,org_number,email,city,created_at'
    sql('insert into ' + table + '(id,user_id,company_id,name,' + cols + ') values ' + values.join(','))
  }
}
const visible = (l, t = 14000) =>
  l
    .first()
    .waitFor({ state: 'visible', timeout: t })
    .then(
      () => true,
      () => false,
    )
const pdf = (data) => {
  if (data?.subarray(0, 5).toString() !== '%PDF-') return [false, false, false]
  const s = execFileSync('pdftotext', ['-layout', '-', '-'], { input: data, encoding: 'utf8' }).replace(
    /\s/g,
    '',
  )
  return [
    s.includes(number),
    s.includes('125,00') || s.includes('125.00'),
    s.includes('25,00') || s.includes('25.00'),
  ]
}
await suite('salespress', async ({ compare, blocked }) => {
  const { items, record, skip } = press('salespress', compare, blocked),
    pending = new Set(items)
  if (
    sql('select count(*) from webhooks') !== '0' ||
    sql('select count(*) from webhook_endpoints') !== '0' ||
    count('company_settings', 'logo_url is not null') ||
    sql(
      "select count(*) from user_preferences where user_id='" +
        owner +
        "' and active_company_id='" +
        company +
        "'",
    ) !== '1'
  )
    throw Error('Requires offline company A')
  seedRegisters()
  compare(
    'SQL · avrundningskolumn för fakturornas skrivning finns',
    Number(
      sql(
        "select count(*) from information_schema.columns where table_schema='public' and table_name='invoices' and column_name='ore_rounding'",
      ),
    ),
    1,
  )
  const browser = await launch()
  try {
    for (const [role, width] of [
      ['owner', 1440],
      ['owner', 390],
      ['viewer', 1440],
      ['viewer', 390],
    ]) {
      const ctx = await context(browser, role, width)
      try {
        const writer = role === 'owner',
          mobile = width === 390
        const name = tag + 'Schema' + width,
          description = tag + 'Ny' + width,
          articleName = tag + 'Rad' + width
        const draft = writer ? seedDraft(width) : null,
          draftUrl = v + '/' + draft
        let planId = null
        const label = width + ' ' + role + ' · '
        const eq = (x, a, b = true) => compare(label + x, a, b)
        const mark = (view, key, mode, title, actual, expected = true) => {
          const item = items.find(
            (r) => r.role === role && r.width === width && r.view === view && r.label === key,
          )
          if (!item || !pending.delete(item)) throw Error('Button mapping')
          record(item, mode, title, actual, expected)
        }
        const section = async (title, fn) => {
          try {
            await fn()
          } catch (err) {
            console.log(
              title,
              err.name,
              String(err.stack)
                .split('\n')
                .filter((l) => l.includes('salespress.mjs:'))
                .map((l) => l.split('salespress.mjs:').pop()),
            )
            blocked(label + title, err.name)
          }
        }
        let unexpected = 0
        await ctx.route('**/*', (route) => {
          const req = route.request(),
            u = new URL(req.url()),
            m = req.method(),
            path = u.pathname
          if (![origin, 'http://127.0.0.1:58431'].includes(u.origin)) return route.abort()
          if (['GET', 'HEAD', 'OPTIONS'].includes(m)) return route.continue()
          if (!writer || u.origin !== origin) return route.abort()
          if (
            m === 'POST' &&
            path === base &&
            req.postDataJSON()?.save_as_draft &&
            req.postDataJSON()?.items?.[0]?.description === description
          )
            return route.continue()
          if (m === 'POST' && path === '/api/articles' && req.postDataJSON()?.name === articleName)
            return route.continue()
          if (
            m === 'POST' &&
            path === rs &&
            req.postDataJSON()?.name === name &&
            req.postDataJSON()?.auto_send === false
          )
            return route.continue()
          if (
            m === 'PATCH' &&
            (path === base + '/' + draft ||
              (planId && path === rs + '/' + planId && !req.postDataJSON()?.auto_send))
          )
            return route.continue()
          if (path.startsWith(base) || path.startsWith('/api/bookkeeping/')) unexpected++
          return route.abort()
        })
        const p = await ctx.newPage()
        p.setDefaultTimeout(11500)
        const main = p.locator('main').first(),
          dialog = p.locator('[role="dialog"]:visible,[role="alertdialog"]:visible').last()
        const btn = (name, root = main) => root.getByRole('button', { name, exact: true }).first()
        const navLink = (name) => main.getByRole('link', { name, exact: true }).first()
        const tap = async (l) => {
          if (mobile) {
            await l.evaluate((el) =>
              el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }),
            )
            await l.tap()
          } else await l.click()
        }
        const get = async (path) => {
          await p.goto(origin + path, { waitUntil: 'domcontentloaded' })
          await main.waitFor()
        }
        const reached = (path) =>
          p
            .waitForURL((u) => u.pathname === path, { waitUntil: 'commit', timeout: 16500 })
            .then(
              () => true,
              () => false,
            )
        const where = () => new URL(p.url()).pathname
        const field = (i, k) => main.locator('[name="items.' + i + '.' + k + '"]:visible').first()
        const setLine = async (i, text, q, price) => {
          for (const [k, x] of Object.entries({ description: text, quantity: q, unit_price: price }))
            await field(i, k).fill(String(x))
        }
        const req = async (method, path, l) => {
          const [r] = await Promise.all([
            p.waitForResponse((r) => new URL(r.url()).pathname === path && r.request().method() === method, {
              timeout: 15500,
            }),
            tap(l),
          ])
          return { http: r.status(), json: await r.json().catch(() => null) }
        }
        const close = async () => {
          await p.keyboard.press('Escape')
          await dialog.waitFor({ state: 'hidden' })
        }
        const noWrite = async (view, key) => {
          const b = btn(key)
          await b.waitFor()
          mark(
            view,
            key,
            'Inaktiv',
            'Skrivskydd och förklaring för läsare',
            [await b.isDisabled(), !!(await b.getAttribute('title'))],
            [true, true],
          )
        }
        const customerSelect = async (l) => {
          await tap(l)
          await tap(p.getByRole('option', { name: 'Kund 0001', exact: true }).first())
        }
        async function extra(view) {
          await tap(btn('Lägg till nu'))
          const bank = await visible(dialog.locator('#bankgiro'))
          if (bank) await dialog.locator('#bankgiro').fill('0000-0000')
          await close()
          mark(
            view,
            'Lägg till nu',
            'Dialog',
            'Betalningsuppgifter kan öppnas och avbrytas',
            bank && !(await dialog.isVisible()),
          )
          await tap(btn('Skapa kund'))
          const form = await visible(dialog.locator('form input'))
          if (form) await dialog.locator('form input:not([type=hidden]):visible').first().fill('Provkund')
          await close()
          mark(
            view,
            'Skapa kund',
            'Dialog',
            'Ny kund med inmatat värde kan avbrytas',
            form && !(await dialog.isVisible()),
          )
        }
        await section('Fakturalista', async () => {
          await get(v)
          await tap(navLink('Återkommande'))
          mark(
            v,
            'Återkommande',
            'Klick',
            'Listan med scheman öppnas',
            (await reached(rec)) && (await visible(writer ? navLink('Nytt schema') : btn('Nytt schema'))),
          )
          if (!writer)
            eq('Nytt schema spärrat även efter öppning som läsare', await btn('Nytt schema').isDisabled())
          await get(v)
          if (!writer) return noWrite(v, 'Ny faktura')
          await tap(navLink('Ny faktura'))
          mark(
            v,
            'Ny faktura',
            'Klick',
            'Öppnar faktura med en tom rad',
            (await reached(fresh)) && (await visible(field(0, 'description'))),
          )
          await tap(btn('Tillbaka'))
          mark(fresh, 'Tillbaka', 'Klick', 'Återgår till fakturalistan', await reached(v))
        })
        if (writer) {
          await section('Fakturadetalj och kreditförhandsvisning', async () => {
            await get(v)
            await get(paidUrl)
            const back = btn('Tillbaka')
            await tap(back)
            mark(detail, 'Tillbaka', 'Klick', 'Återgår till rätt lista', await reached(v))
            await get(paidUrl)
            const [res, download] = await Promise.all([
              p.waitForResponse((r) => new URL(r.url()).pathname === base + '/' + paid + '/pdf'),
              p.waitForEvent('download', { timeout: 14000 }).catch(() => null),
              tap(btn('Ladda ner PDF')),
            ])
            const file = await res.body()
            let matchesFile = false
            if (download) {
              const stream = await download.createReadStream(),
                parts = []
              for await (const part of stream) parts.push(part)
              // Ignore document IDs in the PDF trailer. Compare the rendered text, filename and amounts.
              const extract = (b) => execFileSync('pdftotext', ['-layout', '-', '-'], { input: b })
              matchesFile =
                download.suggestedFilename() === 'faktura-' + number + '.pdf' &&
                extract(Buffer.concat(parts)).equals(extract(file))
            }
            eq('Webbläsarens hämtade fakturafil har rätt filnamn och samma läsbara text', matchesFile)
            mark(
              detail,
              'Ladda ner PDF',
              'Klick',
              'PDF innehåller nummer, total och moms från SQL',
              [res.status(), res.headers()['content-type']?.includes('application/pdf'), ...pdf(file)],
              [200, true, true, true, true],
            )
            const corr = 'Något fel? Skapa ändringsverifikation'
            await tap(btn(corr))
            const can = btn('Avbryt', dialog)
            await tap(can)
            await dialog.waitFor({ state: 'hidden' })
            mark(
              detail,
              corr,
              'Dialog',
              'Rättelse öppnas och avbryts utan ändring i SQL',
              prior() === original,
            )
            const action = 'Skapa kreditfaktura',
              open = async () => {
                await tap(btn(action))
                await p.locator('#reason').waitFor()
              }
            await open()
            const preview = (await main.innerText()).replace(/\s/g, '').replaceAll('−', '-')
            mark(
              detail,
              action,
              'Klick',
              'Öppnar kreditförhandsvisning med omvänd moms och total',
              [where() === paidUrl + '/credit', preview.includes('-125'), preview.includes('-25')],
              [true, true, true],
            )
            const confirm = main.getByPlaceholder(number, { exact: true })
            const creditSubmit = btn(action)
            const state = [await creditSubmit.isDisabled()]
            await confirm.fill('X')
            state.push(await creditSubmit.isDisabled())
            await confirm.fill(number)
            state.push(await creditSubmit.isEnabled())
            await confirm.clear()
            state.push(await creditSubmit.isDisabled())
            mark(
              credit,
              action,
              'Inaktiv',
              'Tomt och fel nummer spärras, exakt nummer aktiverar, rensning spärrar',
              state,
              [true, true, true, true],
            )
            await p.locator('#reason').fill('Provorsak')
            await tap(btn('Avbryt'))
            mark(
              credit,
              'Avbryt',
              'Klick',
              'Avbryter utan kredit eller ändrat original',
              (await reached(paidUrl)) && original === prior(),
            )
            await open()
            const restored = !(await p.locator('#reason').inputValue()).includes('Provorsak')
            await tap(btn('Tillbaka'))
            mark(
              credit,
              'Tillbaka',
              'Klick',
              'Återgår utan kvarliggande orsak eller ändring',
              (await reached(paidUrl)) && restored && original === prior(),
            )
          })
          await section('Ny faktura och utkast', async () => {
            await get(fresh)
            await extra(fresh)
            await customerSelect(main.getByRole('combobox').first())
            const trash = main.locator('form button:visible:has(svg.lucide-trash2)')
            const single = await trash.first().isDisabled()
            eq(
              'Papperskorg har tillgängligt namn även med en enda rad',
              !!((await trash.first().getAttribute('aria-label')) || (await trash.first().innerText())),
            )
            await setLine(0, description, 2, 50)
            await tap(btn('Lägg till rad'))
            await field(1, 'description').waitFor()
            mark(
              fresh,
              'Lägg till rad',
              'Klick',
              'Ny rad behåller pris och beskrivning',
              [
                (await field(0, 'description').inputValue()) === description,
                Number(await field(0, 'unit_price').inputValue()),
              ],
              [true, 50],
            )
            await setLine(1, 'Andra raden', 1, 20)
            await tap(trash.first())
            await field(1, 'description').waitFor({ state: 'hidden' })
            mark(
              fresh,
              '',
              'Klick',
              'Enda raden spärrad, ta bort första efter tillägg',
              [
                single,
                (await field(0, 'description').inputValue()) === 'Andra raden',
                await trash.first().isDisabled(),
              ],
              [true, true, true],
            )
            await setLine(0, description, 2, 50)
            await tap(btn('Granska & skapa'))
            const bank = await visible(dialog.locator('#bankgiro'))
            await close()
            mark(
              fresh,
              'Granska & skapa',
              'Dialog',
              'När bankdata saknas öppnas betalningsuppgifter, avbrott behåller raden',
              bank && (await field(0, 'description').inputValue()) === description,
            )
            const key = mobile ? 'Utkast' : 'Spara som utkast'
            const r = await req('POST', base, btn(key))
            const matches = Number(
              sql(
                'select count(*) from invoice_items l join invoices i on i.id=l.invoice_id where i.' +
                  scope +
                  " and i.status='draft' and i.invoice_number is null and l.description='" +
                  description +
                  "' and l.line_total=100",
              ),
            )
            mark(fresh, key, 'Klick', 'Spara enbart utkast med belopp 100 i SQL', [r.http, matches], [200, 1])
            if (r.http !== 200)
              eq(
                'Svarskod vid misslyckat utkast är INVOICE_CREATE_INSERT_FAILED',
                r.json?.code === 'INVOICE_CREATE_INSERT_FAILED',
              )
            if (r.http !== 200)
              eq(
                'Misslyckat utkast bevarar raden och inga rader blir kvar i SQL',
                [(await field(0, 'description').inputValue()) === description, matches],
                [true, 0],
              )
          })

          await section('Redigering av eget utkast', async () => {
            await get(draftUrl)
            const link = main.locator('a[href="' + draftUrl + '/edit"]:visible').first()
            await btn('Ladda ner PDF').waitFor()
            const editReachable = (await link.isVisible()) || (await btn('Redigera').isVisible())
            eq('Eget redigerbart utkast erbjuder en synlig väg till redigering i detaljvyn', editReachable)
            if (await link.isVisible()) await tap(link)
            else if (editReachable) await tap(btn('Redigera'))
            else await get(draftUrl + '/edit')
            await field(0, 'description').waitFor()
            await tap(btn('Tillbaka'))
            mark(
              edit,
              'Tillbaka',
              'Klick',
              'Återgår till rätt utkast',
              (await reached(draftUrl)) && count('invoices', links(draft) + " and status='draft'") === 1,
            )
            await get(draftUrl + '/edit')
            await field(0, 'description').waitFor()
            await extra(edit)
            // mark() references the original inventory keys. Locate controls by their current Swedish names.
            const handle = 'invoice_editor.drag_handle_aria',
              menu = 'invoice_editor.row_actions_aria'
            const rowMenu = btn('Åtgärder för rad 1')
            const grips = main.locator('button:visible:has(svg.lucide-grip-vertical)')
            const single = await grips.first().isDisabled()
            const saveAs = btn('Spara som artikel, rad 1')
            const key = mobile ? '' : 'invoice_editor.save_as_article'
            const title = await saveAs.innerText()
            eq(
              'Spara som artikel har begriplig svensk knapptext eller namn',
              /spara/i.test(title + ' ' + (await saveAs.getAttribute('aria-label'))),
            )
            const article = await req('POST', '/api/articles', saveAs)
            mark(
              edit,
              key,
              'Klick',
              'Spara egen rad som artikel, pris och moms i SQL',
              [
                article.http,
                count('articles', "name='" + articleName + "' and price_excl_vat=100 and vat_rate=25"),
              ],
              [200, 1],
            )
            await tap(rowMenu)
            const actions = p.getByRole('menu')
            await actions.waitFor()
            const options = await actions.getByRole('menuitemradio').count()
            const removal = await actions.getByRole('menuitem', { exact: false }).last().isDisabled()
            await p.keyboard.press('Escape')
            await actions.waitFor({ state: 'hidden' })
            mark(
              edit,
              menu,
              'Dialog',
              'Radmeny med tre avdragsval och spärrad radering av sista raden',
              [options, removal],
              [3, true],
            )
            const textkey = 'invoice_editor.add_text_row'
            await tap(btn('Lägg till textrad'))
            await field(1, 'description').fill('Förklarande text')
            mark(
              edit,
              textkey,
              'Klick',
              'Textrad saknar antal och pris',
              [await field(1, 'quantity').count(), await field(1, 'unit_price').count()],
              [0, 0],
            )
            const enabled = await grips.first().isEnabled()
            // Drag the short text row above the product. Chromium sends real pointer events.
            await grips.first().evaluate((el) => el.scrollIntoView({ block: 'start' }))
            const a = await grips.nth(1).boundingBox(),
              b = await grips.first().boundingBox()
            const start = { x: a.x + a.width / 2, y: a.y + a.height / 2 },
              end = { x: b.x + b.width / 2, y: b.y + 10 }
            const hit = await p.evaluate(
              ({ x, y }) =>
                !!document
                  .elementFromPoint(x, y)
                  ?.closest('button')
                  ?.querySelector('svg.lucide-grip-vertical'),
              start,
            )
            if (hit) {
              if (mobile) {
                const cdp = await ctx.newCDPSession(p)
                const touch = (type, y) =>
                  cdp.send('Input.dispatchTouchEvent', {
                    type,
                    touchPoints: type === 'touchEnd' ? [] : [{ x: start.x, y }],
                  })
                await touch('touchStart', start.y)
                for (let i = 1; i <= 16; i++) await touch('touchMove', start.y + ((end.y - start.y) * i) / 16)
                await touch('touchEnd', end.y)
                await cdp.detach()
              } else {
                await p.mouse.move(start.x, start.y)
                await p.mouse.down()
                await p.mouse.move(end.x, end.y, { steps: 20 })
                await p.mouse.up()
              }
              await p.waitForTimeout(320)
            }
            const moved = (await field(0, 'description').inputValue()) === 'Förklarande text'
            if (hit)
              mark(
                edit,
                handle,
                'Klick',
                'Draghandtag spärrat ensam, flyttar textrad över produkt',
                [single, enabled, moved],
                [true, true, true],
              )
            else
              mark(
                edit,
                handle,
                'Inaktiv',
                'Spärrat med en rad, aktiverat med två, handtag utanför bild',
                [single, enabled],
                [true, true],
              )
            await tap(btn('Lägg till rad'))
            if (!(await visible(field(2, 'description'), 1200))) {
              eq('Mobil efter dragning · första trycket når Lägg till rad', false)
              await btn('Lägg till rad').press('Enter')
            }
            await field(2, 'description').waitFor()
            mark(
              edit,
              'Lägg till rad',
              'Klick',
              'Ny produktrad har antal ett och pris noll',
              [
                Number(await field(2, 'quantity').inputValue()),
                Number(await field(2, 'unit_price').inputValue()),
              ],
              [1, 0],
            )
            await setLine(2, 'Tillägg', 2, 34)
            const keySave = 'invoice_editor.save_changes'
            const save = main.locator('form button[type=submit]:visible').first()
            eq(
              'Redigering · svenska namn på handtag, radmeny och spara',
              [
                (await grips.first().getAttribute('aria-label'))?.includes('invoice_editor.'),
                (await rowMenu.getAttribute('aria-label'))?.includes('invoice_editor.'),
                (await save.innerText()).includes('invoice_editor.'),
              ],
              [false, false, false],
            )
            const r = await req('PATCH', base + '/' + draft, save)
            const stats = () =>
              sql(
                "select i.total,i.vat_amount,count(l.id),count(l.id) filter(where l.line_type='text'),count(l.article_id) from invoices i join invoice_items l on i.id=l.invoice_id where i." +
                  scope +
                  " and i.id='" +
                  draft +
                  "' and i.status='draft' and i.invoice_number is null group by i.total,i.vat_amount",
              )
                .split('|')
                .map(Number)
            mark(
              edit,
              keySave,
              'Klick',
              'Spara utkast med två produkter och en textrad, utan moms i bolag A',
              [r.http, ...stats()],
              [200, 168, 0, 3, 1, 1],
            )
            if (r.http !== 200)
              eq(
                'Svarskod vid misslyckad ändring är INVOICE_CREATE_INSERT_FAILED',
                r.json?.code === 'INVOICE_CREATE_INSERT_FAILED',
              )
            if (r.http !== 200)
              eq('Misslyckad ändring lämnar utkastet helt oförändrat i SQL', stats(), [125, 25, 1, 0, 0])
            await get(draftUrl + '/edit')
            eq(
              'Redigering · återläsning visar rätt antal rader efter sparförsöket',
              (await visible(field(0, 'description'))) &&
                (await main.locator('input[name$=".description"]:visible').count()),
              r.http === 200 ? 3 : 1,
            )
          })
          await section('Schema och återläsning', async () => {
            await get(rec)
            await tap(navLink('Nytt schema'))
            mark(
              rec,
              'Nytt schema',
              'Klick',
              'Öppnar nytt schema utan automatisk sändning',
              (await reached(rn)) && !(await p.locator('#auto_send').isChecked()),
            )
            await p.locator('#name').fill(name)
            await tap(btn('Avbryt'))
            mark(
              rn,
              'Avbryt',
              'Klick',
              'Avbruten namngiven plan lämnar inga SQL-rader',
              (await reached(rec)) && count(sch, "name='" + name + "'") === 0,
            )
            await tap(navLink('Nytt schema'))
            await p.locator('#name').fill(name)
            await customerSelect(p.locator('#customer_id'))
            await p.locator('#day_of_month').fill('15')
            await p.locator('#first_run_date').fill('2031-02-15')
            await p.locator('#auto_send').uncheck()
            const more = btn('Fler val för raden')
            await tap(more)
            await field(0, 'valid_from').fill('2031-02-01')
            await field(0, 'remaining_occurrences').fill('3')
            await tap(more)
            const collapsed = (await field(0, 'valid_from').count()) === 0
            await tap(more)
            mark(
              rn,
              'Fler val för raden',
              'Klick',
              'Dölj och visa datum och antal behåller valen',
              [
                collapsed,
                (await field(0, 'valid_from').inputValue()) === '2031-02-01',
                await field(0, 'remaining_occurrences').inputValue(),
              ],
              [true, true, '3'],
            )
            await setLine(0, 'Schematestraden', 3, 40)
            const single = await btn('Ta bort rad').isDisabled()
            await tap(btn('Lägg till rad'))
            await field(1, 'description').waitFor()
            mark(
              rn,
              'Lägg till rad',
              'Klick',
              'Andra schemarad tillagd, första pris kvar',
              Number(await field(0, 'unit_price').inputValue()),
              40,
            )
            await tap(main.getByRole('button', { name: 'Ta bort rad', exact: true }).last())
            await field(1, 'description').waitFor({ state: 'hidden' })
            mark(
              rn,
              'Ta bort rad',
              'Klick',
              'Enda raden spärrad, nästa rad kan tas bort',
              single &&
                (await btn('Ta bort rad').isDisabled()) &&
                (await field(0, 'description').inputValue()) === 'Schematestraden',
            )
            const created = await req('POST', rs, btn('Skapa schema'))
            const stored = (cond = 'true') => count(sch, "name='" + name + "' and " + cond)
            mark(
              rn,
              'Skapa schema',
              'Klick',
              'Framtida lokalt schema, inga skapade fakturor',
              [created.http, stored("status='active' and auto_send=false and generated_count=0")],
              [201, 1],
            )
            if (stored() !== 1) throw Error('Missing local schedule')
            planId = uuid(sql('select id from ' + sch + ' where ' + scope + " and name='" + name + "'"))
            eq(
              'Schemats radbegränsning, pris och antal är korrekta i SQL',
              Number(
                sql(
                  "select count(*) from recurring_invoice_schedule_items where schedule_id='" +
                    planId +
                    "' and unit_price=40 and quantity=3 and valid_from='2031-02-01' and remaining_occurrences=3",
                ),
              ),
              1,
            )
            const row = main.locator('tbody tr').filter({ hasText: name }).first()
            const url = rs + '/' + planId
            const dismiss = async (view, root) => {
              let confirmed = false
              p.once('dialog', async (d) => {
                confirmed = d.type() === 'confirm' && d.message().includes(name)
                await d.dismiss()
              })
              await tap(btn(view === rec ? 'Ta bort ' + name : 'Ta bort', root))
              mark(
                view,
                'Ta bort',
                'Dialog',
                'Radering namnger rätt schema, avbryt sparar raden',
                confirmed && stored() === 1,
              )
            }
            await row.waitFor()
            await dismiss(rec, row)
            const paused = await req('PATCH', url, btn('Pausa ' + name, row))
            await btn('Aktivera ' + name, row).waitFor()
            mark(
              rec,
              'Pausa',
              'Klick',
              'Listan pausar bara valt schema',
              [paused.http, stored("status='paused'"), where() === rec],
              [200, 1, true],
            )
            const resumed = await req('PATCH', url, btn('Aktivera ' + name, row))
            await btn('Pausa ' + name, row).waitFor()
            eq(
              'Återaktivera från listan utan att generera fakturor',
              [resumed.http, stored("status='active' and generated_count=0")],
              [200, 1],
            )
            await tap(row.getByText(name, { exact: true }).first())
            if (!(await reached(rec + '/' + planId))) throw Error('Schedule not selected')
            const paused2 = await req('PATCH', url, btn('Pausa'))
            await btn('Aktivera').waitFor()
            mark(
              rd,
              'Pausa',
              'Klick',
              'Detaljvyn pausar igen utan körning',
              [paused2.http, stored("status='paused' and not auto_send and generated_count=0")],
              [200, 1],
            )
            await tap(btn('Redigera'))
            await field(0, 'unit_price').fill('52')
            await tap(btn('Avbryt'))
            await tap(btn('Redigera'))
            mark(
              rd,
              'Redigera',
              'Dialog',
              'Redigera, avbryt och öppna igen behåller pris',
              Number(await field(0, 'unit_price').inputValue()),
              40,
            )
            await tap(btn('Avbryt'))
            await dismiss(rd, main)
            await get(rec)
            eq(
              'Lista efter omladdning har pausat schema utan sändning',
              (await visible(btn('Aktivera', row))) &&
                stored("status='paused' and not auto_send and generated_count=0") === 1,
            )
          })
        }

        for (const table of ['articles', 'customers']) {
          const articles = table === 'articles',
            list = '/' + table,
            card = list + '/[id]',
            id = registers[table][0]
          const dataState = () =>
            count(
              table,
              links(id) + " and name='" + prefix + "A' and " + (articles ? 'active' : 'archived_at is null'),
            )
          await section('Skapa och filtrera i ' + list, async () => {
            await get(list)
            const add = articles ? 'Ny artikel' : 'Ny kund'
            const link = main.locator('a[href="' + list + '/' + id + '"]:visible').first()
            await link.waitFor({ timeout: 11000 })
            const total = count(table, articles ? 'active' : 'archived_at is null')
            const active = main.locator('a[href^="' + list + '/"]:visible')
            eq(list + ' · synliga registerposter motsvarar aktiva poster i SQL', await active.count(), total)
            if (writer) {
              await tap(btn(add))
              const input = dialog.locator('#name')
              await input.fill('Avbruten ' + tag)
              await close()
              mark(
                list,
                add,
                'Dialog',
                'Öppna nytt, ange namn och avbryt utan skrivning',
                !(await dialog.isVisible()) && count(table, "name='Avbruten " + tag + "'") === 0,
              )
            } else await noWrite(list, add)
            const search = main.locator('input[placeholder]:visible').first()
            await search.fill(tail)
            await p.waitForFunction(
              () =>
                [...document.querySelectorAll('main a[href]')].filter(
                  (a) => a.offsetWidth && /^\/(customers|articles)\//.test(a.getAttribute('href')),
                ).length <= 1,
            )
            eq(
              list + ' · exakt sökning på egen post sist i alfabetet stämmer med SQL',
              await active.count(),
              count(table, "name='" + tail + "'"),
            )
            await search.fill(prefix)
            await link.waitFor()
            await p.waitForFunction(
              ([selector]) =>
                Array.from(document.querySelectorAll(selector)).filter((a) => a.offsetWidth).length === 2,
              ['main a[href^="' + list + '/"]'],
            )
            eq(list + ' · sökning hittar båda egna raderna', await active.count(), 2)
            if (!mobile) {
              const columns = articles
                ? ['article_number', 'name', 'type', 'unit', 'price_excl_vat', 'vat_rate']
                : ['name', 'customer_type', 'identifier', 'email', 'city', 'created_at']
              const buttons = main.locator('thead button:visible')
              for (let index = 0; index < columns.length; index++) {
                const column = columns[index],
                  b = buttons.nth(index)
                const key = (await b.innerText()).trim().toLocaleUpperCase('sv-SE')
                const expression = column === 'identifier' ? "coalesce(org_number,'')" : column
                const asc = sql(
                  'select id from ' +
                    table +
                    ' where ' +
                    scope +
                    " and name like '" +
                    prefix +
                    "%' order by " +
                    expression +
                    ' asc',
                )
                  .split('\n')
                  .map(uuid)
                if (asc.length !== 2) throw Error('Missing fixture')
                const before = new URL(p.url()).searchParams
                const next =
                  (before.get('sort') || 'name') === column && before.get('dir') !== 'desc' ? 'desc' : 'asc'
                const outcomes = []
                for (const dir of [next, next === 'desc' ? 'asc' : 'desc']) {
                  if (!outcomes.length) await tap(b)
                  else await b.press('Enter')
                  const correct = await p
                    .waitForURL(
                      (u) =>
                        u.pathname === list &&
                        u.searchParams.get('sort') === column &&
                        u.searchParams.get('dir') === dir,
                      { waitUntil: 'commit', timeout: 10000 },
                    )
                    .then(
                      () => true,
                      () => false,
                    )
                  const expected = dir === 'desc' ? asc.slice().reverse() : asc
                  const order = await p
                    .waitForFunction(
                      ([selector, hrefs]) =>
                        JSON.stringify(
                          [...document.querySelectorAll(selector)].map((a) => a.getAttribute('href')),
                        ) === JSON.stringify(hrefs),
                      ['main tbody tr a[href^="' + list + '/"]', expected.map((x) => list + '/' + x)],
                      { timeout: 4500 },
                    )
                    .then(
                      () => true,
                      () => false,
                    )
                  outcomes.push(correct && order && (await search.inputValue()) === prefix)
                }
                mark(
                  list,
                  key,
                  'Klick',
                  key + ' · klick och Enter ger båda SQL-ordningarna och behållen sökning',
                  outcomes,
                  [true, true],
                )
              }
            }
            if (writer) {
              await tap(link)
              eq(list + ' · vald registerrad öppnar rätt detalj', await reached(list + '/' + id))
            }
          })
          if (writer)
            await section('Kort och avbryt i ' + card, async () => {
              if (where() !== list + '/' + id) await get(list + '/' + id)
              const change = articles ? 'article_detail.edit' : 'Redigera',
                remove = articles ? 'article_detail.deactivate' : 'Ta bort'
              const editBtn = btn(change),
                removeBtn = btn(remove)
              await editBtn.waitFor()
              if (articles)
                eq(
                  'Artikelkortets redigera och avaktivera visar svenska knappnamn',
                  [await editBtn.innerText(), await removeBtn.innerText()].map((x) =>
                    x.includes('article_detail.'),
                  ),
                  [false, false],
                )
              await tap(editBtn)
              const input = dialog.locator('#name')
              const loaded = (await input.inputValue()) === prefix + 'A'
              await input.fill('Osparad ' + tag)
              await close()
              await tap(editBtn)
              const retained = (await input.inputValue()) === prefix + 'A'
              await close()
              mark(
                card,
                change,
                'Dialog',
                'Egen post visas och osparad ändring släpps vid avbrott',
                [loaded, retained, dataState()],
                [true, true, 1],
              )
              await tap(removeBtn)
              const cancel = btn('Avbryt', dialog)
              await cancel.waitFor()
              const identified = (await dialog.innerText()).includes(prefix + 'A')
              await tap(cancel)
              await dialog.waitFor({ state: 'hidden' })
              mark(
                card,
                remove,
                'Dialog',
                'Avbruten åtgärd lämnar aktiv rad i SQL och UI',
                dataState() === 1 && (await editBtn.isVisible()),
              )
              eq(list + ' · bekräftelsen namnger vald post', identified)
            })
        }

        eq('Inga försök att sända, kreditera, betala eller posta verifikationer', unexpected, 0)
      } finally {
        await ctx.close()
      }
    }
  } finally {
    await browser.close()
  }
  compare('Betald kontrollfaktura och verifikat är oförändrade i SQL', original === prior(), true)
  for (const item of pending) skip(item, 'Hinder i föregående steg')
})
