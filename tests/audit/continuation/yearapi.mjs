import { sql, uuid } from './suite.mjs'
import { makeK2, evidence } from './k2lab.mjs'
import { randomUUID } from 'node:crypto'
import { integration } from './client.mjs'
const { actor, company, org, where } = await makeK2('labyearapi', '556071')
const root = '/api/v1/companies/' + company
const fp = '/api/bookkeeping/fiscal-periods',
  journal = '/api/bookkeeping/journal-entries'
const data = (r) => r?.json?.data
const code = (r) => r.http
const nums = (q) => sql(q).split('|').map(Number)
const body = (y) => ({ name: 'Lab ' + y, period_start: y + '-01-01', period_end: y + '-12-31' })
const periodFor = (y) =>
  sql('select id from fiscal_periods where ' + where + " and period_start='" + body(y).period_start + "'")
const entries = (id) => where + " and fiscal_period_id='" + uuid(id) + "'"
const counts = (id) =>
  nums(
    "select count(*),count(*) filter(where status='posted'),count(*) filter(where status='draft'),count(*) filter(where status='reversed') from journal_entries where " +
      entries(id),
  )
const url = (id, key) => fp + '/' + uuid(id) + (key ? '/' + key : '')
const line = (account_number, debit_amount = 0, credit_amount = 0) => ({
  account_number,
  debit_amount,
  credit_amount,
})
const book = (id, date, amount = 125) => ({
  fiscal_period_id: uuid(id),
  entry_date: date,
  voucher_series: 'L',
  description: 'Lab försäljning',
  source_type: 'manual',
  lines: [line('1930', amount), line('3001', 0, amount * 0.8), line('2611', 0, amount * 0.2)],
})
const file = (amount, year = 2024) => ({
  name: 'lab' + amount + '.se',
  mimeType: 'text/plain',
  buffer: Buffer.from(`#FLAGGA 0
#FORMAT PC8
#SIETYP 4
#PROGRAM "Lab" "1.0"
#GEN 20260101
#ORGNR ${org}
#FNAMN "Lab SIE"
#RAR 0 ${year}0101 ${year}1231
#KONTO 1930 "Bank"
#KONTO 2091 "Kapital"
#VER "A" 1 ${year}0524 "Lab SIE"
{
#TRANS 1930 {} ${amount}
#TRANS 2091 {} -${amount}
}
#UB 0 1930 ${amount}
#UB 0 2091 -${amount}
`),
})
const refused = (r) => r.http >= 400 && r.http < 500
const status = (id) =>
  nums(
    'select count(locked_at),count(*) filter(where is_closed),count(closing_entry_id) from fiscal_periods where ' +
      where +
      " and id='" +
      uuid(id) +
      "'",
  )
const total = (id) =>
  nums(
    'select ' +
      ['1930', '2611', '2099']
        .map((a) => "coalesce(sum(debit_amount-credit_amount) filter(where account_number='" + a + "'),0)")
        .join(',') +
      ' from journal_entry_lines where journal_entry_id in(select id from journal_entries where ' +
      entries(id) +
      " and status in('posted','reversed'))",
  )
const direct = process.argv.includes('--open')
await integration(
  direct ? 'yearopen' : 'yearapi',
  ['compliance:read', 'year_end:read', 'year_end:write', 'bookkeeping:write', 'operations:read'],
  async ({ call, check, compare, blocked }) => {
    const post = (name, path, body, extract = code, expected = 200) =>
      check(name, path, 'POST', body, extract, expected)
    const run = (name, path, body, extract = code, expected = 200, key) =>
      call(name, path, 'POST', body, extract, expected, key)
    const poll = async (name, r, extract, expected) => {
      if (!data(r)?.operation_id) return blocked(name, 'Inget operationsnummer')
      const link = '/api/v1/operations/' + uuid(data(r).operation_id)
      compare(name + ' sökväg för uppföljning', data(r)?.poll_url === link, true)
      return call(
        name,
        link,
        'GET',
        undefined,
        (x) => [x.http, data(x)?.status, ...extract(data(x)?.result)],
        [200, 'succeeded', ...expected],
      )
    }
    const created = await post('Eget räkenskapsår i testbolaget', fp, body(2025), code, 201)
    const id = periodFor(2025)
    if (!id || id !== data(created)?.id) return blocked('V1 bokslut', 'År saknas')
    const project = root + '/year-end/projects',
      period = root + '/fiscal-periods/' + id
    const count = () =>
      Number(
        sql('select count(*) from year_end_projects where ' + where + " and fiscal_period_id='" + id + "'"),
      )
    const payload = { fiscal_period_id: id, source: 'api', next_action: 'Lokal avstämning' }
    const before = count()
    compare('SQL årsskapande ger ett projekt', before, 1)
    await call(
      'Läs det förberedda projektet',
      project,
      'GET',
      undefined,
      (r) => [r.http, data(r)?.filter((a) => a.fiscal_period_id === id).length],
      [200, 1],
    )
    await run(
      'Förhandsvisning identifierar redan befintligt projekt',
      project + '?dry_run=true',
      payload,
      (r) => [r.http, data(r)?.status ?? null],
      [409, null],
    )
    compare('SQL förhandsvisning sparar ingenting', count(), before)
    await run('Samma projekt avvisas vid verklig lagring', project, payload, refused, true)
    compare('SQL fortfarande ett projekt', count(), 1)
    await run('Stoppa stängning innan låsning', period + '/close', {}, refused, true)
    compare('SQL öppet efter försök', status(id), [0, 0, 0])
    await post('Bokför försäljning 125 kr', journal, book(id, '2025-03-01'))
    compare('SQL bank, moms och årets resultat före bokslut', total(id), [125, -25, 0])
    await post(
      'Manuell bankavstämning med lokal PDF',
      url(id, 'manual-cash-reconciliation'),
      evidence(125),
      code,
      201,
    )
    const fx = await run(
      'Valutaomvärdering utan utländska poster',
      period + '/currency-revaluation',
      { as_of_date: '2025-12-31' },
      code,
      202,
    )
    await poll(
      'Omvärderingen är klar utan post',
      fx,
      (x) => [x?.item_count, x?.net_effect, x?.revaluation_entry_id],
      [0, 0, null],
    )
    compare('SQL inga extra verifikationer', counts(id), [1, 1, 0, 0])
    await run('Bokslut utan förslag stoppas', period + '/year-end', {}, refused, true)
    const getPreview = (title) =>
      check(
        title,
        url(id, 'year-end'),
        'GET',
        undefined,
        (r) => [r.http, data(r)?.preview?.netResult ?? null, !!data(r)?.preview?.previewId],
        [200, 100, true],
      )
    const pre = await getPreview('Hämta granskningsförslag i öppet år')
    if (!direct) {
      const lockKey = randomUUID()
      await run(
        'Lås året enligt v1-flödet',
        period + '/lock',
        {},
        (r) => [r.http, !!data(r)?.locked_at, data(r)?.is_closed],
        [200, true, false],
        lockKey,
      )
      await run(
        'Låsning med samma referens',
        period + '/lock',
        {},
        (r) => [r.http, r.replayed],
        [200, true],
        lockKey,
      )
      compare('SQL låst utan stängning', status(id), [1, 0, 0])
      await run('Stäng inte innan bokslutet är genomfört', period + '/close', {}, refused, true)
      compare(
        'SQL ingen ändring av låsning eller saldo',
        [status(id), total(id)],
        [
          [1, 0, 0],
          [125, -25, 0],
        ],
      )
    }
    await call(
      'Läs kontroll av bokslutskrav direkt före genomförande',
      root + '/compliance/check?type=year_end_readiness&fiscal_period_id=' + id,
      'GET',
      undefined,
      (r) => [r.http, data(r)?.ready, data(r)?.findings?.length, data(r)?.details?.trial_balance_balanced],
      [200, true, 0, true],
    )
    const preview = direct ? pre : await getPreview('Hämta bokslutsförslag efter låsning')
    const previewId = data(preview)?.preview?.previewId ?? data(pre)?.preview?.previewId
    if (previewId) {
      const request = { preview_id: uuid(previewId) },
        key = randomUUID()
      const ye = await run('Genomför det granskade förslaget', period + '/year-end', request, code, 202, key)
      await poll(
        'Genomfört bokslut har bokning och överföring',
        ye,
        (x) => [!!x?.closing_entry_id, !!x?.next_period_id, x?.opening_balances_created],
        [true, true, true],
      )
      await run(
        'Nytt försök återanvänder samma operation',
        period + '/year-end',
        request,
        (r) => [r.replayed, !!data(ye)?.operation_id && data(ye)?.operation_id === data(r)?.operation_id],
        [true, true],
        key,
      )
      compare('SQL exakt ett genomfört bokslut', status(id)[2], 1)
      compare('SQL årets slut och IB på bank, moms och resultat', total(id), [125, -25, -100])
      const next = periodFor(2026)
      if (next) {
        compare('SQL inledande post på nya året', total(next), [125, -25, -100])
        await run(
          'Inga dubbla ingående balanser till samma år',
          period + '/opening-balances',
          { next_period_id: next },
          refused,
          true,
        )
        compare('SQL en öppningsverifikation efter omförsök', counts(next), [1, 1, 0, 0])
      } else blocked('Verifiera ingående balans', 'Nästa år saknas efter v1-bokslut')
      const closed = status(id)[1] === 1
      await run(
        'Slutsteget close enligt trestegsbeskrivningen',
        period + '/close',
        {},
        (r) => [r.http, closed],
        [200, false],
      )
      compare('SQL stängd period och bokslutsverifikation', status(id), [1, 1, 1])
      await run('Upprepad stängning ger konflikt', period + '/close', {}, refused, true)
    } else blocked('V1 bokslut och överföring', 'Låst år saknar preview')
    const form = (y) => {
      const f = file(175.35, y)
      const b = new FormData()
      b.set('file', new Blob([f.buffer], { type: f.mimeType }), f.name)
      return b
    }
    const load = root + '/imports/sie'
    const initial = total(id)
    const imported = await run(
      'Importera 2024 där nästa år redan låsts eller stängts',
      load,
      form(2024),
      code,
      202,
    )
    if (data(imported)?.operation_id) {
      const end = await call(
        'Uppföljning av spärrad import ger misslyckad operation',
        '/api/v1/operations/' + uuid(data(imported).operation_id),
        'GET',
        undefined,
        (r) => [r.http, data(r)?.status, data(r)?.result?.success ?? false],
        [200, 'failed', false],
      )
      compare(
        'Slutstatus stämmer med resultatets egen flagga',
        data(end)?.status === 'succeeded',
        !!data(end)?.result?.success,
      )
    }
    const failures = () =>
      Number(
        sql(
          'select count(*) from sie_imports where ' +
            where +
            " and status='failed' and error_message like '%SIE_NEXT_PERIOD_LOCKED%'",
        ),
      )
    compare('SQL importen stoppas därför att nästa år redan låsts', failures(), 1)
    compare('Ingen ändring av ingående balans i året', total(id), initial)
    const attempts = sql(
      "select o.status||'/'||(o.result->>'success') from operations o where " +
        where +
        " and operation_type='import.sie' order by created_at",
    )
    compare('SQL operation efter spärrad import', attempts, 'failed/false')
    const old = periodFor(2024)
    compare('SQL inga bokningar för den misslyckade importen', old ? counts(old) : [0, 0, 0, 0], [0, 0, 0, 0])
    const imported2 = await run(
      'Kontrollimport året före med öppet efterföljande år',
      load,
      form(2023),
      code,
      202,
    )
    await poll(
      'Kontrollimporten slutfördes även enligt delresultatet',
      imported2,
      (x) => [x?.success, x?.journalEntriesCreated > 0],
      [true, true],
    )
    const first = periodFor(2023)
    if (first && counts(first)[1]) {
      compare(
        'SQL en importerad post med 175,35 kr',
        [counts(first), total(first)[0]],
        [[1, 1, 0, 0], 175.35],
      )
      await run('Identisk lyckad SIE-fil en gång till ger sakligt avslag', load, form(2023), refused, true)
      compare('SQL bara ett original efter andra försöket', counts(first), [1, 1, 0, 0])
    } else blocked('SIE-saldon', 'Inget bokfört kontrollår')
  },
  { actor, company },
)
