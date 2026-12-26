// Disposable lab only. Browser and API sessions belong to a fresh synthetic owner.
// BankID disabled. Only local synthetic companies. No registry lookups or purchases.
import { randomUUID, randomInt } from 'node:crypto'
import { chromium } from 'playwright'
import { suite, origin, sql } from './suite.mjs'
import { login, provision } from '../extended/local.mjs'

const newActor = () => 'labintro' + randomUUID().replaceAll('-', '').slice(0, 12)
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
insert into companies(id,name,entity_type,org_number,created_by) values('${company}','Lab Introduktion','aktiebolag','${org}','${owner}');
insert into company_members(company_id,user_id,role) values('${company}','${owner}','owner');
insert into company_settings(company_id,company_name,accounting_method,org_number,entity_type) values('${company}','Lab Introduktion','accrual','${org}','aktiebolag') on conflict(company_id) do update set company_name=excluded.company_name,org_number=excluded.org_number,entity_type=excluded.entity_type;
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
  'onboarding',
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

    const choose = '/api/onboarding/select-path',
      complete = '/api/onboarding/complete-core',
      locale = '/api/user/locale',
      kpi = '/api/kpi/preferences',
      automation = '/api/automation/settings'
    await check(
      'Utan bolag kan inget startval sparas',
      choose,
      'POST',
      { path: 'configure_later' },
      (r) => r.http,
      409,
    )
    await check('Utan bolag kan ingen arbetsyta slutföras', complete, 'POST', undefined, (r) => r.http, 409)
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
      let localCreation = false
      const page = await ctx.newPage()
      page.setDefaultTimeout(7500)
      page.setDefaultNavigationTimeout(40000)
      await ctx.route('**/*', (route) => {
        const r = route.request(),
          u = new URL(r.url())
        if (
          ![origin, process.env.NEXT_PUBLIC_SUPABASE_URL].includes(u.origin) ||
          /^\/api\/(?:company-registry(?!\/bolagsverket\/snapshot$)|public\/company-lookup|bankid|cron|billing|agent\/onboarding)/.test(
            u.pathname,
          ) ||
          (u.pathname === '/onboarding' && r.method() === 'POST' && !localCreation)
        )
          return route.abort()
        return route.continue()
      })
      const mobile = async (on) =>
        page.setViewportSize(on ? { width: 390, height: 844 } : { width: 1440, height: 900 })
      const press = (el) => (page.viewportSize().width < 500 ? el.tap() : el.click())
      const button = (name, root = page) =>
        root.getByRole('button', { name, exact: typeof name === 'string' })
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
            page.waitForResponse(
              (r) => new URL(r.url()).pathname === endpoint && r.request().method() === method,
              {
                timeout: 18000,
              },
            ),
            click(),
          ])
          const json = await resp.json().catch(() => null)
          return { http: resp.status(), json, ms: Math.round(performance.now() - start) }
        })
      async function part(label, work) {
        try {
          await work()
        } catch (e) {
          console.log(label, e.name, e.stack?.match(/onboarding\.mjs:\d+/)?.[0])
          blocked(label, 'Kontrollen avbröts med ' + e.name)
        }
      }
      await go('/login?next=/onboarding')
      await field('[name=email]').fill(actor + '@audit.example.org')
      await field('[name=password]').fill(process.env.NKPW)
      await field('form button[type=submit]').last().click()
      compare('Första inloggningen öppnar introduktion', await at('/onboarding', 38000), true)
      await part('Första företaget fram till sista formuläret', async () => {
        if (!(await at('/onboarding', 500))) await go('/onboarding')
        const next = button('Fortsätt'),
          back = button('Tillbaka')
        await next.waitFor()
        compare('Steg ett kräver val av företagsform', await next.isDisabled(), true)
        compare(
          'Tomt konto saknar genväg till tidigare bolag',
          await page.getByRole('link', { name: 'Kontoinställningar' }).count(),
          0,
        )
        await press(button(/^Enskild firma/))
        await press(next)
        compare(
          'Enskild firma visar personnummer som ledtext',
          await field('#org_number')
            .getAttribute('placeholder')
            .then((s) => s.includes('ÅÅMMDD')),
          true,
        )
        await press(back)
        await press(button(/^Aktiebolag/))
        await press(next)
        await press(next)
        compare(
          'Två obligatoriska fält visar var sitt fel',
          (await shown(page.getByText('Företagsnamn krävs'))) &&
            (await shown(page.getByText('Organisationsnummer krävs'))),
          true,
        )
        await field('#company_name').fill('Lab ÅÄÖ')
        await field('#org_number').fill('123')
        await press(next)
        compare(
          'Kort organisationsnummer stoppas',
          await shown(page.getByText(/^Ogiltigt organisationsnummer/)),
          true,
        )
        for (const n of ['16' + org, org]) {
          const prefix = n.length + ' siffror'
          await field('#org_number').fill(n)
          await press(next)
          const tax = field('#f_skatt')
          compare(prefix + ' godtas i steg två', await shown(tax), true)
          await press(tax)
          const state = await tax.getAttribute('aria-checked')
          await press(next)
          await press(field('#vat_registered'))
          const vat = field('#vat_number')
          await vat.waitFor()
          await page.waitForTimeout(180)
          compare(
            prefix + ' ger svenskt momsnummer med SE och tolv siffror',
            (await vat.inputValue()).length,
            14,
          )
          compare(
            prefix + ' ger samma momsnummer som grundnumret',
            (await vat.inputValue()) === 'SE' + org + '01',
            true,
          )
          await press(field('#method_cash'))
          compare(
            prefix + ' kontantmetoden avmarkerar faktureringsmetoden',
            await field('#method_accrual').getAttribute('aria-checked'),
            'false',
          )
          await press(back)
          compare(prefix + ' tillbaka bevarar F-skatt', await tax.getAttribute('aria-checked'), state)
          await press(back)
          compare(
            prefix + ' tillbaka bevarar företagsuppgifter',
            [
              (await field('#company_name').inputValue()) === 'Lab ÅÄÖ',
              (await field('#org_number').inputValue()) === n,
            ],
            [true, true],
          )
          await mobile(true)
        }
        await press(back)
        await press(button(/^Enskild firma/))
        await press(next)
        compare(
          'Byte till enskild firma rensar namn och nummer',
          [
            await field('#company_name')
              .inputValue()
              .then((v) => v.length),
            await field('#org_number')
              .inputValue()
              .then((v) => v.length),
          ],
          [0, 0],
        )
        await reload()
        compare('Avbruten guide skapar inget bolag i SQL', count('company_members where ' + mine), 0)
      })
      createFixture()
      const current = await check(
        'Testägaren har exakt det nya bolaget aktivt',
        '/api/company/current',
        'GET',
        undefined,
        (r) => r.json?.companyId === company,
        true,
      )
      if (current?.json?.companyId !== company) return
      const sessions = 'onboarding_sessions where ' + where + ' and ' + mine
      const choices = 'onboarding_choices where ' + where
      await part('Startval och arbetsytans väg', async () => {
        await mobile(false)
        await go('/onboarding')
        const later = button(/^Annat eller senare/)
        compare(
          'Fem alternativ visas utanför byrå',
          (await shown(later)) && (await field('main button').count()),
          5,
        )
        compare('Datorns startkort ryms i fönstret', await widthOK(), true)
        await observed(
          'Välj senare öppnar översikten',
          choose,
          'POST',
          () => press(later),
          (r) => [r.http, r.json?.data?.next_href === '/app'],
          [200, true],
        )
        compare('Valet senare tar användaren till översikten', await at('/app'), true)
        compare(
          'SQL sparar en aktiv session för senare',
          count(sessions + " and path='configure_later' and status='in_progress'"),
          1,
        )
        await mobile(true)
        await go('/onboarding')
        compare(
          'Omladdning visar senast valda startkort',
          await later.evaluate((el) => el.classList.contains('ring-primary')),
          true,
        )
        compare('Mobilens startkort ryms i fönstret', await widthOK(), true)
        await observed(
          'Mobil väljer bokföring i stället',
          choose,
          'POST',
          () => press(button(/^Börja med bokföring/)),
          (r) => [r.http, r.json?.data?.path === 'bookkeeping_direct'],
          [200, true],
        )
        compare('Bokföringsval tar användaren till översikten', await at('/app'), true)
        await go('/onboarding/workspace')
        compare(
          'Bokföringens sammanfattning visar rätt rubrik',
          await shown(page.getByText('Du kan börja bokföra')),
          true,
        )
        await press(page.getByRole('link', { name: 'Välj annat senare' }))
        compare('Välj annat senare går tillbaka till valen', await at('/onboarding'), true)
        await observed(
          'Mobil väljer bokslut',
          choose,
          'POST',
          () => press(button(/^Gör bokslut/)),
          (r) => [r.http, r.json?.data?.next_href === '/year-end'],
          [200, true],
        )
        compare('Startkortet för bokslut öppnar bokslut', await at('/year-end'), true)
        compare(
          'SQL har bara en session och ett startval efter tre val',
          [
            count(sessions),
            count(choices + " and choice_key='starting_path'"),
            count(sessions + " and path='year_end_one_time'"),
          ],
          [1, 1, 1],
        )
        await go('/onboarding/workspace')
        compare(
          'Bokslutets sammanfattning visas på mobil',
          await shown(page.getByText('Starta ditt bokslut')),
          true,
        )
        await observed(
          'Öppna bokslut slutför introduktionen',
          complete,
          'POST',
          () => press(button('Öppna bokslut')),
          (r) => [r.http, r.json?.data?.company_id === company],
          [200, true],
        )
        await page
          .waitForURL((u) => u.pathname !== '/onboarding/workspace', { waitUntil: 'commit', timeout: 18000 })
          .catch(() => {})
        const target = new URL(page.url()).pathname
        compare(
          'Öppna bokslut leder till utlovad vy',
          target === '/app' ? 'Översikt' : target === '/year-end' ? 'Bokslut' : 'Övrig',
          'Bokslut',
        )
        compare(
          'SQL visar slutförd session 100 procent, bekräftelse och bolagssteg fem',
          [
            count(sessions + " and progress_percent=100 and status='completed' and completed_at is not null"),
            count(choices + " and choice_key='core_workspace_ready'"),
            count('company_settings where ' + where + ' and onboarding_complete and onboarding_step=5'),
          ],
          [1, 1, 1],
        )
        await check('Upprepa avslut utan duplicering', complete, 'POST', undefined, (r) => r.http, 200)
        compare(
          'Upprepat avslut ger en enda bekräftelse',
          count(choices + " and choice_key='core_workspace_ready'"),
          1,
        )
        await go('/onboarding/workspace')
        compare('Slutförd arbetsyta öppnar inte gammal sammanfattning', await at('/onboarding', 3000), true)
      })

      const customKpi = (d) => [
        d?.visibleKpis?.includes('grossMargin'),
        d?.visibleKpis?.includes('netResult'),
        d?.accountOverrides?.cashPosition?.join(',') === '1930,1940',
      ]
      const kpiRows = 'extension_data where ' + where + " and extension_id='core/kpi' and key='preferences'"
      const openKpi = async () => {
        await press(button('Anpassa'))
        const modal = page.getByRole('dialog', { name: 'Anpassa nyckeltal' })
        await modal.waitFor()
        return modal
      }
      const loadKpi = async (label, action) => {
        await observed(label, kpi, 'GET', action)
        await page.waitForTimeout(250)
      }
      await part('Anpassa nyckeltal med tangentbord och pekskärm', async () => {
        await mobile(false)
        await loadKpi('Dator öppnar inställningar för nyckeltal', () => go('/kpi'))
        const dialog = await openKpi()
        const switches = dialog.getByRole('switch')
        const checked = async (el) => (await el.getAttribute('aria-checked')) === 'true'
        const state = async () => [await checked(switches.nth(4)), await checked(switches.first())]
        compare('Sju nyckeltal kan slås av och på', await switches.count(), 7)
        compare(
          'Alla reglage för nyckeltal har tillgängliga namn',
          await dialog.getByRole('switch', { name: /\S/ }).count(),
          7,
        )
        compare(
          'Fyra standardkort aktiva',
          await dialog.locator('[role=switch][aria-checked=true]').count(),
          4,
        )
        for (const name of [
          'Resultat',
          'Kassa',
          'Kundfordringar',
          'Moms',
          'Bruttomarginal',
          'Kostnadsandel',
          'Betalningstid',
        ]) {
          const b = button(name, dialog)
          await press(b)
          compare(
            'Visa formel och konton för ' + name,
            [
              await dialog.getByText('Formel', { exact: true }).isVisible(),
              await dialog.getByText('Konton', { exact: true }).isVisible(),
            ],
            [true, true],
          )
          await press(b)
        }
        await press(switches.first())
        await press(switches.nth(4))
        compare('Ändra synliga kort före avbrott', await state(), [true, false])
        await press(button('Avbryt', dialog))
        await openKpi()
        compare('Avbryt återställer korten', await state(), [false, true])
        await press(button('Kassa', dialog))
        const input = dialog.getByRole('textbox')
        compare(
          'Inmatning för konton har tillgängligt namn',
          await dialog.getByRole('textbox', { name: /\S/ }).count(),
          1,
        )
        await input.pressSequentially('1930', { delay: 45 })
        compare('Skriv fyra siffror en efter en i kassans kontofält', (await input.inputValue()).length, 4)
        await input.fill('1930, 1940')
        compare('Mata in båda kontona som en hel sträng', (await input.inputValue()) === '1930, 1940', true)
        await press(button('Återställ till standard', dialog))
        compare('Återställ fält rensar eget kontoval', await input.inputValue().then((v) => v.length), 0)
        await press(switches.first())
        await input.fill('1930, 1940')
        await press(button('Återställ allt', dialog))
        compare(
          'Återställ allt återställer både fält och växlar',
          [...(await state()), (await input.inputValue()).length],
          [false, true, 0],
        )
        await input.fill('1930, 1940')
        await page.keyboard.press('Escape')
        await openKpi()
        if (!(await input.isVisible())) await press(button('Kassa', dialog))
        compare('Escape kastar osparat kontoval', await input.inputValue().then((v) => v.length), 0)
        compare('Ingen ändring efter Avbryt och Escape i SQL', count(kpiRows), 0)
        for (const onMobile of [false, true]) {
          const label = onMobile ? 'Mobil' : 'Dator'
          if (onMobile) {
            await mobile(true)
            await openKpi()
          }
          if (!(await input.isVisible())) await press(button(/^Kassa/, dialog))
          await input.fill('1930, 1940')
          if (await checked(switches.first())) await press(switches.first())
          if (!(await checked(switches.nth(4)))) await press(switches.nth(4))
          compare(
            label + ' visar ändringen i formuläret',
            [...(await state()), (await input.inputValue()) === '1930, 1940'],
            [true, false, true],
          )
          const r = await observed(label + ' sparar synliga nyckeltal och kassakonton', kpi, 'PUT', () =>
            press(button('Spara', dialog)),
          )
          await page.waitForTimeout(450)
          if (r?.http >= 400) {
            compare(
              label + ' får synlig felåterkoppling vid nekad sparning',
              /kunde inte spara|misslyckades|försök igen|gick inte att spara|fel vid|fel uppstod|spara.*misslyckad/i.test(
                await page.locator('body').innerText(),
              ) || (await field('[data-radix-toast-viewport] li:visible').count()) > 0,
              true,
            )
            compare(label + ' får behålla det osparade utkastet öppet', await dialog.isVisible(), true)
            compare(
              label + ' svar pekar på saknad databasnyckel',
              /no unique or exclusion constraint|ON CONFLICT specification/i.test(String(r.json?.error)),
              true,
            )
          }
          compare(label + ' har en sparad inställning i SQL', count(kpiRows), 1)
          await check(
            label + ' får nya värden från separat API-inloggning',
            kpi,
            'GET',
            undefined,
            (r) => customKpi(r.json?.data),
            [true, false, true],
          )
          await loadKpi(label + ' laddar om nyckeltal', reload)
          await openKpi()
          if (!(await input.isVisible())) await press(button(/^Kassa/, dialog))
          compare(
            label + ' återser korten och kontona efter omladdning',
            [...(await state()), (await input.inputValue()) === '1930, 1940'],
            [true, false, true],
          )
          await press(button('Avbryt', dialog))
        }
        await check(
          'Ofullständigt kontonummer avvisas av API',
          kpi,
          'PUT',
          { accountOverrides: { cashPosition: ['193'] } },
          (r) => r.http,
          400,
        )
      })
      await part('Konto, utseende och språkbyte', async () => {
        await mobile(false)
        await go('/onboarding')
        await press(page.getByRole('link', { name: 'Kontoinställningar' }))
        compare('Kugghjulet i introduktionen öppnar kontot', await at('/settings/account'), true)
        const theme = async () => page.evaluate(() => localStorage.getItem('theme'))
        await press(button('Mörkt'))
        compare('Mörkt läge väljs lokalt', await theme(), 'dark')
        await reload()
        await button('Ljust').waitFor()
        compare(
          'Mörkt läge överlever omladdning',
          await page.evaluate(() => document.documentElement.classList.contains('dark')),
          true,
        )
        await press(button('Ljust'))
        compare('Ljust läge väljs lokalt', await theme(), 'light')
        await press(button('System'))
        compare('Systemläge går att återställa', await theme(), 'system')
        for (const [lang, label, result] of [
          ['en', 'Engelska', 'Swedish'],
          ['sv', 'Swedish', 'Engelska'],
        ]) {
          const prefix = lang === 'en' ? 'Dator engelska' : 'Mobil svenska'
          await mobile(lang === 'sv')
          await observed(
            prefix + ' sparar språk',
            locale,
            'POST',
            () => press(button(label)),
            (r) => [r.http, r.json?.data?.locale === lang],
            [200, true],
          )
          compare(prefix + ' visar bytt språk före omladdning', await shown(button(result), 9500), true)
          compare(prefix + ' html har rätt språk', (await field('html').getAttribute('lang')) === lang, true)
          compare(
            prefix + ' har rätt språk och bolag i SQL',
            count(
              'user_preferences where ' +
                mine +
                " and locale='" +
                lang +
                "' and active_company_id='" +
                company +
                "'",
            ),
            1,
          )
          compare(
            prefix + ' sparar språkinställning i webbläsaren',
            await page.evaluate((l) => document.cookie.split('; ').includes('nordklart-locale=' + l), lang),
            true,
          )
          await reload()
          compare(prefix + ' finns kvar efter omladdning', await shown(button(result)), true)
          compare(prefix + ' kontovyn ryms utan sidscroll', await widthOK(), true)
          if (lang === 'en') {
            await go('/kpi')
            compare(
              'Nyckeltal översätter rubrik och knapp efter språkbyte',
              (await shown(button('Customize'))) &&
                (await page.getByRole('heading', { name: 'KPIs', exact: true }).isVisible()),
              true,
            )
            await go('/settings/account')
          }
        }
        await check(
          'Ej tillgängligt språk ger valideringsfel',
          locale,
          'POST',
          { locale: 'fi' },
          (r) => r.http,
          400,
        )
        compare(
          'Valideringsfel lämnar svenska oförändrat i SQL',
          count('user_preferences where ' + mine + " and locale='sv'"),
          1,
        )
      })

      await part('Företagsuppgifter, ångra och ladda om', async () => {
        await mobile(true)
        await go('/settings/account')
        const select = page.getByRole('combobox', { name: 'Inställningar' })
        await press(select)
        await press(page.getByRole('option', { name: 'Företag', exact: true }))
        compare('Mobilmenyn öppnar företagsinställningar', await at('/settings/company'), true)
        const name = field('#company_name'),
          city = field('#city')
        await name.waitFor()
        compare(
          'Organisationsnummer är låst efter avslutad introduktion',
          await field('#org_number').isDisabled(),
          true,
        )
        compare('Företagsuppgifter ryms på mobil', await widthOK(), true)
        const before = await name.inputValue()
        await name.fill('Avbruten ändring')
        await reload()
        compare('Omladdning slänger osparat företagsnamn', (await name.inputValue()) === before, true)
        const newName = 'Lab ÅÄÖ',
          newCity = 'Testö'
        await name.fill(newName)
        await city.fill(newCity)
        const saveButton = field('form:has(#company_name) button[type=submit]')
        await observed(
          'Mobil sparar namn och ort i eget bolag',
          '/api/settings',
          'PUT',
          () => press(saveButton),
          (r) => [r.http, r.json?.data?.company_name === newName, r.json?.data?.city === newCity],
          [200, true, true],
        )
        await check(
          'Namn, ort och oförändrat organisationsnummer i API',
          '/api/settings',
          'GET',
          undefined,
          (r) => [
            r.json?.data?.company_name === newName,
            r.json?.data?.city === newCity,
            r.json?.data?.org_number === org,
          ],
          [true, true, true],
        )
        compare(
          'Namn och ort i SQL',
          count('company_settings where ' + where + " and company_name='Lab ÅÄÖ' and city='Testö'"),
          1,
        )
        await mobile(false)
        await reload()
        compare(
          'Dator visar sparat namn och ort efter omladdning',
          [(await name.inputValue()) === newName, (await city.inputValue()) === newCity],
          [true, true],
        )
        await name.fill(before)
        await city.fill('')
        await observed(
          'Återställ företagets namn och ort på dator',
          '/api/settings',
          'PUT',
          () => press(saveButton),
          (r) => [r.http, r.json?.data?.company_name === before, !r.json?.data?.city],
          [200, true, true],
        )
        compare(
          'SQL visar återställd företagsprofil',
          count(
            'company_settings where ' +
              where +
              " and company_name='Lab Introduktion' and coalesce(city,'')=''",
          ),
          1,
        )
        // Reads only the local snapshot table, no lookup or sync.
        await check(
          'Lokalt bolagsregister har ingen sparad ögonblicksbild',
          '/api/company-registry/bolagsverket/snapshot',
          'GET',
          undefined,
          (r) => [r.http, r.json?.snapshot === null],
          [200, true],
        )
        if (count('company_settings where ' + where + ' and logo_url is null') === 1) {
          await check(
            'Borttagning av redan tom logotyp är idempotent',
            '/api/settings/logo',
            'DELETE',
            undefined,
            (r) => [r.http, r.json?.data?.logo_url === null],
            [200, true],
          )
          compare(
            'SQL visar fortsatt tom logotyp',
            count('company_settings where ' + where + ' and logo_url is null'),
            1,
          )
        }
      })
      await part('Automationsinställningar och validering', async () => {
        await mobile(false)
        await go('/settings/account')
        const settingsNav = page.getByRole('navigation', { name: 'Inställningar' })
        await press(settingsNav.getByRole('link', { name: 'Automation', exact: true }))
        compare('Datorns meny öppnar automation', await at('/settings/automation'), true)
        const auto = field('#min-auto'),
          suggest = field('#min-suggest'),
          amount = field('#max-amount')
        const save = button('Spara inställningar')
        const formState = async () => [
          Number(await auto.inputValue()),
          Number(await suggest.inputValue()),
          (await amount.inputValue()) === '' ? null : Number(await amount.inputValue()),
        ]
        const apiState = (r) => [
          r.json?.data?.min_auto_confidence,
          r.json?.data?.min_suggestion_confidence,
          r.json?.data?.max_auto_book_amount,
        ]
        const table = 'company_automation_settings where ' + where
        const get = await check('Standardläge för det nya bolaget', automation, 'GET', undefined, apiState, [
          0.95,
          0.7,
          null,
        ])
        compare('Standardvärden visas på dator', await formState(), [95, 70, null])
        const initial = count(table)
        const automationForm = auto.locator(
          'xpath=ancestor::div[.//*[@aria-label="Kundfakturor"] and .//*[@id="max-amount"]][1]',
        )
        const flags = automationForm.getByRole('switch')
        compare(
          'Sex tillåtelseval har tillgängliga namn',
          await automationForm.getByRole('switch', { name: /\S/ }).count(),
          6,
        )
        for (let i = 0; i < 6; i++) {
          const flag = flags.nth(i),
            state = await flag.getAttribute('aria-checked')
          await press(flag)
          const toggled = state !== (await flag.getAttribute('aria-checked'))
          await press(flag)
          compare(
            'Växla och ångra tillåtelse ' + (i + 1),
            toggled && state === (await flag.getAttribute('aria-checked')),
            true,
          )
        }
        const modes = automationForm.getByRole('combobox')
        compare('Fyra automationslägen kan väljas', await modes.count(), 4)
        for (let i = 0; i < 4; i++) {
          const mode = modes.nth(i)
          await press(mode)
          await press(page.getByRole('option', { name: 'Av', exact: true }))
          compare('Stäng av läge ' + (i + 1), await mode.innerText().then((s) => s.trim() === 'Av'), true)
        }
        await auto.click()
        await auto.press('Control+a')
        await auto.pressSequentially('89', { delay: 50 })
        compare('Ange tröskeln 89 med siffertangenter', Number(await auto.inputValue()), 89)
        await auto.fill('90')
        await suggest.fill('93')
        await observed(
          'Högre förslagströskel än bokningströskel avvisas',
          automation,
          'PUT',
          () => press(save),
          (r) => r.http,
          400,
        )
        compare(
          'Begripligt tröskelfel i vyn',
          await shown(page.getByText(/^Tröskeln för förslag kan inte/).first()),
          true,
        )
        compare('SQL är orörd efter felaktiga trösklar', count(table), initial)
        await suggest.fill('75')
        await amount.fill('123.45')
        await observed(
          'Dator sparar nya gränser och avstängda lägen',
          automation,
          'PUT',
          () => press(save),
          (r) => [r.http, r.json?.data?.success],
          [200, true],
        )
        compare(
          'Återkoppling efter sparning',
          await shown(page.getByText('Automationsinställningarna sparades', { exact: true }).first()),
          true,
        )
        compare(
          'SQL visar båda trösklarna, belopp med ören och fyra avstängda lägen',
          count(
            table +
              " and min_auto_confidence=0.90 and min_suggestion_confidence=0.75 and max_auto_book_amount=123.45 and bank_transaction_mode='off' and invoice_payment_matching_mode='off' and supplier_invoice_matching_mode='off' and bank_import_after_sync_mode='off'",
          ),
          1,
        )
        await check(
          'API läser tillbaka gränser med ören',
          automation,
          'GET',
          undefined,
          apiState,
          [0.9, 0.75, 123.45],
        )
        await mobile(true)
        await reload()
        compare('Mobil återser ändringarna efter omladdning', await formState(), [90, 75, 123.45])
        compare('Automationsvyn ryms utan sidscroll', await widthOK(), true)
        await amount.fill('')
        await observed('Mobil tar bort beloppsgränsen', automation, 'PUT', () => press(save))
        compare('SQL visar ingen gräns efter rensning', count(table + ' and max_auto_book_amount is null'), 1)
        if (get?.json?.data && get.http === 200) {
          await check(
            'Återställ ursprungliga inställningar',
            automation,
            'PUT',
            get.json.data,
            (r) => r.http,
            200,
          )
          await reload()
          compare('Mobil visar återställda inställningar', await formState(), [95, 70, null])
          await check(
            'Varje ursprungligt värde finns kvar',
            automation,
            'GET',
            undefined,
            (r) =>
              Object.keys(get.json.data).filter(
                (k) => k !== 'defaults' && get.json.data[k] !== r.json?.data?.[k],
              ).length,
            0,
          )
        }
        compare('Inga verifikationer skapades i det nya bolaget', count('journal_entries where ' + where), 0)
      })

      await part('Resterande startkort utan ansökningar eller bankanslutningar', async () => {
        for (const [name, title, route, mob] of [
          ['Bankautomation', 'Automatisera med bank', '/bank-automation', false],
          ['Bankgiro', 'Bankgiro eller Autogiro', '/payments/bankgiro', true],
        ]) {
          await mobile(mob)
          await go('/onboarding')
          await observed(
            name + ' öppnar lokal informationssida',
            choose,
            'POST',
            () => press(button(new RegExp('^' + title))),
            (r) => [r.http, r.json?.data?.next_href?.startsWith(route)],
            [200, true],
          )
          compare(name + ' startkort leder rätt', await at(route), true)
          if (mob) {
            const start = page.getByRole('link', { name: 'Påbörja ansökan', exact: true })
            if (await shown(start)) {
              await press(start)
              compare(
                'Bankgiro länkar lokalt till formuläret',
                (await shown(field('#bankgiro-application-form'))) &&
                  new URL(page.url()).hash === '#bankgiro-application-form',
                true,
              )
            }
          }
          await go('/onboarding/workspace')
          const open = button(mob ? 'Öppna Bankgiro' : 'Fortsätt till bankautomation')
          await observed(name + ' slutför introduktionen utan att ansöka', complete, 'POST', () =>
            press(open),
          )
          await page
            .waitForURL((u) => u.pathname !== '/onboarding/workspace', {
              waitUntil: 'commit',
              timeout: 15000,
            })
            .catch(() => {})
          const target = new URL(page.url()).pathname
          compare(
            name + ' sammanfattning öppnar den utlovade sidan',
            target === '/app' ? 'Översikt' : target === route ? name : 'Övrig',
            name,
          )
        }
        compare(
          'SQL visar inga bankkopplingar eller Bankgiroansökningar',
          [count('bank_connections where ' + where), count('bankgiro_applications where ' + where)],
          [0, 0],
        )
        compare(
          'Alla tre introduktioner slutförda i egna sessioner',
          count(sessions + " and status='completed' and progress_percent=100"),
          3,
        )
      })
      await part('Lokalt skapande av ett andra testbolag', async () => {
        if (process.env.NEXT_PUBLIC_BANKID_ENABLED === 'true')
          return blocked('Skapa andra bolaget', 'BankID får inte användas')
        const second = syntheticOrg()
        if (count("companies where org_number='" + second + "'")) throw Error('Fresh fixture required')
        await mobile(false)
        await go('/onboarding?add=company')
        const next = button('Fortsätt')
        await press(button(/^Aktiebolag/))
        await press(next)
        await field('#company_name').fill('Lab Andra')
        await field('#org_number').fill('16' + second)
        await press(next)
        await field('#f_skatt').waitFor()
        await press(next)
        await press(field('#vat_registered'))
        await field('#vat_number').waitFor()
        await press(page.getByRole('combobox'))
        await press(page.getByRole('option', { name: 'Kvartal', exact: true }))
        const value = await field('#vat_number').inputValue()
        compare('Automatisk momsuppgift följer svensk standard före skapande', value.length, 14)
        localCreation = true
        try {
          await press(next)
          compare('Vanlig bolagsguide avslutas med översikten', await at('/app', 19000), true)
        } finally {
          localCreation = false
        }
        const ownSecond =
          "company_id in (select id from companies where created_by='" +
          owner +
          "' and org_number='" +
          second +
          "')"
        compare(
          'SQL visar exakt ett nytt eget bolag med normaliserat organisationsnummer',
          count('company_members where ' + mine + ' and ' + ownSecond),
          1,
        )
        if (count('company_members where ' + mine + ' and ' + ownSecond) !== 1) return
        compare(
          'Längd på lagrat momsnummer i SQL',
          Number(sql('select length(vat_number) from company_settings where ' + ownSecond)),
          14,
        )
        compare(
          'SQL har rätt momsperiod, bolagsnummer och slutförd guide',
          count(
            'company_settings where ' +
              ownSecond +
              " and moms_period='quarterly' and org_number='" +
              second +
              "' and onboarding_complete",
          ),
          1,
        )
        compare(
          'Ny arbetsyta får ett räkenskapsår, kontoplan och noll verifikationer',
          [
            count('fiscal_periods where ' + ownSecond),
            count('chart_of_accounts where ' + ownSecond) > 0,
            count('journal_entries where ' + ownSecond),
          ],
          [1, true, 0],
        )
        await check(
          'API läser nytt bolag med korrekt momsnummer',
          '/api/settings',
          'GET',
          undefined,
          (r) => [
            r.http,
            r.json?.data?.org_number === second,
            r.json?.data?.vat_number === 'SE' + second + '01',
          ],
          [200, true, true],
        )
        await go('/settings/tax')
        if (await shown(field('#vat_number')))
          compare(
            'Skatteinställningar visar rätt momsnummer efter bolagsbyte',
            (await field('#vat_number').inputValue()) === 'SE' + second + '01',
            true,
          )
        compare(
          'Första bolagets uppgifter oförändrade efter bytet',
          count(
            'company_settings where ' +
              where +
              " and org_number='" +
              org +
              "' and company_name='Lab Introduktion'",
          ),
          1,
        )

        const vatNumber = field('#vat_number')
        const saveTax = field('form:has(#vat_number) button[type=submit]')
        const original = await observed(
          'Spara om skatteformuläret från guiden utan ändringar',
          '/api/settings',
          'PUT',
          () => press(saveTax),
        )
        if (original?.http === 400)
          compare(
            'Det förifyllda värdet avvisas som ogiltigt momsnummer',
            JSON.stringify(original.json).includes('SE följt av 12 siffror'),
            true,
          )
        await vatNumber.fill('SE' + second + '01')
        const corrected = await observed(
          'Rätta momsnumret och spara i skatteinställningar',
          '/api/settings',
          'PUT',
          () => press(saveTax),
          (r) => [r.http, r.json?.data?.vat_number === 'SE' + second + '01'],
          [200, true],
        )
        await reload()
        compare(
          'Korrekt nummer efter omladdning och i SQL',
          [
            (await vatNumber.inputValue()) === 'SE' + second + '01',
            count('company_settings where ' + ownSecond + " and vat_number='SE" + second + "01'"),
          ],
          [true, 1],
        )
        if (corrected?.http === 500) {
          compare(
            'Felmeddelandet pekar på kolumnen för preliminärskatt',
            String(corrected.json?.error).includes('preliminary_tax_monthly'),
            true,
          )
          compare(
            'Databasen innehåller kolumnen för preliminärskatt',
            count(
              "information_schema.columns where table_schema='public' and table_name='company_settings' and column_name='preliminary_tax_monthly'",
            ),
            1,
          )
          await check(
            'Enbart formulärets tomma preliminärskatt kan sparas',
            '/api/settings',
            'PUT',
            { preliminary_tax_monthly: null },
            (r) => r.http,
            200,
          )
          await check(
            'Rätta enbart momsnummer genom API utan preliminärskatt',
            '/api/settings',
            'PUT',
            { vat_number: 'SE' + second + '01' },
            (r) => [r.http, r.json?.data?.vat_number === 'SE' + second + '01'],
            [200, true],
          )
          await reload()
          compare(
            'Efter isolerad korrigering visar vy och SQL rätt momsnummer',
            [
              (await vatNumber.inputValue()) === 'SE' + second + '01',
              count('company_settings where ' + ownSecond + " and vat_number='SE" + second + "01'"),
            ],
            [true, 1],
          )
        }
      })
      await part('Byta tillbaka till första bolaget', async () => {
        await mobile(false)
        await go('/settings/account')
        const toggle = field('button[aria-haspopup=listbox]:visible').filter({ hasText: 'Lab Andra' }).first()
        await press(toggle)
        const first = page.getByRole('option', { name: 'Lab Introduktion', exact: true })
        compare(
          'Företagsväxlaren visar båda testbolagen',
          await page.getByRole('option', { name: /Lab (Andra|Introduktion)/ }).count(),
          2,
        )
        await page.keyboard.press('Escape')
        compare(
          'Escape stänger bolagslistan utan att byta bolag',
          !(await first.isVisible()) && (await toggle.isVisible()),
          true,
        )
        await press(toggle)
        await press(first)
        // Keep observing the final address if overlapping hard navigations cancel each other.
        for (let i = 0; i < 50 && new URL(page.url()).pathname !== '/app'; i++) await page.waitForTimeout(200)
        const dest = new URL(page.url()).pathname
        compare(
          'Byt bolag går till översikten',
          dest === '/app' ? 'Översikt' : dest === '/settings/account' ? 'Konto' : 'Annan vy',
          'Översikt',
        )
        compare(
          'SQL visar att första bolaget är aktivt igen',
          count('user_preferences where ' + mine + " and active_company_id='" + company + "'"),
          1,
        )
      })
      await part('Spara tangentbordsinmatad gräns', async () => {
        const active = await check(
          'Aktivt bolag efter bytet i separat API-session',
          '/api/company/current',
          'GET',
          undefined,
          (r) => r.json?.companyId === company,
          true,
        )
        if (active?.json?.companyId !== company) return
        await mobile(false)
        await go('/settings/automation')
        const current = await check('Aktuella trösklar inför tangentbordsprov', automation)
        const auto = field('#min-auto')
        await auto.click()
        await auto.press('Control+a')
        await auto.pressSequentially('89', { delay: 80 })
        await observed('Spara efter att ha skrivit 89 från tangentbordet', automation, 'PUT', () =>
          press(button('Spara inställningar')),
        )
        compare(
          'SQL lagrar den inskrivna tröskeln på 89 procent',
          Number(sql('select min_auto_confidence * 100 from company_automation_settings where ' + where)),
          89,
        )
        await check(
          'API läser den inskrivna tröskeln på 89 procent',
          automation,
          'GET',
          undefined,
          (r) => r.json?.data?.min_auto_confidence,
          0.89,
        )
        await reload()
        compare('Automationsvyn visar 89 procent efter omladdning', Number(await auto.inputValue()), 89)
        if (current?.json?.data)
          await check('Återställ tröskeln efter tangentbordsprovet', automation, 'PUT', current.json.data)
        compare(
          'SQL visar återställd gräns och noll verifikationer',
          [
            count('company_automation_settings where ' + where + ' and min_auto_confidence=0.95'),
            count('journal_entries where ' + where),
          ],
          [1, 0],
        )
      })
    } finally {
      await browser.close()
    }
  },
  actor,
)
