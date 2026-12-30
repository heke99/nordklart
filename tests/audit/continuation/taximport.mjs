// Local disposable test only. SKATTEVERKET_ENABLED=true on an offline server.
import { suite, sql, origin, uuid } from './suite.mjs'
import { makeK2 } from './k2lab.mjs'
import { launch, context } from '../ui/lab.mjs'
const { where, actor } = await makeK2('labtaxview', '556094')
const n = (table, cond = 'true') =>
  Number(sql('select count(*) from ' + table + ' where ' + where + ' and (' + cond + ')'))
const ext = '/api/extensions/ext/skatteverket/',
  path = ext + 'skattekonto/'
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
  'taximport',
  async ({ compare, check, blocked }) => {
    await check(
      'Nytt provår för utkast',
      '/api/bookkeeping/fiscal-periods',
      'POST',
      { name: 'Lab 2026', period_start: '2026-01-01', period_end: '2026-12-31' },
      (r) => r.http,
      201,
    )
    if (!n('chart_of_accounts', "account_number='1630'"))
      await check(
        'Komplettera med skattekonto för utkast',
        '/api/bookkeeping/accounts',
        'POST',
        {
          account_number: '1630',
          account_name: 'Skattekonto',
          account_type: 'asset',
          normal_balance: 'debit',
          plan_type: 'full_bas',
        },
        (r) => r.http,
        200,
      )
    const browser = await launch()
    try {
      async function run(width) {
        const ctx = await context(browser, 'public', width)
        let stage = 'Inloggning'
        const test = (name, got, expected = true) => compare(width + ' · ' + name, got, expected)
        try {
          await ctx.route('**/*', (route) => {
            const u = new URL(route.request().url())
            if (![origin, 'http://127.0.0.1:58431'].includes(u.origin)) return route.abort()
            if (u.pathname.startsWith('/api/extensions/ext/')) {
              if (
                !(
                  u.pathname === ext + 'status' ||
                  [path + 'saldo', path + 'transaktioner', path + 'import'].includes(u.pathname) ||
                  (/^transaktioner\/[a-f0-9-]+\/(match-candidates|bokfor)$/.test(
                    u.pathname.slice(path.length),
                  ) &&
                    u.pathname.startsWith(path))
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
            open = btn('Importera kontoutdrag')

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
          await get('/login?next=/skattekonto')
          await p.locator('[name=email]').fill(actor + '@audit.example.org')
          await p.locator('[name=password]').fill(process.env.NKPW)
          await tap(p.locator('form button[type=submit]').last())
          await p.waitForURL((u) => u.pathname !== '/login', { waitUntil: 'commit', timeout: 17000 })

          if (new URL(p.url()).pathname !== '/skattekonto') await get('/skattekonto')
          await open.waitFor()
          const inrow = p.locator('tbody tr').filter({ hasText: 'Inbetalning bokförd 260612' }).first()
          const sqlRows = () =>
            sql(
              'select count(*),coalesce(sum(belopp_skatteverket),0),count(journal_entry_id) from skattekonto_transactions where ' +
                where,
            )
              .split('|')
              .map(Number)
          const result = (r) => [r.http, r.json?.data?.imported, r.json?.data?.issues?.length]
          const readback = async () => {
            await get('/skattekonto')
            await inrow.waitFor()
          }
          if (width === 1440) {
            stage = 'Kontoutdrag'
            test('SQL innan lokal import', sqlRows(), [0, 0, 0])
            await openImport('2026-01-01;Prov;okänt')
            await upload('Rad utan belopp avvisas', 400)
            test(
              'Inga skrivningar eller förlorad text vid feltolkning',
              [
                n(led),
                await textVisible(p.getByText('Importen misslyckades', { exact: true })),
                (await dialog.locator('textarea').inputValue()) !== '',
              ],
              [0, true, true],
            )
            await dialog.locator('textarea').fill(rows)
            const initial = await upload(
              'Rätta text · två rader med tusentalsmellanrum och ören',
              [200, 2, 0],
              result,
            )
            if (initial?.http !== 200) return blocked('Verifikat efter import', 'Importen misslyckades')
            await dialog.waitFor({ state: 'hidden' })
            test('SQL två importerade rader, netto och antal kopplade utkast', sqlRows(), [2, 13130.3, 0])
            await readback()
            test(
              'Genomförda visar båda importerade rader efter omladdning',
              await p
                .locator('tbody tr')
                .filter({ hasText: /Inbetalning bokförd 260612|Moms feb-mars 2026/ })
                .count(),
              2,
            )
            stage = 'Matcha'
            const txid = uuid(
              sql(
                'select id from skattekonto_transactions where ' +
                  where +
                  ' and belopp_skatteverket=14380.55',
              ),
            )
            const txpath = path + 'transaktioner/' + txid + '/'
            await check(
              pre + 'Matcha utan befintligt verifikat',
              txpath + 'match-candidates',
              'GET',
              undefined,
              (r) => r.http,
              200,
              watch(p, () => tap(btn('Matcha', inrow))),
            )
            test(
              'Tomt matchningsresultat förklarar konto och alternativ',
              await textVisible(dialog.getByText(/Hittade inga verifikat/)),
            )
            await cancel()
            test('Avbryt lämnar båda raderna omatchade', n(led, 'journal_entry_id is null'), 2)
            stage = 'Bokför till utkast'
            const draft = await check(
              pre + 'Bokför skapar ett utkast',
              txpath + 'bokfor',
              'POST',
              undefined,
              (r) => r.http,
              200,
              watch(p, () => tap(btn('Bokför', inrow))),
            )
            if (draft?.http === 200) {
              const jid = uuid(
                sql(
                  'select journal_entry_id from skattekonto_transactions where ' +
                    where +
                    " and id='" +
                    txid +
                    "'",
                ),
              )
              await p.waitForURL((u) => u.pathname === '/bookkeeping/' + jid, {
                waitUntil: 'domcontentloaded',
              })
              test(
                'Bokför öppnar länkat lokalt utkast enligt SQL',
                n('journal_entries', "id='" + jid + "' and status='draft'"),
                1,
              )
              test(
                'SQL utkast debit 1630, kredit 1930, differens',
                sql(
                  "select sum(debit_amount) filter(where account_number='1630'),sum(credit_amount) filter(where account_number='1930'),sum(debit_amount-credit_amount) from journal_entry_lines where journal_entry_id='" +
                    jid +
                    "'",
                )
                  .split('|')
                  .map(Number),
                [14380.55, 14380.55, 0],
              )
              await readback()
              test(
                'Skattekontot undviker att kalla ett obokfört utkast Bokförd',
                await inrow.getByText('Bokförd', { exact: true }).isHidden(),
              )
              test(
                'Visa verifikat pekar på samma utkast',
                (await inrow.getByRole('link', { name: 'Visa verifikat' }).getAttribute('href')) ===
                  '/bookkeeping/' + jid,
              )
            }
            stage = 'Datum och återhämtning'
            const current = n(led)
            await openImport('2026-02-31;Korrigering;-40,01')
            await upload('Ogiltigt kalenderdatum ger ett klientfel', 400)
            test('Ogiltigt datum lämnar antalet rader oförändrat', n(led), current)
            if (await dialog.isVisible()) await cancel()
            await openImport('2026-02-28;Korrigering;-40,01\n2026-03-01;Utan belopp;okänt')
            await upload(
              'Rättat datum plus otolkbar rad ger en importerad och en anmärkning',
              [200, 1, 1],
              result,
            )
            await dialog.waitFor({ state: 'hidden' })
            test(
              'Endast giltig rättelse finns i SQL',
              n(led, "transaktionsdatum='2026-02-28' and belopp_skatteverket=-40.01"),
              1,
            )
          } else {
            stage = 'Mobil återläsning'
            await inrow.waitFor()
            test(
              'Mobil · SQL och bokföringsstatus för länkat utkast',
              [
                n('journal_entries', "status='draft'"),
                await inrow.getByText('Bokförd', { exact: true }).isVisible(),
              ],
              [1, false],
            )
            stage = 'Dubblett'
            const before = sqlRows()
            await openImport(rows)
            await upload('Dubblettimport visar att inga nya rader tillkom', [200, 0, 0], result)
            await dialog.waitFor({ state: 'hidden' })
            test(
              'Dubblettimport ändrar varken antal, belopp eller verifikationslänk i SQL',
              sqlRows(),
              before,
            )
            stage = 'Mellanslag vid belopp'
            // The fallback is less explicit than the documented tab, semicolon or multi-space examples.
            // Either reject the ambiguous row or store the full signed amount.
            await openImport('2026-07-14 Avgift -14 380,55')
            const parsed = await upload(
              'Enkelmellanslag före negativt tusental · korrekt import eller tydlig avvisning',
              true,
              (r) => [200, 400].includes(r.http),
            )
            const amount = sql(
              'select belopp_skatteverket from skattekonto_transactions where ' +
                where +
                " and transaktionsdatum='2026-07-14'",
            )
            if (parsed?.http === 200) {
              test(
                'Enkelmellanslag före negativt tusental behåller tecken och hela beloppet i SQL',
                Number(amount),
                -14380.55,
              )
              await readback()
              const fee = p.locator('tbody tr').filter({ hasText: 'Avgift' }).first()
              test(
                'Beloppsdelen hamnar inte i beskrivningen efter omladdning',
                !(await fee.innerText()).includes('Avgift -14'),
              )
            } else test('Avvisad tvetydig rad sparas inte', amount, '')
          }
        } catch (e) {
          blocked(width + ' · ' + stage, e.name)
          console.log(
            String(e.stack)
              .split('\n')
              .filter((l) => l.includes('taximport.mjs:'))
              .map((l) => l.split('taximport.mjs:').pop()),
          )
        } finally {
          await ctx.close()
        }
      }
      for (const w of [1440, 390]) await run(w)
      compare(
        'SQL utan postade verifikationer och inlämningar',
        [n('journal_entries', "status='posted'"), n('tax_submissions')],
        [0, 0],
      )
    } finally {
      await browser.close()
    }
  },
  actor,
)
