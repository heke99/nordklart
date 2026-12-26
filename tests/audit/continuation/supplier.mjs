// Synthetic accrual company, no uploads or payment orders. All journals via the app.
import { randomUUID, randomInt } from 'node:crypto'
import { suite, sql, origin, uuid, fixture } from './suite.mjs'
import { launch, context } from '../ui/lab.mjs'
import { item } from './client.mjs'
const supplier = item('suppliers', "name='Audit suppliers'")
const company = fixture.company
const scope = "company_id='" + company + "'"
const token = 'NKB' + randomUUID().slice(0, 8)
const ref = String(randomInt(10000000, 99999999))
const base = '/api/supplier-invoices'
const bill = (tag, reference) => ({
  supplier_id: supplier,
  supplier_invoice_number: token + tag,
  invoice_date: '2026-12-10',
  due_date: '2027-01-09',
  currency: 'SEK',
  payment_reference: reference,
  items: [
    { description: 'Lab A', account_number: '6110', amount: 120, vat_rate: 0.25 },
    { description: 'Lab B', account_number: '6110', amount: 40, vat_rate: 0.25 },
  ],
})
const own = (id) => scope + " and id='" + uuid(id) + "'"
const scalar = (q) => Number(sql(q))
const inspect = (id) =>
  sql(`select status,remaining_amount,paid_amount from supplier_invoices where ${own(id)}`)
    .split('|')
    .map((x, i) => (i ? Number(x) : x))
const creditCount = (id) =>
  scalar(
    `select count(*) from supplier_invoices where ${scope} and credited_invoice_id='${uuid(id)}' and is_credit_note and status<>'reversed'`,
  )
const rows = (id) =>
  scalar(
    `select count(*) from supplier_invoice_items i join supplier_invoices s on i.supplier_invoice_id=s.id where s.company_id='${company}' and s.id='${uuid(id)}'`,
  )
const totals = (ids) =>
  sql(`with entries as (select id from journal_entries where ${scope} and source_id in (${ids.map((x) => "'" + uuid(x) + "'").join(',')}) and status in ('posted','reversed'))
select count(distinct e.id),${['2440', '2641', '6110'].map((a) => "coalesce(sum(l.debit_amount-l.credit_amount) filter(where account_number='" + a + "'),0)").join(',')}
from journal_entries e join journal_entry_lines l on e.id=l.journal_entry_id where e.company_id='${company}' and e.status in ('posted','reversed') and (e.id in (select id from entries) or e.reverses_id in (select id from entries))`)
    .split('|')
    .map(Number)
await suite('supplier', async ({ check, compare, blocked }) => {
  const create = (name, body) =>
    check(
      name,
      base,
      'POST',
      body,
      (r) => [
        r.http,
        r.json?.data?.status,
        r.json?.data?.total,
        r.json?.data?.vat_amount,
        !!r.json?.data?.registration_journal_entry_id,
      ],
      [200, 'registered', 200, 40, true],
    )
  const primary = bill('A', ref)
  const first = await create('Registrera två rader för 160 plus 40 moms', primary)
  if (!first?.json?.data?.id) return blocked('Leverantörsflöde', 'Ingen ny testfaktura')
  const id = uuid(first.json.data.id),
    path = base + '/' + id
  compare('SQL två poster och oförändrad skuld', [rows(id), inspect(id)], [2, ['registered', 200, 0]])
  compare('Bokförda tal, antal samt netto 2440, 2641 och 6110', totals([id]), [1, -200, 40, 160])
  const rejected = (r) => r.http >= 400 && r.http < 500
  await check(
    'Avvisa upprepat fakturanummer',
    base,
    'POST',
    { ...primary, payment_reference: undefined },
    rejected,
    true,
  )
  await check(
    'Avvisa samma OCR på ny faktura',
    base,
    'POST',
    bill('B', ref.slice(0, 4) + ' ' + ref.slice(4)),
    rejected,
    true,
  )
  compare(
    'Endast original efter två omförsök',
    scalar(
      `select count(*) from supplier_invoices where ${scope} and supplier_invoice_number like '${token}%'`,
    ),
    1,
  )
  await check(
    'Byt förfallodag och intern kommentar',
    path,
    'PUT',
    { due_date: '2027-01-15', notes: 'Lab edited' },
    (r) => [r.http, r.json?.data?.due_date],
    [200, '2027-01-15'],
  )
  await check(
    'Läs om förfallodag och rader',
    path,
    'GET',
    undefined,
    (r) => [
      r.http,
      r.json?.data?.due_date,
      r.json?.data?.items?.length,
      r.json?.data?.notes === 'Lab edited',
    ],
    [200, '2027-01-15', 2, true],
  )
  const browser = await launch()
  try {
    const ctx = await context(browser, 'owner', 1440)
    const page = await ctx.newPage()
    const goto = async () => {
      await page.goto(origin + path.slice(4))
      await page.getByText(primary.supplier_invoice_number, { exact: false }).first().waitFor()
    }
    const button = (name, area = page) => area.getByRole('button', { name, exact: true })
    const dialog = page.getByRole('dialog')
    async function click(name, action, area = page) {
      const route = path + '/' + action
      return check(
        'Klicka ' + name,
        route,
        'POST',
        undefined,
        (r) => [r.http, r.json?.warnings?.length ?? 0],
        [200, 0],
        async () => {
          const start = performance.now()
          const [response] = await Promise.all([
            page.waitForResponse((r) => r.request().method() === 'POST' && r.url() === origin + route),
            button(name, area).click(),
          ])
          return {
            http: response.status(),
            ms: Math.round(performance.now() - start),
            json: await response.json(),
          }
        },
      )
    }
    await goto()
    await button('Ta bort').click()
    await button('Avbryt', dialog).click()
    compare('Avbryt borttagning lämnar båda raderna', rows(id), 2)
    await click('Godkänn', 'approve')
    await button('Kreditfaktura').waitFor()
    compare('Godkänd i SQL efter klick', inspect(id), ['approved', 200, 0])
    await check('Ändring efter attest spärras', path, 'PUT', { notes: 'Lab B' }, rejected, true)
    await button('Kreditfaktura').click()
    compare(
      'Krediteringsdialogen utlovar inte oåterkallelighet',
      (await dialog.innerText()).includes('kan inte ångras'),
      false,
    )
    await button('Avbryt', dialog).click()
    compare('Avbruten kredit utan kreditnota', creditCount(id), 0)
    await button('Kreditfaktura').click()
    const credit = await click('Registrera kreditfaktura', 'credit', dialog)
    if (!credit?.json?.data?.id) return blocked('Ångra kreditering', 'Saknar kreditnota')
    const creditId = uuid(credit.json.data.id)
    await button('Ångra kreditering').waitFor()
    compare('Originalets skuld noll i SQL', inspect(id), ['credited', 0, 0])
    compare('En kopplad kreditnota med samma antal rader', [creditCount(id), rows(creditId)], [1, 2])
    compare('Kredit nollar varje bokfört konto', totals([id, creditId]), [2, 0, 0, 0])
    await check('Samma kredit igen nekas', path + '/credit', 'POST', {}, rejected, true)
    await check(
      'Kreditnota får inte tas bort direkt',
      base + '/' + creditId,
      'DELETE',
      undefined,
      rejected,
      true,
    )
    await check(
      'Originalets id i kreditnotans GET',
      base + '/' + creditId,
      'GET',
      undefined,
      (r) => {
        const v = r.json?.data?.credited_original
        return [r.http, Array.isArray(v) ? 'lista' : 'objekt', v?.id === id]
      },
      [200, 'objekt', true],
    )
    await page.goto(origin + '/supplier-invoices/' + creditId)
    await page.getByText('Detta är en kreditfaktura', { exact: true }).waitFor()
    compare(
      'Ingen länk med odefinierat id',
      await page.locator('a[href="/supplier-invoices/undefined"]').count(),
      0,
    )
    const link = page.locator('a[href="/supplier-invoices/' + id + '"]').first()
    const found = await link.isVisible()
    compare('Kreditnotans länk pekar på originalet', found, true)
    if (found) await link.click()
    else await goto()
    await button('Ångra kreditering').waitFor()
    await button('Ångra kreditering').click()
    await button('Avbryt', dialog).click()
    compare('Avbruten ångring behåller krediteringen', creditCount(id), 1)
    await button('Ångra kreditering').click()
    await click('Ångra kreditering', 'uncredit', dialog)
    await button('Kreditfaktura').waitFor()
    compare('Originalets skuld återställd', inspect(id), ['approved', 200, 0])
    compare(
      'Makulerad kredit finns med båda raderna',
      [inspect(creditId)[0], rows(creditId), creditCount(id)],
      ['reversed', 2, 0],
    )
    compare('Kredit plus storno lämnar ursprungligt saldo', totals([id, creditId]), [3, -200, 40, 160])
    await check(
      'Ångra på nytt är verkningslöst',
      path + '/uncredit',
      'POST',
      {},
      (r) => [r.http, r.json?.data?.status],
      [200, 'approved'],
    )
    compare('Exakt tre verifikationer efter omförsök', totals([id, creditId]), [3, -200, 40, 160])
    const next = await check(
      'Kreditera på nytt efter ångring',
      path + '/credit',
      'POST',
      {},
      (r) => [r.http, !!r.json?.data?.id],
      [200, true],
    )
    if (next?.json?.data?.id) {
      const all = [id, creditId, uuid(next.json.data.id)]
      compare('En aktiv kredit och bokfört netto noll', [creditCount(id), totals(all)], [1, [4, 0, 0, 0]])
      await check('Andra ångringen', path + '/uncredit', 'POST', {}, (r) => r.http, 200)
      compare('Två krediter och två storno återställer skulden', totals(all), [5, -200, 40, 160])
    }
  } catch (e) {
    blocked('Kreditering i webbläsaren', e.name)
    console.log(
      e.stack
        .split('\n')
        .filter((l) => l.includes('supplier.mjs:'))
        .map((l) => l.split('supplier.mjs:').pop()),
    )
  } finally {
    await browser.close()
  }
  const second = await create('Ny egen testfaktura för ändring och borttagning', bill('C'))
  if (!second?.json?.data?.id) return blocked('Ta bort registrerad', 'Ingen egen ny testfaktura')
  const sid = uuid(second.json.data.id),
    detail = base + '/' + sid
  if (inspect(id)[0] !== 'approved')
    return blocked('Dubblettkontroll för ändring', 'Första fakturan inte längre attesterad')
  await check(
    'Ändring till befintligt OCR ska varna eller avvisas',
    detail,
    'PUT',
    { payment_reference: ref },
    rejected,
    true,
  )
  compare(
    'Två aktiva skulder delar inte OCR',
    scalar(
      `select count(*) from supplier_invoices where ${scope} and supplier_id='${supplier}' and payment_reference='${ref}' and status not in ('credited','reversed')`,
    ),
    1,
  )
  await check(
    'Ändra datum i registrerat läge utan serverfel',
    detail,
    'PUT',
    { invoice_date: '2026-11-30' },
    (r) => r.http < 500,
    true,
  )
  compare(
    'Fakturadatum stämmer med kopplad bokföringsdag',
    scalar(
      `select count(*) from supplier_invoices s join journal_entries j on s.registration_journal_entry_id=j.id and s.company_id=j.company_id where s.company_id='${company}' and s.id='${sid}' and s.invoice_date=j.entry_date`,
    ),
    1,
  )
  const web = await launch()
  try {
    const ctx = await context(web, 'owner', 1440)
    const page = await ctx.newPage()
    await page.goto(origin + detail.slice(4))
    await page
      .getByText(token + 'C', { exact: false })
      .first()
      .waitFor()
    await page.getByRole('button', { name: 'Ta bort', exact: true }).click()
    const confirm = page.getByRole('dialog').getByRole('button', { name: 'Ta bort', exact: true })
    await check(
      'Borttagning av egen faktura via knapp utan serverfel',
      detail,
      'DELETE',
      undefined,
      (r) => [200, 400, 409, 422].includes(r.http),
      true,
      async () => {
        const start = performance.now()
        const [response] = await Promise.all([
          page.waitForResponse((r) => r.request().method() === 'DELETE' && r.url() === origin + detail),
          confirm.click(),
        ])
        await response.finished()
        return { http: response.status(), ms: Math.round(performance.now() - start) }
      },
    )
  } finally {
    await web.close()
  }
  const remains = scalar(`select count(*) from supplier_invoices where ${own(sid)}`)
  compare(
    'SQL ingen kvarvarande bokning utan underlag',
    scalar(
      `select count(*) from journal_entries e where e.company_id='${company}' and e.source_id='${sid}' and e.status='posted' and not exists(select 1 from supplier_invoices s where s.company_id=e.company_id and s.id='${sid}')`,
    ),
    0,
  )
  compare(
    'Bibehållet underlag eller fullständig återföring vid borttagning',
    [remains, rows(sid), totals([sid]).slice(1)],
    remains ? [1, 2, [-200, 40, 160]] : [0, 0, [0, 0, 0]],
  )
})
