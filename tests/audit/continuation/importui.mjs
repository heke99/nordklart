// Run in the disposable local audit lab. No accounting calls are allowed, even on failure.
// Every CSV is generated in memory. All recorded facts exclude raw uploaded and parsed fields.
import { randomUUID } from 'node:crypto'
import { suite, sql, fixture, origin, uuid } from './suite.mjs'
import { context, launch } from '../ui/lab.mjs'

const supplier = 'Nordprov' + randomUUID().replaceAll('-', '').slice(0, 14) + ' ÅÄÖ'
const scope = `company_id='${fixture.company}' and name='${supplier}'`
const supplierRows = (condition = 'true') =>
  Number(sql(`select count(*) from suppliers where ${scope} and ${condition}`))
const obParse = '/api/import/opening-balance/parse'
const obExecute = '/api/import/opening-balance/execute'
const supplierParse = '/api/import/suppliers/parse'
const supplierExecute = '/api/import/suppliers/execute'
const obText = (a, b) => 'Konto;Kontonamn;Saldo\n1930;Bank;' + a + '\n2440;Skuld;' + b
const supplierText = (quoted) =>
  'Namn;Adress;Ort\n' + supplier + ';' + (quoted ? '"Gatan 1, bv"' : 'Gatan 1, bv') + ';Malmö'
const plain = obText('123,45', '-123,45')
const quoted = obText('"123,45"', '"-123,45"')
const supplierFacts = (r) => {
  const item = r.json?.data?.rows?.[0]
  return [r.http, !!item?.is_valid, item?.address_line1 === 'Gatan 1, bv', item?.city === 'Malmö']
}
const obFacts = (r) => {
  const v = r.json?.data
  return [r.http, v?.total_debit, v?.total_credit, v?.is_balanced, v?.warnings?.length]
}
const expectedBalance = [200, 123.45, 123.45, true, 0]
const btn = (root, name) => root.getByRole('button', { name, exact: true }).first()
const money = async (input) => Number(await input.inputValue())
const getVisualAmount = async (root, label) => {
  const text = await root
    .getByText(label, { exact: true })
    .first()
    .evaluate((n) => n.nextElementSibling?.textContent || '')
  return Number(text.replace(/[^\d,-]/g, '').replace(',', '.'))
}
async function runForWidth(s, ctx, width) {
  const mobile = width === 390
  const page = await ctx.newPage()
  await page.setViewportSize({ width, height: mobile ? 844 : 900 })
  page.setDefaultTimeout(8000)
  const root = page.locator('main').first()
  const rows = root.locator('table tbody tr:visible')
  const chooser = root.getByText('Välj fil', { exact: true }).first()
  const button = (name) => btn(root, name)
  const back = button('Tillbaka')
  const onward = button('Fortsätt')
  const post = button('Bokför ingående balanser')
  const amount = (index, side) => rows.nth(index).locator('input[type=number]').nth(side)
  const amounts = async () => [await money(amount(0, 0)), await money(amount(1, 1))]
  const click = (locator) => (mobile ? locator.tap() : locator.click())
  const compare = (title, actual, expected) => s.compare(width + ' px · ' + title, actual, expected)
  let posted = 0,
    executed = 0
  await page.route('**/*', (route) => {
    const request = route.request()
    const u = new URL(request.url())
    if (![origin, 'http://127.0.0.1:58431'].includes(u.origin)) return route.abort()
    if (u.pathname === obExecute) {
      posted++
      return route.abort()
    }
    if (['GET', 'HEAD', 'OPTIONS'].includes(request.method())) return route.continue()
    if (u.origin !== origin || request.method() !== 'POST') return route.abort()
    if ([obParse, supplierParse].includes(u.pathname)) return route.continue()
    if (u.pathname === supplierExecute && !mobile && executed === 0) {
      const data = request.postDataJSON()
      if (
        data?.update_duplicates === false &&
        data?.rows?.length === 1 &&
        data.rows[0].name === supplier &&
        supplierRows() === 0
      ) {
        executed++
        return route.continue()
      }
    }
    return route.abort()
  })
  async function observed(title, path, action, extract, expected) {
    return s.check(width + ' px · ' + title, path, 'POST', undefined, extract, expected, async () => {
      const start = performance.now()
      const [response] = await Promise.all([
        page.waitForResponse((r) => new URL(r.url()).pathname === path && r.request().method() === 'POST', {
          timeout: 14000,
        }),
        action(),
      ])
      const json = await response.json()
      return { http: response.status(), ms: Math.round(performance.now() - start), json }
    })
  }
  async function start(kind) {
    if (await button('Tillbaka till val').isVisible()) await click(button('Tillbaka till val'))
    else {
      await page.goto(origin + '/import', { waitUntil: 'load' })
      await page.waitForTimeout(500)
    }
    const card = root.locator('[role=button]').filter({ hasText: 'Importera CSV/Excel-data' }).first()
    await card.waitFor()
    if (!mobile && kind === 'balance') {
      await card.focus()
      await page.keyboard.press('Enter')
    } else await click(card)
    const name = kind === 'balance' ? 'Ingående balanser' : 'Leverantörer'
    if (kind === 'suppliers') await click(button(name))
    await chooser.waitFor()
    return (await button(name).getAttribute('aria-pressed')) === 'true'
  }
  async function upload(title, path, text, extract, expected) {
    await chooser.waitFor()
    const result = await observed(
      title,
      path,
      async () => {
        const [picker] = await Promise.all([page.waitForEvent('filechooser'), click(chooser)])
        await picker.setFiles({ name: 'lokalt-prov.csv', mimeType: 'text/csv', buffer: Buffer.from(text) })
      },
      extract,
      expected,
    )
    if (result?.http !== 200) throw Error('Parse failed')
    return result.json.data
  }
  async function guard(title, run) {
    try {
      await run()
    } catch (error) {
      s.blocked(
        width + ' px · ' + title,
        error.name === 'TimeoutError'
          ? 'Kontroll eller vy nåddes inte inom tidsgräns'
          : 'Vyn kunde inte slutföras',
      )
      console.log('steg', title, 'kod', error.name)
    }
  }
  async function widthCheck(label) {
    const outside = await page.evaluate(() =>
      Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
    )
    compare('Bredd på ' + label + ' utan horisontellt sidskroll i pixlar', outside, 0)
  }
  async function period(label, expected) {
    await click(onward)
    await post.waitFor()
    await root.getByText('Hämtar perioder...', { exact: true }).waitFor({ state: 'hidden' })
    compare(
      label + ' · visade debet och kredit i sammanfattningen',
      [await getVisualAmount(root, 'Total debet:'), await getVisualAmount(root, 'Total kredit:')],
      expected,
    )
    const green = await root.getByText('Balanserar', { exact: true }).isVisible()
    return [green, await post.isEnabled()]
  }
  try {
    await guard('Granska balans och rätta ören', async () => {
      compare('Öppna CSV och ingående balanser', await start('balance'), true)
      const focusable = await chooser.evaluate((el) => {
        const control = el.closest('label')
        return (
          !!control &&
          Array.from(control.querySelectorAll('input,button,[tabindex]')).some(
            (e) => e.tabIndex >= 0 && e.getClientRects().length > 0,
          )
        )
      })
      await button('Leverantörer').focus()
      await page.keyboard.press('Tab')
      const inside = await chooser.evaluate((el) => el.closest('label')?.contains(document.activeElement))
      compare(
        'Välj fil har en synlig fokuspunkt och nås efter sista kategorin',
        [focusable, inside],
        [true, true],
      )
      await upload('Semikolonfil med decimalkomma', obParse, plain, obFacts, expectedBalance)
      await onward.waitFor()
      compare('Förhandsgranskade debet och kredit behåller ören', await amounts(), [123.45, 123.45])
      await widthCheck('balansgranskning')
      const wrong = !(await amounts()).every((value) => value === 123.45)
      const warning = await root
        .getByText(/Debet och kredit balanserar inte|felaktig.*belopp|avrundat.*belopp/i)
        .isVisible()
      compare(
        'Fel belopp stoppas eller ger varning före nästa steg',
        !wrong || warning || (await onward.isDisabled()),
        true,
      )
      const [green, ready] = await period('Inlästa värden', [123.45, 123.45])
      compare(
        'Fel belopp får inte både grön balans och aktiv bokföringsknapp',
        wrong && green && ready,
        false,
      )
      await click(back)
      await onward.waitFor()
      await amount(0, 0).fill('123.45')
      compare(
        'Spärr och erbjudande om avrundning vid differens på 45 öre',
        [
          await onward.isDisabled(),
          await root
            .getByRole('button', { name: /Avrunda.*2099/ })
            .first()
            .isVisible(),
        ],
        [true, true],
      )
      const rounding = root.getByRole('button', { name: /Avrunda.*2099/ }).first()
      await click(rounding)
      const target = rows.last()
      compare(
        'Avrunda lägger en kreditrad på 2099 utan att bokföra',
        [
          await rows.count(),
          (await target.locator('input').first().inputValue()) === '2099',
          await money(amount(2, 1)),
          await onward.isEnabled(),
        ],
        [3, true, 0.45, true],
      )
      await click(target.locator('button').last())
      compare(
        'Ta bort avrundningsraden återställer spärren',
        [await rows.count(), await onward.isDisabled()],
        [2, true],
      )
      await amount(1, 1).fill('123.45')
      compare('Manuellt rättade ören tillåter nästa steg', await onward.isEnabled(), true)
      await click(button('Lägg till rad'))
      compare(
        'Tom extrarad blockerar fortsättning',
        [await rows.count(), await onward.isDisabled()],
        [3, true],
      )
      await click(rows.last().locator('button').last())
      compare('Ta bort tom rad återställer fortsättning', await onward.isEnabled(), true)
      const [correct] = await period('Manuellt rättade värden', [123.45, 123.45])
      compare('Manuellt rättade belopp balanserar', correct, true)
      await click(back)
      await onward.waitFor()
      compare('Tillbaka från period behåller manuellt rättade ören', await amounts(), [123.45, 123.45])
    })
    await guard('Citerad kontrollfil för balans', async () => {
      await start('balance')
      await upload(
        'Kontrollfil med citattecken runt svenska decimaler',
        obParse,
        quoted,
        obFacts,
        expectedBalance,
      )
      await onward.waitFor()
      compare('Citerade ören i granskningen', await amounts(), [123.45, 123.45])
      await period('Citerade värden', [123.45, 123.45])
      await click(back)
      await click(back)
      await chooser.waitFor()
      compare('Tillbaka två steg till filval', await chooser.isVisible(), true)
    })
    await guard('Kontroll av obalanserad svensk CSV', async () => {
      await start('balance')
      await upload(
        'Olika ören ger differens på 54 öre',
        obParse,
        obText('123,45', '-123,99'),
        (r) => obFacts(r).slice(0, 4),
        [200, 123.45, 123.99, false],
      )
      await onward.waitFor()
      compare('Obalanserad fil ska stoppa Fortsätt', await onward.isDisabled(), true)
      if (await onward.isEnabled()) {
        const [green, ready] = await period('Fil med differens på 54 öre', [123.45, 123.99])
        compare(
          'Obalanserad fil får inte grön balans och aktiv bokföringsknapp',
          [green, ready],
          [false, false],
        )
      }
    })
    compare('Antal anrop till bokföring av ingående balanser', posted, 0)

    const submit = button('Importera 1 rad')
    const expectedSupplier = [200, true, true, true]
    await guard('Leverantörens adresser genom guiden', async () => {
      compare('Öppna CSV och leverantörer', await start('suppliers'), true)
      const result = await upload(
        'Adress med komma i semikolonfil',
        supplierParse,
        supplierText(false),
        supplierFacts,
        expectedSupplier,
      )
      if (result.detected_columns.confidence < 0.8) {
        await onward.waitFor()
        const headings = await root.locator('table thead th').count()
        const fields = await rows.first().locator('td').count()
        compare('Kolumnkoppling har samma antal rubriker och värden', [headings, fields], [3, 3])
        const cellValues = await rows.first().locator('td').allInnerTexts()
        const cityIndex = cellValues.findIndex((text) => text.trim() === 'Malmö')
        const citySelector = root
          .getByRole('combobox')
          .filter({ hasText: /3: Ort/ })
          .first()
        await click(citySelector)
        await page.getByRole('option').first().waitFor()
        const choices = await page.getByRole('option').allInnerTexts()
        const available = choices.some((label) => label.startsWith(cityIndex + 1 + ':'))
        compare('Ortens värde finns i en valbar kolumn', [cityIndex + 1, available], [3, true])
        await page.keyboard.press('Escape')
        await widthCheck('kolumnkoppling')
        await observed(
          'Fortsätt med föreslagen koppling för namn, adress och ort',
          supplierParse,
          () => click(onward),
          supplierFacts,
          expectedSupplier,
        )
      }
      await submit.waitFor()
      const input = rows.first().locator('input').first()
      compare('Namn med ÅÄÖ finns i granskningsvyn', (await input.inputValue()) === supplier, true)
      const headers = await root.locator('table thead th').allInnerTexts()
      compare(
        'Adress och ort kan kontrolleras i sista steget',
        [headers.some((h) => /adress/i.test(h)), headers.some((h) => /ort/i.test(h))],
        [true, true],
      )
      const annotated = await rows.first().getByText('Ny', { exact: true }).isVisible()
      compare(
        'Felaktigt skiftad ort stoppas eller ger varning före import',
        !(annotated && (await submit.isEnabled())) || result.rows[0].city === 'Malmö',
        true,
      )
      await widthCheck('leverantörsgranskningen')
      await input.fill('')
      compare('Tomt leverantörsnamn spärrar import direkt efter ändring', await submit.isDisabled(), true)
      await input.fill(supplier)
      compare('Giltigt namn kan återställas', await submit.isEnabled(), true)
      if (mobile) {
        await click(rows.first().locator('button').last())
        compare(
          'Ta bort enda raden på mobil spärrar import',
          [await rows.count(), await button('Importera 0 rader').isDisabled()],
          [0, true],
        )
        return
      }
      if (supplierRows() !== 0 || result.rows[0].name !== supplier || result.duplicate_count !== 0)
        throw Error('Requires unique supplier')
      await observed(
        'Importera en ny testleverantör utan dubblettuppdatering',
        supplierExecute,
        () => click(submit),
        (r) => {
          const v = r.json?.data
          return [r.http, v?.success, v?.created, v?.updated, v?.failed]
        },
        [200, true, 1, 0, 0],
      )
      compare('SQL visar exakt en egen leverantör', supplierRows(), 1)
      if (supplierRows() !== 1) return
      const id = uuid(sql(`select id from suppliers where ${scope}`))
      await button('Ny import').waitFor()
      compare(
        'Resultatvyn visar lyckad import',
        await root.getByText('Leverantörer importerade', { exact: true }).first().isVisible(),
        true,
      )
      compare(
        'SQL · gatuadress och ort efter import',
        [
          supplierRows("address_line1='Gatan 1, bv'") === 1
            ? 'hel adress'
            : supplierRows("address_line1='Gatan 1'") === 1
              ? 'avkortad'
              : 'annan',
          supplierRows("city='Malmö'") === 1
            ? 'rätt ort'
            : supplierRows("city='bv'") === 1
              ? 'adressdel'
              : 'annan',
        ],
        ['hel adress', 'rätt ort'],
      )
      await s.check(
        'Läs om sparad leverantör via detalj-API',
        '/api/suppliers/' + id,
        'GET',
        undefined,
        (r) => {
          const v = r.json?.data
          return [r.http, v?.name === supplier, v?.address_line1 === 'Gatan 1, bv', v?.city === 'Malmö']
        },
        [200, true, true, true],
      )
      await click(button('Ny import'))
      await chooser.waitFor()
      compare('Ny import öppnar filväljaren igen', await chooser.isVisible(), true)
    })
    await guard('Citerad kontrollfil för leverantörer', async () => {
      await start('suppliers')
      const parsed = await upload(
        'Kontrollfil med citattecken runt adressen',
        supplierParse,
        supplierText(true),
        supplierFacts,
        expectedSupplier,
      )
      if (parsed.detected_columns.confidence < 0.8) {
        await onward.waitFor()
        compare(
          'Citerad adress har rätt antal värden under rubrikerna',
          await rows.first().locator('td').count(),
          3,
        )
        await observed(
          'Citerad adress efter kolumnkoppling',
          supplierParse,
          () => click(onward),
          supplierFacts,
          expectedSupplier,
        )
      }
      await submit.waitFor()
      await click(back)
      if (await onward.isVisible()) await click(back)
      await chooser.waitFor()
      compare('Leverantörsguiden kan avbrytas före import', await chooser.isVisible(), true)
      await click(button('Tillbaka till val'))
      compare(
        'Tillbaka till importval återställer startsidan',
        await root.getByText('Importera CSV/Excel-data', { exact: true }).isVisible(),
        true,
      )
    })
    compare('Antal utförda leverantörsimporter', executed, mobile ? 0 : 1)
  } finally {
    await page.close()
  }
}
await suite('importui', async (s) => {
  if (
    supplierRows() !== 0 ||
    sql('select count(*) from webhooks') !== '0' ||
    sql('select count(*) from webhook_endpoints') !== '0'
  )
    throw Error('Requires clean synthetic lab')
  const browser = await launch()
  try {
    const ctx = await context(browser, 'owner', 390)
    for (const width of [1440, 390]) await runForWidth(s, ctx, width)
  } finally {
    await browser.close()
    if (supplierRows() === 1) {
      const id = uuid(sql(`select id from suppliers where ${scope}`))
      await s.check(
        'Ta bort enbart egen testleverantör',
        '/api/suppliers/' + id,
        'DELETE',
        undefined,
        (r) => [r.http, r.json?.success],
        [200, true],
      )
    }
    s.compare('SQL · inga egna leverantörer kvar', supplierRows(), 0)
  }
})
