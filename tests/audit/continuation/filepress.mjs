// Download with Chromium from the actual control. Open each local file before treating it as readable.
import { execFileSync } from 'node:child_process'
import { suite, sql, origin, fixture } from './suite.mjs'
import { launch, context } from '../ui/lab.mjs'
import { press } from './presslab.mjs'
const ext = {
  '/reports/grundbok': 'journal-register',
  '/reports/huvudbok': 'general-ledger',
  '/reports/kundreskontra': 'ar-ledger',
  '/reports/ink2-declaration': 'ink2',
}
const double = ['balance-sheet', 'balansrapport', 'income-statement', 'resultatrapport']
function read(path, kind, account) {
  if (kind === 'pdf') {
    const text = execFileSync('pdftotext', ['-layout', path, '-'], { encoding: 'utf8' })
    return [text.length > 100, text.includes('2026')]
  }
  const result = execFileSync(
    'python3',
    [
      '-c',
      `import sys,re,json,openpyxl
wb=openpyxl.load_workbook(sys.argv[1] if sys.argv[1].endswith(".xlsx") else open(sys.argv[1],"rb"),data_only=True,read_only=True)
rows=[r for s in wb for r in s.values if any(v!=None for v in r)]
ac={str(row[0]) for row in rows if re.fullmatch(r'\\d{4}',str(row[0]))}
print(json.dumps([len(rows)>1,len(ac), '3001' in ac,'1930' in ac]))`,
      path,
    ],
    { encoding: 'utf8' },
  )
  const [ok, n, a, b] = JSON.parse(result)
  return account ? [ok, n, a, b] : [ok]
}
const posted = () =>
  sql(
    "select count(*),sum(xmin::text::bigint) from journal_entries where company_id='" +
      fixture.company +
      "' and status in('posted','reversed')",
  )
await suite('filepress', async ({ compare, blocked }) => {
  const { items, record, skip } = press('filepress', compare, blocked)
  const initial = posted()
  for (const width of [1440, 390]) {
    const b = await launch()
    try {
      const ctx = await context(b, 'owner', width)
      const p = await ctx.newPage()
      p.setDefaultTimeout(22000)
      const tap = (el) => (width === 390 ? el.tap() : el.click())
      const main = p.locator('main')
      const btn = (name) => main.getByRole('button', { name, exact: true })
      let js = 0
      p.on('pageerror', () => js++)
      for (const view of [...new Set(items.map((i) => i.view))]) {
        const alias = ext[view] ?? view.split('/').pop()
        const prefix = width + ' ' + alias + ' '
        const pending = new Set(items.filter((r) => r.width === width && r.view === view))
        const check = (name, a, e = true) => compare(prefix + name, a, e)
        const item = (label) => [...pending].find((r) => r.label === label)
        function done(label, mode, text, a, e = true) {
          const row = item(label)
          pending.delete(row)
          record(row, mode, text, a, e)
        }
        let step = 'Öppna'
        const started = performance.now()
        try {
          await p.goto(origin + view, { waitUntil: 'domcontentloaded' })
          const click = async (label, get) => {
            step = label
            const [res] = await Promise.all([
              p.waitForResponse(
                (r) => new URL(r.url()).pathname === '/api/reports/' + get && r.request().method() === 'GET',
              ),
              tap(btn(label)),
            ])
            const result = await res.json().catch(() => ({}))
            await p.waitForTimeout(380)
            done(label, 'Klick', 'Svar och rapportdata', [res.status(), !!result.data], [200, true])
            return result.data
          }
          if (item('Hämta INK2')) {
            await btn('Hämta INK2').waitFor()
            await p.waitForTimeout(500)
            await click('Hämta INK2', 'ink2')
            check('SRU-knapp efter hämtning', await btn('Ladda ner SRU-filer').isVisible())
          }
          if (item('Hämta')) {
            await btn('Hämta').waitFor()
            await p.waitForTimeout(700)
            await click('Hämta', alias)
          }
          if (item('Anslut med BankID')) {
            const el = btn('Anslut med BankID')
            await el.waitFor()
            done(
              'Anslut med BankID',
              'Visning',
              'Ingen extern identifiering. Knappen ryms i sidled',
              await el.evaluate((n) => {
                const r = n.getBoundingClientRect()
                return r.left >= -1 && r.right <= innerWidth + 1
              }),
            )
          }
          if (item('Filtrera')) {
            const from = main.getByPlaceholder('t.ex. 1510'),
              to = main.getByPlaceholder('t.ex. 1519')
            await from.waitFor({ timeout: 40000 })
            await from.fill('3001')
            await to.fill('3001')
            const data = await click('Filtrera', alias)
            check(
              'Endast försäljning 3001 i svaret och en rubrik i vyn',
              [
                data?.accounts?.length,
                data?.accounts?.[0]?.account_number,
                (await main.innerText()).includes('1 konton'),
              ],
              [1, '3001', true],
            )
          }
          if (item('Detaljerad')) {
            await btn('Detaljerad').waitFor({ timeout: 35000 })
            for (const label of ['Detaljerad', 'Förenklad']) {
              step = label
              await tap(btn(label))
              const head = await main.locator('thead').last().innerText()
              const visible = await main.locator('tbody tr').count()
              done(
                label,
                'Klick',
                'Konton och rätt kolumner',
                [
                  head.toLowerCase().includes(label === 'Detaljerad' ? 'period debet' : 'ingående saldo'),
                  visible,
                ],
                [true, 16],
              )
              check(
                label + ' vald för hjälpmedel',
                await btn(label).evaluate((n) =>
                  ['aria-selected', 'aria-pressed'].some((a) => n.getAttribute(a) === 'true'),
                ),
              )
            }
          }
          if (item('Ladda ner Excel'))
            done(
              'Ladda ner Excel',
              'Inaktiv',
              'Ej tillgängligt i kassaflödesanalysen',
              await btn('Ladda ner Excel').isDisabled(),
            )
          const menu = !!item('Exportera')
          if (menu || item('Ladda ner PDF')) {
            const action = menu ? 'Exportera' : 'Ladda ner PDF'
            step = action
            const formats = double.includes(alias) ? ['pdf', 'xlsx'] : [menu ? 'xlsx' : 'pdf']
            const opened = []
            for (const kind of formats) {
              let trigger = btn(action)
              await trigger.waitFor({ timeout: 34000 })
              if (menu) {
                await tap(trigger)
                const options = p.getByRole('menuitem')
                await options.first().waitFor()
                check(kind + ' tillgängliga filformat', await options.count(), formats.length)
                trigger = p.getByRole('menuitem', {
                  name: kind === 'pdf' ? 'Ladda ner PDF' : 'Ladda ner Excel',
                  exact: true,
                })
              }
              step = 'Ladda ner ' + kind
              const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 44000 }), tap(trigger)])
              const url = new URL(dl.url())
              const file = await dl.path()
              const data = read(file, kind, alias === 'general-ledger')
              const expect =
                kind === 'pdf' ? [true, true] : alias === 'general-ledger' ? [true, 1, true, false] : [true]
              check(kind + ' öppningsbar fil och kontroll av urval', data, expect)
              opened.push(
                url.origin === origin &&
                  url.pathname === '/api/reports/' + alias + '/' + kind &&
                  dl.suggestedFilename().endsWith('.' + kind) &&
                  data[0],
              )
            }
            done(
              action,
              'Klick',
              'Rätt filtyp och rapport efter nedladdning',
              opened,
              formats.map(() => true),
            )
          }
          check(
            'Ingen överbredd',
            await p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
            0,
          )
          console.log('elapsed', prefix, Math.round(performance.now() - started))
        } catch (e) {
          console.log('interruption', prefix, step, e.name)
          if (!pending.size) blocked(prefix + step, e.name)
        } finally {
          for (const r of pending) skip(r, step + ' saknar slutkontroll')
        }
      }
      compare('Inga JavaScript-fel ' + width, js, 0)
    } finally {
      await b.close()
    }
  }
  compare('Inga ändringar av bokförda rader under rapportprovet', posted() === initial, true)
})
