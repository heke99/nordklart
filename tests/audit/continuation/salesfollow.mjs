// Independent isolated follow-up for failed draft writes. No shared login or company switch.
import { randomUUID } from 'node:crypto'
import { suite, sql, origin, uuid } from './suite.mjs'
import { context, launch } from '../ui/lab.mjs'
import { makeK2 } from './k2lab.mjs'
if (process.env.AUDIT_FLOW_COPY !== 'pgflow10' || !sql('show data_directory').endsWith('/pgflow10'))
  throw Error('Requires disposable local pgflow10 copy')
const { actor, owner, company, where } = await makeK2('labpresssales', '556105')
const count = (table, condition = 'true') =>
  Number(sql('select count(*) from ' + table + ' where ' + where + ' and (' + condition + ')'))
const customer = randomUUID(),
  catalog = randomUUID()
if (
  ['webhooks', 'webhook_endpoints', 'journal_entries', 'invoices', 'articles', 'customers'].some((table) =>
    count(table),
  )
)
  throw Error('Requires fresh isolated sales company')
sql(
  "begin;insert into customers(id,company_id,user_id,name,customer_type) values ('" +
    customer +
    "','" +
    company +
    "','" +
    owner +
    "','Övningskund','swedish_business');insert into articles(id,company_id,user_id,name,article_number,type,unit,price_excl_vat,vat_rate) values ('" +
    catalog +
    "','" +
    company +
    "','" +
    owner +
    "','Provkatalog','A1','tjanst','st',75,25);commit;",
)
function seed() {
  const id = randomUUID()
  sql(
    "begin;insert into invoices(id,user_id,company_id,customer_id,invoice_date,due_date,delivery_date,status,subtotal,subtotal_sek,vat_amount,vat_amount_sek,total,total_sek,remaining_amount,vat_treatment,vat_rate,currency,notes,document_type,sale_type) values ('" +
      id +
      "','" +
      owner +
      "','" +
      company +
      "','" +
      customer +
      "',current_date,current_date+30,current_date,'draft',100,100,25,25,125,125,125,'standard_25',25,'SEK','Provtext','invoice','services');insert into invoice_items(invoice_id,sort_order,description,quantity,unit,unit_price,line_total,vat_rate,vat_amount,revenue_account) values('" +
      id +
      "',0,'Ursprungsrad',1,'st',100,100,25,25,'3001');commit;",
  )
  return id
}
const shown = (l, timeout = 4000) =>
  l
    .first()
    .waitFor({ state: 'visible', timeout })
    .then(
      () => true,
      () => false,
    )
await suite(
  'salesfollow',
  async ({ compare, check, blocked }) => {
    compare(
      'SQL ny egen användare och eget kundunderlag med en katalogartikel',
      [count('customers'), count('articles'), count('invoices'), count('journal_entries')],
      [1, 1, 0, 0],
    )
    compare(
      'SQL fakturor har kolumnen för öresavrundning',
      Number(
        sql(
          "select count(*) from information_schema.columns where table_schema='public' and table_name='invoices' and column_name='ore_rounding'",
        ),
      ),
      1,
    )
    const browser = await launch()
    try {
      for (const width of [1440, 390]) {
        const id = seed(),
          detail = '/invoices/' + id,
          edit = detail + '/edit',
          path = '/api' + detail
        const line = 'Provändring ' + width,
          mobile = width === 390
        const header = width + ' · ',
          eq = (label, x, y = true) => compare(header + label, x, y)
        const stats = () =>
          sql(
            'select i.total,i.vat_amount,count(l.id),sum(l.quantity),sum(l.unit_price),count(l.article_id),count(i.invoice_number),count(i.journal_entry_id) from invoices i join invoice_items l on i.id=l.invoice_id where i.' +
              where +
              " and i.id='" +
              id +
              "' and i.status='draft' group by i.total,i.vat_amount",
          )
            .split('|')
            .map(Number)
        const original = [125, 25, 1, 1, 100, 0, 0, 0]
        const catalogRows = () => count('articles', "name='" + line + "' and active and price_excl_vat=84")
        const stamp = () =>
          sql(
            'select i.updated_at,l.id,l.description from invoices i join invoice_items l on l.invoice_id=i.id where i.' +
              where +
              " and i.id='" +
              id +
              "'",
          )
        const previous = stamp()
        const ctx = await context(browser, 'public', width)
        let stage = 'Start',
          auth = false,
          calls = 0
        try {
          await ctx.route('**/*', (route) => {
            const r = route.request(),
              u = new URL(r.url()),
              pathNow = u.pathname
            if (![origin, 'http://127.0.0.1:58431'].includes(u.origin)) return route.abort()
            if (
              ['GET', 'HEAD', 'OPTIONS'].includes(r.method()) &&
              !pathNow.startsWith('/api/extensions/ext/')
            )
              return route.continue()
            if (!auth) return route.continue()
            if (
              u.origin === origin &&
              pathNow === '/api/articles' &&
              r.method() === 'POST' &&
              r.postDataJSON()?.name === line
            )
              return route.continue()
            if (u.origin === origin && pathNow === path && r.method() === 'PATCH') {
              calls++
              return route.continue()
            }
            return route.abort()
          })
          const p = await ctx.newPage()
          p.setDefaultTimeout(12500)
          const main = p.locator('main').first(),
            save = main.locator('form button[type=submit]:visible').first()
          const tap = async (l) => {
            if (mobile) {
              await l.evaluate((el) =>
                el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }),
              )
              await l.tap()
            } else await l.click()
          }
          const get = (route) => p.goto(origin + route, { waitUntil: 'domcontentloaded' })
          const loc = (k) => main.locator('input[name="items.0.' + k + '"]:visible').first()
          const qty = loc('quantity'),
            price = loc('unit_price'),
            desc = loc('description')
          const picker = main.getByRole('combobox').nth(1)
          const create = main
            .locator('button:visible:has(span:text-is("invoice_editor.save_as_article"))')
            .first()
          const current = () => new URL(p.url()).pathname
          const measure = (l) =>
            l.evaluate((el) => {
              const b = el.getBoundingClientRect()
              return Math.ceil(Math.max(0, -b.left, b.right - innerWidth))
            })
          const storedInputs = async () => [
            Number(await qty.inputValue()),
            Number(await price.inputValue()),
            (await desc.inputValue()) === line,
            (await picker.innerText()).includes(line),
          ]
          const changed = [3, 84, true, true]
          const read = async (route, method, button) => {
            const start = performance.now()
            const [r] = await Promise.all([
              p.waitForResponse(
                (r) => new URL(r.url()).pathname === route && r.request().method() === method,
                { timeout: 16000 },
              ),
              tap(button),
            ])
            return {
              http: r.status(),
              ms: Math.round(performance.now() - start),
              json: await r.json().catch(() => null),
              body: r.request().postDataJSON(),
            }
          }
          const warnings = []
          p.on('dialog', async (d) => {
            warnings.push(d.type())
            await d.dismiss().catch(() => {})
          })
          await get('/login?next=/invoices')
          await p.locator('[name=email]').fill(actor + '@audit.example.org')
          await p.locator('[name=password]').fill(process.env.NKPW)
          await tap(p.locator('form button[type=submit]').last())
          await p.waitForURL((u) => u.pathname !== '/login', { waitUntil: 'commit', timeout: 22000 })
          auth = true
          await get(detail)
          await main.getByRole('button', { name: 'Ladda ner PDF' }).waitFor()
          await get(edit)
          await desc.waitFor()
          stage = 'Artikel och fält'
          eq(
            'SQL start · summa, moms, rader, antal, pris, artikellänk, fakturanummer, verifikat',
            stats(),
            original,
          )
          eq(
            'Redigeraren läser in den lagrade ursprungsraden',
            [
              (await desc.inputValue()) === 'Ursprungsrad',
              Number(await qty.inputValue()),
              Number(await price.inputValue()),
            ],
            [true, 1, 100],
          )
          eq(
            'Antal och pris har tillgängliga namn',
            [
              await qty.and(main.getByRole('spinbutton', { name: '', exact: true })).count(),
              await price.and(main.getByRole('spinbutton', { name: '', exact: true })).count(),
            ],
            [0, 0],
          )
          eq(
            'Sparknapp och artikelknapp har svenska namn',
            [
              await save.and(main.getByRole('button', { name: /spara/i })).count(),
              await create.and(main.getByRole('button', { name: /spara/i })).count(),
            ],
            [1, 1],
          )
          eq(
            'Hela sidan ryms i bredd i pixlar',
            await p.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth)),
            0,
          )
          eq(
            'Spara, artikelval och pris ryms i sidled i pixlar',
            [await measure(save), await measure(picker), await measure(price)],
            [0, 0, 0],
          )
          await tap(picker)
          await tap(p.getByRole('option', { name: /Provkatalog/ }).first())
          eq(
            'Katalogval fyller pris och text',
            [(await desc.inputValue()) === 'Provkatalog', Number(await price.inputValue())],
            [true, 75],
          )
          await desc.fill(line)
          await qty.fill('3')
          await price.fill('84')
          const ar = await check(
            header + 'Spara justerad rad som ny artikel',
            '/api/articles',
            'POST',
            undefined,
            (r) => [r.http, catalogRows()],
            [200, 1],
            (route, method) => read(route, method, create),
          )
          if (!ar?.json?.data?.id) {
            blocked(header + 'Artikel', 'Saknar skapad artikel')
            continue
          }
          const articleId = uuid(ar.json.data.id)
          await p.getByRole('combobox').filter({ hasText: line }).first().waitFor()
          eq('Belopp och ny artikellänk i redigeraren före sparande', await storedInputs(), changed)
          const error = p.locator('[role=status].destructive,[role=alert].destructive,li.destructive').last()
          const alerts = async () => p.locator('[role=dialog]:visible,[role=alertdialog]:visible').count()
          for (const attempt of [1, 2]) {
            stage = 'Sparförsök ' + attempt
            // Radix renders a short-lived live region next to the visually displayed toast.
            const live =
              attempt === 1
                ? p
                    .locator('[role=status][aria-live]')
                    .filter({ hasText: /invoice_editor\.update_failed_title|Fakturan kunde inte sparas/i })
                    .first()
                    .waitFor({ state: 'attached', timeout: 8500 })
                    .then(
                      () => true,
                      () => false,
                    )
                : null
            const res = await check(
              header + stage + ' · redigerat utkast sparas',
              path,
              'PATCH',
              undefined,
              (r) => r.http,
              200,
              (route, method) => read(route, method, save),
            )
            if (!res || res.http !== 500) break
            const payload = res.body.items[0]
            eq(
              stage + ' · skickad rad och fält',
              [
                payload.quantity,
                payload.unit_price,
                payload.description === line,
                payload.article_id === articleId,
                typeof res.body.ore_rounding === 'boolean',
              ],
              [3, 84, true, true, true],
            )
            eq(
              stage + ' · servern svarar med fakturans skrivfel',
              res.json?.code === 'INVOICE_CREATE_INSERT_FAILED',
            )
            const alertVisible = await shown(error)
            eq(
              stage + ' · tydlig svensk förklaring utan rå översättningsnyckel',
              [
                alertVisible,
                alertVisible && /kunde inte sparas|kunde inte spara/i.test(await error.innerText()),
                alertVisible && !(await error.innerText()).includes('invoice_editor.'),
              ],
              [true, true, true],
            )
            if (alertVisible) {
              if (attempt === 1) {
                eq('Felbeskedet annonseras i separat levande statusfält i DOM', await live)
                eq(
                  'Felrubriken visar en begriplig text i stället för översättningsnyckeln',
                  !(await error.innerText()).includes('invoice_editor.update_failed_title'),
                )
                eq(
                  'Felbeskedets stängningsknapp har ett namn',
                  await error.getByRole('button', { name: '', exact: true }).count(),
                  0,
                )
              }
              await error
                .locator('button[toast-close]')
                .click()
                .catch(() => {})
            }
            eq(
              stage + ' · kvar på sidan och möjligt att försöka igen',
              current() === edit && (await save.isEnabled()),
            )
            eq(
              stage + ' · antal, pris, beskrivning och artikelval finns kvar i editorn',
              await storedInputs(),
              changed,
            )
            eq(stage + ' · SQL originalbelopp, gamla raden och utebliven artikellänk', stats(), original)
            eq(
              stage + ' · samma SQL-rad, tidsstämpel, artikel skapad exakt en gång och inget bokfört',
              [stamp() === previous, catalogRows(), count('journal_entries')],
              [true, 1, 0],
            )
          }
          eq('Ett PATCH per tryck utan automatiska omtag', calls, 2)
          stage = 'Omladdning'
          const initial = warnings.length
          await p.reload({ waitUntil: 'commit', timeout: 5000 }).catch(() => {})
          await p.waitForTimeout(300)
          eq(
            'Avbruten omladdning varnar och bevarar ändringarna',
            [warnings.slice(initial).includes('beforeunload'), ...(await storedInputs())],
            [true, ...changed],
          )
          stage = 'Intern navigering'
          const available = () =>
            p
              .locator(
                'a[href="/invoices"]:visible,a[href="/customers"]:visible,a[href="/bookkeeping"]:visible,a[href="/dashboard"]:visible,a[href="/"]:visible',
              )
              .first()
          let target = available()
          if (!(await target.count()) && mobile) {
            await tap(p.getByRole('button', { name: 'Öppna meny', exact: true }).first())
            target = available()
          }
          await target.waitFor()
          const dest = await target.getAttribute('href')
          const start = warnings.length
          const oldDocument = await p.evaluate(() => performance.timeOrigin)
          await tap(target)
          const left = await p
            .waitForURL((u) => u.pathname === dest, { waitUntil: 'commit', timeout: 4200 })
            .then(
              () => true,
              () => false,
            )
          const warn = warnings.length > start || (await alerts()) > 0
          eq('Intern länk till ' + dest + ' varnar före förlust av osparat arbete', warn)
          eq('Intern navigering stannar utan godkännande', !left && current() === edit)
          if (left) {
            eq(
              'Navigeringen gick inom samma dokument',
              oldDocument === (await p.evaluate(() => performance.timeOrigin)),
            )
            await p.goBack({ waitUntil: 'commit' })
            await desc.waitFor()
            eq(
              'Webbläsarens tillbaka återställer osparade värden efter intern navigering',
              await storedInputs(),
              changed,
            )
            eq(
              'Återöppnad originalrad har fortfarande SQL-värden om inget kunde sparas',
              [
                (await desc.inputValue()) === 'Ursprungsrad',
                Number(await qty.inputValue()),
                Number(await price.inputValue()),
              ],
              [true, 1, 100],
            )
          } else if (await alerts()) await p.keyboard.press('Escape')
          stage = 'Tillbaka efter osparad ändring'
          if (current() === edit) {
            await price.fill('192')
            const before = warnings.length
            await tap(main.getByRole('button', { name: 'Tillbaka', exact: true }).first())
            await p.waitForTimeout(700)
            eq(
              'Egen Tillbaka mot föregående dokument varnar och behåller pris vid avbrott',
              [
                warnings.slice(before).includes('beforeunload') || (await alerts()) > 0,
                current() === edit,
                current() === edit && Number(await price.inputValue()) === 192,
              ],
              [true, true, true],
            )
          }
          eq(
            'SQL efter navigering · pris och länkar oförändrade, ny artikel kvar separat',
            [...stats(), catalogRows(), stamp() === previous],
            [...original, 1, true],
          )
        } catch (e) {
          blocked(header + stage, e.name)
          console.log(
            String(e.stack)
              .split('\n')
              .filter((l) => l.includes('salesfollow.mjs:'))
              .map((l) => l.split('salesfollow.mjs:').pop()),
          )
        } finally {
          await ctx.close()
        }
      }
    } finally {
      await browser.close()
    }
    compare(
      'SQL slut · två onumrerade utkast, tre artiklar och inga journaler',
      [
        count('invoices', "invoice_number is null and status='draft'"),
        count('articles'),
        count('journal_entries'),
      ],
      [2, 3, 0],
    )
  },
  actor,
)
