// Disposable company only. Changes are restricted to the employee and draft returned by POST.
// No payroll approval, payment, posting, filing, delivery or remote tax-table queries.
import { suite, sql, fixture, uuid } from './suite.mjs'
import { testIdentity } from './person.mjs'
import { sumOre } from '../../../lib/money.ts'
import { execFileSync } from 'node:child_process'
const { company } = fixture
const people = '/api/salary/employees',
  runs = '/api/salary/runs'
const companyFilter = "company_id='" + company + "'"
const numbers = (q) =>
  sql(q)
    .split('|')
    .map((v) => (v === '' ? null : Number(v)))
const scalar = (q) => numbers(q)[0]
const http = (r) => r.http
const data = (r) => r?.json?.data
const totals = (r) => ['total_gross', 'total_tax', 'total_net'].map((k) => Number(data(r)[k]))
const toId = (r) => (r?.http === 201 && data(r)?.id ? uuid(data(r).id) : null)

await suite('payroll', async ({ check, compare, blocked }) => {
  const status = (name, path, method = 'GET', body, expected = 200) =>
    check(name, path, method, body, http, expected)
  await status('Löneparametrar för teståret', '/api/salary/payroll-config/2026')
  await status('Löneparametrar med ogiltigt år', '/api/salary/payroll-config/fel', 'GET', undefined, 400)
  await status(
    'Skattetabell utanför intervallet',
    '/api/salary/tax-tables/lookup?table=28',
    'GET',
    undefined,
    400,
  )
  await status('Kontrolluppgift för år utan bokförd lön', '/api/salary/ku/2025', 'GET', undefined, 404)
  const ku =
    numbers(`select coalesce(sum(e.gross_salary),0),coalesce(sum(coalesce(e.tax_withheld_override,e.tax_withheld)),0)
 from salary_run_employees e join salary_runs r on r.id=e.salary_run_id and e.company_id=r.company_id
 where r.company_id='${company}' and r.period_year=2026 and r.status='booked'`)
  await check(
    'KU10 från tidigare bokförda testlöner, brutto och skatt mot SQL',
    '/api/salary/ku/2026',
    'GET',
    undefined,
    (r) => {
      const xml = r.bytes.toString()
      return [
        r.http,
        ...['011', '001'].map((code) =>
          [...xml.matchAll(new RegExp('faltkod="' + code + '">([0-9]+)<', 'g'))].reduce(
            (s, m) => s + Number(m[1]),
            0,
          ),
        ),
      ]
    },
    [200, ...ku],
  )

  const body = {
    first_name: 'Lab',
    last_name: 'Kalender',
    employment_start: '2026-01-01',
    salary_type: 'hourly',
    hourly_rate: 200,
    is_sidoinkomst: true,
    vacation_rule: 'none',
    personnummer: testIdentity(),
  }
  const employee = toId(await status('Ny timanställning med sidoinkomst', people, 'POST', body, 201))
  if (!employee) return blocked('Kalender och löneutkast', 'Kunde inte skapa ny syntetisk anställning')
  const emp = people + '/' + employee
  const work = emp + '/worked-hours',
    absence = emp + '/absence',
    benefits = emp + '/benefits'
  const own = companyFilter + " and employee_id='" + employee + "'"
  const query = '?from=2026-09-01&to=2026-09-30'
  const days = (table, where = 'true') =>
    numbers(`select count(*),coalesce(sum(hours),0) from ${table} where ${own} and ${where}`)
  const hours = (where) => days('salary_worked_days', where)
  const leave = (where) => days('salary_absence_days', where)
  const recordWork = (title, day, h, expected = 201, extra = {}) =>
    status(title, work, 'POST', { work_date: day, hours: h, ...extra }, expected)
  const recordLeave = (title, day, type, h, expected = 201) =>
    status(title, absence, 'POST', { absence_date: day, absence_type: type, hours: h }, expected)
  const d1 = '2026-09-01',
    d2 = '2026-09-02',
    d3 = '2026-09-03'
  const window = { start_time: '18:00', end_time: '22:00' }
  const windowCount = () =>
    scalar(`select count(*) from salary_worked_days where ${own} and start_time='18:00' and end_time='22:00'`)
  const benefitValue = (r) => Number(data(r).monthly_value)
  const activeList = (label, found) =>
    check(label, people, 'GET', undefined, (r) => data(r).filter((row) => row.id === employee).length, found)
  const filterRun = 'period_year=2026 and period_month=9 and ' + companyFilter
  let runId
  try {
    await activeList('Ny anställd bland aktiva', 1)
    await status('Byte av löneform utan månadslön', emp, 'PATCH', { salary_type: 'monthly' }, 400)
    await status('Omvänt intervall för arbetstid', work + '?from=' + d3 + '&to=' + d1, 'GET', undefined, 400)
    await status(
      'Omvänt intervall för frånvaro',
      absence + '?from=' + d3 + '&to=' + d1,
      'GET',
      undefined,
      400,
    )
    await recordWork('Noll arbetade timmar avvisas', d1, 0, 400)
    await recordLeave('Frånvaro över ett dygn avvisas', d1, 'sick', 25, 400)
    await recordWork('Pass utan sluttid avvisas', d1, 4, 400, { start_time: '18:00' })
    await recordWork('Kvällspass med start och slut', d1, 4, 201, window)
    compare('SQL sparat tidsintervall för enskilt pass', windowCount(), 1)
    await recordLeave('Frånvaro på samma dag som pass', d1, 'unpaid_leave', 6)
    await recordLeave('Ersätt sex timmars frånvaro med åtta', d1, 'unpaid_leave', 8)
    compare('SQL en frånvaropost efter ersättning', leave(), [1, 8])
    await recordWork('Ändring till 17 timmar blir 25 timmar totalt', d1, 17, 409)
    compare('SQL tidigare fyra arbetstimmar kvar efter nekad ändring', hours(), [1, 4])
    await recordWork('Registrera fyra arbetstimmar igen', d1, 4)
    await recordLeave('Ändring till 21 timmars frånvaro ger över ett dygn', d1, 'unpaid_leave', 21, 409)
    compare('SQL tidigare åtta frånvarotimmar kvar efter nekad ändring', leave(), [1, 8])
    await recordLeave('Registrera åtta timmars frånvaro igen', d1, 'unpaid_leave', 8)
    const batch = (title, payload, expected) =>
      check(
        title,
        work + '/batch',
        'POST',
        payload,
        (r) => [r.http, data(r)?.inserted, data(r)?.conflicts?.length],
        expected,
      )
    await batch('Två datum i grupp med en tidskonflikt', { dates: [d1, d2], hours: 17 }, [207, 1, 1])
    compare('SQL tidigare fyra timmar kvar på konfliktdagen', hours("work_date='" + d1 + "'"), [1, 4])
    compare('SQL övriga dagen i gruppen genomfördes', hours("work_date='" + d2 + "'"), [1, 17])
    await batch(
      'Två unika kvällspass trots återkommande datum',
      { dates: [d1, d2, d1], hours: 4, ...window },
      [201, 2, 0],
    )
    compare('SQL båda kvällspassens klockslag', windowCount(), 2)
    await recordLeave('Andra frånvarotypen samma dag', d1, 'sick', 2)
    await check(
      'Läs två frånvarotyper',
      absence + query,
      'GET',
      undefined,
      (r) =>
        data(r)
          .map((x) => Number(x.hours))
          .sort((a, b) => a - b),
      [2, 8],
    )
    await status('Radera endast en frånvarotyp', absence + '?date=' + d1 + '&type=unpaid_leave', 'DELETE')
    compare('SQL sjukfrånvaro kvar', leave("absence_type='sick'"), [1, 2])
    await status('Radera frånvarointervall', absence + query, 'DELETE')
    compare('SQL inga frånvarotimmar', leave(), [0, 0])
    await status('Radera ett arbetspass', work + '?date=' + d1, 'DELETE')
    compare('SQL ett pass återstår', hours(), [1, 4])
    await recordWork('Lägg till ett pass med del av timme', d1, 3.5)
    await check(
      'Summa timmar och antal pass',
      work + query,
      'GET',
      undefined,
      (r) => [data(r).length, r.json.total_hours],
      [2, 7.5],
    )
    compare('SQL arbetstid inför lönekörning', hours(), [2, 7.5])
    if (scalar('select count(*) from salary_runs where ' + filterRun) !== 0)
      return blocked('Löneutkast', 'Testmånad upptagen')
    runId = toId(
      await status(
        'Eget löneutkast för september',
        runs,
        'POST',
        { period_year: 2026, period_month: 9, payment_date: '2026-09-24' },
        201,
      ),
    )
    if (!runId) return blocked('Löneberäkning', 'Inget nytt löneutkast')
    const run = runs + '/' + runId
    const key = companyFilter + " and id='" + runId + "'"
    const member = run + '/employees/' + employee
    const ownRun = own + " and salary_run_id='" + runId + "'"
    const calc = (name, expected) => check(name, run + '/calculate', 'POST', {}, totals, expected)
    const sqlPay = () => numbers('select total_gross,total_tax,total_net from salary_runs where ' + key)
    const employeeFields = (fields) =>
      numbers('select ' + fields + ' from salary_run_employees where ' + ownRun)
    const lineFilter =
      companyFilter +
      ' and salary_run_employee_id in (select id from salary_run_employees where ' +
      ownRun +
      ')'
    const lineAmounts = (type) =>
      numbers(
        'select count(*),coalesce(sum(amount),0) from salary_line_items where ' +
          lineFilter +
          " and item_type='" +
          type +
          "'",
      )
    const attach = async (name) =>
      toId(await status(name, run + '/employees', 'POST', { employee_id: employee }, 201))
    const pdf = (label, tax, net) =>
      check(
        label,
        run + '/payslips/' + employee + '/pdf',
        'GET',
        undefined,
        (r) => {
          // Parse the rendered amounts in memory. Never print or store the document or any extracted text.
          const content = execFileSync('pdftotext', ['-layout', '-', '-'], {
            input: r.bytes,
            encoding: 'utf8',
            stdio: ['pipe', 'pipe', 'ignore'],
          })
          const compact = content.replace(/\s/g, '')
          return [
            r.http,
            content
              .split(/\r?\n/)
              .some(
                (line) => line.includes('Preliminär skatt') && line.replace(/\s/g, '').includes(tax + ',00'),
              ),
            compact.includes('Nettolön(utbetalas)' + net + ',00'),
          ]
        },
        [200, true, true],
      )
    const preview = (title, expected) =>
      check(
        title,
        run + '/preview',
        'GET',
        undefined,
        (r) => {
          const rows = data(r).salaryEntry.lines
          const dr = sumOre(rows.map((x) => Number(x.debit_amount)))
          const cr = sumOre(rows.map((x) => Number(x.credit_amount)))
          const byAcct = (acct) =>
            sumOre(rows.filter((x) => x.account_number === acct).map((x) => Number(x.credit_amount)))
          return [dr, cr, byAcct('2710'), byAcct('1930')]
        },
        expected,
      )
    await check(
      'Arbetstidskalender filtrerar på datum',
      work + '?from=' + d1 + '&to=' + d1,
      'GET',
      undefined,
      (r) => [data(r).length, r.json.total_hours],
      [1, 3.5],
    )
    await check(
      'Löneutkastet ingår i årets lista',
      runs + '?year=2026',
      'GET',
      undefined,
      (r) => data(r).filter((row) => row.id === runId).length,
      1,
    )
    await check(
      'Löneutkastet filtreras bort i annat år',
      runs + '?year=2025',
      'GET',
      undefined,
      (r) => data(r).filter((row) => row.id === runId).length,
      0,
    )
    await status(
      'Utbetalningsdatum med ogiltig kalenderdag avvisas som inmatningsfel',
      run,
      'PATCH',
      { payment_date: '2026-09-31' },
      400,
    )
    await check(
      'Ändra utbetalningsdatum i utkast',
      run,
      'PATCH',
      { payment_date: '2026-09-25' },
      (r) => data(r).payment_date === '2026-09-25',
      true,
    )
    await status('Förhandsvisning utan anställd', run + '/preview', 'GET', undefined, 400)
    const hourly = await attach('Anslut timanställd utan manuellt timantal')
    if (!hourly) return blocked('Timlön', 'Lönekörningen saknar testanställd')
    await calc('Timlön för 7,5 timmar à 200 kr, brutto skatt netto', [1500, 450, 1050])
    compare('SQL timmar och timlön', employeeFields('hours_worked,gross_salary'), [7.5, 1500])
    await preview('Timlön, debet kredit skatt och bank', [1500, 1500, 450, 1050])
    await pdf('Lönebeskedets skatt och netto efter 7,5 timmar', 450, 1050)
    await calc('Omräkning utan dubblerad timlön', [1500, 450, 1050])
    compare('SQL en enda timlönerad', lineAmounts('hourly_salary'), [1, 1500])
    await recordWork('Ändra ett pass före omräkning', d1, 3)
    await calc('Ändrat pass räknas om till sju timmar', [1400, 420, 980])
    await status('Radera alla arbetspass i löneperioden', work + query, 'DELETE')
    compare('SQL kalendern är tom', hours(), [0, 0])
    await calc('Omräkning med noll arbetstimmar', [0, 0, 0])
    compare(
      'SQL timmar och belopp efter sista borttagna passet',
      employeeFields('hours_worked,gross_salary,tax_withheld,net_salary'),
      [0, 0, 0, 0],
    )
    compare('SQL timlönerader efter rensning', lineAmounts('hourly_salary')[1], 0)
    await status('Ta bort anställd ur utkast', member, 'DELETE')
    compare(
      'SQL timlönens rader borttagna',
      scalar(
        'select count(*) from salary_line_items where ' +
          companyFilter +
          " and salary_run_employee_id='" +
          hourly +
          "'",
      ),
      0,
    )
    compare('SQL bruttolön efter borttagning av enda anställd', sqlPay()[0], 0)
    const monthBody = { salary_type: 'monthly', monthly_salary: 21000 }
    const switched = await check(
      'Byt löneform och belopp utan att ändra sidoinkomstflaggan',
      emp,
      'PATCH',
      monthBody,
      (r) => [r.http, /skattetabell/i.test(r.json?.error ?? '')],
      [200, false],
    )
    if (switched?.http !== 200)
      await status('Ange sidoinkomst och semesterregel explicit vid byte av löneform', emp, 'PATCH', {
        ...monthBody,
        is_sidoinkomst: true,
        vacation_rule: 'none',
      })
    const config = numbers(
      "select (salary_type='monthly')::int,monthly_salary,is_sidoinkomst::int from employees where " +
        companyFilter +
        " and id='" +
        employee +
        "'",
    )
    compare('SQL ny månadslön och bibehållen sidoinkomst', config, [1, 21000, 1])
    if (config.join(',') !== '1,21000,1') return blocked('Månadslön', 'Byte av löneform misslyckades')
    const monthly = await attach('Lägg tillbaka med månadslön')
    if (!monthly) return blocked('Månadslön', 'Kunde inte lägga tillbaka testanställd')
    await calc('Grundlön med 30 procent sidoinkomstskatt', [21000, 6300, 14700])
    const bonusBody = { salary_run_employee_id: monthly, item_type: 'bonus', description: 'Lab', amount: 500 }
    const bonus = toId(await status('Lägg till bonusrad', run + '/lines', 'POST', bonusBody, 201))
    if (bonus) {
      const path = run + '/lines/' + bonus
      await calc('Bonus höjer lön och skatt', [21500, 6450, 15050])
      await status('Ändra bonusrad till 800 kr', path, 'PATCH', { amount: 800 })
      // The UI allows review while total_gross is nonzero. After changing a line, either
      // force a new calculation or perform it before freezing the reviewed totals.
      const reviewAfterChange = await check(
        'Granskning efter bonusändring spärras eller räknar om',
        run + '/review',
        'POST',
        {},
        (r) =>
          [400, 409, 422].includes(r.http) ||
          (data(r)?.status === 'review' && Number(data(r)?.total_gross) === 21800),
        true,
      )
      if (data(reviewAfterChange)?.status === 'review') {
        compare(
          'SQL fastställt granskningsunderlag efter bonusändring, grundlön bonus brutto',
          numbers(
            'select monthly_salary,(select sum(amount) from salary_line_items where ' +
              lineFilter +
              " and item_type='bonus'),gross_salary from salary_run_employees where " +
              ownRun,
          ),
          [21000, 800, 21800],
        )
        await status('Återgå efter bonusgranskning', run + '/revert', 'POST', {})
      }
      await calc('Räkna om efter bonusändring', [21800, 6540, 15260])
      compare('SQL en uppdaterad bonusrad', lineAmounts('bonus'), [1, 800])
      await status('Ta bort bonusrad', path, 'DELETE')
      await calc('Lön efter borttagen bonus', [21000, 6300, 14700])
      compare('SQL inga bonusrader', lineAmounts('bonus'), [0, 0])
    }
    // A 21,000 salary gives exactly 1,000 per day by the application's monthly/21 rule.
    // Use the amount of the generated deduction row to independently test its inclusion once.
    for (const [type, kind, desc] of [
      ['vab', 'vab', 'VAB'],
      ['parental', 'parental_leave', 'föräldraledighet'],
      ['unpaid_leave', 'unpaid_leave', 'tjänstledighet'],
    ]) {
      const first = await recordLeave('Registrera heldag ' + desc, d3, type, 8)
      if (first?.http !== 201) {
        const message = first?.json?.error
        compare('SQL antal dagar efter misslyckad registrering av ' + desc, leave()[0], 0)
        if (typeof message === 'string' && /salary_absence_franvaro_audit/.test(message))
          blocked('Beräkning av ' + desc, 'Registrering misslyckades i loggningen av specifikationsnummer')
        else blocked('Beräkning av ' + desc, 'Frånvaroposten saknas efter registrering')
        continue
      }
      await calc('Brutto skatt netto för en dags ' + desc, [20000, 6000, 14000])
      const line = lineAmounts(kind)
      compare('SQL en avdragsrad för ' + desc, line, [1, -1000])
      compare('SQL avdraget för ' + desc + ' räknas en gång', sqlPay()[0], 21000 + line[1])
      if (type === 'vab' || type === 'unpaid_leave') {
        await recordLeave('Byt hel dag till fyra timmar för ' + desc, d3, type, 4)
        compare('SQL fyra timmar registrerade för ' + desc, leave(), [1, 4])
        await calc('Fyra timmars ' + desc + ' på antagen åttatimmarsdag', [20500, 6150, 14350])
        compare('SQL halvdagsavdrag för ' + desc, lineAmounts(kind), [1, -500])
      }
      await status('Rensa ' + desc, absence + '?date=' + d3 + '&type=' + type, 'DELETE')
    }
    await recordLeave('Registrera första sjukdagen', d1, 'sick', 8)
    await status('Beräkna efter sjukdag', run + '/calculate', 'POST', {})
    const karens = lineAmounts('sick_karens')
    compare('SQL karens enligt testårets formel', karens, [1, -775.38])
    compare('SQL karens dras en gång från grundlönen', sqlPay()[0], sumOre([21000, karens[1]]))
    await recordLeave('Registrera en andra sjukdag', d2, 'sick', 8)
    await status('Beräkna efter två sjukdagar', run + '/calculate', 'POST', {})
    const sick = lineAmounts('sick_day2_14')
    compare('SQL sjukavdrag dag två', sick, [1, -200])
    compare(
      'SQL avdragen för båda sjukdagarna räknas en gång',
      sqlPay()[0],
      sumOre([21000, karens[1], sick[1]]),
    )
    await preview('Balans i förhandsvisningen efter sjukfrånvaro', [
      sqlPay()[0],
      sqlPay()[0],
      sqlPay()[1],
      sqlPay()[2],
    ])
    await status('Rensa sjukfrånvaro', absence + query, 'DELETE')
    await calc('Återställd månadslön efter rensad frånvaro', [21000, 6300, 14700])
    const advance = toId(
      await status(
        'Lägg till nettolöneavdrag',
        run + '/lines',
        'POST',
        {
          ...bonusBody,
          item_type: 'net_deduction_advance',
          is_net_deduction: true,
          is_avgift_basis: false,
          is_taxable: false,
          is_vacation_basis: false,
          amount: 500,
        },
        201,
      ),
    )
    if (advance) {
      await calc('Nettolöneavdrag ändrar enbart nettot', [21000, 6300, 14200])
      await preview('Balans i förhandsvisningen med nettolöneavdrag', [21000, 21000, 6300, 14200])
      await status('Radera nettolöneavdrag', run + '/lines/' + advance, 'DELETE')
    }
    const bike = { benefit_type: 'bike', description: 'Lab', valid_from: '2026-09-01' }
    await status('Cykelförmån saknar värde', benefits, 'POST', bike, 400)
    const added = await check(
      'Årsvärde 4200 ger förmån 100 i månaden',
      benefits,
      'POST',
      { ...bike, annual_market_value: 4200 },
      (r) => [r.http, benefitValue(r)],
      [201, 100],
    )
    const benefit = toId(added)
    if (benefit) {
      const path = benefits + '/' + benefit
      await check(
        'Läs tillagd cykelförmån',
        benefits,
        'GET',
        undefined,
        (r) => data(r).map((x) => Number(x.monthly_value)),
        [100],
      )
      await calc('Förmånen ökar skatten men inte kontant bruttolön', [21000, 6330, 14670])
      compare(
        'SQL skatteunderlag, förmån och avgiftsunderlag',
        employeeFields('taxable_income,benefit_values,avgifter_basis'),
        [21100, 100, 21100],
      )
      await pdf('Lönebeskedets skatt och netto med cykelförmån', 6330, 14670)
      await preview(
        'Förmån ger balanserad löneverifikation, debet kredit skatt bank',
        [21000, 21000, 6330, 14670],
      )
      await check(
        'Ändra cykelns årsvärde till 5400',
        path,
        'PATCH',
        { annual_market_value: 5400 },
        benefitValue,
        200,
      )
      await calc('Ändrad förmån ökar skatten med 30', [21000, 6360, 14640])
      compare('SQL en förmånsrad efter ändring', lineAmounts('benefit_bike'), [1, 200])
      await status('Avaktivera förmån', path, 'PATCH', { is_active: false })
      await calc('Inaktiv förmån räknas bort', [21000, 6300, 14700])
      await status('Aktivera förmån först efter löneperioden', path, 'PATCH', {
        is_active: true,
        valid_from: '2026-10-01',
      })
      await calc('Framtida förmån påverkar inte september', [21000, 6300, 14700])
      await status('Förmån aktiv under testperioden', path, 'PATCH', { valid_from: '2026-09-01' })
      await calc('Återinförd cykelförmån', [21000, 6360, 14640])
      await status('Radera förmån efter beräkning', path, 'DELETE')
      compare(
        'SQL inga kvarvarande förmåner',
        scalar('select count(*) from employee_benefits where ' + own),
        0,
      )
      await calc('Omräkning efter borttagen förmån', [21000, 6300, 14700])
      compare('SQL förmånsrad försvinner efter omräkning', lineAmounts('benefit_bike'), [0, 0])
      compare(
        'SQL förmån, skatt och netto efter borttagning',
        employeeFields('benefit_values,tax_withheld,net_salary'),
        [0, 6300, 14700],
      )
    }
    // Recreate this draft's employee to isolate override checks from any earlier residual lines.
    await status('Rensa testpersonens beräknade rader genom borttagning', member, 'DELETE')
    const reviewId = await attach('Återanslut inför granskning')
    if (!reviewId) return blocked('Granskningsläge', 'Kunde inte återansluta testanställd')
    await calc('Oförändrad månadslön inför granskning', [21000, 6300, 14700])
    await preview('Månadslön före manuell skattejustering', [21000, 21000, 6300, 14700])
    const adjustment = { tax_withheld_override: 6100, reason: 'Lab' }
    await status('Manuell skatt spärrad i utkast', member, 'PATCH', adjustment, 400)
    for (const format of ['bg-lb', 'pain001']) {
      await status(
        'Betalfil ' + format + ' spärrad i utkast',
        run + '/payment/' + format,
        'GET',
        undefined,
        400,
      )
    }
    const bank = numbers(
      "select (coalesce(bankgiro,'')<>'')::int,(coalesce(iban,'')<>'' and coalesce(bic,'')<>'')::int from company_settings where " +
        companyFilter,
    )
    if (!bank[0] || !bank[1])
      blocked(
        'Skapa färdiga betalfiler',
        'Betaluppgifter saknas i labbet, testutkastet lämnas utan godkännande',
      )
    await check(
      'Flytta utkast till granskning',
      run + '/review',
      'POST',
      {},
      (r) => data(r)?.status,
      'review',
    )
    await status('Radera inte i granskningsläge', run, 'DELETE', undefined, 400)
    await status(
      'Lägga till rad i granskning spärras',
      run + '/lines',
      'POST',
      { ...bonusBody, salary_run_employee_id: reviewId },
      400,
    )
    await status('Skattejustering utan motivering', member, 'PATCH', { tax_withheld_override: 6100 }, 400)
    await status('Justera skatt med motivering', member, 'PATCH', adjustment)
    compare(
      'SQL effektiv skatt och netto efter justering',
      employeeFields('tax_withheld_override,net_salary+tax_withheld-tax_withheld_override'),
      [6100, 14900],
    )
    await pdf('Lönebeskedets manuellt ändrade skatt och netto', 6100, 14900)
    await preview('Förhandsvisning följer justerad skatt och nettolön', [21000, 21000, 6100, 14900])
    await status('Justera även arbetsgivaravgiften', member, 'PATCH', {
      avgifter_amount_override: 6500,
      reason: 'Lab',
    })
    compare(
      'SQL effektiv skatt och arbetsgivaravgift efter båda ändringarna',
      employeeFields('tax_withheld_override,avgifter_amount_override'),
      [6100, 6500],
    )
    await check(
      'Förhandsvisningens debet och kredit för justerad arbetsgivaravgift',
      run + '/preview',
      'GET',
      undefined,
      (r) => data(r).avgifterEntry.lines.map((x) => Number(x.debit_amount) || Number(x.credit_amount)),
      [6500, 6500],
    )
    await status('Återställ manuella justeringar', member, 'PATCH', {
      tax_withheld_override: null,
      avgifter_amount_override: null,
      reason: null,
    })
    compare('SQL borttagen skattejustering', employeeFields('(tax_withheld_override is null)::int'), [1])
    await check('Tillbaka till utkast', run + '/revert', 'POST', {}, (r) => data(r)?.status, 'draft')
    await status('Andra återgången nekas i utkast', run + '/revert', 'POST', {}, 400)
    await check(
      'Detalj efter återgång, en anställd',
      run,
      'GET',
      undefined,
      (r) => [data(r)?.status, data(r)?.employees?.length],
      ['draft', 1],
    )
    compare(
      'SQL inga verifikationer, betalfiler eller inlämning',
      scalar(
        'select count(*) from salary_runs where ' +
          key +
          ' and (salary_entry_id is not null or payment_file_generated_at is not null or agi_submitted_at is not null)',
      ),
      0,
    )
  } finally {
    if (runId) {
      const key = companyFilter + " and id='" + runId + "'"
      const current = sql('select status from salary_runs where ' + key)
      if (current === 'review')
        await status('Återgå till eget utkast vid avslut', runs + '/' + runId + '/revert', 'POST', {})
      if (sql('select status from salary_runs where ' + key) === 'draft') {
        await status('Ta bort eget löneutkast', runs + '/' + runId, 'DELETE')
        compare(
          'SQL utkast och kopplade löneposter borta',
          [
            scalar('select count(*) from salary_runs where ' + key),
            scalar(
              'select count(*) from salary_run_employees where ' + own + " and salary_run_id='" + runId + "'",
            ),
          ],
          [0, 0],
        )
        await status('Borttaget utkast saknas vid omläsning', runs + '/' + runId, 'GET', undefined, 404)
      }
    }
    await status('Avsluta den syntetiska anställningen', emp, 'DELETE')
    compare(
      'SQL testanställning inaktiv',
      scalar(
        'select count(*) from employees where ' +
          companyFilter +
          " and id='" +
          employee +
          "' and not is_active",
      ),
      1,
    )
    await activeList('Inaktiv testanställd saknas i standardlista', 0)
    await check(
      'Inaktiv finns kvar i historik',
      people + '?active=false',
      'GET',
      undefined,
      (r) => data(r).filter((row) => row.id === employee && !row.is_active).length,
      1,
    )
  }
})
