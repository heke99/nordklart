// Local FAQ and persisted preferences. No model invocation, composer or message.
import { makeK2 } from './k2lab.mjs'
import { suite, sql, origin, uuid } from './suite.mjs'
import { launch } from '../ui/lab.mjs'
const { actor, owner, company, where } = await makeK2('labassistant', '556075')
const agent = '/api/agent/'
const memories = agent + 'memory',
  profile = agent + 'profile',
  chats = agent + 'conversations',
  faq = agent + 'faq'
const data = (r) => r?.json?.data
const n = (table, cond = 'true') =>
  Number(sql('select count(*) from ' + table + ' where ' + where + ' and ' + cond))
const invalid = (r) => r.http >= 400 && r.http < 500
await suite(
  'assistprefs',
  async ({ check, compare, blocked }) => {
    const get = (name, path, test, exp) => check(name, path, 'GET', undefined, test, exp)
    const post = (name, path, body, test, exp) => check(name, path, 'POST', body, test, exp)
    const patch = (name, path, body, test, exp) => check(name, path, 'PATCH', body, test, exp)
    const empty = n('agent_profiles') === 0
    await get('Ny användare kan se om profil saknas', profile, (r) => [r.http, data(r) === null], [
      200,
      empty,
    ])
    if (empty) {
      await patch(
        'Saknad profil före lokal uppsättning',
        profile,
        { display_name: 'Lokalt utkast' },
        invalid,
        true,
      )
      sql(
        "insert into agent_profiles(company_id,profile_summary) values('" +
          company +
          "','Lokal syntetisk testprofil')",
      )
    }
    const change = {
      display_name: 'Lab Röd',
      field_overrides: { activity: 'Testlager' },
      profile_summary: 'Lokala uppgifter',
    }
    await patch(
      'Spara namn, beskrivning och verksamhet',
      profile,
      change,
      (r) => [
        r.http,
        data(r)?.profile_summary === change.profile_summary,
        data(r)?.field_overrides?.activity?.value === 'Testlager',
      ],
      [200, true, true],
    )
    await patch(
      'Ändra en annan uppgift och behåll första',
      profile,
      { field_overrides: { staff: 4 } },
      (r) => [
        r.http,
        data(r)?.field_overrides?.activity?.value === 'Testlager',
        data(r)?.field_overrides?.staff?.value,
      ],
      [200, true, 4],
    )
    await get(
      'Läs det sparade namnet',
      profile,
      (r) => [r.http, data(r)?.display_name === change.display_name],
      [200, true],
    )
    await patch('Tomt namn ska avvisas', profile, { display_name: '' }, invalid, true)
    for (const i of [1, 2])
      await post(
        'Bekräfta lokal testprofil ' + i,
        profile + '/verify',
        {},
        (r) => [r.http, !!data(r)?.verified_at, data(r)?.verified_by_user_id === owner],
        [200, true, true],
      )
    compare(
      'SQL en bekräftad profil med rätt namn',
      n('agent_profiles', "verified_at is not null and display_name='Lab Röd'"),
      1,
    )
    await patch('Återställ till standardnamn', profile, { display_name: null }, (r) => r.http, 200)
    await get('Återläsning visar återställt namn', profile, (r) => data(r)?.display_name === null, true)
    await post('Blank minnespost utan innehåll nekas', memories, { content: '' }, invalid, true)
    await post('Mellanslag utan innehåll nekas', memories, { content: '    ' }, invalid, true)
    compare('SQL inga tomma minnesposter', n('agent_memory', 'length(trim(content))=0'), 0)
    const seed = await post(
      'Spara en lokal minnespost',
      memories,
      { content: 'Lab kontor', kind: 'preference' },
      (r) => [r.http, data(r)?.kind, data(r)?.is_active],
      [200, 'preference', true],
    )
    if (data(seed)?.id) {
      const id = uuid(data(seed).id)
      const target = memories + '/' + id
      await patch(
        'Fäst och uppdatera en minnespost',
        target,
        { is_pinned: true, content: 'Lab lokal' },
        (r) => [r.http, data(r)?.is_pinned, data(r)?.content === 'Lab lokal'],
        [200, true, true],
      )
      await get(
        'Typsökning och fäst först',
        memories + '?kind=preference&limit=1',
        (r) => [r.http, data(r)?.length, data(r)?.[0]?.id === id],
        [200, 1, true],
      )
      await patch('Dölj minnet', target, { is_active: false }, (r) => [r.http, data(r)?.is_active], [
        200,
        false,
      ])
      for (const show of [false, true])
        await get(
          'Visa dolda minnen ' + (show ? 'på' : 'av'),
          memories + '?include_dismissed=' + show,
          (r) => [r.http, data(r)?.some((a) => a.id === id)],
          [200, show],
        )
      await patch(
        'Återställ minne utan att fästa',
        target,
        { is_active: true, is_pinned: false },
        (r) => [r.http, data(r)?.is_active, data(r)?.is_pinned],
        [200, true, false],
      )
      compare(
        'SQL uppdaterat minne efter återställning',
        n('agent_memory', "id='" + id + "' and content='Lab lokal' and is_active and not is_pinned"),
        1,
      )
    } else blocked('Minnesprov', 'Kunde inte skapa lokal minnespost')
    const chat = uuid(
      sql(
        "insert into agent_conversations(user_id,company_id,intent_id,title) values('" +
          owner +
          "','" +
          company +
          "','general','Lab ärende') returning id",
      ),
    )
    const url = chats + '/' + chat
    await patch(
      'Spara titel och fäst',
      url,
      { title: 'Lab uppdaterat', pinned: true },
      (r) => [r.http, data(r)?.title === 'Lab uppdaterat', data(r)?.pinned],
      [200, true, true],
    )
    await get(
      'Separat detaljläsning på nytt',
      url,
      (r) => [r.http, data(r)?.conversation?.title === 'Lab uppdaterat', data(r)?.messages?.length],
      [200, true, 0],
    )
    for (const archived of [true, false]) {
      await patch(
        'Arkivering ' + (archived ? 'på' : 'av'),
        url,
        { archived },
        (r) => [r.http, data(r)?.archived],
        [200, archived],
      )
      for (const show of [true, false])
        await get(
          'Lista för ' + (show ? 'arkiv' : 'pågående'),
          chats + '?archived=' + show,
          (r) => [r.http, data(r)?.some((x) => x.id === chat)],
          [200, archived === show],
        )
    }
    compare(
      'SQL konversationen återställd med ändrad titel',
      n('agent_conversations', "id='" + chat + "' and pinned and not archived and title='Lab uppdaterat'"),
      1,
    )
    await patch('Tom ändring avvisas', url, {}, invalid, true)
    await get(
      'Lokala FAQ har indexerade svar',
      faq,
      (r) => [r.http, data(r)?.indexed_entries > 0, data(r)?.expected_entries === data(r)?.indexed_entries],
      [200, true, true],
    )
    const question = 'Hur kopplar jag banken?'
    await post(
      'Fråga från sökfältets hjälptext',
      faq,
      { question, limit: 1 },
      (r) => [r.http, data(r)?.matches?.length, !!data(r)?.matches?.[0]?.answer_sv, data(r)?.low_confidence],
      [200, 1, true, false],
    )
    await post('Orimligt kort fråga stoppas', faq, { question: 'a' }, invalid, true)
    await post(
      'Okänd fråga ger varning',
      faq,
      { question: 'xjuudobvyqaab' },
      (r) => [r.http, data(r)?.low_confidence],
      [200, true],
    )
    await get('Kompetenslistan kan hämtas', agent + 'skills', (r) => [r.http, Array.isArray(data(r))], [
      200,
      true,
    ])
    const b = await launch()
    try {
      for (const width of [1440, 390]) {
        const c = await b.newContext({
          locale: 'sv-SE',
          timezoneId: 'Europe/Stockholm',
          viewport: { width, height: width === 390 ? 844 : 900 },
          hasTouch: width === 390,
          serviceWorkers: 'block',
          reducedMotion: 'reduce',
          proxy: { server: 'http://127.0.0.1:9', bypass: '127.0.0.1' },
        })
        const p = await c.newPage()
        const text = 'Lab minne ' + width
        let step = 'Öppna inställningar'
        try {
          p.setDefaultTimeout(10500)
          p.setDefaultNavigationTimeout(55000)
          await p.goto(origin + '/login?next=/settings/assistant')
          await p.locator('[name=email]').fill(actor + '@audit.example.org')
          await p.locator('[name=password]').fill(process.env.NKPW)
          await p.locator('form button[type=submit]').last().click()
          await p.waitForURL((u) => u.pathname !== '/login', { waitUntil: 'domcontentloaded' })
          if (new URL(p.url()).pathname !== '/settings/assistant')
            await p.goto(origin + '/settings/assistant')
          const tab = (name) => p.getByRole('tab', { name, exact: true })
          const button = (name, root = p) => root.getByRole('button', { name, exact: true })
          const activate = (el) => (width === 390 ? el.tap() : el.click())
          const visible = async (label) =>
            p
              .getByRole('listitem')
              .getByText(label, { exact: true })
              .first()
              .waitFor({ timeout: 4000 })
              .then(
                () => true,
                () => false,
              )
          const verify = (label, actual, expected = true) => compare(width + ' ' + label, actual, expected)
          await tab('Minne').waitFor()
          verify('Rätt startflik', await tab('Minne').getAttribute('aria-selected'), 'true')
          step = 'Lägg till minne'
          await activate(button(step))
          const field = p.locator('textarea:visible').first()
          await field.fill(' ')
          verify('Tom text spärrar sparande', await button('Spara').isDisabled())
          await field.fill(text)
          await activate(button('Avbryt'))
          verify('Avbryt sparar inget', n('agent_memory', "content='" + text + "'"), 0)
          await activate(button(step))
          await field.fill(text)
          await activate(button('Spara'))
          verify('Sparat minne i listan', await visible(text))
          verify('Sparat minne i SQL', n('agent_memory', "content='" + text + "'"), 1)
          const row = p.getByRole('listitem').filter({ hasText: text }).last()
          step = 'Fäst'
          await activate(button(step, row))
          await button('Lossa', row).waitFor()
          verify('Fäst i SQL', n('agent_memory', "content='" + text + "' and is_pinned"), 1)
          step = 'Redigera'
          await activate(button(step, row))
          await field.fill(text + ' ändrat')
          await activate(button('Spara'))
          verify('Ny text efter redigering', await visible(text + ' ändrat'))
          step = 'Dölj'
          await activate(button(step, row))
          await p
            .waitForResponse(
              (r) => r.request().method() === 'PATCH' && r.url().includes('/api/agent/memory/'),
              { timeout: 2500 },
            )
            .catch(() => {})
          await p.waitForTimeout(300)
          verify('Dold post försvinner när Visa dolda är av', await row.count(), 0)
          verify('Dold i SQL', n('agent_memory', "content='" + text + " ändrat' and not is_active"), 1)
          await p.reload({ waitUntil: 'domcontentloaded' })
          await button('Lägg till minne').waitFor()
          verify('Dold även vid omladdning', await row.count(), 0)
          step = 'Återställ'
          await activate(p.getByLabel('Visa dolda'))
          await activate(button(step, row))
          await button('Redigera', row).waitFor()
          verify('Återställd i SQL', n('agent_memory', "content='" + text + " ändrat' and is_active"), 1)
          for (const name of ['Kompetens', 'FAQ', 'Minne']) {
            step = name
            await activate(tab(name))
            const expected = name === 'FAQ' ? 'faq' : name === 'Kompetens' ? 'skills' : null
            await p.waitForURL((u) => u.searchParams.get('view') === expected)
            verify(
              name + ' fliken och adressen följs åt',
              await tab(name).getAttribute('aria-selected'),
              'true',
            )
            if (name === 'FAQ') {
              step = 'FAQ sökfält'
              const panel = p.getByRole('tabpanel', { name: 'FAQ' })
              await panel.getByPlaceholder(/Hur kopplar jag banken/).fill(question)
              step = 'FAQ Testa'
              const [response] = await Promise.all([
                p.waitForResponse(
                  (r) => r.request().method() === 'POST' && new URL(r.url()).pathname === faq,
                ),
                activate(panel.locator('button[type=submit]')),
              ])
              verify('Sökning i lokal FAQ via knappen Testa', (await response).status(), 200)
            }
          }
          verify(
            'Ingen horisontell överbredd',
            await p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
            0,
          )
        } catch (e) {
          console.log(e.message.split('\n')[0].slice(0, 100))
          blocked(width + ' ' + step, e.name)
        } finally {
          await c.close()
        }
      }
    } finally {
      await b.close()
    }
  },
  actor,
)
