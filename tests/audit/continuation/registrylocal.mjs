// Local offline app. No external provider, health/diagnostics or registration.
// Synthetic UI fixtures are marked explicitly. All recorded HTTP rows are real responses.
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright'
import { suite, origin, sql } from './suite.mjs'
import { makeK2 } from './k2lab.mjs'
if (Object.keys(process.env).some((k) => k.startsWith('BOLAGSVERKET_') && process.env[k]))
  throw Error('Offline provider required')
const { actor, owner, company, where } = await makeK2('labregistry', '556090')
const index = Number(actor.slice('labregistry'.length))
const synthetic = (i) => {
  const digits = '556090' + String(700 + i).padStart(3, '0')
  const sum = [...digits].reduce((n, x, i) => {
    const a = Number(x) * (i % 2 === 0 ? 2 : 1)
    return n + (a > 9 ? a - 9 : a)
  }, 0)
  return digits + ((10 - (sum % 10)) % 10)
}
const org = synthetic(index),
  second = synthetic(index + 100)
const formatted = org.slice(0, 6) + '-' + org.slice(6)
const count = (q) => Number(sql('select count(*) from ' + q))
if (!/^\d{10}$/.test(org) || count("companies where org_number in ('" + org + "','" + second + "')"))
  throw Error('Use fresh local data')
sql(
  "begin;update companies set org_number='" +
    org +
    "' where id='" +
    company +
    "' and created_by='" +
    owner +
    "';update company_settings set org_number='" +
    org +
    "',company_name='Lab bokslut',address_line1='Labgatan 1',postal_code='11111',city='Labstad',onboarding_complete=true where " +
    where +
    ';commit;',
)
const base = '/api/company-registry/',
  provider = base + 'bolagsverket/',
  sync = provider + 'sync',
  snapshot = provider + 'snapshot',
  lookup = base + 'lookup',
  docs = provider + 'documents',
  pub = '/api/public/company-lookup'
const pagePath = '/settings/company'
const settings = () =>
  sql(
    'select json_build_array(company_name,org_number,address_line1,postal_code,city,accounting_method,moms_period,f_skatt) from company_settings where ' +
      where,
  )
const events = (condition = 'true') =>
  count(
    'company_registry_sync_events where ' +
      where +
      " and requested_by_user_id='" +
      owner +
      "' and " +
      condition,
  )
const snapshots = () => count('company_registry_snapshots where ' + where)
const status = (r) => r.http
const offline = (r) => [
  r.http,
  r.json?.available,
  r.json?.found,
  r.json?.status,
  /manuellt/.test(r.json?.message),
]
const unavailable = [200, false, false, 'provider_unavailable', true]
const before = settings()
const entry = {
  id: randomUUID(),
  organization_number: org,
  lookup_status: 'verified',
  retrieved_at: '2026-03-16T12:00:00Z',
  normalized_data: {
    company_name: 'Lab Register',
    legal_form: 'Aktiebolag',
    address_line1: 'Provvägen 2',
    postal_code: '22222',
    city: 'Provstad',
    business_description: 'Syntetisk provverksamhet',
    sni_codes: [{ code: '00000', name: 'Provkod' }],
  },
}
const diff = [
  ['company_name', 'Företagsnamn', 'Lab bokslut'],
  ['address_line1', 'Adress', 'Labgatan 1'],
  ['postal_code', 'Postnummer', '11111'],
  ['city', 'Ort', 'Labstad'],
].map(([field, labelSv, currentValue]) => ({
  field,
  labelSv,
  currentValue,
  registryValue: entry.normalized_data[field],
}))
await suite(
  'registrylocal',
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
    await check(
      'Ingen registerkopia vid start',
      snapshot,
      'GET',
      undefined,
      (r) => [r.http, r.json?.snapshot],
      [200, null],
    )
    await check(
      'Avvisa ofullständigt nummer lokalt',
      lookup,
      'POST',
      { organizationNumber: '556' },
      status,
      400,
    )
    await check(
      'Inloggad sökning hänvisar till manuell ifyllnad',
      lookup,
      'POST',
      { organizationNumber: formatted },
      offline,
      unavailable,
    )
    await check(
      'Omförsök med tolv siffror ger samma reservväg',
      lookup,
      'POST',
      { organizationNumber: '16' + org },
      offline,
      unavailable,
    )
    await check(
      'Dokumentlista för eget provbolag visar ej tillgänglig',
      docs,
      'POST',
      { organizationNumber: org },
      (r) => [r.http, r.json?.available, Array.isArray(r.json?.documents)],
      [200, false, false],
    )
    compare(
      'Sökning och listning gör inga skrivningar',
      [events(), snapshots(), settings() === before],
      [0, 0, true],
    )
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
    const part = async (label, work) => {
      try {
        await work()
      } catch (e) {
        console.log(label, e.name, e.stack?.match(/registrylocal\.mjs:\d+/)?.[0])
        blocked(label, e.name)
      }
    }
    try {
      let publicCalls = 0,
        stopped = 0
      async function launch(small) {
        const context = await browser.newContext({
          locale: 'sv-SE',
          timezoneId: 'Europe/Stockholm',
          viewport: { width: small ? 390 : 1440, height: small ? 844 : 940 },
          hasTouch: true,
          serviceWorkers: 'block',
          reducedMotion: 'reduce',
          proxy: { server: 'http://127.0.0.1:9', bypass: '127.0.0.1' },
        })
        await context.route('**/*', (route) => {
          const req = route.request(),
            u = new URL(req.url())
          if (small && req.method() === 'POST' && u.pathname !== pub) {
            stopped++
            return route.abort()
          }
          if (![origin, process.env.NEXT_PUBLIC_SUPABASE_URL].includes(u.origin)) return route.abort()
          if (
            u.origin === origin &&
            /^\/api\/(?:extensions\/ext|agent|bank|billing|cron|platform|ai|auth\/signup(?!-draft\/claim))/.test(
              u.pathname,
            )
          )
            return route.abort()
          if (
            u.origin === origin &&
            u.pathname.startsWith(base) &&
            ![sync, snapshot, lookup].includes(u.pathname)
          )
            return route.abort()
          if (u.origin === origin && u.pathname.startsWith('/api/public/') && req.method() === 'POST') {
            if (u.pathname !== pub || ![org, second].includes(req.postDataJSON().organizationNumber)) {
              stopped++
              return route.abort()
            }
            publicCalls++
          }
          return route.continue()
        })
        const p = await context.newPage()
        p.setDefaultTimeout(5800)
        p.setDefaultNavigationTimeout(31000)
        return p
      }
      const btn = (p, name) => p.getByRole('button', { name, exact: typeof name === 'string' })
      const press = (el) => (el.page().viewportSize().width < 500 ? el.tap() : el.click())
      const shown = (el, timeout = 3200) =>
        el
          .first()
          .waitFor({ state: 'visible', timeout })
          .then(
            () => true,
            () => false,
          )
      const observed = (p, label, endpoint, method, click, extract = status, expected = 200) =>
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
      const p = await launch(false)
      await p.goto(origin + '/login?next=' + pagePath, { waitUntil: 'domcontentloaded' })
      await p.locator('[name=email]').fill(actor + '@audit.example.org')
      await p.locator('[name=password]').fill(process.env.NKPW)
      await p.locator('form button[type=submit]').last().click()
      await p.waitForURL((u) => u.pathname === pagePath, { waitUntil: 'commit', timeout: 30000 })
      const refresh = btn(p, 'Uppdatera från Bolagsverket'),
        apply = btn(p, 'Använd registeruppgifter')
      const city = p.locator('#city')
      const error = p.getByText('Bolagsverket kunde inte uppdateras', { exact: true })
      const empty = p.getByText(/Inga registeruppgifter har sparats ännu/)
      const reload = async () => {
        await p.reload({ waitUntil: 'domcontentloaded' })
        await refresh.waitFor({ timeout: 15000 })
      }
      const trigger = (name, action = refresh) =>
        observed(
          p,
          name,
          sync,
          'POST',
          () => press(action),
          (r) => [r.http, r.json?.code, /kunde inte nås/.test(r.json?.error)],
          [503, 'not_configured', true],
        )
      await part('Registerkontroll på dator', async () => {
        await refresh.waitFor({ timeout: 18000 })
        compare(
          'Tomt register och ingen import före jämförelse',
          [await shown(empty), await apply.count()],
          [true, 0],
        )
        compare(
          'Registrerat provnummer korrekt och låst',
          [
            (await p.locator('#org_number').inputValue()) === org,
            await p.locator('#org_number').isDisabled(),
          ],
          [true, true],
        )
        await city.fill('Egen provort')
        await trigger('Uppdatera vid saknad anslutning')
        compare('Felmeddelande syns vid uppdatering', await shown(error), true)
        compare('Utkast till ort finns kvar efter felet', (await city.inputValue()) === 'Egen provort', true)
        compare(
          'Kan försöka igen men inte importera',
          [await refresh.isEnabled(), await apply.count()],
          [true, 0],
        )
        compare(
          'SQL misslyckad synk utan ändrade uppgifter',
          [
            events("status='unavailable' and not applied_safe_fields and error_message is not null"),
            snapshots(),
            settings() === before,
          ],
          [1, 0, true],
        )
        await trigger('Försök uppdatera en gång till')
        compare(
          'SQL två försök och inga ändrade registervärden',
          [events(), snapshots(), settings() === before],
          [2, 0, true],
        )
        await reload()
        compare('Osparad ort försvinner vid omladdning', (await city.inputValue()) === 'Labstad', true)
      })
      // Simulate older locally saved registry data, using a distinct name and address.
      sql(
        "insert into company_registry_snapshots(id,company_id,provider,organization_number,lookup_status,normalized_data,retrieved_at) values('" +
          entry.id +
          "','" +
          company +
          "','bolagsverket','" +
          org +
          "','verified','" +
          JSON.stringify(entry.normalized_data) +
          "','" +
          entry.retrieved_at +
          "')",
      )
      await check(
        'Sparad registerkopia läses med rätt tillhörighet',
        snapshot,
        'GET',
        undefined,
        (r) => [
          r.http,
          r.json?.snapshot?.id === entry.id,
          r.json?.snapshot?.lookup_status,
          r.json?.snapshot?.normalized_data?.sni_codes?.length,
        ],
        [200, true, 'verified', 1],
      )
      await part('Tidigare sparade uppgifter på mobil', async () => {
        await p.setViewportSize({ width: 390, height: 844 })
        await reload()
        compare(
          'Sparad kopia visar namn, status och SNI',
          [
            await shown(p.getByText('Lab Register', { exact: true })),
            await shown(p.getByText('Verifierad', { exact: true })),
            await shown(p.getByText('Provkod', { exact: true })),
          ],
          [true, true, true],
        )
        compare(
          'Åtkomst till hela mobilvyn utan horisontell skroll',
          await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
          true,
        )
        await trigger('Mobil uppdatering med tidigare sparad kopia')
        compare(
          'Tidigare namn och hämtdatum visas efter felet',
          [
            await shown(error),
            await shown(p.getByText('Lab Register', { exact: true })),
            await shown(p.getByText(/^Senast hämtad/)),
          ],
          [true, true, true],
        )
        compare(
          'SQL bevarar registerkopia och företag vid fel',
          [snapshots(), settings() === before],
          [1, true],
        )
        await p.route(origin + snapshot, (r) => r.abort('aborted'), { times: 1 })
        await reload()
        compare('Avbruten läsning påstår inte att registerkopian saknas', await empty.count(), 0)
        compare(
          'Avbruten läsning ger förklaring med möjlighet till omförsök',
          (await p.getByText(/kunde inte läsa|kunde inte laddas|försök igen/i).count()) > 0,
          true,
        )
        compare('SQL registerkopia finns kvar trots avbruten läsning', snapshots(), 1)
        await reload()
        compare(
          'Nytt sidbesök visar sparad registerkopia igen',
          await shown(p.getByText('Lab Register', { exact: true })),
          true,
        )
      })

      await part('Jämförelse med simulerad förhandsvisning', async () => {
        await reload()
        // Only the UI preview is synthetic. Apply goes to the ordinary local sync API.
        const preview = async () => {
          await p.route(
            origin + sync,
            async (r) => {
              if (r.request().postDataJSON().applySafeFields !== false) return r.abort()
              await new Promise((resolve) => setTimeout(resolve, 350))
              await r.fulfill({
                json: { snapshot: entry, normalized: entry.normalized_data, diff, updatedSettings: null },
              })
            },
            { times: 1 },
          )
          await press(refresh)
          compare(
            'Simulerad jämförelse spärrar fler tryck under hämtning',
            await btn(p, 'Hämtar…').first().isDisabled(),
            true,
          )
          await apply.waitFor()
        }
        const n = events()
        await preview()
        compare(
          'Simulerad jämförelse visar fyra ändringar',
          await p
            .locator('dl dt')
            .filter({ hasText: /^(Företagsnamn|Adress|Postnummer|Ort)$/ })
            .count(),
          4,
        )
        compare(
          'Förhandsvisning ändrar inte formuläret eller SQL',
          [(await city.inputValue()) === 'Labstad', settings() === before, events() === n],
          [true, true, true],
        )
        await reload()
        compare(
          'Lämna jämförelsen utan att importera',
          [await apply.count(), settings() === before, events() === n],
          [0, true, true],
        )
        await preview()
        await trigger('Importknappen efter simulerad jämförelse hanterar bruten anslutning', apply)
        compare(
          'Importfel visas och omförsök är möjligt',
          [await shown(error), await apply.isEnabled()],
          [true, true],
        )
        compare(
          'Importförsök ändrar inte företag eller registrerad kopia',
          [settings() === before, snapshots()],
          [true, 1],
        )
        compare(
          'SQL misslyckad import är inte markerad som genomförd',
          events("status='unavailable' and applied_safe_fields"),
          0,
        )
        await trigger('Omförsök med importknappen', apply)
        compare('Två misslyckade importförsök ändrar inget', [events() - n, settings() === before], [2, true])
        compare(
          'SQL inget misslyckat försök redovisas med tillämpade fält',
          events("status<>'success' and applied_safe_fields"),
          0,
        )
        await reload()
        compare(
          'Efter omladdning visas ursprungliga inställningar',
          [(await city.inputValue()) === 'Labstad', await apply.count()],
          [true, 0],
        )
      })
      await part('Spara manuellt efter fel', async () => {
        await reload()
        const save = p.locator('form:has(#city) button[type=submit]')
        await city.fill('Egen provort')
        await observed(
          p,
          'Spara manuellt i eget provbolag',
          '/api/settings',
          'PUT',
          () => press(save),
          (r) => [r.http, r.json?.data?.city === 'Egen provort'],
          [200, true],
        )
        compare(
          'SQL manuell ort och orört organisationsnummer',
          count('company_settings where ' + where + " and org_number='" + org + "' and city='Egen provort'"),
          1,
        )
        await reload()
        compare('Manuell ort visas efter omladdning', (await city.inputValue()) === 'Egen provort', true)
        await city.fill('Labstad')
        await observed(
          p,
          'Återställ manuellt',
          '/api/settings',
          'PUT',
          () => press(save),
          (r) => [r.http, r.json?.data?.city === 'Labstad'],
          [200, true],
        )
        compare('Ursprungliga inställningar återställda', settings() === before, true)
      })
      await part('Öppet registreringsformulär utan att registrera', async () => {
        const q = await launch(true)
        await q.goto(origin + '/register', { waitUntil: 'domcontentloaded' })
        await press(btn(q, /^Aktiebolag/))
        const number = q.getByLabel('Organisationsnummer', { exact: true })
        const label = q.getByLabel('Företagsnamn', { exact: true })
        const addr = q.getByLabel('Adress', { exact: true })
        const place = q.getByLabel('Ort', { exact: true })
        const postcode = q.getByLabel('Postnummer', { exact: true })
        const filled = async () => [
          (await label.inputValue()) === 'Lab Register',
          (await addr.inputValue()) === 'Provvägen 2',
          (await place.inputValue()) === 'Provstad',
          (await postcode.inputValue()) === '22222',
        ]
        const state = q.getByText(/Bolagsverket kunde inte nås just nu/)
        await number.fill(formatted)
        await number.clear()
        await q.waitForTimeout(730)
        compare('Rensa numret omedelbart avbryter sökning', publicCalls, 0)
        await number.fill('556')
        compare(
          'Ofullständigt nummer ger lokal varning',
          await shown(q.getByText('Kontrollera organisationsnumret.', { exact: true })),
          true,
        )
        compare('Ofullständigt nummer skickas inte för uppslag', publicCalls, 0)
        await observed(
          q,
          'Registrering med lokalt otillgänglig leverantör',
          pub,
          'POST',
          () => number.fill(formatted),
          offline,
          unavailable,
        )
        compare('Mobil visar att uppgifter kan fyllas i manuellt', await shown(state), true)
        await label.fill('Manuell firma')
        await place.fill('Manuell ort')
        await observed(
          q,
          'Ny manuell sökning efter utebliven träff',
          pub,
          'POST',
          () => number.fill(org),
          offline,
          unavailable,
        )
        compare(
          'Manuella uppgifter finns kvar vid omförsök',
          [(await label.inputValue()) === 'Manuell firma', (await place.inputValue()) === 'Manuell ort'],
          [true, true],
        )
        await number.clear()
        await q.waitForTimeout(750)
        compare('Rensat nummer tar bort inaktuell feltext', await state.count(), 0)
        await q.setViewportSize({ width: 1440, height: 940 })
        await q.reload({ waitUntil: 'domcontentloaded' })
        await press(btn(q, /^Aktiebolag/))
        // One local, in-browser test response. The second number ends in a real
        // provider_unavailable response. No registration is submitted.
        const populate = async () => {
          await q.route(
            origin + pub,
            (r) =>
              r.fulfill({
                json: {
                  available: true,
                  found: true,
                  status: 'active',
                  company: {
                    organizationNumber: org,
                    companyName: 'Lab Register',
                    legalForm: 'aktiebolag',
                    registryStatus: 'active',
                    address: { street: 'Provvägen 2', postalCode: '22222', city: 'Provstad' },
                    sniCodes: entry.normalized_data.sni_codes,
                    retrievedAt: entry.retrieved_at,
                  },
                },
              }),
            { times: 1 },
          )
          await number.fill(org)
          await q.getByText('Uppgifter hämtades från Bolagsverket.', { exact: true }).waitFor()
          await q.waitForTimeout(130)
        }
        await populate()
        compare('Simulerad första träff fyller fyra uppgifter', await filled(), [true, true, true, true])
        await observed(
          q,
          'Byt till annat provnummer med otillgängligt register',
          pub,
          'POST',
          () => number.fill(second),
          offline,
          unavailable,
        )
        await state.waitFor()
        compare(
          'Efter simulerad träff försvinner tidigare resultatkort vid nummerbyte',
          await q.getByText('Lab Register', { exact: true }).count(),
          0,
        )
        compare('Efter simulerad träff rensas autofyllda uppgifter vid byte av bolag', await filled(), [
          false,
          false,
          false,
          false,
        ])
        await populate()
        await number.clear()
        await q.waitForTimeout(760)
        compare('Autofyllda fält rensas när sökningen avbryts efter simulerad träff', await filled(), [
          false,
          false,
          false,
          false,
        ])
        await press(q.getByRole('link', { name: 'Logga in', exact: true }).first())
        await q.waitForURL((u) => u.pathname === '/login', { waitUntil: 'commit' })
        compare('Lämna registreringen utan att skicka formuläret', stopped, 0)
      })
      compare('Ingen synk avslutades som lyckad offline', events("status='success'"), 0)
      compare(
        'Endast tidigare sparad kopia finns kvar',
        count(
          'company_registry_snapshots where ' +
            where +
            " and id='" +
            entry.id +
            "' and normalized_data->>'company_name'='Lab Register'",
        ),
        1,
      )
    } finally {
      await browser.close()
    }
  },
  actor,
)
