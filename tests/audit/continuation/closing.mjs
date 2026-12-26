// Disposable local audit only. Bootstrap a new company as in extended/control.mjs.
// Every fiscal period and all accounting changes after bootstrap go through the app.
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { suite, sql, uuid } from './suite.mjs'
import { provision, login } from '../extended/local.mjs'

let index = 0
while (
  sql("select count(*) from auth.users where email='labclosing" + (index || '') + "@audit.example.org'") !==
  '0'
)
  index++
const actor = 'labclosing' + (index || '')
const owner = await provision(actor)
const company = uuid(randomUUID())
const admin = uuid(sql("select user_id from platform_roles where role='platform_admin' limit 1"))
const where = "company_id='" + company + "'"
const org = '556064' + String(index).padStart(4, '0')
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
async function bootstrap(actor, owner, company, org) {
  sql(`begin;
insert into companies(id,name,entity_type,org_number,created_by) values('${company}','Lab bokslut','aktiebolag','${org}','${owner}');
insert into company_members(company_id,user_id,role) values('${company}','${owner}','owner');
insert into company_settings(company_id,company_name,accounting_method,onboarding_complete,entity_type,address_line1,postal_code,city,org_number)
values('${company}','Lab bokslut','accrual',true,'aktiebolag','Labgatan 1','11111','Labstad','${org}') on conflict(company_id) do nothing;
insert into user_preferences(user_id,active_company_id) values('${owner}','${company}') on conflict(user_id) do update set active_company_id=excluded.active_company_id;
select set_config('request.jwt.claims','{"sub":"${admin}","role":"authenticated"}',true);
select set_config('request.jwt.claim.sub','${admin}',true);
select set_config('request.jwt.claim.role','authenticated',true);
select platform_grant_complimentary_full_access('${company}');
insert into chart_of_accounts(user_id,company_id,account_number,account_name,account_class,account_type,normal_balance)
 values ('${owner}','${company}','1930','Bank',1,'asset','debit'),
 ('${owner}','${company}','2091','Eget kapital',2,'equity','credit'),
 ('${owner}','${company}','2099','Resultat',2,'equity','credit'),
 ('${owner}','${company}','3001','Försäljning',3,'revenue','credit'),
 ('${owner}','${company}','1510','Lab 1510',1,'asset','debit'),
 ('${owner}','${company}','8910','Lab 8910',8,'expense','debit'),
 ('${owner}','${company}','8999','Lab 8999',8,'expense','debit'),
 ('${owner}','${company}','8811','Lab 8811',8,'expense','debit'),
 ('${owner}','${company}','6110','Lab 6110',6,'expense','debit'),
 ('${owner}','${company}','2098','Lab 2098',2,'equity','credit'),
 ('${owner}','${company}','2898','Lab 2898',2,'liability','credit'),
 ('${owner}','${company}','2510','Lab 2510',2,'liability','credit'),
 ('${owner}','${company}','2512','Lab 2512',2,'liability','credit'),
 ('${owner}','${company}','2125','Lab 2125',2,'liability','credit'),
 ('${owner}','${company}','2440','Lab 2440',2,'liability','credit'),
 ('${owner}','${company}','2611','Utgående moms',2,'liability','credit')
 on conflict(company_id,account_number) do nothing;
commit;`)
  const ctx = await login(actor)
  try {
    const docs = await ctx.client.rpc('pending_legal_documents')
    if (docs.data?.length)
      await ctx.send('/api/legal/accept', 'POST', {
        versionIds: docs.data.map((d) => d.legal_text_version_id),
      })
  } finally {
    await ctx.close()
  }
}
await bootstrap(actor, owner, company, org)

function evidence(amount) {
  const bytes = execFileSync('python3', [
    '-c',
    `import sys
from reportlab.pdfgen import canvas
f=canvas.Canvas(sys.stdout.buffer,invariant=1)
f.drawString(72,720,'Nordklart synthetic cash statement 2025-12-31 SEK ${amount}')
f.showPage()
f.save()`,
  ])
  const f = new FormData()
  f.set('file', new File([bytes], 'labclosing.pdf', { type: 'application/pdf' }))
  f.set('statement_balance', String(amount).replace('.', ','))
  return f
}
const postedBalance = (id, n) =>
  Number(
    sql(
      "select coalesce(sum(debit_amount-credit_amount),0) from journal_entry_lines where account_number='" +
        n +
        "' and journal_entry_id in(select id from journal_entries where " +
        entries(id) +
        " and status in('posted','reversed'))",
    ),
  )
const balance = (id, ns) => ns.map((n) => postedBalance(id, n))
const summary = (r) => [r.http, data(r)?.journal_entry?.status, data(r)?.remaining]
await suite(
  'closing',
  async ({ check, compare, blocked }) => {
    const get = (name, path, extract, expected) => check(name, path, 'GET', undefined, extract, expected)
    const post = (name, path, payload = {}, extract = code, expected = 200) =>
      check(name, path, 'POST', payload, extract, expected)
    const denied = (name, path, payload) =>
      post(name, path, payload, (r) => r.http >= 400 && r.http < 500, true)
    const report = (name, id, expected) =>
      get(name, '/api/reports/resultatrapport?period_id=' + id, (r) => data(r)?.net_result_current, expected)
    const res = await post('Skapa räkenskapsår i separat K2-bolag', fp, body(2025), code, 201)
    const id = periodFor(2025)
    if (!id || id !== data(res)?.id) return blocked('Bokslut', 'Egen period saknas')
    const hist = url(id, 'historical-support'),
      tax = url(id, 'tax-declaration'),
      div = url(id, 'dividend'),
      dispos = url(id, 'bokslutsdispositioner'),
      prior = url(id, 'prior-period-correction'),
      ye = url(id, 'year-end')
    await post('Bokför försäljning 10 000 och moms 2 500', journal, book(id, '2025-03-01', 12500))
    compare('SQL bank, försäljning och moms', balance(id, ['1930', '3001', '2611']), [12500, -10000, -2500])
    await report('Resultat före dispositioner', id, 10000)
    await post('Lokal avstämning av bank', url(id, 'manual-cash-reconciliation'), evidence(12500), code, 201)
    const annotation = {
      action: 'add_annotation',
      target_type: 'year_end',
      visibility: 'internal',
      annotation_text: 'Lab avstämning klar',
    }
    await post('Intern bokslutsnotering', hist, annotation, code, 201)
    await post(
      'Skapa ögonblicksbild för företaget',
      hist,
      {
        action: 'create_company_snapshot',
        lock: true,
        business_description: 'Lokal provförsäljning',
        registered_office: 'Labstad',
      },
      code,
      201,
    )
    await get(
      'Historiskt underlag innehåller notering och låst bolagsbild',
      hist,
      (r) => [
        r.http,
        data(r)?.annotations?.length,
        !!data(r)?.company_snapshot?.locked_at,
        Number(data(r)?.profit_disposition_proposal?.current_year_result),
      ],
      [200, 1, true, 10000],
    )
    const adjust = { kind: 'bolagsskatt' }
    const reserve = { kind: 'periodiseringsfond_avsattning', desiredAmount: 1000 }
    const readStaged = (name, expected) =>
      get(
        name,
        dispos,
        (r) =>
          data(r)
            ?.stagedAdjustments?.map((a) => a.journal_lines?.reduce((s, l) => s + Number(l.debit_amount), 0))
            .sort((a, b) => a - b),
        expected,
      )
    await readStaged('Inga dispositioner före start', [])
    await post('Omvänd inmatning av skatt och fondavsättning', dispos, { items: [adjust, reserve] })
    await readStaged('Fond 1 000 före bolagsskatt på 9 000', [1000, 1854])
    await post('Ersätt med bara bolagsskatt', dispos, { items: [adjust] })
    await readStaged('Skatt 20,6 procent utan fond', [2060])
    await post('Samma bolagsskatt sparas en gång till', dispos, { items: [adjust] })
    await readStaged('Upprepning skapar ingen extra skatt', [2060])
    compare('SQL inga bokningar före genomfört bokslut', counts(id), [1, 1, 0, 0])
    await report('Preliminär skatt ska inte ändra huvudboken', id, 10000)
    const preview = await get(
      'Förhandsgranskning efter bolagsskatt',
      ye,
      (r) => [r.http, data(r)?.preview?.netResult, data(r)?.preview?.stagedEntries?.length],
      [200, 7940, 1],
    )
    const previewId = data(preview)?.preview?.previewId
    if (previewId) await post('Genomför bokslut med skatt', ye, { preview_id: uuid(previewId) })
    else blocked('Bokslut', 'Saknar förhandsgranskning')
    const next = periodFor(2026)
    const profit = -postedBalance(id, '2099')
    compare(
      'SQL bank, skatteskuld, årsresultat efter bokslut',
      [postedBalance(id, '1930'), postedBalance(id, '2510') + postedBalance(id, '2512'), profit],
      [12500, -2060, 7940],
    )
    await denied('Bokslutsdispositioner på stängt år avvisas', dispos, { items: [adjust] })
    const decl = (amount) => ({
      declaration_type: 'INK2',
      adjustments: [{ field_code: '7663', amount, description: 'Lab övrig justering' }],
      answers: [{ question_key: 'has_foreign_income', answer: false }],
    })
    const ink = (label, value) =>
      get(label, tax, (r) => [data(r)?.declaration?.ink2s?.['7663'], data(r)?.declaration?.ink2s?.['7670']], [
        value,
        10000 + value,
      ])
    await denied('Okänd INK2S-ruta nekas', tax, { adjustments: [{ field_code: '9999', amount: 123 }] })
    await ink('INK2 före manuell justering', 0)
    await post('Spara justering och deklarationssvar lokalt', tax, decl(125))
    await ink('INK2S justerat överskott', 125)
    await post('Spara oförändrad deklaration igen', tax, decl(125))
    await ink('Samma belopp får inte räknas två gånger', 125)
    compare(
      'SQL antal justeringar och summa för samma formulär och ruta',
      nums(
        'select count(*),coalesce(sum(amount),0) from tax_declaration_adjustments where ' +
          entries(id) +
          " and field_code='7663'",
      ),
      [1, 125],
    )
    compare(
      'SQL ett svar efter omförsök',
      Number(sql('select count(*) from tax_declaration_questionnaire_answers where ' + entries(id))),
      1,
    )
    const proposal = {
      action: 'save_profit_disposition',
      proposed_dividend: 1000,
      share_count: 100,
      amount_per_share: 10,
      planned_payment_date: '2026-04-15',
      board_reasoning: 'Syntetisk lokal bedömning',
      prudence_assessment: 'Tillräcklig likviditet i provbolaget',
    }
    await denied('Utdelning över tillgängligt kapital nekas', hist, {
      ...proposal,
      proposed_dividend: 20000,
      amount_per_share: 200,
    })
    await denied('Utdelning med felaktigt antal aktier nekas', hist, { ...proposal, share_count: 99 })
    await post('Spara utdelningsförslag i lokal testdata', hist, proposal, code, 201)
    await get(
      'Beräknade belopp i förslag efter stängning',
      hist,
      (r) => {
        const d = data(r)?.profit_disposition
        return [d?.current_year_result, d?.free_equity, d?.proposed_dividend, d?.carried_forward]
      },
      [7940, 7940, 1000, 6940],
    )
    if (!next) return blocked('Följande år', 'Öppet följande år saknas')
    const decide = { action: 'decide', amount: 1000, decision_date: '2026-04-01', payment_date: '2026-04-15' }
    const pay = (amount) => ({ action: 'pay', amount, payment_date: '2026-04-15', cash_account: '1930' })
    const before = counts(next)
    await denied('Betalning utan beslut avvisas', div, pay(1000))
    await denied('Beslut före fastställd balansräkning avvisas', div, decide)
    compare('SQL avvisat utdelningsbeslut ändrar inte bokföringen', counts(next), before)
    compare('SQL årets resultat har inte flyttats efter avslag', balance(next, ['2099', '2098']), [
      -profit,
      0,
    ])
    await post('Lokal årsstämmouppgift i testbolag', url(id, 'arsredovisning/narrative'), {
      agm_date: '2026-04-01',
      agm_accounts_adopted: true,
      agm_result_disposition_decision: 'Lab utdelning 1000 kr',
    })
    await denied('Beslut över förslag utan motivering avvisas', div, { ...decide, amount: 1100 })
    const result = await post(
      'Bokför utdelningsbeslut',
      div,
      decide,
      (r) => [r.http, data(r)?.journal_entry?.status],
      [201, 'posted'],
    )
    if (result?.http === 201) {
      compare(
        'SQL omföring och skuld efter beslut',
        balance(next, ['2099', '2098', '2091', '2898']),
        [0, 0, -6940, -1000],
      )
      await denied('Samma beslut avvisas andra gången', div, decide)
      await post('Lokal delbetalning av beslutad utdelning', div, pay(400), summary, [201, 'posted', 600])
      await denied('Överbetalning avvisas', div, pay(601))
      await post('Lokal slutbetalning', div, pay(600), summary, [201, 'posted', 0])
      await denied('Ny betalning efter slutreglering avvisas', div, pay(1))
      compare('SQL skuld noll och bank minskad exakt 1000', balance(next, ['2898', '1930']), [0, 11500])
      await get(
        'Två registrerade betalningar med rätt summa',
        div,
        (r) => [data(r)?.payments?.length, data(r)?.payments?.reduce((s, p) => s + Number(p.amount), 0)],
        [2, 1000],
      )
    } else blocked('Betalning av utdelning', 'Beslut kunde inte sparas')
    const correction = {
      method: 'current_year',
      fiscal_period_id: next,
      entry_date: '2026-05-01',
      description: 'Missad kontorskostnad',
      reason: 'Prov av tidigare utelämnad kostnad i syntetiskt bolag',
      lines: [line('6110', 55), line('1930', 0, 55)],
    }
    await denied('K2 tillåter inte retroaktiv rättelse över eget kapital', prior, {
      ...correction,
      method: 'equity_restatement',
      lines: [line('2091', 55), line('1930', 0, 55)],
    })
    await denied('Rättelse i stängt år avvisas', prior, {
      ...correction,
      fiscal_period_id: id,
      entry_date: '2025-12-01',
    })
    await post('Rättelse av föregående år i nytt öppet år', prior, correction, code, 201)
    await get(
      'Rättelsen länkad till ursprungsåret',
      prior,
      (r) => [data(r)?.length, data(r)?.[0]?.fiscal_period_id === next],
      [1, true],
    )
    await report('Rättelsen påverkar endast nytt års resultat', next, -55)
    compare('SQL tidigare års resultat oförändrat efter rättelse', -postedBalance(id, '2099'), profit)
    const h2 = url(next, 'historical-support')
    const item = {
      action: 'add_open_item',
      kind: 'ar',
      counterparty_name: 'Testkund',
      invoice_number: 'LAB01',
      invoice_date: '2026-06-01',
      due_date: '2026-07-01',
      original_amount_currency: 100,
      paid_amount_currency: 30,
      remaining_amount_currency: 70,
      control_account: '1510',
      idempotency_key: 'lab-historik-01',
    }
    await post('Öppen migrerad kundfordran', h2, item, code, 201)
    await post('Upprepa samma historiska kundfordran', h2, item, code, 201)
    const history = await get(
      'Samma historiska post registreras bara en gång',
      h2,
      (r) => [
        data(r)?.receivables?.length,
        Number(data(r)?.receivables?.[0]?.remaining_amount_sek_at_balance_date),
      ],
      [1, 70],
    )
    const itemId = data(history)?.receivables?.[0]?.id
    if (itemId) {
      const f = evidence(70)
      f.set('category', 'ar_item')
      f.set('item_id', uuid(itemId))
      await post('Koppla lokalt dokument till historisk post', h2 + '/evidence', f, code, 201)
    }
    compare('SQL historisk post utan extra bokföring på 1510', postedBalance(next, '1510'), 0)
    await get(
      'INK2 efter omförsök över alla deklarationsvyer',
      '/api/reports/ink2?period_id=' + id,
      (r) => [r.http, data(r)?.ink2s?.['7663'], data(r)?.ink2s?.['7670']],
      [200, 125, 10125],
    )
    const exported = await get(
      'Lokal SRU-fil som utkast, ingen inlämning',
      '/api/reports/ink2?format=sru&allow_draft=1&period_id=' + id,
      code,
      200,
    )
    if (exported?.http === 200) {
      const text = execFileSync(
        'python3',
        [
          '-c',
          "import io,sys,zipfile;sys.stdout.buffer.write(zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())).read('BLANKETTER.SRU'))",
        ],
        { input: exported.bytes },
      ).toString('latin1')
      compare(
        'SRU-utkast har ett påslag i 7663 och samma överskott i 7670 samt 7104',
        ['7663', '7670', '7104'].map((n) =>
          Number(text.match(new RegExp('^#UPPGIFT ' + n + ' ([-0-9]+)', 'm'))?.[1] ?? 0),
        ),
        [125, 10125, 10125],
      )
    }
    compare(
      'SQL avvisade beslut och betalningar gav inga extra bokförda verifikationer',
      nums(
        "select count(*) filter(where source_type='dividend_decision'),count(*) filter(where source_type='dividend_payment') from journal_entries where " +
          entries(next) +
          " and status='posted'",
      ),
      [1, 2],
    )
    await get(
      'Balansrapport efter utdelning och kostnadsrättelse',
      '/api/reports/balance-sheet?period_id=' + next,
      (r) => [data(r)?.total_assets, data(r)?.total_equity_liabilities],
      [11445, 11445],
    )
    await get(
      'Huvudbok bank efter utdelning och kostnadsrättelse',
      '/api/reports/general-ledger?account_from=1930&account_to=1930&period_id=' + next,
      (r) => [data(r)?.accounts?.[0]?.opening_balance, data(r)?.accounts?.[0]?.closing_balance],
      [12500, 11445],
    )
    const supplier = {
      ...item,
      kind: 'ap',
      control_account: '2440',
      invoice_number: 'LAB02',
      idempotency_key: 'lab-historik-02',
    }
    await post('Öppen migrerad leverantörsskuld', h2, supplier, code, 201)
    await get(
      'Öppna kund- och leverantörsposter har separat belopp',
      h2,
      (r) => [
        data(r)?.receivables?.length,
        data(r)?.payables?.length,
        Number(data(r)?.payables?.[0]?.remaining_amount_sek_at_balance_date),
      ],
      [1, 1, 70],
    )
    compare('SQL ingen huvudboksbokning för historisk skuld', postedBalance(next, '2440'), 0)
    const bad = decl(17)
    bad.adjustments[0].field_code = '7661'
    bad.answers.push({ ...bad.answers[0], answer: true })
    const saved = await denied('Två motstridiga deklarationssvar i samma sparning ger klientfel', tax, bad)
    if (saved?.http >= 400)
      compare(
        'SQL en avvisad sparning ändrar inga belopp',
        Number(
          sql(
            'select count(*) from tax_declaration_adjustments where ' +
              entries(id) +
              " and field_code='7661'",
          ),
        ),
        0,
      )
    await get(
      'Ingen justering i 7661 efter misslyckad sparning',
      tax,
      (r) => data(r)?.declaration?.ink2s?.['7661'],
      0,
    )
  },
  actor,
)
