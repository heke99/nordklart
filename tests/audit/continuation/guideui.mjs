// Disposable Next with tests/audit/continuation/offline.mjs loaded, no remote model.
// Everything is synthetic, including the fresh local company data used by the guide.
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright'
import { makeK2 } from './k2lab.mjs'
import { suite, sql, origin } from './suite.mjs'
if (
  process.env.ANTHROPIC_API_KEY ||
  process.env.AI_BEDROCK_USE_INSTANCE_ROLE === 'true' ||
  (process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY)
)
  throw Error('Requires offline app')
const fresh = () => makeK2('labassist', '556093')
const normal = await fresh(),
  demo = await fresh()
const { company, owner } = normal
const base = '/api/agent/',
  stream = base + 'onboarding/stream',
  profile = base + 'profile',
  verify = profile + '/verify',
  memory = base + 'memory',
  invoke = base + 'invoke',
  chats = base + 'conversations',
  guide = '/onboarding/agent'
const count = (f, table, cond = 'true') =>
  Number(sql('select count(*) from ' + table + ' where ' + f.where + ' and ' + cond))
const messages = (f) =>
  Number(
    sql(
      'select count(*) from agent_messages where conversation_id in (select id from agent_conversations where ' +
        f.where +
        ')',
    ),
  )
const rows = (f) => [
  count(f, 'agent_profiles'),
  count(f, 'agent_conversations'),
  messages(f),
  count(f, 'agent_memory'),
]
if ([...rows(normal), ...rows(demo)].some(Boolean)) throw Error('Requires unused lab data')
const tic = {
  statuses: [],
  sniCodes: [{ code: '00000', name: 'Labverksamhet' }],
  address: { city: 'Provstad' },
  purpose: 'Syntetisk lokal testverksamhet',
  registration: { fTax: true, payroll: false },
}
sql(
  "begin;update companies set tic_snapshot='" +
    JSON.stringify(tic) +
    "',tic_snapshot_fetched_at=now() where id='" +
    company +
    "' and created_by='" +
    owner +
    "';update company_settings set is_sandbox=true where " +
    demo.where +
    ';commit;',
)
const data = (r) => r?.json?.data
const http = (r) => r.http
const offline = (r) => [r.http, r.json?.error?.code, /inte aktiverad/.test(JSON.stringify(r.json))]
const disabled = [503, 'NOT_IMPLEMENTED', true]
const createChat = (f, id, title, preview) =>
  sql(
    "insert into agent_conversations(id,user_id,company_id,intent_id,title,last_message_at,last_message_preview) values('" +
      id +
      "','" +
      f.owner +
      "','" +
      f.company +
      "','general.help','" +
      title +
      "',now(),'" +
      preview +
      "')",
  )
const gone = async (el, timeout = 4300) =>
  el
    .first()
    .waitFor({ state: 'hidden', timeout })
    .then(
      () => true,
      () => false,
    )
const shown = async (el, timeout = 4800) =>
  el
    .first()
    .waitFor({ state: 'visible', timeout })
    .then(
      () => true,
      () => false,
    )
const at = (p, route, timeout = 11000) =>
  p
    .waitForURL((u) => u.pathname === route, { waitUntil: 'commit', timeout })
    .then(
      () => true,
      () => false,
    )
const press = (el) => (el.page().viewportSize().width <= 500 ? el.tap() : el.click())
const btn = (root, name) => root.getByRole('button', { name, exact: typeof name === 'string' })
const txt = (root, label) => root.getByText(label, { exact: true })
const mobile = (p, small) =>
  p.setViewportSize(small ? { width: 390, height: 844 } : { width: 1440, height: 940 })
const fits = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)
const go = async (p, path) => {
  await p.goto(origin + path, { waitUntil: 'domcontentloaded' })
  await p.waitForTimeout(330)
}
const reload = async (p) => {
  await p.reload({ waitUntil: 'domcontentloaded' })
  await p.waitForTimeout(280)
}
await suite(
  'guideui',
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
    const dry = await check(
      'Förhandsgranska profil när leverantör saknas',
      base + 'composer',
      'POST',
      { dry_run: true },
      offline,
      disabled,
    )
    if (dry?.http !== 503) return blocked('Lokal reservväg', 'Kräver avstängd leverantör')
    await check(
      'Ny chatt ger begripligt besked utan leverantör',
      invoke,
      'POST',
      { intent_id: 'general.help', user_message: 'Hur öppnar jag hjälpen?' },
      offline,
      disabled,
    )
    compare('SQL inga nya dialoger eller profiler vid avstängda tjänster', rows(normal), [0, 0, 0, 0])
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
    const part = async (label, work) => {
      try {
        await work()
      } catch (e) {
        console.log(label, e.name, e.stack?.match(/guideui\.mjs:\d+/)?.[0])
        blocked(label, e.name)
      }
    }
    try {
      let modelRequests = 0
      const launch = async (f, to) => {
        const c = await browser.newContext({
          locale: 'sv-SE',
          timezoneId: 'Europe/Stockholm',
          viewport: { width: 1440, height: 940 },
          hasTouch: true,
          serviceWorkers: 'block',
          reducedMotion: 'reduce',
          proxy: { server: 'http://127.0.0.1:9', bypass: '127.0.0.1' },
        })
        await c.route('**/*', (route) => {
          const req = route.request(),
            u = new URL(req.url())
          if (![origin, process.env.NEXT_PUBLIC_SUPABASE_URL].includes(u.origin)) return route.abort()
          if (
            u.origin === origin &&
            /^\/api\/(?:extensions\/ext|company-registry|public|bank|billing|cron|platform|ai|auth\/signup(?!-draft\/claim))/.test(
              u.pathname,
            )
          )
            return route.abort()
          if (u.origin === origin && [invoke, base + 'composer'].includes(u.pathname)) {
            modelRequests++
            return route.abort()
          }
          if (
            u.origin === origin &&
            u.pathname === stream &&
            (f !== normal || req.postDataJSON().company_id !== company)
          )
            return route.abort()
          return route.continue()
        })
        const p = await c.newPage()
        p.setDefaultTimeout(7500)
        p.setDefaultNavigationTimeout(32000)
        await p.goto(origin + '/login?next=' + to, { waitUntil: 'domcontentloaded' })
        await p.locator('[name=email]').fill(f.actor + '@audit.example.org')
        await p.locator('[name=password]').fill(process.env.NKPW)
        await p.locator('form button[type=submit]').last().click()
        if (!(await at(p, to, 31000))) throw Error('Lab access unavailable')
        return p
      }
      // A single click can create multiple requests. Listen to all before the gesture.
      const watch = (p, endpoint, method) => {
        const start = performance.now()
        return p
          .waitForResponse((r) => new URL(r.url()).pathname === endpoint && r.request().method() === method, {
            timeout: 11200,
          })
          .then(async (res) => {
            const isStream = endpoint === stream && res.status() === 200
            const json = isStream ? null : await res.json().catch(() => null)
            return { http: res.status(), json, ms: Math.round(performance.now() - start) }
          })
          .catch(() => null)
      }
      const record = (pending, label, endpoint, method, extract = http, expected = 200) =>
        check(label, endpoint, method, undefined, extract, expected, async () => {
          const r = await pending
          if (!r) throw Error('Missing local response')
          return r
        })
      const observed = async (p, label, endpoint, method, click, extract = http, expected = 200) => {
        const pending = watch(p, endpoint, method)
        await click()
        return record(pending, label, endpoint, method, extract, expected)
      }
      await part('Ordinarie guide', async () => {
        const p = await launch(normal, '/app')
        const entry = p.locator('a[href="/onboarding/agent"]').first()
        const name = p.locator('#agent-display-name'),
          avatars = btn(p, /^Välj avatar /)
        const next = btn(p, 'Nästa'),
          back = btn(p, 'Tillbaka'),
          summary = btn(p, 'Redigera profil'),
          seed = p.locator('#seed-memory')
        const meet = btn(p, /^Möt /),
          savedSummary = 'Lokal guide för provverksamhet'
        const raw = 'Lokal testanteckning om rutiner'
        const info = (key) =>
          p
            .locator('dl dt')
            .filter({ hasText: new RegExp('^' + key + '$') })
            .locator('xpath=..')
        const activeAvatar = () =>
          avatars.evaluateAll((els) => els.findIndex((e) => e.classList.contains('ring-2')))
        const fields = [
          ['Form', 'AB prov'],
          ['Säte', 'Provlund'],
          ['Räkenskapsår', 'Januari till december'],
          ['Moms', 'Kvartal'],
          ['F-skatt', 'Aktivt prov'],
          ['Anställda', '2'],
        ]
        try {
          const offered = await shown(entry, 18000)
          compare(
            'Dashboard erbjuder inte en otillgänglig assistent utan förklaring',
            offered && !/avstängd|inte aktiverad|ej tillgänglig/i.test(await entry.innerText()),
            false,
          )
          await p.route(origin + stream, (r) => r.abort('failed'), { times: 1 })
          if (offered) await press(entry)
          else await go(p, guide)
          compare('Öppna assistentguiden', await at(p, guide), true)
          const retry = btn(p, 'Försök igen')
          compare('Avbruten start visar omförsök', await shown(retry, 12000), true)
          compare('Avbrott före start skriver ingen profil', count(normal, 'agent_profiles'), 0)
          await observed(p, 'Starta om guiden efter simulerat nätavbrott', stream, 'POST', () => press(retry))
          await name.waitFor()
          const events = (r) =>
            r.bytes
              .toString()
              .trim()
              .split('\n')
              .map((l) => JSON.parse(l))
          const result = await check(
            'Skapa om obekräftad profil med lokala reservval',
            stream,
            'POST',
            { company_id: company },
            (r) => [
              r.http,
              ...['tic', 'select', 'narrative', 'finalize'].map(
                (step) => events(r).find((e) => e.step === step && e.status !== 'in_progress')?.status,
              ),
            ],
            [200, 'success', 'fallback', 'fallback', 'success'],
            async () => {
              const start = performance.now()
              const res = await p.request.post(origin + stream, {
                headers: { origin },
                data: { company_id: company },
                maxRedirects: 0,
              })
              return {
                http: res.status(),
                bytes: await res.body(),
                ms: Math.round(performance.now() - start),
              }
            },
          )
          const initial = events(result).find((e) => e.step === 'finalize')?.profile
          compare(
            'Profil som skickas i strömmen hör till rätt företag',
            initial?.company_id === company,
            true,
          )
          compare(
            'SQL en obekräftad profil med sammanfattning',
            count(normal, 'agent_profiles', 'verified_at is null and length(profile_summary)>0'),
            1,
          )
          compare(
            'SQL reservprofil tillskrivs ingen körd AI-modell',
            count(normal, 'agent_profiles', "composer_model ilike '%claude%'"),
            0,
          )
          await name.waitFor()
          compare('Första steget låser tillbakaknappen', await back.isDisabled(), true)
          compare('Åtta avataralternativ', await avatars.count(), 8)
          let valid = 0
          for (let i = 0; i < (await avatars.count()); i++) {
            await press(avatars.nth(i))
            if ((await activeAvatar()) === i) valid++
          }
          compare('Valmarkering följer alla åtta klick', valid, 8)
          compare(
            'Vald avatar markeras även för hjälpmedel',
            await p
              .locator(
                '[aria-label^="Välj avatar "]:is([aria-pressed=true],[aria-checked=true],[aria-selected=true])',
              )
              .count(),
            1,
          )
          await name.fill('Lab Uggla')
          compare('Förhandsvisning följer ifyllt namn', await shown(txt(p, 'Fråga Lab Uggla')), true)
          await press(next)
          await summary.waitFor()
          compare(
            'Guiden lovar ingen intervju när AI är avstängd',
            await p.getByText(/kort intervju/).count(),
            0,
          )
          const originalSkills = await btn(p, /^Ta bort /).count()
          compare(
            'Guiden visar samma antal kunskaper som API',
            originalSkills,
            [...initial.horizontal_atoms, ...initial.vertical_atoms, ...initial.modifier_atoms].length,
          )
          if (originalSkills > 0) {
            await press(btn(p, /^Ta bort /).first())
            compare('Ta bort exakt en kunskap', await btn(p, /^Ta bort /).count(), originalSkills - 1)
          }
          await press(summary)
          const textarea = p.locator('textarea:not(#seed-memory)')
          await textarea.fill(savedSummary)
          await textarea.press('Tab')
          compare('Redigerad sammanfattning visas efter fokusbyte', await shown(txt(p, savedSummary)), true)
          let named = 0
          for (const [key, val] of fields) {
            const row = info(key),
              input = row.locator('input')
            await press(btn(row, 'Redigera ' + key))
            if (await row.getByRole('textbox', { name: /\S/ }).count()) named++
            await input.fill(val)
            await input.press('Enter')
            compare('Ändra ' + key + ' och bekräfta med Enter', await shown(txt(row, val)), true)
          }
          compare('Samtliga sex ändringsfält har namn för hjälpmedel', named, 6)
          await seed.fill(raw)
          await mobile(p, true)
          await press(back)
          compare(
            'Mobil Tillbaka bevarar namn och valt alternativ',
            [(await name.inputValue()) === 'Lab Uggla', await activeAvatar()],
            [true, 7],
          )
          await press(next)
          compare(
            'Mobil Nästa bevarar stad och anteckning',
            [await shown(txt(info('Säte'), 'Provlund')), (await seed.inputValue()) === raw],
            [true, true],
          )
          compare('Redigerade uppgifter ryms på 390 px', await fits(p), true)
          compare(
            'SQL innan bekräftelse har inga manuella ändringar',
            count(normal, 'agent_profiles', 'display_name is null and verified_at is null'),
            1,
          )
          // Long but ordinary prose. /memory has a 2,000-character contract, the text area has no limit.
          await seed.fill('Lab anteckning. '.repeat(130))
          const long = await seed.inputValue()
          compare(
            'Användaren varnas eller stoppas över minnesgränsen',
            long.length <= 2000 || (await p.getByText(/2000|2 000|för lång/i).count()) > 0,
            true,
          )
          const patch = watch(p, profile, 'PATCH'),
            note = watch(p, memory, 'POST'),
            stamp = watch(p, verify, 'POST')
          await press(meet)
          await record(
            patch,
            'Spara redigerad profil från mobil',
            profile,
            'PATCH',
            (r) => [
              r.http,
              data(r)?.field_overrides?.city?.value === 'Provlund',
              data(r)?.profile_summary === savedSummary,
            ],
            [200, true, true],
          )
          await record(note, 'För lång anteckning nekas av API', memory, 'POST', http, 400)
          await record(
            stamp,
            'Bekräftelse efter nekat minne',
            verify,
            'POST',
            (r) => [r.http, data(r)?.verified_by_user_id === owner],
            [200, true],
          )
          compare('SQL inget ogiltigt minne har sparats', count(normal, 'agent_memory'), 0)
          compare(
            'SQL verifiering inväntar rättelse av misslyckad anteckning',
            count(normal, 'agent_profiles', 'verified_at is not null'),
            0,
          )
          const dashboard = await at(p, '/app', 11500)
          compare(
            'Meddela användaren före övergång om anteckningen inte sparades',
            (await p.getByText(/kunde inte spara|för lång|anteckningen sparades inte/i).count()) > 0,
            true,
          )
          compare(
            'Den utlovade intervjun öppnas eller får en förklaring',
            !dashboard || (await p.getByText(/inte aktiverad|assistenten är avstängd/i).count()) > 0,
            true,
          )
          compare(
            'Inga meddelanden eller chattar startades',
            [count(normal, 'agent_conversations'), messages(normal)],
            [0, 0],
          )
          const expected = await check(
            'Hämta sparad profil',
            profile,
            'GET',
            undefined,
            (r) => [
              r.http,
              data(r)?.display_name === 'Lab Uggla',
              data(r)?.avatar_id === 'notionists-8',
              Object.keys(data(r)?.field_overrides || {}).length,
            ],
            [200, true, true, 6],
          )
          compare(
            'SQL rätt profilnamn, avatar och säte sparades',
            count(
              normal,
              'agent_profiles',
              "display_name='Lab Uggla' and avatar_id='notionists-8' and field_overrides#>>'{city,value}'='Provlund'",
            ),
            1,
          )
          await go(p, guide)
          await name.waitFor()
          compare('Vid återbesök laddas sparat namn', (await name.inputValue()) === 'Lab Uggla', true)
          compare('Vid återbesök laddas sparad avatar', await activeAvatar(), 7)
          await press(next)
          compare('Vid återbesök laddas sparad sammanfattning', await shown(txt(p, savedSummary)), true)
          compare(
            'Vid återbesök laddas alla sex manuella korrigeringar',
            (await Promise.all(fields.map(async ([k, v]) => txt(info(k), v).count()))).reduce(
              (a, b) => a + b,
              0,
            ),
            6,
          )
          compare(
            'Vid återbesök visas sparade kunskaper',
            await btn(p, /^Ta bort /).count(),
            ['horizontal_atoms', 'vertical_atoms', 'modifier_atoms']
              .map((key) => data(expected)?.[key]?.length ?? 0)
              .reduce((a, b) => a + b, 0),
          )
          await press(back)
          await press(avatars.nth(1))
          await press(next)
          await seed.fill(raw)
          await p.route(origin + verify, (r) => r.abort('failed'), { times: 1 })
          const edit = watch(p, profile, 'PATCH'),
            first = watch(p, memory, 'POST')
          await press(meet)
          await record(edit, 'Välj en annan avatar vid återbesök', profile, 'PATCH')
          await record(first, 'Ny giltig anteckning före lokalt avbrott', memory, 'POST')
          compare('Avbruten verifiering ger användaren nytt försök', await shown(meet), true)
          compare(
            'Nytt avatarval lämnar tidigare sparat namn intakt',
            [
              count(normal, 'agent_profiles', 'display_name is null'),
              count(normal, 'agent_profiles', "avatar_id='notionists-2'"),
            ],
            [0, 1],
          )
          compare(
            'SQL en anteckning skrevs innan verifieringssvaret kom',
            count(normal, 'agent_memory', "source_ref='onboarding_seed'"),
            1,
          )
          await observed(p, 'Gör om bekräftelse från samma steg efter avbrottet', verify, 'POST', () =>
            press(meet),
          )
          compare(
            'Samma anteckning sparas en gång vid omförsök',
            count(normal, 'agent_memory', "source_ref='onboarding_seed' and content='" + raw + "'"),
            1,
          )
        } finally {
          await p.context().close()
        }
      })

      await part('Ordinarie chattlänkar utan leverantör', async () => {
        const id = randomUUID()
        createChat(normal, id, 'Lab Resa', 'Lokal sammanfattning')
        const p = await launch(normal, '/salary')
        try {
          for (const [route, title, small] of [
            ['/chat', 'startsida', false],
            ['/chat/new', 'ny konversation', false],
            ['/chat/intake', 'intervju', true],
            ['/chat/' + id, 'sparad konversation', true],
          ]) {
            await mobile(p, small)
            await go(p, route)
            compare('Utan leverantör återgår ' + title + ' till översikten', await at(p, '/app', 4600), true)
          }
          await check(
            'Försök fortsätta egen chatt får samma besked',
            invoke,
            'POST',
            { intent_id: 'general.help', conversation_id: id, user_message: 'Hjälp med bokföring' },
            offline,
            disabled,
          )
          compare(
            'SQL ingen ny konversation eller nytt meddelande',
            [count(normal, 'agent_conversations'), messages(normal)],
            [1, 0],
          )
        } finally {
          await p.context().close()
        }
      })
      await part('Sandlådans chattknappar', async () => {
        const first = randomUUID(),
          second = randomUUID(),
          third = randomUUID()
        for (const [id, title, preview] of [
          [first, 'Provsamtal Alfa', 'Utgift'],
          [second, 'Provsamtal Beta', 'Momsruta'],
          [third, 'Provsamtal Gamma', 'Ränta'],
        ])
          createChat(demo, id, title, preview)
        const p = await launch(demo, '/salary')
        const show = btn(p, 'Visa konversationer'),
          hide = btn(p, 'Dölj konversationer'),
          create = btn(p, /^\+ Ny$/)
        const link = (id) => p.locator('a[href="/chat/' + id + '"]')
        const state = (id, sqlCondition) =>
          count(demo, 'agent_conversations', "id='" + id + "' and " + sqlCondition)
        const search = p.getByPlaceholder('Sök…', { exact: true })
        const side = p.getByRole('dialog', { name: /Fråga/ })
        const preview = txt(p, 'Förhandsvisning i sandlådan')
        const names = () => [first, second, third].map((id) => link(id).count())
        const open = async () => {
          if (await shown(show, 650)) await press(show)
          await search.waitFor()
        }
        const cta = async (button, how, label) => {
          await press(button)
          compare(
            label + ' visar förhandsvisning',
            await shown(txt(side, 'Förhandsvisning i sandlådan')),
            true,
          )
          compare(label + ' saknar aktivt chattfält', await side.locator('textarea').count(), 0)
          if (how === 'esc') await p.keyboard.press('Escape')
          else await press(btn(side, 'Stäng'))
          compare(label + ' går att stänga', await gone(side), true)
        }
        const patch = (label, id, button, key, value) =>
          observed(
            p,
            label,
            chats + '/' + id,
            'PATCH',
            () => press(btn(link(id), button)),
            (r) => [r.http, data(r)?.[key]],
            [200, value],
          )
        try {
          await go(p, '/chat')
          await show.waitFor({ timeout: 13500 })
          compare(
            'Sandlådans översikt förklarar begränsningen',
            await shown(txt(p, 'Avstängd i sandlådan')),
            true,
          )
          compare(
            'SQL separat sandlådeprofil finns',
            count(demo, 'agent_profiles', 'verified_at is not null'),
            1,
          )
          await cta(btn(p, 'Ny konversation'), 'esc', 'Ny från smal sidomeny')
          await open()
          compare('Visa alla samtal i listan', await Promise.all(names()), [1, 1, 1])
          await reload(p)
          compare('Öppen sidomeny bevaras vid omladdning', await shown(search), true)
          await press(hide)
          compare('Dölj konversationerna', await shown(show), true)
          await reload(p)
          compare('Hopfälld sidomeny bevaras', await shown(show), true)
          await open()
          await cta(create, 'close', 'Ny från utfälld sidomeny')
          compare(
            'Sökfältet har tillgängligt namn',
            (await p.getByRole('textbox', { name: /Sök/i }).count()) > 0,
            true,
          )
          await search.fill('aLfA')
          compare('Sökning på titel oavsett skiftläge', await Promise.all(names()), [1, 0, 0])
          await search.fill('Momsruta')
          compare('Sökning på förhandsvisning', await Promise.all(names()), [0, 1, 0])
          await search.fill('okänd sökterm')
          compare('Synlig återkoppling vid noll träffar', await shown(txt(p, 'Inga träffar.')), true)
          await press(btn(p, 'Rensa sökning'))
          compare('Rensa sökningen återställer listan', await Promise.all(names()), [1, 1, 1])
          await patch('Fäst konversation på dator', first, 'Fäst konversation', 'pinned', true)
          compare(
            'SQL och lista visar fäst samtal',
            [state(first, 'pinned'), await shown(txt(p, 'Fästade'))],
            [1, true],
          )
          await reload(p)
          compare(
            'Fäst samtal bevaras efter omladdning',
            await shown(btn(link(first), 'Avfäst konversation')),
            true,
          )
          await press(link(first))
          compare(
            'Öppna sparad konversation på dator',
            [await at(p, '/chat/' + first), await shown(preview)],
            [true, true],
          )
          await press(link(second))
          compare(
            'Byt samtal genom sidolistan',
            await shown(p.getByRole('heading', { name: 'Provsamtal Beta' })),
            true,
          )
          await patch('Arkivera öppet samtal på dator', second, 'Arkivera konversation', 'archived', true)
          compare(
            'Arkivering av öppet samtal går tillbaka till listan',
            [await at(p, '/chat'), state(second, 'archived'), await gone(link(second))],
            [true, 1, true],
          )
          await mobile(p, true)
          await reload(p)
          await search.waitFor()
          compare('Mobil listar återstående två samtal', await Promise.all(names()), [1, 0, 1])
          compare('Mobilens samtalslista ryms på 390 px', await fits(p), true)
          await cta(create, 'close', 'Mobil Ny')
          await patch('Avfäst på mobilen', first, 'Avfäst konversation', 'pinned', false)
          compare(
            'SQL avfäst och ingen post i fästad grupp',
            [state(first, 'not pinned'), await gone(txt(p, 'Fästade'))],
            [1, true],
          )
          await press(link(third))
          const back = p.getByRole('link', { name: 'Tillbaka till konversationer' })
          compare(
            'Mobil öppnar samtal och döljer listan',
            [await at(p, '/chat/' + third), await shown(back), await gone(search)],
            [true, true, true],
          )
          await press(back)
          compare(
            'Tillbaka till samtalen från mobil',
            [await at(p, '/chat'), await shown(search)],
            [true, true],
          )
          // Interrupted PATCH calls are local UI failure simulations, never counted as real API replies.
          await p.route(origin + chats + '/' + third, (r) => r.abort('failed'), { times: 1 })
          await press(btn(link(third), 'Fäst konversation'))
          await p.waitForTimeout(430)
          compare(
            'Lokalt nätavbrott vid fästning återställer markeringen',
            [state(third, 'not pinned'), await btn(link(third), 'Avfäst konversation').count()],
            [1, 0],
          )
          await reload(p)
          compare(
            'Omladdning visar korrekt avfäst samtal',
            await shown(btn(link(third), 'Fäst konversation')),
            true,
          )
          await p.route(origin + chats + '/' + third, (r) => r.abort('failed'), { times: 1 })
          await press(btn(link(third), 'Arkivera konversation'))
          await p.waitForTimeout(430)
          compare(
            'Lokalt nätavbrott vid arkivering behåller raden',
            [state(third, 'not archived'), await link(third).count()],
            [1, 1],
          )
          await reload(p)
          compare('Raden finns kvar efter omladdning', await shown(link(third)), true)
          await patch(
            'Arkivera från mobilen efter avbrottet',
            third,
            'Arkivera konversation',
            'archived',
            true,
          )
          compare(
            'SQL ett aktivt och två arkiverade samtal',
            [
              count(demo, 'agent_conversations', 'not archived'),
              count(demo, 'agent_conversations', 'archived'),
            ],
            [1, 2],
          )
          for (const [target, label] of [
            ['/chat/new', 'ny konversation'],
            ['/chat/intake', 'intervju'],
          ]) {
            await go(p, target)
            compare('Mobil sandlåda visar förhandsvisning för ' + label, await shown(preview), true)
            compare('Mobil tillbaka till listan från ' + label, await back.count(), 1)
            compare('Ingen aktiv textruta för ' + label, await p.locator('textarea:visible').count(), 0)
          }
          compare(
            'Inga nya meddelanden eller konversationer i sandlådan',
            [messages(demo), count(demo, 'agent_conversations')],
            [0, 3],
          )
        } finally {
          await p.context().close()
        }
      })
      compare('Inga webbläsaranrop till AI', modelRequests, 0)
    } finally {
      await browser.close()
    }
  },
  normal.actor,
)
