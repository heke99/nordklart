// Disposable lab. Regular platform administrator UI, dedicated local company only.
// No changes to subscriptions, permissions or other companies. Never submit the support form.
import { readFileSync } from 'node:fs'
import { suite, sql, origin, uuid } from './suite.mjs'
import { makeK2 } from './k2lab.mjs'
import { launch, context } from '../ui/lab.mjs'
const { company, where, actor, org } = await makeK2('laboffice', '556091')
const q = (stmt) => Number(sql(stmt))
const local = (t, cond = 'true') => q('select count(*) from ' + t + ' where ' + where + ' and (' + cond + ')')
const admin = uuid(sql("select id from auth.users where email='admin@audit.example.org'"))
const overview = 'platform_company_overview_v'
const total = () => q('select count(*) from ' + overview)
const countIssues = () =>
  q(
    'select count(*) from ' +
      overview +
      ' where coalesce(unlinked_document_count,0)+coalesce(pending_inbox_count,0)+coalesce(unbooked_transaction_count,0)>0',
  )
const sqlStats = () =>
  [
    'company_members',
    'company_subscriptions',
    'commercial_access_grants',
    'journal_entries',
    'bank_connections',
  ].map((t) => local(t))
const before = sqlStats()
const ownerMatch = () => local('company_members', "role='owner' and status='active'")
const exports = () =>
  local(
    'audit_log',
    "actor_id='" +
      admin +
      "' and new_state->>'kind'='troubleshooting_export' and table_name='companies' and record_id='" +
      company +
      "'",
  )
const root = '/platform/companies'
const card = root + '/' + company
const report = '/api/platform/companies/' + company + '/troubleshooting'
const readFile = async (download) => {
  const chunks = []
  for await (const chunk of await download.createReadStream()) chunks.push(chunk)
  return Buffer.concat(chunks)
}
if (ownerMatch() !== 1 || local('fiscal_periods') || before[3] || exports())
  throw Error('Fresh fixture required')
await suite(
  'officelocal',
  async ({ compare, check, blocked }) => {
    compare(
      'SQL eget bolag utan abonnemang men med aktiv särskild åtkomst',
      local('platform_company_commercial_status_v', "access_source='grant' and access_status='active'"),
      1,
    )
    const browser = await launch()
    try {
      for (const width of [1440, 390]) {
        const ctx = await context(browser, 'public', width)
        let stage = 'Start',
          submitted = 0,
          js = 0
        const eq = (name, x, y) => compare(width + ' · ' + name, x, y)
        const show = (l, timeout = 5000) =>
          l
            .first()
            .waitFor({ timeout })
            .then(() => true)
            .catch(() => false)
        const tap = (l) => (width === 390 ? l.tap() : l.click())
        try {
          await ctx.route('**/*', (route) => {
            const u = new URL(route.request().url())
            if (u.pathname === '/api/support/contact') submitted++
            if (
              ![origin, 'http://127.0.0.1:58431'].includes(u.origin) ||
              /^\/api\/(support|extensions\/ext|skatteverket|bankid|currency|vat\/|tax-submissions)/.test(
                u.pathname,
              )
            )
              return route.abort()
            return route.continue()
          })
          const p = await ctx.newPage()
          p.setDefaultTimeout(5800)
          p.on('pageerror', () => js++)
          const main = p.locator('main').last()
          const link = (href) => main.locator('a[href="' + href + '"]').first()
          const btn = (name, root = main) => root.getByRole('button', { name, exact: true }).first()
          const metric = async (label) =>
            Number(
              (
                await main
                  .locator('.nordklart-glass.rounded-3xl')
                  .filter({ has: p.getByText(label, { exact: true }) })
                  .first()
                  .locator('.tabular-nums')
                  .innerText()
              ).replace(/\s/g, ''),
            )
          const get = (path) => p.goto(origin + path, { waitUntil: 'domcontentloaded' })
          const open = async (path) => {
            await tap(link(path))
            await p.waitForURL((u) => u.pathname === path.split('?')[0], { waitUntil: 'domcontentloaded' })
          }
          const kpi = async (labels) => Promise.all(labels.map(metric))
          const wide = () => p.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth))
          await get('/login?next=/platform')
          await p.locator('[name=email]').fill('admin@audit.example.org')
          await p.locator('[name=password]').fill(process.env.NKPW)
          await tap(p.locator('form button[type=submit]').last())
          await p.waitForURL((u) => u.pathname !== '/login', { waitUntil: 'commit', timeout: 17000 })
          if (new URL(p.url()).pathname !== '/platform') await get('/platform')
          await link(root).waitFor()
          stage = 'Plattform'
          eq(
            'Översikt stämmer mot antal bolag, byråer, prisplaner och aktiva abonnemang',
            await kpi(['Bolag', 'Byråer', 'Prisplaner', 'Aktiva abonnemang']),
            [
              q('select count(*) from companies'),
              q('select count(*) from agencies'),
              q('select count(*) from platform_price_plans'),
              q("select count(*) from company_subscriptions where status in ('trialing','active')"),
            ],
          )
          const role = btn('Superadmin aktiv')
          if (await role.count()) {
            const current = p.url()
            await tap(role)
            eq(
              'Knappen Superadmin aktiv ger synlig respons eller förklarar status',
              [
                p.url() !== current ||
                  (await p.getByRole('dialog').count()) > 0 ||
                  (await role.getAttribute('aria-expanded')) !== null,
              ],
              [true],
            )
          }
          await open(root)
          stage = 'Bolagslista'
          const finder = main.locator('input[name=q]')
          await finder.waitFor()
          const cards = main.locator('section a[href^="/platform/companies/"]')
          const paged = async () =>
            (await main.getByText(/Nästa|Visa fler|Ladda fler|av \d+ bolag/).count()) > 0
          eq('Totalt och Visar mot SQL utan filter', await kpi(['Totalt', 'Visar']), [total(), total()])
          const visibleCount = await cards.count(),
            hasNext = await paged()
          eq(
            'Samtliga angivna träffar visas eller kan nås via sidbyte',
            [visibleCount, hasNext],
            [hasNext ? visibleCount : total(), hasNext],
          )
          eq(
            'Summan av bolag med kontrollpunkter stämmer mot SQL',
            await metric('Bokföringskontroll'),
            countIssues(),
          )
          eq('Bolagslista utan horisontell överbredd', await wide(), 0)
          const apply = async (query, filters = {}, enter = false) => {
            await finder.fill(query)
            for (const [key, value] of Object.entries(filters))
              await main.locator('select[name=' + key + ']').selectOption(value)
            await Promise.all([
              p.waitForEvent('framenavigated', { predicate: (f) => f === p.mainFrame(), timeout: 9000 }),
              enter ? finder.press('Enter') : tap(btn('Filtrera')),
            ])
            await p.waitForLoadState('domcontentloaded')
            await finder.waitFor()
          }
          const reset = {
            kind: 'all',
            entityType: 'all',
            accessStatus: 'all',
            planCode: 'all',
            accountingStatus: 'all',
            bankgiroStatus: 'all',
          }
          const filters = { kind: 'company', entityType: 'aktiebolag', accessStatus: 'active' }
          const counts = async () => [await metric('Visar'), await cards.count(), await link(card).count()]
          await apply(org, filters)
          eq('Filtrera på eget organisationsnummer, företag, AB och aktiv åtkomst', await counts(), [1, 1, 1])
          eq(
            'Sökning och filter finns kvar efter omladdning',
            [
              (await finder.inputValue()) === org,
              ...(await Promise.all(
                Object.keys(filters).map((k) => main.locator('select[name=' + k + ']').inputValue()),
              )),
            ],
            [true, ...Object.values(filters)],
          )
          await apply(org, { entityType: 'enskild_firma' })
          eq('Företagsformsfilter utesluter provbolaget', await counts(), [0, 0, 0])
          await apply(org, { entityType: 'aktiebolag', accountingStatus: 'issues' })
          eq('Bokföringsfilter visar rätt antal när inga kontrollpunkter finns', await counts(), [0, 0, 0])
          eq('Tomt urval ger vägledning', await main.getByText('Inga bolag matchar filtren.').count(), 1)
          await apply('', { ...reset, accountingStatus: 'issues' })
          eq('Alla bolag med kontrollpunkter, träffräknare och kort mot SQL', await counts(), [
            countIssues(),
            countIssues(),
            0,
          ])
          await apply(org.slice(0, 6) + '-' + org.slice(6), reset, true)
          eq(
            'Enter med vanligt bindestreck i organisationsnummer hittar samma bolag',
            await counts(),
            [1, 1, 1],
          )
          await apply('lAB BokSlUt', reset)
          const sameName = q(
            "select count(*) from platform_company_overview_v where name ilike '%lab bokslut%'",
          )
          eq('Sök på bolagsnamn oberoende av skiftläge', await counts(), [sameName, sameName, 1])
          await apply(org, { bankgiroStatus: 'active' })
          eq('Bankgirofilter utesluter bolag utan aktivering', await counts(), [0, 0, 0])
          await apply(org, reset)
          eq('Återställ filtren och granska provbolagets kort', await counts(), [1, 1, 1])
          const row = await link(card).innerText()
          eq(
            'Kortet visar rätt antal användare, bolagsform, åtkomst och kontroller',
            [
              row.includes('1 användare'),
              row.includes('Aktiebolag'),
              row.includes('Aktiv åtkomst'),
              row.includes('Bokföring OK'),
            ],
            [true, true, true, true],
          )
          await open(card)
          stage = 'Bolagskort'
          await link(report).waitFor()
          eq(
            'Bolagskortets användare, kontrollpunkter och verifikationer',
            await kpi(['Användare', 'Kontrollpunkter', 'Verifikationer']),
            [ownerMatch(), 0, local('journal_entries')],
          )
          eq(
            'Rätt bolag visas med syntetisk ägare',
            [
              (await main.innerText()).includes(org),
              (await main.innerText()).includes(actor + '@audit.example.org'),
            ],
            [true, true],
          )
          eq('Bolagskortets dokumentbredd', await wide(), 0)
          const yearLink = '/bookkeeping/year-end?company_id=' + company
          const visibility = async (l) =>
            l.evaluate((el) => {
              const r = el.getBoundingClientRect()
              let x = Math.max(r.x, 0),
                right = Math.min(r.right, window.innerWidth)
              for (let a = el.parentElement; a; a = a.parentElement)
                if (['hidden', 'clip'].includes(getComputedStyle(a).overflowX)) {
                  const b = a.getBoundingClientRect()
                  x = Math.max(x, b.left)
                  right = Math.min(right, b.right)
                }
              return Math.round((Math.max(0, right - x) * 100) / r.width)
            })
          eq(
            'Hela länkbredden synlig för rapport, bokslut och återgång i procent',
            await Promise.all([report, yearLink, root].map((k) => visibility(link(k)))),
            [100, 100, 100],
          )
          const ownForm = main.locator('form').filter({ has: p.locator('input[name="period_start"]') })
          const create = btn('Skapa räkenskapsår', ownForm)
          if (width === 1440) {
            stage = 'Felsökningsrapport'
            const times = exports()
            const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 8500 }), tap(link(report))])
            const raw = await readFile(dl)
            const obj = JSON.parse(raw.toString('utf8'))
            eq(
              'Felsökningsrapportens fil, aktuellt bolag och rätt operatör',
              [
                dl.suggestedFilename().endsWith('.json'),
                obj.company.id === company,
                obj.company.org_number === org,
                obj.generated_by === admin,
              ],
              [true, true, true, true],
            )
            eq(
              'Rapporten stämmer med medlemskap, bankanslutningar, verifikationer och bankrader',
              [
                obj.company.member_count,
                obj.integrations?.bank_connections?.length,
                obj.operational_status?.journal_entry_count,
                obj.operational_status?.unbooked_transaction_count,
              ],
              [ownerMatch(), local('bank_connections'), local('journal_entries'), 0],
            )
            eq('SQL exakt ett exportspår för en nedladdning', exports() - times, 1)
            await dl.delete()
            await check(
              'Admin återläsning av lokalt felsökningsunderlag',
              report,
              'GET',
              undefined,
              (r) => [
                r.http,
                r.json?.company?.id === company,
                r.json?.company?.member_count,
                r.json?.generated_by === admin,
              ],
              [200, true, ownerMatch(), true],
            )
            eq('SQL ytterligare läsning loggas exakt en gång', exports() - times, 2)
            stage = 'Räkenskapsår'
            if (
              (await ownForm.locator('[name=company_id]').inputValue()) !== company ||
              local('fiscal_periods')
            )
              throw Error('Fresh fixture required')
            await tap(create)
            eq(
              'Obligatoriska fält hindrar tomt år',
              [await ownForm.locator('input:invalid').count(), local('fiscal_periods')],
              [3, 0],
            )
            await ownForm.locator('[name=name]').fill('LABKORT 2025')
            await ownForm.locator('[name=period_start]').fill('2025-01-01')
            await ownForm.locator('[name=period_end]').fill('2025-12-31')
            const run = async () => {
              const [r] = await Promise.all([
                p.waitForResponse(
                  (r) => r.request().method() === 'POST' && new URL(r.url()).pathname === card,
                ),
                create.click({ noWaitAfter: true }),
              ])
              eq('Årsskapande gav svar från servern', r.status() >= 200 && r.status() < 400, true)
              await p
                .waitForURL((u) => u.pathname === card && u.search.length > 0, { timeout: 3500 })
                .catch(() => null)
              await p.waitForTimeout(360)
              const u = new URL(p.url())
              return [
                u.searchParams.has('notice'),
                u.searchParams.has('error'),
                (await main.innerText()).includes('NEXT_REDIRECT'),
              ]
            }
            const outcome = await run()
            eq(
              'SQL admin skapar rätt period i eget labb',
              [
                local('fiscal_periods'),
                local(
                  'fiscal_periods',
                  "name='LABKORT 2025' and period_start='2025-01-01' and period_end='2025-12-31' and not is_closed",
                ),
              ],
              [1, 1],
            )
            eq('Skapa räkenskapsår visar framgång och inga interna omdirigeringsfel', outcome, [
              true,
              false,
              false,
            ])
            if (local('fiscal_periods') === 1) {
              const period = uuid(sql('select id from fiscal_periods where ' + where))
              await open(yearLink)
              const selected = await p
                .waitForURL((u) => u.searchParams.get('period') === period, { timeout: 9000 })
                .then(() => true)
                .catch(() => false)
              eq(
                'Administrera bokslut väljer det skapade året i rätt bolag',
                [selected, new URL(p.url()).searchParams.get('company_id') === company],
                [true, true],
              )
              await get(card)
            }
          }

          stage = 'Tillbaka och hjälp'
          const canReturn = await tap(link(root))
            .then(() => true)
            .catch(() => false)
          eq('Länken Alla bolag kan användas direkt från bolagskortet', canReturn, true)
          if (canReturn) await finder.waitFor()
          else await get(root)
          await finder.waitFor()
          await tap(link('/platform'))
          await role.waitFor()
          await p.waitForTimeout(740)
          const dialog = p.getByRole('dialog')
          await p.keyboard.press('Control+k')
          const palette = await show(dialog.locator('input'), 1800)
          if (palette) {
            await dialog.locator('input').fill('hjälp')
            await tap(dialog.getByRole('option', { name: 'Hjälp', exact: true }))
          } else await get('/help')
          const support = btn('Kontakta support')
          eq(
            'Hjälp via kommandomenyn öppnar sidan med kontaktknapp',
            [palette, await show(support)],
            [true, true],
          )
          stage = 'Hjälp'
          const search = main.locator('input[type=search]').first()
          const labels = main.locator('button h3')
          await search.fill('f-SKATT')
          const matched = await labels.count()
          eq('Ordlistan hittar begrepp oberoende av versaler', matched > 0, true)
          await search.fill(' f-SKATT ')
          eq(
            'Inklistrat begrepp med inledande och avslutande blanksteg ger samma träffar',
            await labels.count(),
            matched,
          )
          await search.clear()
          for (const name of ['arkivplan', 'systemdokumentation']) {
            const path = '/docs/' + name + '-mall.md'
            const [file] = await Promise.all([p.waitForEvent('download', { timeout: 5000 }), tap(link(path))])
            const bytes = await readFile(file)
            eq(
              'Knappen hämtar mallen ' + name + ' med samma innehåll som i projektet',
              [
                file.suggestedFilename() === path.split('/').pop(),
                bytes.equals(readFileSync(new URL('../../../public' + path, import.meta.url))),
              ],
              [true, true],
            )
            await file.delete()
          }
          stage = 'Kontakta support'
          await tap(support)
          const entry = dialog.locator('textarea'),
            send = btn('Skicka', dialog)
          await entry.waitFor()
          eq(
            'Support öppnar tomt meddelande och stoppad sändning',
            [(await entry.inputValue()) === '', await send.isDisabled()],
            [true, true],
          )
          await entry.fill(' abcd ')
          eq('Fyra tecken med blanksteg räcker inte för att skicka', await send.isDisabled(), true)
          await entry.fill('LABPROV')
          eq(
            'Sju tecken aktiverar Skicka och räknaren visar sju',
            [await send.isEnabled(), await dialog.getByText('7/5000 tecken').count()],
            [true, 1],
          )
          await tap(btn('Avbryt', dialog))
          await entry.waitFor({ state: 'hidden' })
          await tap(support)
          await entry.waitFor()
          eq(
            'Avbryt tömmer utkastet på samma sätt som Escape',
            [(await entry.inputValue()) === '', await send.isDisabled()],
            [true, true],
          )
          await entry.fill('LABPROV TVÅ')
          await p.keyboard.press('Escape')
          await entry.waitFor({ state: 'hidden' })
          await tap(support)
          await entry.waitFor()
          eq(
            'Escape tömmer texten och avaktiverar Skicka',
            [(await entry.inputValue()) === '', await send.isDisabled()],
            [true, true],
          )
          await entry.fill('x'.repeat(5001))
          eq(
            'Textfältet begränsar vid 5000 tecken',
            [(await entry.inputValue()).length, await dialog.getByText('5000/5000 tecken').count()],
            [5000, 1],
          )
          await p.keyboard.press('Escape')
          await entry.waitFor({ state: 'hidden' })
          eq('Ingen supportförfrågan skickades, inga JS-undantag', [submitted, js], [0, 0])
        } catch (e) {
          blocked(width + ' · ' + stage, e.name)
          console.log(
            String(e.stack)
              .split('\n')
              .filter((l) => l.includes('officelocal.mjs:'))
              .map((l) => l.split('officelocal.mjs:').pop()),
          )
        } finally {
          await ctx.close()
        }
      }
      compare(
        'SQL inga ändrade medlemskap, abonnemang, särskild åtkomst, verifikationer eller bankanslutningar',
        sqlStats(),
        before,
      )
    } finally {
      await browser.close()
    }
  },
  'admin',
)
