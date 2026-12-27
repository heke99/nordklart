// Local disposable test only. Run first with SKATTEVERKET_ENABLED unset.
import { suite, sql, origin } from './suite.mjs'
import { makeK2 } from './k2lab.mjs'
import { launch, context } from '../ui/lab.mjs'
const { where, actor, org } = await makeK2('labtaxview', '556094')
const n = (table, cond = 'true') =>
  Number(sql('select count(*) from ' + table + ' where ' + where + ' and (' + cond + ')'))
const ext = '/api/extensions/ext/skatteverket/',
  path = ext + 'skattekonto/',
  sys = '/api/skatteverket/sysorg/'
const rows = '2026-06-12\tInbetalning bokförd 260612\t14 380,55\n2026-06-14;Moms feb-mars 2026;-1 250,25'
const textVisible = async (l) =>
  l
    .first()
    .waitFor({ state: 'visible', timeout: 1800 })
    .then(
      () => true,
      () => false,
    )
const wait = (p, url, method = 'GET') =>
  p.waitForResponse((r) => new URL(r.url()).pathname === url && r.request().method() === method, {
    timeout: 8500,
  })
const watch = (p, action) => async (url, method) => {
  const t = performance.now()
  const [r] = await Promise.all([wait(p, url, method), action()])
  return { http: r.status(), json: await r.json().catch(() => null), ms: Math.round(performance.now() - t) }
}
await suite(
  'taxview',
  async ({ compare, check, blocked }) => {
    const browser = await launch()
    try {
      try {
        const ctx = await context(browser, 'admin', 1440)
        try {
          const p = await ctx.newPage()
          await p.goto(origin + '/platform/skatteverket', { waitUntil: 'domcontentloaded' })
          await check(
            'Plattformsadministratör · Visa teknisk status öppnar lokalt svar',
            sys + 'status',
            'GET',
            undefined,
            (r) => r.http,
            200,
            watch(p, () => p.getByRole('link', { name: 'Visa teknisk status' }).click()),
          )
        } finally {
          await ctx.close()
        }
      } catch (e) {
        blocked('Teknisk status', e.name)
      }
      // Only invalid examples rejected by the local schema. No request for external validation.
      for (const [title, redovisningsperiod, momsuppgift] of [
        ['felaktig månad', '202613', { summaMoms: 0 }],
        ['utelämnad summa', '202601', {}],
      ]) {
        await check(
          'Lokal momsvalidering före anslutning · ' + title,
          sys + 'moms/validate',
          'POST',
          { redovisningsperiod, momsuppgift },
          (r) => [r.http, r.json?.issues?.length],
          [400, 1],
        )
      }
      async function run(width) {
        const ctx = await context(browser, 'public', width)
        let stage = 'Inloggning',
          simulate401 = false
        const test = (name, got, expected = true) => compare(width + ' · ' + name, got, expected)
        try {
          await ctx.route('**/*', (route) => {
            const u = new URL(route.request().url())
            if (![origin, 'http://127.0.0.1:58431'].includes(u.origin)) return route.abort()
            if (u.pathname.startsWith('/api/extensions/ext/')) {
              if (u.pathname === path + 'sync' && simulate401)
                return route.fulfill({ status: 401, json: { error: 'Ej ansluten' } })
              if (
                !(
                  u.pathname === ext + 'status' ||
                  [path + 'saldo', path + 'transaktioner', path + 'import'].includes(u.pathname)
                )
              )
                return route.abort()
            }
            return route.continue()
          })
          const p = await ctx.newPage()
          p.setDefaultTimeout(5800)
          const btn = (name, root = p) => root.getByRole('button', { name, exact: true }).first()
          const tap = (l) => (width === 390 ? l.tap() : l.click())
          const get = (route) => p.goto(origin + route, { waitUntil: 'domcontentloaded' })
          const dialog = p.getByRole('dialog'),
            open = btn('Importera kontoutdrag'),
            sync = btn('Synkronisera nu')
          const connect = btn('Anslut med BankID')
          const pre = width + ' · '
          const led = 'skattekonto_transactions'
          const openImport = async (content) => {
            await tap(open)
            await dialog.locator('textarea').fill(content)
          }
          const upload = async (title, expect, extract = (r) => r.http) =>
            check(
              pre + title,
              path + 'import',
              'POST',
              undefined,
              extract,
              expect,
              watch(p, () => tap(btn('Importera', dialog))),
            )
          const cancel = async () => {
            await tap(btn('Avbryt', dialog))
            await dialog.waitFor({ state: 'hidden' })
          }
          await get('/login?next=/skatteverket')
          await p.locator('[name=email]').fill(actor + '@audit.example.org')
          await p.locator('[name=password]').fill(process.env.NKPW)
          await tap(p.locator('form button[type=submit]').last())
          await p.waitForURL((u) => u.pathname !== '/login', { waitUntil: 'commit', timeout: 17000 })

          stage = 'Bolagets inställningar'
          if (new URL(p.url()).pathname !== '/skatteverket') await get('/skatteverket')
          const link = p.getByRole('link', { name: 'Koppla Skatteverket', exact: true }).first()
          await tap(link)
          test(
            'Koppla Skatteverket öppnar skatteinställningar',
            await textVisible(p.locator('#tax_contact_name')),
          )
          await connect.waitFor()
          const status = await check(
            pre + 'Äldre inställningsväg · modul avstängd',
            ext + 'status',
            'GET',
            undefined,
            (r) => r.http,
            503,
            watch(p, () => get('/settings/skatteverket')),
          )
          await connect.waitFor()
          test('Äldre webbadress landar i skatteinställningar', new URL(p.url()).pathname === '/settings/tax')
          if (status?.http === 503) {
            test(
              'Avstängd modul förklaras i anslutningspanelen',
              await p.getByText(/integrationen är tillfälligt avstängd/).isVisible(),
            )
            test('Anslut med BankID är inaktiverad när tjänsten är avstängd', await connect.isDisabled())
          }
          stage = 'Momsuppgifter'
          const vat = p.locator('#vat_registered')
          if (await vat.isChecked()) await tap(vat)
          test('Momsnummer dolt när momsregistrering är av', await p.locator('#vat_number').isHidden())
          await tap(vat)
          test(
            'Momsregistrering öppnar avdragsprocent och nummer',
            (await textVisible(p.locator('#vat_deduction_percent'))) &&
              (await p.locator('#vat_number').isVisible()),
          )
          const percent = width === 390 ? 71 : 82
          await p.locator('#vat_deduction_percent').fill(String(percent))
          await p.locator('#tax_contact_name').fill('Provgrupp ' + width)
          await p.locator('#preliminary_tax_monthly').fill('1234')
          const save = btn('Spara ändringar')
          await p.locator('#vat_number').fill('')
          await check(
            pre + 'Momsregistrerad utan nummer avvisas',
            '/api/settings',
            'PUT',
            undefined,
            (r) => r.http,
            400,
            watch(p, () => tap(save)),
          )
          test(
            'Krav på momsnummer förklaras vid sparförsök',
            await textVisible(p.getByText(/Momsregistreringsnummer krävs/)),
          )
          await p.locator('#vat_number').fill('SE' + org + '01')
          await tap(
            p
              .locator('form')
              .filter({ has: p.locator('#vat_number') })
              .getByRole('combobox')
              .first(),
          )
          await tap(p.getByRole('option', { name: 'Månad', exact: true }))
          const saved = await check(
            pre + 'Spara moms, kontakt och preliminärskatt',
            '/api/settings',
            'PUT',
            undefined,
            (r) => r.http,
            200,
            watch(p, () => tap(save)),
          )
          if (saved?.http >= 400)
            test(
              'Misslyckad ändring visar meddelande och behåller värde',
              (await textVisible(p.getByText('Kunde inte spara', { exact: true }))) &&
                (await p.locator('#tax_contact_name').inputValue()) === 'Provgrupp ' + width,
            )
          await get('/settings/tax')
          test(
            'Återläsning av kontakt i formulär och SQL efter Spara',
            [
              (await p.locator('#tax_contact_name').inputValue()) === 'Provgrupp ' + width,
              n('company_settings', "tax_contact_name='Provgrupp " + width + "'"),
            ],
            [true, 1],
          )
          stage = 'Skattekontots startsida'
          const [saldo, tx] = await Promise.all([
            wait(p, path + 'saldo'),
            wait(p, path + 'transaktioner'),
            get('/skattekonto'),
          ])
          await p.getByText('Inga genomförda transaktioner än.').waitFor()
          test('Avstängd modul avvisar saldo och rader', [saldo.status(), tx.status()], [503, 503])
          test(
            'Misslyckad hämtning av saldo och rader skiljs från tomt konto',
            !/Inga genomförda transaktioner än/.test(await p.locator('body').innerText()) ||
              /avstängd|kunde inte hämta|inte anslutet/i.test(await p.locator('body').innerText()),
          )
          const crop = (l) =>
            l.evaluate((el) => {
              const b = el.getBoundingClientRect()
              return Math.ceil(Math.max(0, -b.left, b.right - innerWidth))
            })
          test(
            'Import och synkronisering ryms i sidhuvudet, pixlar utanför bild',
            [await crop(open), await crop(sync)],
            [0, 0],
          )
          for (const [label, empty] of [
            ['Förfallna', 'förfallna'],
            ['Kommande', 'kommande'],
            ['Genomförda', 'genomförda'],
          ]) {
            const tab = p.getByRole('tab', { name: new RegExp(label) })
            await tap(tab)
            test(
              'Flik ' + label + ' byter synlig lista',
              await textVisible(p.getByText(new RegExp('Inga ' + empty + ' transaktioner'))),
            )
          }
          stage = 'Manuell import när modul är avstängd'
          await tap(open)
          test('Tom import spärras', await btn('Importera', dialog).isDisabled())
          await dialog.locator('textarea').fill(rows)
          await cancel()
          test('Avbryt lämnar registret tomt', n(led), 0)
          await openImport(rows)
          await upload('Import vid avstängd modul stoppas', 503)
          test(
            'Felbesked, bevarat innehåll och noll importerade efter avvisad import',
            [
              await textVisible(p.getByText('Importen misslyckades', { exact: true })),
              (await dialog.locator('textarea').inputValue()) === rows,
              n(led),
            ],
            [true, true, 0],
          )
          await cancel()
          stage = 'Simulerad saknad anslutning'
          simulate401 = true
          await tap(sync)
          test(
            'Simulerad 401 vid synk visar anslutningshjälp',
            await textVisible(p.getByText('Skatteverket är inte anslutet')),
          )
          const help = p.getByRole('link', { name: 'Anslut Skatteverket' })
          test(
            'Simulerad 401 · båda reservåtgärderna ryms, pixlar utanför bild',
            [await crop(help), await crop(open)],
            [0, 0],
          )
          await tap(help)
          test(
            'Simulerad 401 · hjälp leder till skatteinställningar',
            await textVisible(p.locator('#tax_contact_name')),
          )
        } catch (e) {
          blocked(width + ' · ' + stage, e.name)
          console.log(
            String(e.stack)
              .split('\n')
              .filter((l) => l.includes('taxview.mjs:'))
              .map((l) => l.split('taxview.mjs:').pop()),
          )
        } finally {
          await ctx.close()
        }
      }
      for (const w of [1440, 390]) await run(w)
    } finally {
      await browser.close()
    }
  },
  actor,
)
