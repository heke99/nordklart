// Test an offline XML download and synthetic reply only. No connection to a bank.
// Lab D and labbalanced are disposable fixtures from extended/control.mjs.
import { randomUUID } from 'node:crypto'
import { suite, sql, origin, uuid } from './suite.mjs'
import { launch, context } from '../ui/lab.mjs'
import { read } from '../inventory.mjs'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
const actor = 'labbalanced'
const company = uuid(
  sql(
    "select c.id from companies c join auth.users u on u.id=c.created_by where c.name='Lab D' and u.email='labbalanced@audit.example.org'",
  ),
)
const owner = uuid(sql(`select created_by from companies where id='${company}'`))
const scope = `company_id='${company}'`
const fixture = read('lib/payments/__tests__/supplier-pain001.test.ts')
const iban = fixture.match(/iban: '(SE\d{22})'/)?.[1]
const bic = fixture.match(/bic: '([A-Z]{8})'/)?.[1]
const bankgiro = fixture.match(/bankgiro: '(\d{3}-\d{4})'/)?.[1]
if (!iban || !bic || !bankgiro) throw Error('Missing local bank examples')
const prior = sql(`select name from suppliers where ${scope} and name ~ '^TESTFILE[a-f0-9]{8}$'`)
if (prior && !/^TESTFILE[a-f0-9]{8}$/.test(prior)) throw Error('Ambiguous lab fixtures')
const prefix = prior || 'TESTFILE' + randomUUID().slice(0, 8)
const supplier = prior
  ? uuid(sql(`select id from suppliers where ${scope} and name='${prefix}'`))
  : randomUUID()
const feed = '/api/payment-initiations'
const file = '/api/supplier-invoices/payment-file'
const date = '2026-12-29'
const countFiles = () => Number(sql('select count(*) from payment_initiations where ' + scope))
const items = [
  ['approved', 125.25, 0, 'SEK'],
  ['partially_paid', 200, 75, 'SEK'],
  ['registered', 350, 0, 'SEK'],
  ['paid', 410, 410, 'SEK'],
  ['approved', 41, 0, 'EUR'],
].map(([status, total, paid, ccy], n) => ({
  status,
  total,
  paid,
  ccy,
  n,
  id: prior
    ? uuid(
        sql(
          `select id from supplier_invoices where ${scope} and supplier_id='${supplier}' and supplier_invoice_number='${prefix}${n}' and status='${status}' and total=${total} and paid_amount=${paid}`,
        ),
      )
    : randomUUID(),
}))
const [full, _part, reg, paid, eur] = items.map((x) => x.id)
const debt = () =>
  sql(
    `select status,remaining_amount from supplier_invoices where ${scope} and supplier_id='${supplier}' order by arrival_number`,
  )
const base = () => Number(sql(`select count(*) from journal_entries where ${scope}`))
function getXmlInfo(xml) {
  return JSON.parse(
    execFileSync(
      'python3',
      [
        '-c',
        `import sys,json,xml.etree.ElementTree as ET
root=ET.fromstring(sys.stdin.buffer.read())
def text(k):return root.findtext('.//{*}GrpHdr/{*}'+k)
rows=root.findall('.//{*}CdtTrfTxInf')
ids=[r.findtext('.//{*}EndToEndId') for r in rows]
print(json.dumps([int(text('NbOfTxs')),float(text('CtrlSum')),len(rows),len(set(ids)),sorted(float(r.findtext('.//{*}InstdAmt')) for r in rows),all(r.find('.//{*}InstdAmt').get('Ccy')=='SEK' for r in rows)]))`,
      ],
      { input: xml, encoding: 'utf8' },
    ),
  )
}
function reply(messageId, group, records) {
  return {
    content: `<?xml version="1.0" encoding="UTF-8"?><Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.002.001.03"><CstmrPmtStsRpt><GrpHdr><MsgId>LAB-REPLY</MsgId></GrpHdr><OrgnlGrpInfAndSts><OrgnlMsgId>${messageId}</OrgnlMsgId><OrgnlMsgNmId>pain.001.001.03</OrgnlMsgNmId>${group ? '<GrpSts>' + group + '</GrpSts>' : ''}</OrgnlGrpInfAndSts><OrgnlPmtInfAndSts>${records.map(([ref, status]) => '<TxInfAndSts><OrgnlEndToEndId>' + ref + '</OrgnlEndToEndId><TxSts>' + status + '</TxSts></TxInfAndSts>').join('')}</OrgnlPmtInfAndSts></CstmrPmtStsRpt></Document>`,
  }
}
await suite(
  'transfers',
  async ({ check, compare, blocked }) => {
    if (
      sql(
        `select count(*) from company_settings where ${scope} and iban is null and bic is null and org_number is null`,
      ) !== '1' ||
      sql(`select count(*) from supplier_invoices where ${scope}`) !== (prior ? '5' : '0')
    )
      throw Error('Fresh Lab D required')
    const start = countFiles(),
      before = base()
    if (!prior)
      sql(`begin;
 insert into suppliers(id,company_id,user_id,name) values('${supplier}','${company}','${owner}','${prefix}');
 insert into supplier_invoices(id,company_id,user_id,supplier_id,arrival_number,supplier_invoice_number,invoice_date,due_date,currency,exchange_rate,subtotal,vat_amount,total,total_sek,paid_amount,remaining_amount,status) values
 ${items.map((r) => `('${r.id}','${company}','${owner}','${supplier}',${r.n + 1},'${prefix}${r.n}','2026-12-01','2026-12-30','${r.ccy}',${r.ccy === 'EUR' ? 11 : 1},${r.total},0,${r.total},${r.ccy === 'EUR' ? r.total * 11 : r.total},${r.paid},${r.total - r.paid},'${r.status}')`).join(',')};
 commit;`)
    const debts = debt()
    const body = (ids, payment_date = date) => ({ supplier_invoice_ids: ids, payment_date })
    const reject = (title, ids, dt) =>
      check(title, file, 'POST', body(ids, dt), (r) => r.http >= 400 && r.http < 500, true)
    let browser
    try {
      await reject('Saknat betalkonto för testbolaget', [full])
      sql(`update company_settings set iban='${iban}',bic='${bic}',org_number='5560000004' where ${scope}`)
      await reject('Saknad betalningsadress för leverantören', [full])
      sql(`update suppliers set bankgiro='${bankgiro}' where ${scope} and id='${supplier}'`)
      await reject('Betald och oattesterad utan betalbara fakturor', [paid, reg])
      await reject('EUR utanför SEK-filen', [eur])
      await reject('Tomt urval', [])
      await reject('Ogiltigt kalenderdatum', [full], '2026-12-32')
      compare('Inga betalfiler efter avslag', countFiles() - start, 0)
      browser = await launch()
      const ctx = await context(browser, actor, 1440)
      const page = await ctx.newPage()
      await page.goto(origin + '/supplier-invoices')
      const downloadButton = page.getByRole('button', { name: 'Skapa betalfil (2)', exact: true })
      await downloadButton.waitFor()
      const row = (n) => page.locator('main').getByText(prefix + n, { exact: true })
      compare(
        'Alla visar fem fakturor inklusive delbetald',
        (await row(1).isVisible()) &&
          (await Promise.all(items.map((r) => row(r.n).isVisible())).then((a) => a.every(Boolean))),
        true,
      )
      const tab = (label) => page.getByRole('tab', { name: label, exact: true })
      await tab('Att betala').click()
      compare('Att betala visar även delbetalning med rest 125', await row(1).isVisible(), true)
      compare(
        'Att betala döljer betald och oattesterad',
        [await row(2).isVisible(), await row(3).isVisible()],
        [false, false],
      )
      await tab('Betalda').click()
      compare(
        'Betalda visar endast helbetald',
        [await row(3).isVisible(), await row(0).isVisible()],
        [true, false],
      )
      await tab('Alla').click()
      const download = page.waitForEvent('download', { timeout: 15000 }).catch(() => null)
      const out = await check(
        'Skapa betalfil med två rader från webben',
        file,
        'POST',
        undefined,
        (r) => [
          r.http,
          r.json?.data?.initiation?.payment_count,
          Number(r.json?.data?.initiation?.total_amount ?? 0),
        ],
        [200, 2, 250.25],
        async () => {
          const start = performance.now()
          const [res] = await Promise.all([
            page.waitForResponse((r) => r.url() === origin + file && r.request().method() === 'POST'),
            downloadButton.click(),
          ])
          return { http: res.status(), ms: Math.round(performance.now() - start), json: await res.json() }
        },
      )
      const f = await download
      const init = out?.json?.data?.initiation
      if (!f || !init?.id) return blocked('Bankkvittens', 'Webben lämnade ingen fil eller referens')
      const id = uuid(init.id)
      const only = scope + " and id='" + id + "'"
      const xml = readFileSync(await f.path(), 'utf8')
      compare(
        'Nedladdad fil identisk med API och SQL',
        [
          xml === out.json.data.file.content,
          xml === sql('select file_content from payment_initiations where ' + only),
        ],
        [true, true],
      )
      compare('XML antal, kontrollsumma, rader, unika id, belopp, valuta', getXmlInfo(xml), [
        2,
        250.25,
        2,
        2,
        [125, 125.25],
        true,
      ])
      compare(
        'Filen innehåller enbart rätt två testposter',
        items.map((r) => xml.includes(prefix + r.n)),
        [true, true, false, false, false],
      )
      compare(
        'Inget verifikat och inga ändrade skulder av att ladda ned',
        [base() === before, debt() === debts],
        [true, true],
      )
      const list = () => JSON.parse(sql('select payments from payment_initiations where ' + only))
      const state = () => sql('select status from payment_initiations where ' + only)
      const ids = list().map((p) => p.end_to_end_id)
      const url = feed + '/' + id + '/status-report'
      await check(
        'Filhistorik efter hämtning',
        feed + '?kind=supplier_payment',
        'GET',
        undefined,
        (r) => r.json?.data?.find((p) => p.id === id)?.status,
        'exported',
      )
      await check(
        'Avvisa kvittens till annan fil',
        url,
        'POST',
        reply('LAB-DIFFERENT', 'RJCT', []),
        (r) => r.http >= 400 && r.http < 500,
        true,
      )
      compare('Fel kvittens lämnar filstatus intakt', state(), 'exported')
      const apply = (name, body, expected) =>
        check(name, url, 'POST', body, (r) => [r.http, r.json?.data?.initiation?.status], [200, expected])
      const partial = reply(init.message_id, 'PART', [
        [ids[1], 'RJCT'],
        [ids[0], 'ACCP'],
      ])
      await apply('Delvis godkänd kvittens i omvänd radordning', partial, 'partially_accepted')
      compare(
        'SQL kvittenser per betalnings-id',
        list().map((p) => p.status),
        ['accepted', 'rejected'],
      )
      await apply('Upprepa samma kvittens', partial, 'partially_accepted')
      compare('Exakt två kvittensrader efter omförsök', list().length, 2)
      await apply(
        'Första betalningen avräknad, andra avvisad',
        reply(init.message_id, 'PART', [[ids[0], 'ACSC']]),
        'partially_accepted',
      )
      compare(
        'Ändra endast angiven rad',
        list().map((p) => p.status),
        ['settled', 'rejected'],
      )
      await check(
        'Sen äldre kvittens ska inte backa slutstatus',
        url,
        'POST',
        reply(init.message_id, 'PDNG', [[ids[0], 'PDNG']]),
        (r) => r.http < 500 && state() === 'partially_accepted' && list()[0].status === 'settled',
        true,
      )
      compare(
        'Status efter gammalt besked',
        [state(), list().map((p) => p.status)],
        ['partially_accepted', ['settled', 'rejected']],
      )
      await check(
        'Okänd betalningsreferens får inte slutmarkera filen',
        url,
        'POST',
        reply(init.message_id, null, [['LAB-UNKNOWN', 'ACSC']]),
        (r) => r.http < 500 && state() !== 'settled',
        true,
      )
      compare('Gruppläge efter okänd referens får inte vara slutbetalt', state() === 'settled', false)
      compare(
        'Ingen bokföring eller fakturabetalning via kvittens',
        [base() === before, debt() === debts],
        [true, true],
      )
      const mixed = await check(
        'Urval med både betald och betalbar faktura varnar vid bortfall',
        file,
        'POST',
        body([full, paid]),
        (r) => (r.http >= 400 && r.http < 500) || !!r.json?.warnings?.length,
        true,
      )
      if (mixed?.http === 200)
        compare('Antal begärda och exporterade utan förklaring', mixed.json.data.initiation.payment_count, 2)
    } catch (e) {
      blocked('Betalfil i webben', e.name)
      console.log(
        e.stack
          .split('\n')
          .filter((l) => l.includes('transfers.mjs:'))
          .map((l) => l.split('transfers.mjs:').pop()),
      )
    } finally {
      if (browser) await browser.close()
      // Only the isolated fixture in this copy. No generated file leaves the lab.
      sql(`begin;update company_settings set iban=null,bic=null,org_number=null where ${scope};
 update suppliers set bankgiro=null where ${scope} and id='${supplier}';commit;`)
      compare(
        'Försöksbolagets bankinställningar återställda',
        sql(
          `select count(*) from company_settings where ${scope} and iban is null and bic is null and org_number is null`,
        ),
        '1',
      )
      compare(
        'Betalunderlag bevarade och inga verifikationer skapade',
        [debt() === debts, base() === before],
        [true, true],
      )
    }
  },
  actor,
)
