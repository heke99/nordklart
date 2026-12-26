// Disposable local company. Only the generic local storage endpoints of the installed TIC module.
// Never call the TIC provider. Use synthetic local cache and a browser-only test double.
// SQL inserts are local fixtures for independent GET, DELETE and rendering checks after a failed write.
import { isDeepStrictEqual as equal } from 'node:util'
import { chromium } from 'playwright'
import { suite, sql, origin, uuid } from './suite.mjs'
import { makeK2 } from './k2lab.mjs'
const { actor, owner, company, org, where } = await makeK2('labaddon', '556078')
const extension = 'general/tic'
const base = '/api/extensions/' + extension
const data = base + '/data',
  settings = base + '/settings'
const scope = `${where} and user_id='${owner}' and extension_id='${extension}'`
const profileKey = 'company_profile',
  second = 'company_profile_history',
  other = 'company-profile'
const read = (r) => r?.json?.data
const code = (r) => r.http
const conflict = (r) =>
  /no unique or exclusion constraint matching the ON CONFLICT specification/i.test(r.json?.error ?? '')
const url = (params) => data + '?' + new URLSearchParams(params)
const active = () =>
  sql(`select count(*) from user_preferences where user_id='${owner}' and active_company_id='${company}'`) ===
  '1'
const initial = { compact: false, showHistory: true, visibleSections: ['annual', 'status'], pageSize: 10 }
const patch = { compact: true, pageSize: 5 }
const fiscalYear = { startMonthDay: '01-01', endMonthDay: '12-31', description: null }
const report = (year, title, isInterimReport = false) => ({
  title,
  periodStart: year + '-01-01',
  periodEnd: year + '-12-31',
  arrivalDate: year + 1 + '-03-01',
  isInterimReport,
  isAudited: false,
  auditOpinion: null,
})
const profile = {
  companyId: 1,
  orgNumber: org,
  companyName: 'Tilläggsprov Lab',
  legalEntityType: 'Aktiebolag',
  activityStatus: 'active',
  registrationDate: 0,
  purpose: 'Syntetisk lokal provverksamhet',
  address: { street: 'Provgatan', postalCode: '00000', city: 'Provort' },
  registration: { fTax: true, vat: true, payroll: false },
  sector: null,
  employeeRange: null,
  turnoverRange: null,
  email: null,
  phone: null,
  sniCodes: [
    { code: '00000', name: 'Provområde' },
    { code: '00000', name: 'Provområde' },
  ],
  bankAccounts: [],
  beneficialOwners: [],
  financials: {
    periodStart: Date.UTC(2025, 0, 1) / 1000,
    periodEnd: Date.UTC(2025, 11, 31) / 1000,
    netSalesK: 723,
    operatingProfitK: -12,
    totalAssetsK: 315,
    numberOfEmployees: 0,
    operatingMargin: -1.7,
    netProfitMargin: null,
    equityAssetsRatio: 42.5,
  },
  financialReports: [
    report(2024, 'Provrapport A'),
    report(2025, 'Provrapport B'),
    report(2023, 'Provrapport Delår', true),
  ],
  fiscalYear,
  fiscalYearHistory: [fiscalYear],
  signatory: [],
  board: null,
  representatives: [],
  payrolls: [],
  statuses: [],
  fetchedAt: new Date().toISOString(),
}
const count = (extra = 'true') =>
  Number(sql(`select count(*) from extension_data where ${scope} and (${extra})`))
const val = (key) =>
  JSON.parse(sql(`select value from extension_data where ${scope} and key='${key}'`) || 'null')
const keys = [profileKey, second, other, 'settings']
function fixture(key, value) {
  if (!active() || !keys.includes(key) || count(`key='${key}'`)) throw Error('Fresh fixture required')
  const payload = JSON.stringify(value).replaceAll("'", "''")
  sql(
    `insert into extension_data(company_id,user_id,extension_id,key,value) values ('${company}','${owner}','${extension}','${key}','${payload}'::jsonb)`,
  )
}
const sorted = (rows) => rows?.map((x) => x.key).sort()
const success = (r) => [r.http, r.json?.success]
const object = (r) => [r.http, Array.isArray(read(r)) ? read(r).length : null]
const removed = (id) =>
  Number(
    sql(
      `select count(*) from audit_log where ${where} and table_name='extension_data' and record_id='${uuid(id)}' and actor_id='${owner}' and action='DELETE' and old_state->>'key'='${second}' and new_state is null`,
    ),
  )
if (
  !active() ||
  count() ||
  sql('select count(*) from webhook_endpoints') !== '0' ||
  sql('select count(*) from webhooks') !== '0'
)
  throw Error('Empty local lab required')
await suite(
  'addon',
  async ({ check, compare, blocked }) => {
    const get = (name, path, test, expect) => check(name, path, 'GET', undefined, test, expect)
    const post = (name, body, test, expect) => check(name, data, 'POST', body, test, expect)
    const update = (name, body, expect) =>
      check(name, settings, 'PATCH', body, (r) => [r.http, conflict(r), equal(read(r), expect)], [
        200,
        false,
        true,
      ])
    const del = (name, key) => check(name, url({ key }), 'DELETE', undefined, success, [200, true])
    const one = (name, key, value) =>
      get(
        name,
        url({ key }),
        (r) => [...object(r), read(r)?.[0]?.key === key, equal(read(r)?.[0]?.value, value)],
        [200, 1, true, true],
      )
    const save = (name, key, value) =>
      post(
        name,
        { key, value },
        (r) => [r.http, conflict(r), read(r)?.key === key, equal(read(r)?.value, value)],
        [200, false, true, true],
      )
    await get('Tomt bolag har ett tomt inställningsobjekt', settings, (r) => [r.http, equal(read(r), {})], [
      200,
      true,
    ])
    await get('Tomt bolag saknar lagrade tilläggsdata', data, object, [200, 0])
    await get('Saknad profil ger tomt urval', url({ key: profileKey }), object, [200, 0])
    await post('Nyckel krävs för att spara tilläggsdata', { value: { page: 1 } }, code, 400)
    await check('Nyckel krävs vid borttagning', data, 'DELETE', undefined, code, 400)
    compare('SQL avvisade åtgärder sparade inget', count(), 0)
    const targets = sql(
      "select string_agg(pg_get_constraintdef(oid),' ') from pg_constraint where conrelid='public.extension_data'::regclass and contype='u'",
    )
    compare(
      'SQL bekräftar unikt villkor för bolag, tillägg och nyckel',
      targets.includes('UNIQUE (company_id, extension_id, key)'),
      true,
    )
    compare(
      'SQL matchar konfliktmålet användare, tillägg och nyckel som båda API-anropen anger',
      targets.includes('UNIQUE (user_id, extension_id, key)'),
      true,
    )
    const saved = await update(
      'Spara nya inställningar genom PATCH, svar och konfliktdiagnos',
      initial,
      initial,
    )
    compare('SQL inställningarna finns efter första anropet', equal(val('settings'), initial), true)
    await get(
      'Återläsning efter första PATCH utan reservdata',
      settings,
      (r) => [r.http, equal(read(r), initial)],
      [200, true],
    )
    const uploaded = await save(
      'Spara syntetisk företagsprofil genom POST, svar och konfliktdiagnos',
      profileKey,
      profile,
    )
    compare('SQL profil finns efter första POST', equal(val(profileKey), profile), true)
    await one('Återläsning efter första POST utan reservdata', profileKey, profile)
    if (saved?.http !== 200 && !val('settings')) {
      fixture('settings', initial)
      compare('SQL egna reservinställningar för fortsatt ändringsprov', equal(val('settings'), initial), true)
    }
    if (uploaded?.http !== 200 && !val(profileKey)) {
      fixture(profileKey, profile)
      compare('SQL egen reservprofil för läsning och visningsprov', equal(val(profileKey), profile), true)
    }
    if (!val(profileKey) || !val('settings')) return blocked('Fortsatt läsning', 'Saknad förberedd provdata')
    const from = uploaded?.http === 200 ? 'API' : 'SQL'
    const via = saved?.http === 200 ? 'API' : 'SQL'
    await get(
      'Hämta förberedda inställningar från ' + via,
      settings,
      (r) => [r.http, equal(read(r), initial)],
      [200, true],
    )
    await one('Hämta förberedd användarprofil från ' + from, profileKey, profile)
    const merged = { ...initial, ...patch }
    const updated = await update(
      'Ändra två inställningar och bevara utelämnade fält från ' + via,
      patch,
      merged,
    )
    await get(
      'Efter partiell ändring ska nya och tidigare värden finnas samtidigt',
      settings,
      (r) => [
        r.http,
        read(r)?.compact,
        read(r)?.pageSize,
        read(r)?.showHistory,
        equal(read(r)?.visibleSections, initial.visibleSections),
      ],
      [200, true, 5, true, true],
    )
    compare(
      'SQL partiell ändring är beständig i en enda post',
      [count("key='settings'"), equal(val('settings'), merged)],
      [1, true],
    )
    if (updated?.http !== 200)
      compare(
        'SQL avvisad PATCH skadade inte ursprungliga inställningar',
        equal(val('settings'), initial),
        true,
      )
    const updatedProfile = { ...profile, purpose: 'Ny lokal provverksamhet' }
    const rewritten = await save(
      'Spara ändrad profil på samma nyckel från ' + from,
      profileKey,
      updatedProfile,
    )
    compare(
      'SQL samma profilnyckel uppdaterad utan dubblett',
      [count(`key='${profileKey}'`), equal(val(profileKey), updatedProfile)],
      [1, true],
    )
    if (rewritten?.http !== 200)
      compare(
        'SQL misslyckad omsparning bevarar hela tidigare profilen',
        equal(val(profileKey), profile),
        true,
      )
    const history = {
      year: 2024,
      display: { columns: ['Kostnad', 'Resultat'], balance: -45.25, notes: null },
    }
    const separate = { year: 2025, display: { columns: [], balance: 0, notes: 'Övrig' } }
    if (uploaded?.http === 200) {
      await save('Lagra egen historik', second, history)
      await save('Lagra separat egen visningspost', other, separate)
    } else {
      fixture(second, history)
      fixture(other, separate)
      compare('SQL två egna reservposter för filtrering och borttagning', count(), 4)
    }
    await get(
      'Alla förberedda nycklar går att hämta',
      data,
      (r) => [...object(r), equal(sorted(read(r)), [...keys].sort())],
      [200, 4, true],
    )
    await one('Exakt nyckel bevarar lista, negativa ören och null', second, history)
    await get(
      'Sökning med skiftlägesoberoende prefix',
      url({ prefix: 'COMPANY' }),
      (r) => [...object(r), equal(sorted(read(r)), [profileKey, second, other].sort())],
      [200, 3, true],
    )
    await get(
      'Bokstavligt prefix med understreck skiljer profil från nyckel med bindestreck',
      url({ prefix: profileKey }),
      (r) => [...object(r), read(r)?.some((x) => x.key === other)],
      [200, 2, false],
    )
    await get(
      'Exakt nyckel har företräde framför prefix',
      url({ prefix: 'settings', key: second }),
      (r) => [...object(r), equal(read(r)?.[0]?.value, history)],
      [200, 1, true],
    )
    await get('Okänt prefix ger inga träffar', url({ prefix: 'utebliven' }), object, [200, 0])
    await check(
      'Radering utan nyckel lämnar även ifylld lagring orörd',
      data,
      'DELETE',
      undefined,
      (r) => [r.http, count()],
      [400, 4],
    )
    const historyId = uuid(sql(`select id from extension_data where ${scope} and key='${second}'`))
    const beforeProfile = val(profileKey),
      beforeSettings = val('settings')
    await del('Radera endast egen förberedd historikpost från ' + from, second)
    await get('Borttagen nyckel saknas vid återläsning', url({ key: second }), object, [200, 0])
    compare(
      'SQL syskonpost, profil och inställningar oförändrade efter borttagning',
      [
        count(),
        equal(val(other), separate),
        equal(val(profileKey), beforeProfile),
        equal(val('settings'), beforeSettings),
      ],
      [3, true, true, true],
    )
    compare('SQL spårbar radering med rätt tidigare nyckel och aktör', removed(historyId), 1)
    await del('Upprepad radering ger samma slutläge', second)
    compare('SQL omförsöket skapade inte fler raderingshändelser', [count(), removed(historyId)], [3, 1])
    if (!beforeProfile) return blocked('Visningsprov', 'Kräver en lokal företagsprofil')
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
    let attempted = 0
    let stage = 'inloggning'
    try {
      const ctx = await browser.newContext({
        locale: 'sv-SE',
        timezoneId: 'Europe/Stockholm',
        viewport: { width: 1440, height: 910 },
        serviceWorkers: 'block',
        proxy: { server: 'http://127.0.0.1:9', bypass: '127.0.0.1' },
      })
      await ctx.route('**/*', (route) => {
        const req = route.request(),
          u = new URL(req.url())
        if (![origin, 'http://127.0.0.1:58431'].includes(u.origin)) return route.abort()
        if (u.pathname.startsWith('/api/extensions/ext/')) {
          if (u.pathname.includes('/tic/')) attempted++
          return route.abort()
        }
        if (
          (u.pathname.startsWith('/api/extensions/') && u.pathname !== data) ||
          u.pathname.startsWith('/api/currency/') ||
          u.pathname.startsWith('/api/vat/')
        )
          return route.abort()
        return route.continue()
      })
      const p = await ctx.newPage()
      p.setDefaultTimeout(7500)
      const details = '/extensions/' + extension,
        workspace = '/e/' + extension
      await p.goto(origin + '/login?next=' + details, { waitUntil: 'domcontentloaded' })
      await p.locator('[name=email]').fill(actor + '@audit.example.org')
      await p.locator('[name=password]').fill(process.env.NKPW)
      await p.locator('form button[type=submit]').last().click()
      await p.waitForURL((u) => u.pathname !== '/login', { waitUntil: 'commit', timeout: 17000 })
      stage = 'detaljvy'
      if (new URL(p.url()).pathname !== details)
        await p.goto(origin + details, { waitUntil: 'domcontentloaded' })
      const main = p.locator('main').last()
      const open = main.locator('a[href="' + workspace + '"]').first()
      const shown = await open
        .waitFor({ timeout: 5000 })
        .then(() => true)
        .catch(() => false)
      compare('Detaljvyn erbjuder länk till Bolagsuppgifter', shown, true)
      for (const mobile of [false, true]) {
        const device = mobile ? 'Mobil' : 'Dator'
        stage = device + ' visning'
        if (mobile) await p.setViewportSize({ width: 390, height: 844 })
        await check(
          device +
            (mobile ? ' omladdning' : shown ? ' klick på Öppna' : ' direktlänk') +
            ' läser förberedd profil från ' +
            from,
          data,
          'GET',
          undefined,
          (r) => [...object(r), read(r)?.some((x) => x.key === profileKey && equal(x.value, beforeProfile))],
          [200, 3, true],
          async () => {
            const t = performance.now()
            const [r] = await Promise.all([
              p.waitForResponse((r) => new URL(r.url()).pathname === data && r.request().method() === 'GET', {
                timeout: 12000,
              }),
              mobile
                ? p.reload({ waitUntil: 'domcontentloaded' })
                : shown
                  ? open.click()
                  : p.goto(origin + workspace, { waitUntil: 'domcontentloaded' }),
            ])
            return { http: r.status(), json: await r.json(), ms: Math.round(performance.now() - t) }
          },
        )
        await main.getByText(profile.companyName, { exact: true }).first().waitFor()
        const text = (await main.innerText()).normalize('NFC').replace(/\s+/g, ' ')
        const money = text.replace(/\s+/g, '').replaceAll('−', '-')
        compare(
          device + ' visar adress, verksamhet och den upprepade branschen bara en gång',
          [
            text.includes('Provort'),
            text.includes(beforeProfile.purpose),
            (text.match(/Provområde/g) ?? []).length,
          ],
          [true, true, 1],
        )
        compare(
          device + ' visar aktiva skatteregistreringar',
          [text.includes('F-skatt'), text.toLowerCase().includes('moms'), !text.includes('Arbetsgivare')],
          [true, true, true],
        )
        compare(
          device + ' tusental i kronor för omsättning, negativt resultat och tillgångar',
          [money.includes('723000kr'), money.includes('-12000kr'), money.includes('315000kr')],
          [true, true, true],
        )
        const titles = await main.locator('tbody tr').allInnerTexts()
        compare(
          device + ' årsrapporter i fallande ordning utan delår',
          [
            titles.length,
            titles[0]?.includes('Provrapport B'),
            titles[1]?.includes('Provrapport A'),
            text.includes('Provrapport Delår'),
          ],
          [2, true, true, false],
        )
        compare(
          device + ' ingen horisontell överbredd i hela dokumentet',
          await p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
          0,
        )
      }
      compare('Inga externa bolagsuppslag försöktes trots omladdning', attempted, 0)
      compare(
        'SQL efter visning, inga ändrade värden eller verifikationer',
        [
          count(),
          equal(val(profileKey), beforeProfile),
          equal(val('settings'), beforeSettings),
          Number(sql('select count(*) from journal_entries where ' + where)),
        ],
        [3, true, true, 0],
      )
      stage = 'simulerat uppslag i webbläsaren och lokal sparning'
      await del('Ta bort egen reservprofil inför visning utan sparad profil', profileKey)
      if (val(profileKey)) return blocked('Prov utan sparad profil', 'Profilen finns kvar')
      // A page-local response replaces the provider completely. No request goes to the provider route.
      // Only the module's actual save to the generic /data endpoint is counted in route coverage.
      let simulated = 0,
        unavailable = false
      await p.route(
        (u) => u.origin === origin && u.pathname === '/api/extensions/ext/tic/profile',
        (route) => {
          simulated++
          return route.fulfill(
            unavailable
              ? { status: 503, json: { error: 'Lokalt avbrottsprov' } }
              : { status: 200, json: { data: profile } },
          )
        },
      )
      const submit = async (name, action) =>
        check(
          name,
          data,
          'POST',
          undefined,
          (r) => [r.http, conflict(r), r.matches],
          [200, false, true],
          async () => {
            const t = performance.now()
            const [r] = await Promise.all([
              p.waitForResponse(
                (r) => new URL(r.url()).pathname === data && r.request().method() === 'POST',
                { timeout: 8500 },
              ),
              action(),
            ])
            return {
              http: r.status(),
              json: await r.json(),
              ms: Math.round(performance.now() - t),
              matches: equal(r.request().postDataJSON(), { key: profileKey, value: profile }),
            }
          },
        )
      const posted = await submit('UI första visning, simulerad profil och faktisk lokal sparning', () =>
        p.reload({ waitUntil: 'domcontentloaded' }),
      )
      await main.getByText(profile.companyName, { exact: true }).first().waitFor()
      compare('UI återger syntetiskt svar trots att leverantören är helt frånkopplad', simulated, 1)
      compare('SQL UI-profil finns efter simulering', equal(val(profileKey), profile), true)
      if (posted?.http === 500 && !val(profileKey)) {
        const warning = p
          .locator('[role="alert"],[role="status"],[data-sonner-toast],main')
          .filter({
            hasText: /kunde inte spara|misslyckades|inte sparad|ej sparad|oväntat fel|sparfel|osparad/i,
          })
          .first()
        compare(
          'UI markerar att visad profil inte gick att spara',
          await warning
            .waitFor({ timeout: 800 })
            .then(() => true)
            .catch(() => false),
          true,
        )
        unavailable = true
        await p.reload({ waitUntil: 'domcontentloaded' })
        const retry = main.getByRole('button', { name: 'Försök igen' })
        await retry.waitFor()
        compare(
          'UI ny hämtning vid omladdning efter misslyckad sparning, simulerat avbrott',
          [
            simulated,
            await main.getByText(profile.companyName, { exact: true }).count(),
            await main.getByText('Kunde inte hämta företagsprofil', { exact: true }).count(),
          ],
          [2, 0, 1],
        )
        unavailable = false
        await submit('UI klick Försök igen, simulerad återhämtning och faktisk lokal sparning', () =>
          retry.click(),
        )
        await main.getByText(profile.companyName, { exact: true }).first().waitFor()
        compare('UI återhämtning visar profil utan felvyn', [simulated, await retry.count()], [3, 0])
        compare('SQL profil finns efter omförsök', equal(val(profileKey), profile), true)
      }
    } catch (e) {
      blocked('Webbläsare ' + stage, e.name)
    } finally {
      await browser.close()
    }
    compare(
      'SQL övrig data oförändrad efter UI och inga verifikationer',
      [
        equal(val(other), separate),
        equal(val('settings'), beforeSettings),
        Number(sql('select count(*) from journal_entries where ' + where)),
      ],
      [true, true, 0],
    )
  },
  actor,
)
