// One bank row, one PDF uploaded through the ordinary local storage emulator.
import { randomUUID } from 'node:crypto'
import { suite, sql, origin, uuid } from './suite.mjs'
import { makeK2, evidence } from './k2lab.mjs'
import { launch, context } from '../ui/lab.mjs'
if (!sql('show data_directory').endsWith('/pgflow10') || process.env.AUDIT_DOCUMENTS !== '1')
  throw Error('Local synthetic copy required')
const { company, owner, actor, where } = await makeK2('labpresscash', '556106')
const tx = randomUUID()
sql(
  "insert into transactions(id,user_id,company_id,date,description,amount,currency) values('" +
    tx +
    "','" +
    owner +
    "','" +
    company +
    "','2026-03-16','Lab butik',-125,'SEK')",
)
const count = (doc) =>
  Number(
    sql(
      'select count(*) from transactions where ' +
        where +
        " and id='" +
        tx +
        "' and journal_entry_id is null and document_id " +
        (doc ? "='" + doc + "'" : 'is null'),
    ),
  )
await suite(
  'cashfile',
  async ({ compare, check, blocked }) => {
    compare('SQL obokförd bankrad utan underlag', count(null), 1)
    const f = evidence(125),
      buf = Buffer.from(await f.get('file').arrayBuffer())
    f.delete('statement_balance')
    const uploaded = await check(
      'Spara ny PDF i lokalt filminne',
      '/api/documents',
      'POST',
      f,
      (r) => [r.http, r.json?.data?.file_size_bytes],
      [200, buf.length],
    )
    if (!uploaded?.json?.data?.id) return blocked('Bankbilaga', 'Kunde inte spara provfilen')
    const doc = uuid(uploaded.json.data.id)
    const endpoint = '/api/transactions/' + tx + '/attach-document'
    await check(
      'Koppla bilagan till rätt bankrad',
      endpoint,
      'POST',
      { document_id: doc },
      (r) => [r.http, r.json?.data?.document_id === doc, r.json?.data?.transaction_id === tx],
      [200, true, true],
    )
    compare('SQL samma bilaga på raden', count(doc), 1)
    for (const width of [390, 1440]) {
      const b = await launch()
      try {
        const ctx = await context(b, 'public', width),
          p = await ctx.newPage()
        const tap = (el) => (width === 390 ? el.tap() : el.click())
        p.setDefaultTimeout(18000)
        await p.goto(origin + '/login?next=/transactions')
        await p.locator('[name=email]').fill(actor + '@audit.example.org')
        await p.locator('[name=password]').fill(process.env.NKPW)
        await tap(p.locator('form button[type=submit]').last())
        await p.waitForURL((u) => u.pathname !== '/login', { waitUntil: 'domcontentloaded' })
        if (new URL(p.url()).pathname !== '/transactions') await p.goto(origin + '/transactions')
        const row = p.locator('[data-tx-id="' + tx + '"]')
        const button = row.getByRole('button', { name: 'Öppna bifogat underlag' })
        await button.waitFor()
        const opened = ctx
          .waitForEvent('response', {
            predicate: (r) => r.url().startsWith('http://127.0.0.1:58431/storage/v1/object/sign/documents/'),
            timeout: 9000,
          })
          .catch(() => null)
        const [meta] = await Promise.all([
          p.waitForResponse((r) => r.url() === origin + '/api/documents/' + doc),
          tap(button),
        ])
        const json = await meta.json()
        const href = new URL(json.data.download_url)
        if (
          href.origin !== 'http://127.0.0.1:58431' ||
          !href.pathname.startsWith('/storage/v1/object/sign/documents/')
        )
          throw Error('Nonlocal file')
        const res = await fetch(href, { redirect: 'error' })
        compare(
          width + ' metadata rätt dokument och hämtad PDF identisk',
          [meta.status(), json.data.id === doc, res.status, Buffer.from(await res.arrayBuffer()).equals(buf)],
          [200, true, 200, true],
        )
        const viewed = await opened
        compare(
          width + ' webbläsaren öppnar samma PDF',
          [viewed?.url() === href.href, viewed?.status()],
          [true, 200],
        )
        compare(width + ' transaktionsvyn kvar efter öppning', [await row.isVisible(), count(doc)], [true, 1])
      } catch (e) {
        blocked(width + ' Öppna sparad bilaga', e.name)
      } finally {
        await b.close()
      }
    }
    await check(
      'Koppla loss från ej bokförd rad',
      endpoint,
      'DELETE',
      undefined,
      (r) => [r.http, r.json?.data?.document_id],
      [200, null],
    )
    compare('SQL bankrad kvar utan koppling', count(null), 1)
    compare(
      'SQL underlaget finns kvar efter frånkoppling',
      Number(sql('select count(*) from document_attachments where ' + where + " and id='" + doc + "'")),
      1,
    )
  },
  actor,
)
