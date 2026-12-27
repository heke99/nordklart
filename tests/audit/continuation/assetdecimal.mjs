// Fixed pairs in a dedicated, disposable company. Book only synthetic purchases and disposals.
import { suite, sql, origin, uuid } from './suite.mjs'
import { makeK2 } from './k2lab.mjs'
import { context, launch } from '../ui/lab.mjs'
if (
  process.env.AUDIT_FLOW_COPY !== 'pgflow10' ||
  process.env.AUDIT_OUTBOX !== 'simulated' ||
  origin !== 'http://127.0.0.1:3420' ||
  !sql('show data_directory').endsWith('/pgflow10')
)
  throw Error('Local flow lab required')
const { actor, owner, company, where } = await makeK2('labpressasset', '556107')
for (const table of ['assets', 'journal_entries', 'webhooks', 'webhook_endpoints', 'fiscal_periods'])
  if (sql('select count(*) from ' + table + ' where ' + where) !== '0')
    throw Error('Expected empty synthetic company')
sql(`insert into chart_of_accounts(user_id,company_id,account_number,account_name,account_class,account_type,normal_balance)
 values ('${owner}','${company}','1220','Inventarier',1,'asset','debit'),
 ('${owner}','${company}','1229','Avskrivningar',1,'asset','credit'),
 ('${owner}','${company}','2641','Ingående moms',2,'liability','debit'),
 ('${owner}','${company}','6991','Kostnad',6,'expense','debit'),
 ('${owner}','${company}','7832','Avskrivning',7,'expense','debit'),
 ('${owner}','${company}','7973','Förlust',7,'expense','debit')
 on conflict(company_id,account_number) do nothing`)
await suite(
  'assetdecimal',
  async ({ compare, check, blocked }) => {
    const period = await check(
      'Eget syntetiskt år för jämförelsen',
      '/api/bookkeeping/fiscal-periods',
      'POST',
      { period_start: '2026-01-01', period_end: '2026-12-31', name: 'Lab 2026' },
      (r) => r.http,
      201,
    )
    const pid = uuid(period.json.data.id)
    const b = await launch()
    try {
      for (const width of [390, 1440]) {
        const ctx = await context(b, 'public', width)
        try {
          const p = await ctx.newPage()
          const tap = (el) => (width === 390 ? el.tap() : el.click())
          p.setDefaultTimeout(30000)
          await p.goto(origin + '/login?next=/assets')
          await p.locator('[name=email]').fill(actor + '@audit.example.org')
          await p.locator('[name=password]').fill(process.env.NKPW)
          await tap(p.locator('form button[type=submit]').last())
          await p.waitForURL((u) => u.pathname === '/assets', { waitUntil: 'domcontentloaded' })
          for (const [nr, price, input] of [
            [1, '60000.00', '12000.00'],
            [2, '60000,00', '12000.00'],
            [3, '60000.00', '12000,00'],
            [4, '60000,00', '12000,00'],
          ]) {
            const label = width + ' px ' + price + ' och ' + input + ' · '
            const name = 'Decimalprov ' + width + ' rad ' + nr
            const purchased = '2026-01-02',
              date = '2026-12-02'
            const a = await check(
              label + 'Skapa inventarie',
              '/api/assets',
              'POST',
              {
                name,
                category: 'equipment',
                acquisition_date: purchased,
                acquisition_cost: 48000,
                useful_life_months: 60,
                depreciation_method: 'linear',
              },
              (r) => r.http,
              200,
            )
            const id = uuid(a.json.data.id)
            if (
              sql(
                'select count(*) from assets where ' + where + " and id='" + id + "' and disposed_at is null",
              ) !== '1'
            )
              throw Error('Expected new test asset')
            const j = await check(
              label + 'Inköp med ingående moms',
              '/api/bookkeeping/journal-entries',
              'POST',
              {
                entry_date: purchased,
                fiscal_period_id: pid,
                description: 'Inköp ' + name,
                lines: [
                  { account_number: '1220', debit_amount: 48000 },
                  { account_number: '2641', debit_amount: 12000 },
                  { account_number: '1930', credit_amount: 60000 },
                ],
              },
              (r) => [r.http, r.json?.data?.status],
              [200, 'posted'],
            )
            if (j?.json?.data?.status !== 'posted') return blocked(label + 'Avyttring', 'Inköpet saknas')
            const path = '/assets/' + id + '/dispose'
            await p.goto(origin + path, { waitUntil: 'domcontentloaded' })
            await p.locator('#disposalDate').fill(date)
            await p.locator('#period').filter({ hasText: '2026' }).waitFor()
            await p.locator('#proceeds').fill(price)
            await p.locator('#originalInputVat').fill(input)
            await p.waitForTimeout(380)
            const submit = p.getByRole('button', { name: 'Avyttra', exact: true })
            compare(
              label + 'Fält före beslut · belopp, ingående moms, utgående moms, aktiv knapp',
              [
                await p.locator('#proceeds').inputValue(),
                await p.locator('#originalInputVat').inputValue(),
                Number(await p.locator('#vatAmount').inputValue()),
                await submit.isEnabled(),
              ],
              [price, input, 12000, true],
            )
            if (!(await submit.isEnabled())) {
              blocked(label + 'Avyttring', 'Inaktiv knapp')
              continue
            }
            let shape
            await check(
              label + 'Bekräfta i lokal app',
              '/api' + path,
              'POST',
              undefined,
              (r) => r.http,
              200,
              async () => {
                const start = performance.now()
                const [resp] = await Promise.all([
                  p.waitForResponse(
                    (r) => r.request().method() === 'POST' && r.url() === origin + '/api' + path,
                  ),
                  tap(submit),
                ])
                const body = resp.request().postDataJSON()
                shape = [
                  body.disposed_proceeds,
                  body.proceeds_vat ?? 0,
                  body.jamkning_amount ?? 0,
                  body.disposed_at === date,
                  body.fiscal_period_id === pid,
                ]
                return { http: resp.status(), ms: Math.round(performance.now() - start) }
              },
            )
            compare(label + 'Skickat pris, utgående moms, jämkning, rätt datum och år', shape, [
              60000,
              12000,
              9800,
              true,
              true,
            ])
            const data = sql(
              'select count(*),coalesce(sum(disposed_proceeds),0),coalesce(sum(disposed_proceeds_vat),0),coalesce(sum(jamkning_amount),0) from assets where ' +
                where +
                " and id='" +
                id +
                "' and disposed_at='" +
                date +
                "'",
            )
              .split('|')
              .map(Number)
            compare(
              label + 'SQL såld tillgång · antal, pris, moms och jämkning',
              data,
              [1, 60000, 12000, 9800],
            )
            const totals = ['1930', '2611', '2641', '6991', '7973', '1220']
              .map(
                (n) =>
                  "coalesce(sum(l.debit_amount-l.credit_amount) filter(where l.account_number='" +
                  n +
                  "'),0)",
              )
              .join(',')
            const result = sql(
              'select count(distinct e.id),' +
                totals +
                ',sum(l.debit_amount-l.credit_amount) from journal_entries e join journal_entry_lines l on l.journal_entry_id=e.id where e.' +
                where +
                " and e.status='posted' and e.entry_date='" +
                date +
                "' and e.description='Avyttring av tillgång: " +
                name +
                "'",
            )
              .split('|')
              .map(Number)
            compare(
              label + 'SQL bokförda · antal, 1930, 2611, 2641, 6991, 7973, 1220 och differens',
              result,
              [1, 60000, -12000, -9800, 9800, 0, -48000, 0],
            )
            await p.goto(origin + '/assets', { waitUntil: 'domcontentloaded' })
            await p.getByRole('row').filter({ hasText: name }).waitFor()
            compare(
              label + 'Vid ny öppning markeras inventarien avyttrad',
              await p
                .getByRole('row')
                .filter({ hasText: name })
                .getByText('Avyttrad', { exact: true })
                .isVisible(),
              true,
            )
          }
        } finally {
          await ctx.close()
        }
      }
    } finally {
      await b.close()
    }
  },
  actor,
)
