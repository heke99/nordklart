// Local v1 to dashboard to SQL roundtrip. No bank, submission, mail or real employee.
import { randomUUID } from 'node:crypto'
import { fixture, sql, uuid } from './suite.mjs'
import { root, integration } from './client.mjs'
import { testIdentity } from './person.mjs'
const scope = "company_id='" + fixture.company + "'"
const period = Number(
  sql(
    `select i from generate_series(5,12) i where not exists(select 1 from salary_runs where ${scope} and period_year=2026 and period_month=i) order by i desc limit 1`,
  ),
)
if (!Number.isInteger(period) || period < 5 || period > 12) throw Error('Fresh monthly test fixture required')
const ym = '2026-' + String(period).padStart(2, '0')
const people = root + '/employees',
  runs = root + '/salary-runs'
const row = (id) => scope + " and id='" + uuid(id) + "'"
const scalar = (q) => Number(sql(q))
const data = (r) => r?.json?.data
const status = (r) => r.http
const invalid = (r) => r.http >= 400 && r.http < 500
const current = (id) => sql('select status from salary_runs where ' + row(id))
const entryCount = (id) =>
  scalar(`select count(*) from salary_run_employees where ${scope} and salary_run_id='${uuid(id)}'`)
const amounts = (id) =>
  sql('select total_gross,total_tax,total_net from salary_runs where ' + row(id))
    .split('|')
    .map(Number)
const totals = [21500, 6450, 15050]
await integration('wageapi', ['payroll:read', 'payroll:write'], async ({ call, check, compare, blocked }) => {
  const payload = {
    first_name: 'Lab',
    last_name: 'Integration',
    personnummer: testIdentity(),
    employment_start: '2026-01-01',
    salary_type: 'monthly',
    monthly_salary: 21000,
    is_sidoinkomst: true,
    vacation_rule: 'none',
    clearing_number: '0000',
    bank_account_number: '0000000000',
  }
  const ek = randomUUID()
  const emp = await call(
    'Skapa månadslön med sidoinkomst',
    people,
    'POST',
    payload,
    (r) => [r.http, data(r)?.monthly_salary, data(r)?.is_sidoinkomst],
    [201, 21000, true],
    ek,
  )
  if (!data(emp)?.id) return blocked('Lön via v1', 'Ingen testanställning skapad')
  const id = uuid(data(emp).id)
  const own = people + '/' + id
  try {
    await call(
      'Upprepat anrop ger samma anställning',
      people,
      'POST',
      payload,
      (r) => [r.http, data(r)?.id === id, r.replayed],
      [200, true, true],
      ek,
    )
    await call(
      'Höj lön med 500',
      own,
      'PATCH',
      { monthly_salary: 21500 },
      (r) => [r.http, data(r)?.monthly_salary],
      [200, 21500],
    )
    compare(
      'SQL aktiv anställning med rätt lön',
      scalar('select count(*) from employees where ' + row(id) + ' and is_active and monthly_salary=21500'),
      1,
    )
    await call(
      'Hämta uppdaterad lön via v1',
      own,
      'GET',
      undefined,
      (r) => [r.http, data(r)?.monthly_salary],
      [200, 21500],
    )
    await check(
      'V1-anställd öppnas i webbens detalj-API',
      '/api/salary/employees/' + id,
      'GET',
      undefined,
      (r) => [r.http, data(r)?.id === id],
      [200, true],
    )
    const start = { period_year: 2026, period_month: period, payment_date: ym + '-22' }
    const create = async (note) =>
      call(note, runs, 'POST', start, (r) => [r.http, data(r)?.status], [201, 'draft'])
    const discard = data(await create('Utkast för radering'))?.id
    if (!discard) return blocked('Löneperiod', 'Kunde inte skapa provutkast')
    await call('Radera tomt utkast', runs + '/' + uuid(discard), 'DELETE', undefined, status, 204)
    compare('Raderat utkast borta i SQL', current(discard), '')
    const run = data(await create('Skapa om samma löneperiod'))?.id
    if (!run) return blocked('Löneflöde', 'Månaden kunde inte återanvändas')
    const url = runs + '/' + uuid(run)
    const local = '/api/salary/runs/' + run
    await call(
      'Ny betalningsdag och kommentar',
      url,
      'PATCH',
      { payment_date: ym + '-23', notes: 'LAB' },
      (r) => [r.http, data(r)?.payment_date === ym + '-23'],
      [200, true],
    )
    compare(
      'SQL betalningsdag och kommentar',
      scalar(
        'select count(*) from salary_runs where ' +
          row(run) +
          " and payment_date='" +
          ym +
          "-23' and notes='LAB'",
      ),
      1,
    )
    await call('Stäng samma period för ytterligare utkast', runs, 'POST', start, invalid, true)
    await call('Spärra attest före beräkning', url + '/approve', 'POST', {}, invalid, true)
    await call('Spärra utbetalningsstatus före attest', url + '/mark-paid', 'POST', {}, invalid, true)
    await call('Spärra bokföring före betalning', url + '/book', 'POST', {}, invalid, true)
    compare('SQL ett tomt utkast', [current(run), entryCount(run)], ['draft', 0])
    await check(
      'Lägg till provanställd i webbens API',
      local + '/employees',
      'POST',
      { employee_id: id },
      status,
      201,
    )
    if (entryCount(run) !== 1) return blocked('Löneberäkning', 'Förväntade en anställd')
    const calculate = async (title, base, ref) =>
      call(
        title,
        base + '/calculate',
        'POST',
        {},
        (r) => [
          r.http,
          data(r)?.status,
          ...['total_gross', 'total_tax', 'total_net'].map((k) => data(r)?.[k]),
        ],
        [200, 'review', ...totals],
        ref,
      )
    const ref = randomUUID()
    await calculate('Beräkna och gå till granskning', url, ref)
    compare('SQL brutto, skatt och netto', amounts(run), totals)
    await calculate('Upprepa samma beräkning med samma referens', url, ref)
    await call('Avvisa ny beräkning under pågående granskning', url + '/calculate', 'POST', {}, invalid, true)
    if (current(run) !== 'review' || String(amounts(run)) !== String(totals))
      return blocked('Löneattest', 'Felaktigt underlag för bokning')
    await call('Avvisa radering av granskad lön', url, 'DELETE', undefined, invalid, true)
    for (const [action, expected] of [
      ['approve', 'approved'],
      ['mark-paid', 'paid'],
      ['book', 'booked'],
    ]) {
      const key = randomUUID()
      for (const note of ['Ordinarie steg ', 'Upprepa med samma referens '])
        await call(
          note + action,
          url + '/' + action,
          'POST',
          {},
          (r) => [r.http, data(r)?.status],
          [200, expected],
          key,
        )
      compare(
        'SQL status efter ' + action,
        [current(run), entryCount(run), amounts(run)],
        [expected, 1, totals],
      )
      if (current(run) !== expected) return blocked('Återstående lönesteg', 'Status inte uppnådd')
    }
    const posted = uuid(sql('select salary_entry_id from salary_runs where ' + row(run)))
    const state = () => sql('select status from journal_entries where ' + row(posted))
    compare('SQL bokförd löneverifikation', state(), 'posted')
    const sums = (ids) =>
      sql(`select count(distinct j.id),sum(l.debit_amount-l.credit_amount),sum(l.credit_amount-l.debit_amount) filter(where l.account_number='1930')
from journal_entries j join journal_entry_lines l on l.journal_entry_id=j.id where j.company_id='${fixture.company}' and (j.id='${posted}' ${ids ? "or j.reverses_id='" + posted + "'" : ''})`)
        .split('|')
        .map(Number)
    compare('SQL en balanserad lönepost och rätt bankbelopp', sums(false), [1, 0, 15050])
    await call('Bokför inte samma körning igen', url + '/book', 'POST', {}, invalid, true)
    await call('Avvisa ändring av bokförd lönekörning', url, 'PATCH', { notes: 'Ändrad' }, invalid, true)
    await call(
      'AGI som lokalt XML-underlag eller tydligt avslag på ofullständig bolagsdata',
      url + '/generate-agi',
      'POST',
      {},
      (r) =>
        r.http === 200
          ? !!data(r)?.xml && data(r)?.employee_count === 1
          : r.http === 400 && r.code === 'AGI_INCOMPLETE_DATA',
      true,
    )
    await check(
      'Samma AGI via webbens XML-väg',
      local + '/agi/xml',
      'GET',
      undefined,
      (r) => [r.http, r.bytes.includes(Buffer.from('Skatteverket'))],
      [200, true],
    )
    compare(
      'SQL genererat underlag före rättelse',
      scalar('select count(*) from salary_runs where ' + row(run) + ' and agi_generated_at is not null'),
      1,
    )
    const corr = await check(
      'Korrigera endast ny syntetisk lönekörning',
      local + '/correct',
      'POST',
      {},
      (r) => [r.http, data(r)?.status, r.json?.reversed_entry_count > 0],
      [201, 'draft', true],
    )
    if (!data(corr)?.id) return blocked('Korrigerad lön', 'Inget rättelseutkast')
    const cid = uuid(data(corr).id)
    compare(
      'SQL gammal och ny status, kopierad medarbetare',
      [current(run), current(cid), entryCount(cid), state()],
      ['corrected', 'draft', 1, 'reversed'],
    )
    compare('SQL lönepost och återföring tar ut varandra', sums(true), [2, 0, 0])
    await check('Samma rättelseförsök skapar inte ny lön', local + '/correct', 'POST', {}, invalid, true)
    await calculate('Räkna om rättelseutkastet utan ändringar', runs + '/' + cid, randomUUID())
    compare('Oförändrade lönebelopp efter omräkning', amounts(cid), totals)
    const second = await check(
      'Jämförelse skapa motsvarande anställning i webbens API',
      '/api/salary/employees',
      'POST',
      { ...payload, last_name: 'Kontroll', monthly_salary: 21500, personnummer: testIdentity() },
      status,
      201,
    )
    if (data(second)?.id) {
      const other = uuid(data(second).id)
      try {
        await check(
          'Jämförelse hämta den webbskapade anställningen',
          '/api/salary/employees/' + other,
          'GET',
          undefined,
          (r) => [r.http, data(r)?.id === other],
          [200, true],
        )
        const m = Number(
          sql(
            `select i from generate_series(5,12) i where not exists(select 1 from salary_runs where ${scope} and period_year=2026 and period_month=i) order by i desc limit 1`,
          ),
        )
        if (m < 5 || m > 12) return blocked('Jämförelsekörning', 'Inga lediga månader i testbolaget')
        const testRun = await call(
          'Jämförelseutkast för webbskapad medarbetare',
          runs,
          'POST',
          { period_year: 2026, period_month: m, payment_date: '2026-' + String(m).padStart(2, '0') + '-23' },
          status,
          201,
        )
        if (!data(testRun)?.id) return blocked('Jämförelsekörning', 'Utkast saknas')
        const otherRun = uuid(data(testRun).id),
          test = runs + '/' + otherRun
        await check(
          'Jämförelse lägg till exakt en medarbetare',
          '/api/salary/runs/' + otherRun + '/employees',
          'POST',
          { employee_id: other },
          status,
          201,
        )
        await calculate('Jämförelse belopp via exakt samma beräkning', test, randomUUID())
        if (String(amounts(otherRun)) !== String(totals) || entryCount(otherRun) !== 1)
          return blocked('Jämförelsekörning', 'Belopp eller antal avviker')
        await call(
          'Jämförelse attest med rätt belopp',
          test + '/approve',
          'POST',
          {},
          (r) => [r.http, data(r)?.status],
          [200, 'approved'],
        )
        await call(
          'Jämförelse samma AGI-anrop med webbskapad anställning',
          test + '/generate-agi',
          'POST',
          {},
          (r) => [r.http, data(r)?.employee_count, !!data(r)?.xml],
          [200, 1, true],
        )
        compare(
          'SQL kontrollunderlag genererat utan inlämning',
          scalar(
            'select count(*) from salary_runs where ' +
              row(otherRun) +
              ' and agi_generated_at is not null and agi_submitted_at is null',
          ),
          1,
        )
      } finally {
        await check(
          'Avsluta den egna kontrollanställningen',
          '/api/salary/employees/' + other,
          'DELETE',
          undefined,
          (r) => [200, 204].includes(r.http),
          true,
        )
      }
    }
  } finally {
    for (const n of [1, 2])
      await call('Inaktivera anställd försök ' + n, own, 'DELETE', undefined, status, 204)
    compare(
      'Inaktiv anställning bevaras i SQL',
      scalar('select count(*) from employees where ' + row(id) + ' and is_active=false'),
      1,
    )
  }
})
