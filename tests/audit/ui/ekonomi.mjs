// One-use UI checks against the isolated, populated audit lab. No confirmation of financial actions.
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { origin, fixture, sql } from '../extended/local.mjs'
const file = new URL('../results/ui/ui-ekonomi.tsv', import.meta.url)
const { company, period } = fixture
const groups = process.argv.slice(2)
const header = ['ID', 'Vy', 'Kontroll', 'Förväntat', 'Utfall', 'Status', 'ms']
const rows = []
const safe = (s) =>
  String(s)
    .replace(/[a-f0-9-]{36}/g, '[id]')
    .replace(/[\r\n\t]/g, ' ')
    .replace(/^[=+@-]/, "'$&")
function save() {
  const other =
    groups.length && existsSync(file)
      ? readFileSync(file, 'utf8')
          .trimEnd()
          .split('\n')
          .slice(1)
          .map((l) => l.split('\t'))
          .filter((r) => !groups.includes(r[0].split('-')[0]))
      : []
  writeFileSync(
    file,
    [header, ...[...other, ...rows].sort((a, b) => a[0].localeCompare(b[0]))]
      .map((r) => r.map(safe).join('\t'))
      .join('\n') + '\n',
  )
}
const scalar = (statement) => Number(sql(statement))
const journal =
  "from journal_entries e where e.company_id='" +
  company +
  "' and e.fiscal_period_id='" +
  period +
  "' and e.status<>'cancelled'"
const total = scalar('select count(*) ' + journal)
const price = scalar(
  "select sum(l.credit_amount-l.debit_amount) from journal_entries e join journal_entry_lines l on e.id=l.journal_entry_id where e.company_id='" +
    company +
    "' and e.fiscal_period_id='" +
    period +
    "' and e.status in ('posted','reversed') and l.account_number >= '3000'",
)
const sale = sql(
  "select voucher_series||voucher_number from journal_entries e where e.company_id='" +
    company +
    "' and e.fiscal_period_id='" +
    period +
    "' and e.source_type='invoice_paid' and e.entry_date='2026-08-14' order by voucher_number desc limit 1",
)
if (!/^[A-Z]\d+$/.test(sale) || !total) throw Error('Requires completed extended payment fixtures')
mkdirSync(new URL('../results/ui/', import.meta.url), { recursive: true })
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
const ctx = await browser.newContext({
  locale: 'sv-SE',
  timezoneId: 'Europe/Stockholm',
  serviceWorkers: 'block',
  viewport: { width: 1440, height: 950 },
})
await ctx.route('**/*', (r) =>
  [origin, 'http://127.0.0.1:58431'].includes(new URL(r.request().url()).origin) ? r.continue() : r.abort(),
)
const p = await ctx.newPage()
p.setDefaultTimeout(12000)
p.setDefaultNavigationTimeout(45000)
const main = p.locator('main').last()
const dialog = p.getByRole('dialog').last()
const role = (name, role = 'button', scope = p) =>
  scope.getByRole(role, { name, exact: typeof name === 'string' }).first()
const click = (name, r = 'button', scope = main) => role(name, r, scope).click()
const txt = (name, scope = main) => scope.getByText(name, { exact: typeof name === 'string' }).first()
const wait = (name, scope = main, timeout = 13500) => txt(name, scope).waitFor({ timeout })
const sleep = (ms) => p.waitForTimeout(ms)
const close = async () => {
  await p.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden', timeout: 3300 })
}
const content = async (scope = main) => (await scope.innerText()).replace(/\s+/g, ' ')
const visit = async (path) => {
  await p.goto(origin + path, { waitUntil: 'domcontentloaded' })
}
const combo = (rx) => main.locator('[role=combobox]:visible').filter({ hasText: rx }).first()
const select = async (sel, name) => {
  await sel.click()
  await click(name, 'option', p)
}
let id,
  view,
  seq,
  failed = false
async function series(key, path, fn) {
  if (groups.length && !groups.includes(key)) return
  id = key
  seq = 0
  view = path
  const started = performance.now()
  try {
    await visit(path)
    await fn()
  } catch (err) {
    record(
      'Förutsättning',
      'Tillgängligt startläge',
      err.name,
      'BLOCKED',
      Math.round(performance.now() - started),
    )
  }
}
function record(label, expected, actual, status, ms) {
  const key = id + '-' + String(++seq).padStart(2, '0')
  rows.push([key, view, label, expected, actual, status, ms])
  console.log(key, status, label, actual, ms)
  if (status !== 'PASS') failed = true
  save()
}
async function check(label, expected, fn) {
  const start = performance.now()
  const elapsed = () => Math.round(performance.now() - start)
  try {
    const v = await fn()
    const actual = v === true ? expected : v === false ? 'Villkoret uppfylldes inte' : v
    record(label, expected, actual, String(expected) === String(actual) ? 'PASS' : 'FAIL', elapsed())
  } catch (e) {
    record(label, expected, e.name, 'BLOCKED', elapsed())
  }
}
const books = '/bookkeeping'
const fiscal = combo(/Alla räkenskapsår|^202[456]|Räkenskapsår 2024/)
const getEntries = async (action, match = () => true) => {
  const [response] = await Promise.all([
    p.waitForResponse(
      (r) => {
        const u = new URL(r.url())
        return u.pathname === '/api/bookkeeping/journal-entries' && match(u.searchParams)
      },
      { timeout: 35000 },
    ),
    action(),
  ])
  const body = await response.json()
  await sleep(230)
  const visible = await main
    .locator('[data-journal-header]:visible')
    .filter({ hasText: /[ABC]\d+\s*2026-/ })
    .count()
  return { body, visible }
}
async function chooseYear() {
  await wait('Filtrera', main, 50000)
  if (!(await fiscal.innerText()).startsWith('2026')) {
    await getEntries(
      () => select(fiscal, /^2026/),
      (q) => q.get('period_id') === period,
    )
  }
  await wait(/Sida 1 av /)
}
async function journalChecks() {
  await check('Välj räkenskapsår 2026', 'Sida 1 av ' + Math.ceil(total / 20), async () => {
    await chooseYear()
    return (await content()).match(/Sida 1 av \d+/)?.[0]
  })
  await check('Nästa sida', '20 rader, sida 2', async () => {
    const { visible } = await getEntries(
      () => click('Nästa'),
      (q) => q.get('offset') === '20',
    )
    return visible + ' rader, sida ' + (await content()).match(/Sida (\d+)/)?.[1]
  })
  await check('Föregående sida', 'Åter på första sidan', async () => {
    await click('Föregående')
    await wait(/Sida 1 av /)
    return role('Föregående', 'button', main).isDisabled()
  })
  const sort = combo(/^Datum,|^Verifikat,/)
  for (const [name, first] of [
    ['Datum, äldst först', '2026-01-01'],
    ['Verifikat, A1 först', 'A1'],
    ['Verifikat, senaste först', 'C60'],
    ['Datum, nyast först', '2026-08-14'],
  ]) {
    await check(name, 'Först ' + first, async () => {
      const { body } = await getEntries(() => select(sort, name))
      const r = body.data[0]
      const label = name.startsWith('Datum') ? r.entry_date : r.voucher_series + r.voucher_number
      return (
        await main
          .locator('[data-journal-header]:visible')
          .filter({ hasText: /[ABC]\d+\s*2026-/ })
          .first()
          .innerText()
      ).includes(label)
        ? 'Först ' + label
        : 'Listan avviker från svaret'
    })
  }
  const seriesFilter = p.getByLabel('Verifikationsserie', { exact: true })
  for (const s of ['A', 'C', 'B', 'D']) {
    const n = scalar('select count(*) ' + journal + " and e.voucher_series='" + s + "'")
    await check('Filtrera serie ' + s, n + ' totalt, ' + Math.min(20, n) + ' synliga', async () => {
      const { body, visible } = await getEntries(() => select(seriesFilter, 'Serie ' + s))
      return body.count + ' totalt, ' + visible + ' synliga'
    })
    if (s === 'B' || s === 'D') {
      await check('Korrigera tomt seriefilter ' + s, 'Serie fortfarande valbar', async () => {
        await sleep(350)
        return (await seriesFilter.isVisible()) ? true : 'Serieväljaren saknas'
      })
      await visit(books)
      await chooseYear()
    }
  }
  const from = main.getByPlaceholder('Från YYYY-MM-DD')
  const to = main.getByPlaceholder('Till YYYY-MM-DD')
  const august = scalar(
    'select count(*) ' + journal + " and e.entry_date between '2026-08-01' and '2026-08-31'",
  )
  await check('Augusti med Filtrera', august + ' poster', async () => {
    await from.fill('2026-08-01')
    await to.fill('2026-08-31')
    const { visible } = await getEntries(() => click('Filtrera'))
    return visible + ' poster'
  })
  await check('Endast 14 augusti med Enter', 'En betalning', async () => {
    await from.fill('2026-08-14')
    await to.fill('2026-08-14')
    const { visible } = await getEntries(() => to.press('Enter'))
    return visible === 1 && (await content()).includes(sale)
  })
  await check('Rensa datumfilter', 'Båda datum tomma och full träffmängd', async () => {
    const { body } = await getEntries(() => main.getByTitle('Rensa datumfilter').click())
    return (await from.inputValue()) === '' && (await to.inputValue()) === '' && body.count === total
  })
  await check('Visa saknade underlag', 'På och av', async () => {
    const sw = main.locator('#missing-attachments')
    await sw.click()
    const a = await sw.getAttribute('aria-checked')
    await sw.click()
    return a === 'true' && (await sw.getAttribute('aria-checked')) === 'false'
  })
}
async function detailChecks() {
  await chooseYear()
  const entry = main
    .locator('[data-journal-header]:visible')
    .filter({ hasText: new RegExp('^' + sale + '\\s*2026-08-14') })
    .first()
  await check('Öppna betalning', '1930 debet 75 och 1510 kredit 75', async () => {
    await entry.click()
    await wait('Kopiera')
    return /1930.*Debet 75,00.*1510.*Kredit 75,00/.test(await content())
  })
  await check('Välj från inkorgen', 'Underlagsdialog', async () => {
    await click('Välj från inkorgen')
    await dialog.waitFor()
    const match = /inkorg|underlag|dokument/i.test(await content(dialog))
    await close()
    return match
  })
  await check('Skapa ändringsverifikation', 'Förhandsvisning av original, storno och rättelse', async () => {
    await click('Skapa ändringsverifikation')
    await dialog.waitFor()
    return (
      /ORIGINAL STORNO RÄTTELSE/i.test(await content(dialog)) && (await content(dialog)).includes('75,00')
    )
  })
  await check('Avbryt ändring', 'Ursprunglig visning utan bokning', async () => {
    await click('Avbryt', 'button', dialog)
    await dialog.waitFor({ state: 'hidden' })
    return txt('Kopiera').isVisible()
  })
  await check('Kopiera', 'Fristående kontering med oförändrade summor', async () => {
    await click('Kopiera')
    await wait(/Kopia av verifikat/)
    return (
      (await content()).includes('Kopia av verifikat ' + sale) && /Summa 75,00 75,00/.test(await content())
    )
  })
  await check('Granska & skapa', 'Varna för saknat underlag utan bokföring', async () => {
    await click('Granska & skapa')
    await wait('Underlag saknas', dialog)
    return role('Tillbaka', 'button', dialog).isVisible()
  })
  await check('Tillbaka', 'Kopian kvar', async () => {
    await click('Tillbaka', 'button', dialog)
    await dialog.waitFor({ state: 'hidden' })
    return /Summa 75,00 75,00/.test(await content())
  })
  await check('Lägg till rad', 'En extra konteringsrad', async () => {
    const inputs = main.locator('input[placeholder="Radtext..."]:visible')
    const n = await inputs.count()
    await click('Lägg till rad')
    return (await inputs.count()) === n + 1
  })
  await check('Använd mall', 'Mallväljare visas', async () => {
    await click('Använd mall')
    await wait('Bokföringsmallar', dialog)
    return true
  })
  for (const [category, sample] of [
    ['Bank & finans', 'Bankavgift'],
    ['EU-handel', 'Inköp EU-varor'],
    ['Representation', 'avdragsgill'],
    ['Lön', 'Löneutbetalning'],
    ['Skattekonto', 'Insättning skattekonto'],
    ['Moms', 'Momsredovisning'],
    ['Bokslut', 'Överavskrivning'],
    ['Alla', 'Bankavgift'],
  ]) {
    await check('Mallgrupp ' + category, 'Visar ' + sample, async () => {
      await click(category, 'button', dialog)
      return (await content(dialog)).includes(sample)
    })
  }
  await check('Sök mall', 'Bara Bankavgift', async () => {
    await dialog.getByPlaceholder('Sök mall...').fill('Bankavgift')
    await sleep(210)
    return (
      (await content(dialog)).includes('Bankavgift') && !(await content(dialog)).includes('Löneutbetalning')
    )
  })
  await check('Stäng mallväljare med Escape', 'Kopian oförändrad', async () => {
    await close()
    return /Summa 75,00 75,00/.test(await content())
  })
  await check('Tillbaka till verifikationer', 'Lista', async () => {
    await click('Verifikationer', 'tab')
    await wait('Filtrera', main, 50000)
    return true
  })
  await check('Visa detaljer', 'Detaljsida med betalningen', async () => {
    if (!(await txt('Visa detaljer').isVisible())) await entry.click()
    await click('Visa detaljer', 'link')
    await p.waitForURL(/\/bookkeeping\//, { timeout: 8000 })
    await wait(/1930/)
    const body = await content()
    return body.includes('1510') && body.includes('75,00')
  })
}
async function accounts() {
  await check('Öppna Kontoplan', 'Mina konton och BAS-katalog', async () => {
    await wait('Filtrera', main, 45000)
    await click('Kontoplan', 'tab')
    await wait(/Klass 1:/, main, 45000)
    return txt('BAS-katalog').isVisible()
  })
  const search = main.locator('input[placeholder*="nummer eller namn"]:visible')
  const match = main.locator('tbody tr:visible').filter({ hasText: '1930' })
  await check('Klass 1', 'Konto 1930 synligt', async () => {
    await click(/^Klass 1:/)
    await match.waitFor()
    return true
  })
  await check('Knappar på kontorad 1930', 'Alla kontroller har namn', async () => {
    await match.waitFor()
    const count =
      (await match.getByRole('button', { name: '', exact: true }).count()) +
      (await match.getByRole('switch', { name: '', exact: true }).count())
    return count ? count + ' utan tillgängligt namn' : true
  })
  await check('Sök kontonummer 1930', 'En bankrad', async () => {
    await search.fill('1930')
    await wait('1930')
    return (await main.locator('tbody tr:visible').count()) === 1
  })
  const activeSru = (await match.locator('td').nth(2).innerText()).trim()
  await check('Eget konto', 'Tomt formulär blockerar spara', async () => {
    await click('Eget konto')
    await wait('Skapa konto', dialog)
    return role('Skapa konto', 'button', dialog).isDisabled()
  })
  await check('Avbryt nytt konto', 'Sökning kvar', async () => {
    await click('Avbryt', 'button', dialog)
    await dialog.waitFor({ state: 'hidden' })
    return (await search.inputValue()) === '1930'
  })
  await check('BAS-katalog', 'Samma konto med status Aktiverat', async () => {
    await click('BAS-katalog', 'tab')
    await wait('Aktiverat')
    return (await content(match)).includes('Aktiverat')
  })
  await check(
    'Jämför SRU för 1930',
    'SRU ' + activeSru,
    async () => 'SRU ' + (await match.locator('td').nth(2).innerText()).trim(),
  )
  await check('Dölj K2-undantagna', 'Kan växlas och återställas', async () => {
    const sw = role('Dölj K2-undantagna', 'switch', main)
    const a = await sw.getAttribute('aria-checked')
    await sw.click()
    const b = await sw.getAttribute('aria-checked')
    await sw.click()
    return a !== b && a === (await sw.getAttribute('aria-checked'))
  })
  await check('Sök obefintligt konto', 'Inga kontorader', async () => {
    await search.fill('Labtest ingen träff')
    await sleep(250)
    return (await main.locator('tbody tr:visible').count()) === 0
  })
  await check('Rensa katalogsökning', 'Åtta klasser', async () => {
    await search.clear()
    await wait(/Klass 8:/)
    return (await main.getByRole('button', { name: /^Klass / }).count()) === 8
  })
}
async function transactions() {
  await wait('LAB LEV', main, 24000)
  const search = main.getByPlaceholder(/Sök transaktioner/)
  const rows = main.getByText('LAB LEV', { exact: true })
  await check('Sök obefintlig transaktion', '0 träffar', async () => {
    await search.fill('zzz-lab-missing')
    await sleep(950)
    return (await rows.count()) + ' träffar'
  })
  await check('Sök text i gemener', '2 träffar', async () => {
    await search.fill('lab lev')
    await wait('LAB LEV')
    return (await rows.count()) + ' träffar'
  })
  await check('Rensa sökrutan', '2 träffar', async () => {
    await search.clear()
    await wait('LAB LEV')
    return (await rows.count()) + ' träffar'
  })
  await check('Välj flera', 'Två kryssrutor', async () => {
    await click('Välj flera')
    return (await main.getByRole('checkbox').count()) === 2
  })
  await check('Välj första', 'En vald', async () => {
    await main.getByRole('checkbox').first().click()
    return (await main.getByRole('checkbox', { checked: true }).count()) === 1
  })
  await check('Välj båda', 'Bokför i klump spärrad över två olika datum', async () => {
    await main.getByRole('checkbox').last().click()
    await wait('2 valda')
    return main.locator('button:visible').filter({ hasText: 'Bokför i klump' }).isDisabled()
  })
  await check('Avmarkera', 'Inga valda', async () => {
    await click('Avmarkera')
    return (await main.getByRole('checkbox', { checked: true }).count()) === 0
  })
  await check('Avsluta flerval', 'Åter i listläge', async () => {
    await click('Avsluta')
    return role('Välj flera', 'button', main).isVisible()
  })
  await check('Ny transaktion', 'Obligatoriska fält', async () => {
    await click('Ny transaktion')
    await wait('Spara transaktion', dialog)
    await click('Spara transaktion', 'button', dialog)
    await wait('Beskrivning krävs', dialog)
    return (await content(dialog)).includes('Belopp måste anges')
  })
  await check('Ändra valuta i formuläret', 'EUR', async () => {
    const sel = dialog.getByRole('combobox')
    await select(sel, 'EUR')
    return sel.innerText()
  })
  await check('Stäng formuläret med Escape', 'Två bankrader kvar', async () => {
    await close()
    return (await rows.count()) === 2
  })
  await check('Fler åtgärder', 'Fyra menyval', async () => {
    await click('Fler åtgärder')
    await wait('Ändra titel', p)
    return (await p.getByRole('menuitem').count()) === 4
  })
  await check('Ändra titel', 'Titeln finns i redigeringsfält', async () => {
    await click('Ändra titel', 'menuitem', p)
    await dialog.waitFor()
    return (await dialog.locator('input').first().inputValue()) === 'LAB LEV'
  })
  await check('Stäng utan titeländring', 'Båda rubriker kvar', async () => {
    await close()
    return (await rows.count()) === 2
  })
  await check('Bokför på första transaktionen', 'Mallväljare med rätt belopp', async () => {
    await click('Bokför')
    await wait('Kontorsmaterial', dialog)
    return (await content(dialog)).includes('75 kr')
  })
  await check('Sök Kontorsmaterial', 'En passande mall', async () => {
    await dialog.getByPlaceholder('Sök mall...').fill('Kontorsmaterial')
    await sleep(300)
    const s = await content(dialog)
    return s.includes('Kontorsmaterial') && !s.includes('Lokalhyra')
  })
  await check('Förhandsgranska kontorsmaterial', '6110 debet 60, 2641 debet 15, 1930 kredit 75', async () => {
    await click(/^Kontorsmaterial/, 'button', dialog)
    await wait('Granska bokföring', dialog)
    return /Debet 6110.*60 kr Debet 2641.*15 kr Kredit 1930.*75 kr/.test(await content(dialog))
  })
  await check('Byt mall', 'Tillbaka i mallväljaren', async () => {
    await click('Byt mall', 'button', dialog)
    await wait('Bokför transaktion', dialog)
    return true
  })
  await check('Stäng bokföringsdialogen', 'Oförändrade bankrader', async () => {
    await close()
    return (await rows.count()) === 2
  })
  await check('Matcha mot leverantörsfaktura', 'Visar fakturaval och betalning', async () => {
    await click('Matcha mot leverantörsfaktura')
    await dialog.waitFor()
    return /faktura/i.test(await content(dialog))
  })
  await check('Avbryt matchning', 'Båda bankrader fortfarande obokförda', async () => {
    await close()
    return (
      scalar(
        "select count(*) from transactions where company_id='" +
          company +
          "' and description='LAB LEV' and is_business is null",
      ) === 2 && (await rows.count()) === 2
    )
  })
  await check('Importera', 'Importvyn', async () => {
    await click('Importera', 'link')
    await p.waitForURL(/\/import/, { timeout: 10000 })
    await wait(/import/i, main, 29000)
    return true
  })
}
async function download(format) {
  await click('Exportera')
  const [download] = await Promise.all([
    p.waitForEvent('download', { timeout: 45000 }),
    click('Ladda ner ' + format, 'menuitem', p),
  ])
  const path = await download.path()
  const bytes = readFileSync(path)
  if (bytes.subarray(0, 2).toString() !== 'PK' && !bytes.subarray(0, 5).toString().startsWith('%PDF-'))
    throw Error('Missing document')
  return path
}
async function reports() {
  await wait('Resultatrapport', main, 25000)
  const list = main.locator('div.cursor-pointer').filter({ has: p.locator('p') })
  const total = await list.count()
  if (!total) throw Error('No reports')
  await check('Tabb till varje rapport', total + ' fokuserbara av ' + total, async () => {
    const keys = new Set()
    for (let n = 0; n < total + 12; n++) {
      await p.keyboard.press('Tab')
      const i = await list.evaluateAll((nodes) =>
        nodes.findIndex((node) => node.contains(document.activeElement)),
      )
      if (i >= 0) keys.add(i)
    }
    return keys.size + ' fokuserbara av ' + total
  })
  await check('Rapportval med länk eller knapp', total + ' namngivna kontroller', async () => {
    const n = await list.evaluateAll(
      (nodes) =>
        nodes.filter(
          (node) =>
            node.matches('button,a,[role=button],[role=link]') ||
            node.querySelector('button,a,[role=button],[role=link]'),
        ).length,
    )
    return n + ' namngivna kontroller'
  })
  await check('Välj 2026 och öppna Resultatrapport', 'Resultat enligt SQL ' + price + ' kr', async () => {
    if (!(await fiscal.innerText()).includes('2026')) await select(fiscal, /^2026/)
    await txt('Resultatrapport').click()
    await wait('Beräknat resultat', main, 45000)
    const text = (await content()).replace(/\s/g, '').replace(/−/g, '-')
    const result = text.match(/Beräknatresultat(-?[\d,]+)kr/)?.[1]
    return 'Resultat enligt SQL ' + Number(result?.replace(',', '.')) + ' kr'
  })
  view = '/reports/resultatrapport'
  await check('Exportera Excel', 'Innehåller beräknat resultat', async () => {
    const file = await download('Excel')
    return (
      execFileSync(
        'python3',
        [
          '-c',
          `import sys,zipfile,xml.etree.ElementTree as ET
with zipfile.ZipFile(sys.argv[1]) as z:
 root=ET.fromstring(z.read('xl/worksheets/sheet1.xml'))
 print(any(abs(float(v.text)-float(sys.argv[2]))<0.005 for v in root.findall('.//{*}v') if v.text))`,
          file,
          String(price),
        ],
        { encoding: 'utf8' },
      ).trim() === 'True'
    )
  })
  await check('Anpassat', 'Två datumfält', async () => {
    await click('Anpassat')
    return (await main.locator('input[type=date]:visible').count()) === 2
  })
  await check('Hela året', 'Datumfälten döljs', async () => {
    await click('Hela året')
    return (await main.locator('input[type=date]:visible').count()) === 0
  })
  await wait('Beräknat resultat', main, 35000)
  await check('Klicka konto 3001', 'Huvudbok för ett enda konto, 3001', async () => {
    await txt('3001').click()
    await wait('Konto från', main, 35000)
    const range = await main
      .locator('input[placeholder^="t.ex."]:visible')
      .evaluateAll((nodes) => nodes.map((el) => el.value))
    return range.join(',') === '3001,3001' && (await content()).includes('1 konton')
  })
  view = '/reports/huvudbok'
  await check('Exportera Excel efter konto 3001', '1 konto, endast 3001', async () => {
    const file = await download('Excel')
    const summary = execFileSync(
      'python3',
      [
        '-c',
        `import sys,zipfile,xml.etree.ElementTree as ET,re
with zipfile.ZipFile(sys.argv[1]) as z:
 root=ET.fromstring(z.read('xl/worksheets/sheet1.xml'))
 accounts={c.findtext('{*}is/{*}t') for c in root.findall('.//{*}c') if re.fullmatch(r'A[0-9]+',c.get('r',''))}
 values={v for v in accounts if v and re.fullmatch(r'[0-9]{4}',v)}
 print(len(values),int('3001' in values),int('1930' in values))`,
        file,
      ],
      { encoding: 'utf8' },
    )
    const [count, hasSales, hasBank] = summary.trim().split(' ').map(Number)
    return count === 1 && hasSales ? true : count + ' konton, även 1930 ' + (hasBank ? 'ja' : 'nej')
  })
  const from = main.getByPlaceholder('t.ex. 1510')
  const to = main.getByPlaceholder('t.ex. 1519')
  await check('Filtrera bokföringskonto utan rader', 'Tom träfflista', async () => {
    await from.fill('9999')
    await to.fill('9999')
    await click('Filtrera')
    await wait(/Inga bokförda verifikationer/, main, 33000)
    return true
  })
  await check('Byt konto efter tomt resultat', 'Filter går att justera', async () =>
    (await from.isVisible()) && (await to.isVisible()) ? true : 'Båda kontofälten dolda',
  )
  await check('Till rapportbiblioteket', 'Resultatrapport synlig', async () => {
    await click('Rapporter', 'link')
    await wait('Resultatrapport')
    return true
  })
}
async function bank() {
  const dates = main.locator('input[type=date]:visible')
  await dates
    .nth(1)
    .waitFor({ timeout: 325000 })
    .catch((error) => {
      if (error.name !== 'TimeoutError') throw error
    })
  const n = await dates.count()
  const ms = await p.evaluate(() => Math.floor(performance.now()))
  const loading = (await content()).includes('Laddar bankavstämning')
  record(
    'Bankavstämning vid lång historik',
    'Synligt datumfilter',
    n >= 2 ? 'Synligt datumfilter' : (loading ? 'Laddar fortfarande, ' : '') + n + ' datumfält',
    n >= 2 ? 'PASS' : 'BLOCKED',
    ms,
  )
}
try {
  await p.goto(origin + '/login')
  await p.locator('[name=email]').fill('owner@audit.example.org')
  await p.locator('[name=password]').fill(process.env.NKPW)
  await p.locator('form button[type=submit]').last().click()
  await p.waitForURL((u) => u.pathname !== '/login', { waitUntil: 'commit' })
  await series('EKV', books, journalChecks)
  await series('EKD', books, detailChecks)
  await series('EKK', books, accounts)
  await series('EKT', '/transactions', transactions)
  await series('EKR', '/reports', reports)
  await series('EKB', '/reports/bank-reconciliation', bank)
} finally {
  await browser.close()
}
if (failed) process.exitCode = 1
