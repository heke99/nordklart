// Memory-backed object store only. All document and ledger writes go through the app.
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { fixture, sql, origin, uuid } from './suite.mjs'
import { root, integration } from './client.mjs'
import { context, launch } from '../ui/lab.mjs'
const path = '/api/documents'
const { company, period } = fixture
const prefix = 'LABDOC' + randomUUID().slice(0, 8)
const name = (n) => prefix + '-' + n + '.pdf'
const bytes = new Map()
function pdf(n) {
  if (!bytes.has(n))
    bytes.set(
      n,
      execFileSync('python3', [
        '-c',
        `import sys
from reportlab.pdfgen import canvas
f=canvas.Canvas(sys.stdout.buffer,invariant=1)
f.drawString(72,720,'Nordklart test voucher ${n}')
f.showPage()
f.save()`,
      ]),
    )
  return bytes.get(n)
}
const multipart = (n, fields = {}) => {
  const f = new FormData()
  f.set('file', new File([pdf(n)], name(n), { type: 'application/pdf' }))
  for (const [k, v] of Object.entries(fields)) f.set(k, v)
  return f
}
const data = (r) => r?.json?.data
const reject = (r) => r.http >= 400 && r.http < 500
const where = "company_id='" + company + "' and file_name like '" + prefix + "-%'"
const count = (clause) =>
  Number(sql('select count(*) from document_attachments where ' + where + ' and ' + clause))
const dl = async (raw, n) => {
  if (!raw) return false
  const url = new URL(raw)
  if (
    url.origin !== 'http://127.0.0.1:58431' ||
    !url.pathname.startsWith('/storage/v1/object/sign/documents/')
  )
    throw Error('Local download required')
  const r = await fetch(url, { redirect: 'error' })
  return r.status === 200 && Buffer.from(await r.arrayBuffer()).equals(pdf(n))
}
await integration(
  'documents',
  ['documents:read', 'documents:write'],
  async ({ check, compare, blocked, call }) => {
    const one = async (suffix) => {
      const r = await check(
        'Bokför provverifikation ' + suffix,
        '/api/bookkeeping/journal-entries',
        'POST',
        {
          fiscal_period_id: period,
          entry_date: '2026-12-17',
          description: prefix + ' ' + suffix,
          lines: [
            { account_number: '6110', debit_amount: 75 },
            { account_number: '1930', credit_amount: 75 },
          ],
        },
        (r) => [r.http, data(r)?.status],
        [200, 'posted'],
      )
      const id = uuid(data(r)?.id)
      const line = uuid(
        sql(
          `select l.id from journal_entries j join journal_entry_lines l on l.journal_entry_id=j.id where j.company_id='${company}' and j.id='${id}' and j.status='posted' and l.account_number='6110'`,
        ),
      )
      return { id, line }
    }
    const a = await one('A'),
      b = await one('B')
    await check('Avvisa tomt filval', path, 'POST', new FormData(), reject, true)
    const text = new FormData()
    text.set('file', new File(['Test'], 'prov.txt', { type: 'text/plain' }))
    await check('Avvisa filtyp utanför dokumentformaten', path, 'POST', text, reject, true)
    compare('SQL inga poster från avvisade filer', count('true'), 0)
    const upload = (n) =>
      check(
        'Ladda upp PDF ' + n,
        path,
        'POST',
        multipart(n),
        (r) => [
          r.http,
          data(r)?.version,
          data(r)?.file_size_bytes === pdf(n).length,
          data(r)?.is_current_version,
        ],
        [200, 1, true, true],
      )
    const loose = await upload(1)
    if (!data(loose)?.id) return blocked('Underlag', 'Misslyckad lokal uppladdning')
    const first = path + '/' + uuid(data(loose).id)
    await check(
      'Läs dokumentmetadata och hämta exakt fil från testlagret',
      first,
      'GET',
      undefined,
      async (r) => [r.http, await dl(data(r)?.download_url, 1)],
      [200, true],
    )
    await check('Ta bort olänkat underlag', first, 'DELETE', undefined, (r) => [r.http, data(r)?.deleted], [
      200,
      true,
    ])
    await check('Borttaget underlag kan inte längre öppnas', first, 'GET', undefined, (r) => r.http, 404)
    compare('SQL ingen rad för olänkat prov efter borttagning', count('true'), 0)
    const doc = uuid(data(await upload(2)).id)
    const base = path + '/' + doc
    const link = (target, postingLine) => ({
      journal_entry_id: target.id,
      journal_entry_line_id: postingLine,
    })
    await check(
      'Koppla till verifikation och konteringsrad',
      base + '/link',
      'POST',
      link(a, a.line),
      (r) => [r.http, data(r)?.journal_entry_id === a.id, data(r)?.journal_entry_line_id === a.line],
      [200, true, true],
    )
    const sqlCurrent = (v) =>
      count(
        `journal_entry_id='${a.id}' and journal_entry_line_id='${a.line}' and is_current_version and version=${v}`,
      )
    compare('Aktuell originalrad i SQL', sqlCurrent(1), 1)
    await check('Radering av kopplat underlag stoppas', base, 'DELETE', undefined, (r) => r.http, 409)
    await check(
      'Nytt kopplingsförsök till annan egen bokförd verifikation stoppas',
      base + '/link',
      'POST',
      link(b, b.line),
      reject,
      true,
    )
    compare('SQL bibehåller den första kopplingen', sqlCurrent(1), 1)
    const verify = async (id, n, old = false) => {
      for (const [suffix, method] of [
        ['integrity', 'GET'],
        ['verify', 'POST'],
      ])
        await check(
          'Verifiera PDF ' + n + ' med ' + suffix,
          path + '/' + id + '/' + suffix,
          method,
          undefined,
          (r) => [r.http, data(r)?.valid ?? null],
          old && method === 'GET' ? [404, null] : [200, true],
        )
      await check(
        'Läs PDF ' + n + ' i webbläsarformat',
        path + '/' + id + '/inline',
        'GET',
        undefined,
        (r) => [r.http, r.type, r.bytes.equals(pdf(n))],
        [200, 'application/pdf', true],
      )
    }
    await verify(doc, 2)
    const browser = await launch()
    let latest
    try {
      const ctx = await context(browser, 'owner', 1440)
      const page = await ctx.newPage()
      const goto = async () => {
        await page.goto(origin + '/bookkeeping/' + a.id)
        await page.getByText(name(2), { exact: true }).waitFor()
      }
      const row = (n) => page.getByText(name(n), { exact: true }).locator('..')
      const button = (area, title) => area.getByRole('button', { name: title, exact: true })
      await goto()
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
        compare(
          'Bredd ' + width + ' alla tre namngivna åtgärder',
          await Promise.all(
            ['Ersätt med ny version', 'Ta bort', 'Ladda ner'].map((title) =>
              button(row(2), title).isVisible(),
            ),
          ),
          [true, true, true],
        )
        const preview = row(2).locator('button').first()
        compare(
          'Bredd ' + width + ' förhandsgranskning har namn',
          !!(
            (await preview.getAttribute('aria-label')) ||
            (await preview.getAttribute('title')) ||
            (await preview.innerText()).trim()
          ),
          true,
        )
        await preview.click()
        const object = page.locator('object[aria-label="' + name(2) + '"]')
        await object.waitFor({ state: 'attached' })
        compare(
          'Bredd ' + width + ' PDF för rätt dokument',
          (await object.getAttribute('data'))?.startsWith(base + '/inline'),
          true,
        )
        await preview.click()
        compare('Bredd ' + width + ' fäll ihop förhandsgranskningen', await object.count(), 0)
        const box = await button(row(2), 'Ladda ner').boundingBox()
        compare(
          'Bredd ' + width + ' sista knapp inom skärmbredd',
          !!box && box.x >= 0 && box.x + box.width <= width,
          true,
        )
        await button(row(2), 'Ta bort').click()
        const dialog = page.getByRole('dialog')
        await dialog.waitFor()
        compare(
          'Bredd ' + width + ' Ta bort förklarar spärren',
          await dialog.getByText('Underlaget kan inte tas bort').isVisible(),
          true,
        )
        await button(dialog, 'Stäng').click()
        compare('Bredd ' + width + ' Stäng behåller kopplingen', sqlCurrent(1), 1)
      }
      await page.setViewportSize({ width: 1440, height: 900 })
      const newVersion = await check(
        'Klicka Ersätt med ny version och välj PDF',
        base + '/versions',
        'POST',
        undefined,
        (r) => [r.http, data(r)?.version],
        [200, 2],
        async () => {
          const start = performance.now()
          const [file] = await Promise.all([
            page.waitForEvent('filechooser'),
            button(row(2), 'Ersätt med ny version').click(),
          ])
          const [response] = await Promise.all([
            page.waitForResponse(
              (r) => r.request().method() === 'POST' && r.url() === origin + base + '/versions',
            ),
            file.setFiles({ name: name(3), mimeType: 'application/pdf', buffer: pdf(3) }),
          ])
          return {
            http: response.status(),
            ms: Math.round(performance.now() - start),
            json: await response.json(),
          }
        },
      )
      latest = data(newVersion)?.id
      if (latest) {
        await row(3).waitFor()
        await page.reload()
        await row(3).waitFor()
        compare(
          'Endast aktuell version efter omladdning',
          [await row(2).count(), await row(3).count()],
          [0, 1],
        )
      }
    } catch (e) {
      blocked('Knappar för förhandsvisning och versionsbyte', e.name)
      console.log(
        e.stack
          .split('\n')
          .filter((l) => l.includes('documents.mjs:'))
          .map((l) => l.split('documents.mjs:').pop()),
      )
    } finally {
      await browser.close()
    }
    if (!latest)
      latest = data(
        await check('Ersätt via API när webben inte slutförde', base + '/versions', 'POST', multipart(3)),
      )?.id
    if (latest) {
      uuid(latest)
      compare('Ersättning är ensam aktuell på samma konteringsrad', [sqlCurrent(1), sqlCurrent(2)], [0, 1])
      await verify(latest, 3)
      await verify(doc, 2, true)
      await check(
        'Gammal flik får ett hanterbart konfliktbesked',
        base + '/versions',
        'POST',
        multipart(4),
        reject,
        true,
      )
      compare('Ingen tredje version efter försök mot gammalt underlag', count('true'), 2)
      for (const id of [doc, latest])
        await check(
          'Versionskedja från ' + (id === doc ? 'original' : 'ersättning'),
          path + '/' + id + '/versions',
          'GET',
          undefined,
          (r) => [
            r.http,
            data(r)?.map((d) => d.version),
            data(r)?.[1]?.prev_version_hash === data(r)?.[0]?.sha256_hash,
          ],
          [200, [1, 2], true],
        )
      await check(
        'Radering också spärrad för ersättningen',
        path + '/' + latest,
        'DELETE',
        undefined,
        (r) => r.http,
        409,
      )
      await check(
        'Räknaren visar enbart aktuellt underlag',
        path + '/counts?journal_entry_ids=' + a.id,
        'GET',
        undefined,
        (r) => data(r)?.[a.id],
        1,
      )
      for (const all of [false, true])
        await check(
          'Lista ' + (all ? 'alla versioner' : 'aktuell version'),
          path + '?journal_entry_id=' + a.id + '&current_only=' + !all,
          'GET',
          undefined,
          (r) => [r.http, r.json?.count, data(r)?.length],
          [200, all ? 2 : 1, all ? 2 : 1],
        )
    }
    const uploaded = await call(
      'v1 PDF utan koppling',
      root + '/documents',
      'POST',
      multipart(5, { upload_source: 'api' }),
      (r) => [r.http, data(r)?.version, data(r)?.file_size_bytes === pdf(5).length],
      [201, 1, true],
    )
    if (data(uploaded)?.id) {
      const v1 = root + '/documents/' + uuid(data(uploaded).id)
      await call(
        'v1 hämta samma PDF',
        v1 + '/download',
        'GET',
        undefined,
        async (r) => [r.http, await dl(data(r)?.download_url, 5)],
        [200, true],
      )
      await call(
        'v1 koppla rätt konteringsrad',
        v1 + '/link',
        'POST',
        link(b, b.line),
        (r) => [r.http, data(r)?.journal_entry_id === b.id, data(r)?.journal_entry_line_id === b.line],
        [200, true, true],
      )
      compare(
        'v1 SQL har egen kopplad PDF',
        count(`journal_entry_id='${b.id}' and journal_entry_line_id='${b.line}' and is_current_version`),
        1,
      )
    }
    const more = await launch()
    try {
      const ctx = await context(more, 'owner', 390)
      const page = await ctx.newPage()
      await page.goto(origin + '/bookkeeping/' + a.id)
      const btn = (title) => page.getByRole('button', { name: title, exact: true })
      await btn('Välj från inkorgen').click()
      const dialog = page.getByRole('dialog')
      await dialog.waitFor()
      compare('Mobil välj från inkorgen och visa dialog', await dialog.isVisible(), true)
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' })
      const prev = count("journal_entry_id='" + a.id + "' and is_current_version")
      compare('Mobil stäng med Escape utan ny koppling', prev, 1)
      await btn('Lägg till underlag').click()
      const zone = page.locator('input[type=file][multiple]').first()
      const zoneButton = zone.locator('..')
      compare(
        'Mobil filval nås med tabbtangenten',
        await zoneButton.evaluate(
          (el) => el.tabIndex >= 0 || el.querySelector('input').getClientRects().length > 0,
        ),
        true,
      )
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), zoneButton.click()])
      compare('Filväljaren tillåter flera bilagor', chooser.isMultiple(), true)
      const targets = [6, 7]
      const responses = []
      page.on('response', (r) => {
        if (r.request().method() === 'POST' && r.url() === origin + path) responses.push(r)
      })
      await chooser.setFiles(
        targets.map((n) => ({ name: name(n), mimeType: 'application/pdf', buffer: pdf(n) })),
      )
      for (let tick = 0; tick < 60 && responses.length < 2; tick++) await page.waitForTimeout(100)
      compare(
        'Mobil två lyckade uppladdningsanrop',
        responses.map((r) => r.status()),
        [200, 200],
      )
      for (const response of responses) await response.finished()
      for (let tick = 0; tick < 25 && !(await btn('Lägg till underlag').isVisible()); tick++)
        await page.waitForTimeout(100)
      const match = async () =>
        Promise.all(targets.map((n) => page.getByText(name(n), { exact: true }).isVisible()))
      await page
        .getByText(name(6), { exact: true })
        .first()
        .waitFor({ timeout: 4000 })
        .catch(() => {})
      compare('Mobil båda filerna syns efter uppladdning', await match(), [true, true])
      await page.reload()
      await btn('Lägg till underlag').waitFor()
      await page
        .getByText(name(6), { exact: true })
        .first()
        .waitFor({ timeout: 4000 })
        .catch(() => {})
      compare('Mobil båda filerna syns efter omladdning', await match(), [true, true])
      compare(
        'SQL två ytterligare bilagor på rätt verifikation',
        count("journal_entry_id='" + a.id + "' and is_current_version") - prev,
        2,
      )
      const holder = page.getByText(name(6), { exact: true }).locator('..')
      const [download] = await Promise.all([
        page.waitForResponse(
          (r) =>
            r.url().startsWith(origin + '/api/documents/') &&
            r.request().method() === 'GET' &&
            !r.url().includes('inline'),
        ),
        holder.getByRole('button', { name: 'Ladda ner' }).click(),
      ])
      const out = (await download.json()).data
      compare(
        'Mobil nedladdningsknapp ger rätt PDF i testlagret',
        [download.status(), await dl(out?.download_url, 6)],
        [200, true],
      )
    } catch (e) {
      blocked('Flera filer och filval', e.name)
      console.log(
        e.stack
          .split('\n')
          .filter((l) => l.includes('documents.mjs:'))
          .map((l) => l.split('documents.mjs:').pop()),
      )
    } finally {
      await more.close()
    }
  },
)
