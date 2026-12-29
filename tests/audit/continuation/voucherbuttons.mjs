// Disposable pgflow9 only. Never persist a description, voucher number, URL or dynamic identifier.
import { suite, sql, origin, uuid, fixture } from './suite.mjs'
import { launch, context } from '../ui/lab.mjs'
if (!sql('show data_directory').endsWith('/pgflow9')) throw Error('Local pgflow9 required')
const company = uuid(fixture.company),
  period = uuid(fixture.period)
const scope =
  "e.company_id='" +
  company +
  "' and e.fiscal_period_id='" +
  period +
  "' and e.status in ('posted','reversed')"
const readRows = (q) => JSON.parse(sql("select coalesce(json_agg(t),'[]') from (" + q + ') t'))
const snapshot = () =>
  readRows(
    'select e.id,e.entry_date d,e.description descr,e.voucher_series||e.voucher_number v,l.account_number a,l.debit_amount dr,l.credit_amount cr from journal_entries e join journal_entry_lines l on l.journal_entry_id=e.id where ' +
      scope +
      ' order by e.id,l.sort_order,l.id',
  )
const lines = snapshot(),
  entries = Map.groupBy(lines, (l) => l.id),
  accounts = Map.groupBy(lines, (l) => l.a)
const invoices = readRows(
  "select i.supplier_id s,i.id,i.invoice_date d,i.registration_journal_entry_id je,e.voucher_series||e.voucher_number v,coalesce(e.description,'Leverantörsfaktura '||i.supplier_invoice_number) descr,round(i.remaining_amount*case when i.currency='SEK' then 1 else i.exchange_rate end,2) cr from supplier_invoices i left join journal_entries e on e.id=i.registration_journal_entry_id and e.company_id=i.company_id where i.company_id='" +
    company +
    "' and i.status in ('registered','approved','overdue','partially_paid') and i.remaining_amount>0",
)
const suppliers = Map.groupBy(invoices, (l) => l.s)
const amt = (x) => Number(String(x).replace(/\s/g, '').replace(',', '.').replace('−', '-') || '0')
const ore = (x) => Math.round(x * 100)
const sum = (xs, k) => xs.reduce((a, l) => a + ore(l[k]), 0)
const same = (a, b) =>
  a
    .map((x) => JSON.stringify(x))
    .sort()
    .join('\n') ===
  b
    .map((x) => JSON.stringify(x))
    .sort()
    .join('\n')
const journal = '/bookkeeping/'
await suite('voucherbuttons', async ({ compare, blocked }) => {
  const browser = await launch()
  try {
    await Promise.all(
      ['owner', 'viewer'].map(async (actor) => {
        const c = await context(browser, actor, 390)
        try {
          await c.route('**/*', (r) =>
            [origin, 'http://127.0.0.1:58431'].includes(new URL(r.request().url()).origin) &&
            ['GET', 'HEAD', 'OPTIONS'].includes(r.request().method())
              ? r.continue()
              : r.abort(),
          )
          const p = await c.newPage(),
            main = p.locator('main').last()
          p.setDefaultTimeout(13000)
          for (const width of [1440, 390]) {
            await p.setViewportSize({ width, height: width === 390 ? 844 : 900 })
            const tag = actor + ' ' + width + ' px '
            const test = (label, actual, expected = true) => compare(tag + label, actual, expected)
            const btn = (name) => main.getByRole('button', { name, exact: true }).first()
            const visit = (path) => p.goto(origin + path, { waitUntil: 'domcontentloaded' })
            async function attempt(label, run) {
              try {
                await run()
              } catch (e) {
                blocked(tag + label, e.name)
                console.log(
                  e.stack
                    .split('\n')
                    .filter((l) => l.includes('voucherbuttons.mjs'))
                    .slice(0, 2)
                    .map((l) => l.match(/mjs:(\d+)/)?.[1]),
                )
              }
            }
            async function follow(a, id, label) {
              const [popup] = await Promise.all([
                c.waitForEvent('page', { timeout: 7500 }),
                a.click({ modifiers: ['Control'] }),
              ])
              try {
                const area = popup.locator('main').last()
                const entry = entries.get(id)
                await area.getByText(entry[0].d, { exact: true }).first().waitFor({ timeout: 15000 })
                const body = await area.innerText()
                test(
                  label + ' klick till rätt verifikation, datum och beskrivning',
                  [
                    new URL(popup.url()).pathname === journal + id,
                    body.includes(entry[0].d),
                    body.includes(entry[0].descr),
                    body.includes(entry[0].v),
                  ],
                  [true, true, true, true],
                )
              } finally {
                await popup.close()
              }
            }
            await attempt('Bokföring', async () => {
              await visit('/bookkeeping')
              const cards = main.locator('[data-journal-header]:has(a[href^="/bookkeeping/"]):visible')
              await cards.nth(19).waitFor({ timeout: 35000 })
              const year = main.getByRole('combobox').first()
              if (!(await year.innerText()).includes('2026')) {
                await year.click()
                await p.getByRole('option', { name: /^2026/ }).click()
              }
              await main.getByText(/Sida 1 av 7/).waitFor({ timeout: 30000 })
              const ids = await cards.evaluateAll((els) =>
                els.map((b) => b.querySelector('a').getAttribute('href').split('/').pop()),
              )
              test(
                'Antal unika Testpost på första sidan och antal kända i SQL',
                [ids.length, new Set(ids).size, ids.filter((id) => entries.has(id)).length],
                [20, 20, 20],
              )
              for (const [i, id] of ids.entries()) {
                const row = cards.nth(i),
                  label = 'Testpost ' + (i + 1),
                  expected = entries.get(uuid(id))
                if (!expected) {
                  blocked(tag + label, 'Saknas i årets SQL')
                  continue
                }
                await row.click()
                const panel = row.locator('..')
                const link = panel.getByRole('link', { name: 'Visa detaljer', exact: true })
                await link.waitFor()
                const actual = await panel
                  .locator('div.rounded-lg.border.p-3')
                  .evaluateAll((nodes) =>
                    nodes.map((el) => [
                      el.querySelector('.font-mono')?.textContent?.trim(),
                      el.querySelector('.justify-between > span')?.textContent,
                      el.querySelector('.tabular-nums')?.textContent,
                    ]),
                  )
                const summary = await panel
                  .locator('div.rounded-lg.font-semibold span.tabular-nums')
                  .allTextContents()
                const header = await row.innerText()
                test(
                  label + ' verifikat, datum, beskrivning, konton, debet, kredit och detaljlänk',
                  [
                    (await row.locator('button[aria-expanded]').getAttribute('aria-expanded')) === 'true',
                    header.includes(expected[0].v) &&
                      header.includes(expected[0].d) &&
                      header.includes(expected[0].descr),
                    same(
                      actual.map(([a, sign, v]) => [a, sign, ore(amt(v))]),
                      expected.map((l) => [l.a, l.dr > 0 ? 'Debet' : 'Kredit', ore(l.dr || l.cr)]),
                    ),
                    ...summary.map((v) => ore(amt(v))),
                    (await link.getAttribute('href')) === journal + id,
                  ],
                  [true, true, true, sum(expected, 'dr'), sum(expected, 'cr'), true],
                )
                if (i === 0 && width === 1440) await attempt('Detaljlänk', () => follow(link, id, label))
              }
              await cards.last().click()
              test(
                'Sista raden stänger efter andra klicket',
                await main.locator('[data-journal-header] button[aria-expanded=true]').count(),
                0,
              )
              await btn('Nästa').click()
              await main.getByText('Sida 2 av 7').waitFor()
              await cards.nth(19).waitFor()
              const next = await cards.evaluateAll((els) =>
                els.map((b) => b.querySelector('a').getAttribute('href').split('/').pop()),
              )
              test(
                'Nästa 20 verifikat är distinkta SQL-poster',
                [new Set([...ids, ...next]).size, next.filter((id) => entries.has(id)).length],
                [40, 20],
              )
              await btn('Föregående').click()
              await main.getByText('Sida 1 av 7').waitFor()
              await cards.nth(19).waitFor()
              test(
                'Föregående återställer exakt samma ordning',
                JSON.stringify(
                  await cards.evaluateAll((els) =>
                    els.map((b) => b.querySelector('a').getAttribute('href').split('/').pop()),
                  ),
                ) === JSON.stringify(ids),
              )
            })
            for (const [name, path, prefix] of [
              ['Reskontra', 'supplier-ledger', 'sup-'],
              ['Förenklad', 'trial-balance', 'tb-'],
            ]) {
              await attempt(name, async () => {
                if (name !== 'Detaljerad') await visit('/reports/' + path)
                if (name !== 'Reskontra') await btn(name).click({ timeout: 40000 })
                const isTB = path === 'trial-balance'
                const toggles = main.locator('button[aria-controls^="expansion-' + prefix + '"]:visible')
                await toggles.first().waitFor({ timeout: 17000 })
                const ids = await toggles.evaluateAll((els) =>
                  els.map((el) => el.getAttribute('aria-controls')),
                )
                const wanted = isTB ? accounts : suppliers
                test(
                  name + ' antal Visa verifikat och exakt SQL-urval',
                  [
                    ids.length,
                    same(
                      ids,
                      [...wanted.keys()].map((k) => 'expansion-' + prefix + k),
                    ),
                  ],
                  [wanted.size, true],
                )
                let visible = 0,
                  unlinked = 0
                for (const [i, control] of ids.entries()) {
                  const key = control.slice(('expansion-' + prefix).length)
                  const rows = wanted.get(key)
                  const label = name + ' ' + (isTB ? key : 'rad ' + (i + 1))
                  if (!rows) {
                    blocked(tag + name, 'Okänd rad i SQL')
                    continue
                  }
                  const toggle = main.locator('button[aria-controls="' + control + '"]'),
                    area = main.locator('[id="' + control + '"]')
                  const amounts = await toggle.evaluate((b) =>
                    Array.from(b.closest('tr').cells, (c) => c.innerText),
                  )
                  const gross = isTB ? sum(rows, 'dr') : 0,
                    credit = sum(rows, 'cr')
                  let rowOK
                  if (!isTB) rowOK = ore(amt(amounts.at(-1))) === credit
                  else if (name === 'Förenklad')
                    rowOK = ore(amt(amounts[4])) === (/^[23]/.test(key) ? -1 : 1) * (gross - credit)
                  else rowOK = ore(amt(amounts[3])) === gross && ore(amt(amounts[4])) === credit
                  await toggle.click()
                  await area
                    .locator('tbody tr,.text-destructive,.text-muted-foreground:not(th)')
                    .first()
                    .waitFor({ timeout: 15000 })
                  const extract = async () =>
                    area
                      .locator('tbody tr')
                      .evaluateAll((els) =>
                        els.map((el) => [
                          el.querySelector('a')?.getAttribute('href') ?? null,
                          ...Array.from(el.cells, (c) => c.textContent.trim()),
                        ]),
                      )
                  const got = await extract()
                  visible += got.length
                  unlinked += got.filter((x) => !x[0]).length
                  const valid = got.map(([href, v, d, descr, dr, cr]) => [
                    href,
                    v,
                    d,
                    descr,
                    ore(amt(dr)),
                    ore(amt(cr)),
                  ])
                  const expect = rows.map((l) => {
                    const target = isTB ? l.id : l.je
                    return [
                      target ? journal + target : null,
                      l.v || '—',
                      l.d,
                      l.descr,
                      ore(l.dr || 0),
                      ore(l.cr),
                    ]
                  })
                  test(
                    label +
                      ' Visa verifikat, totalsumma, radantal och samtliga länkar, datum, texter och belopp',
                    [
                      (await toggle.getAttribute('aria-expanded')) === 'true',
                      rowOK,
                      got.length,
                      same(valid, expect),
                    ],
                    [true, true, rows.length, true],
                  )
                  if (i === 0 && width === 1440 && isTB && got[0]?.[0])
                    await attempt(label + ' underlag', () =>
                      follow(area.locator('a').first(), uuid(got[0][0].split('/').pop()), label),
                    )
                  if (i === 0) {
                    await toggle.click()
                    await area.waitFor({ state: 'detached' })
                    await toggle.click()
                    const reopened = await extract()
                    test(label + ' dölj och visa igen med oförändrat innehåll', same(reopened, got))
                  }
                  await toggle.click()
                }
                test(
                  name + ' SQL-rader totalt i samtliga paneler',
                  visible,
                  isTB ? lines.length : invoices.length,
                )
                if (!isTB)
                  test(
                    name + ' antal rader utan registreringsverifikation enligt SQL',
                    unlinked,
                    invoices.filter((i) => !i.je).length,
                  )
              })
            }
          }
        } finally {
          await c.close()
        }
      }),
    )
  } finally {
    await browser.close()
  }
  compare('Samma bokförda rader efter samtliga läsningar', same(snapshot(), lines), true)
})
