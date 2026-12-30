// Read-only audit. Browser time is fixed after login to reproduce both sides of Swedish midnight.
import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright'
import { suite, fixture, sql, origin } from './suite.mjs'
const year = ['2026-01-01', '2026-12-31']
const dates = ['Hela året', 'Hittills i år', 'Denna månad', 'Förra månaden', 'Detta kvartal', 'Anpassat']
const reports = ['income-statement', 'balance-sheet', 'balansrapport', 'resultatrapport']
const day = '2026-12-27'
const movement =
  " from journal_entry_lines l join journal_entries j on j.id=l.journal_entry_id where j.company_id='" +
  fixture.company +
  "' and j.fiscal_period_id='" +
  fixture.period +
  "' and j.status in('posted','reversed') and j.source_type not in('year_end','year_end_closing') and l.account_number ~ '^[3-8]' and l.account_number not like '899%'"
const total = (from, to) =>
  Number(
    sql(
      'select coalesce(round(sum(l.credit_amount-l.debit_amount),2),0)' +
        movement +
        " and j.entry_date between '" +
        from +
        "' and '" +
        to +
        "'",
    ),
  )
async function verifyAmounts(check) {
  for (const [label, from, to] of [
    ['Hela året', ...year],
    ['Denna månad', '2026-12-01', year[1]],
    ['Anpassat', '2026-04-04', '2026-04-06'],
  ]) {
    const range = label === 'Hela året' ? '' : '&from_date=' + from + '&to_date=' + to
    const expected = total(from, to)
    for (const [slug, field] of [
      ['income-statement', 'net_result'],
      ['resultatrapport', 'net_result_current'],
    ]) {
      await check(
        'SQL netto · ' + label + ' · ' + slug,
        '/api/reports/' + slug + '?period_id=' + fixture.period + range,
        'GET',
        undefined,
        (r) => [
          r.http,
          r.json?.data?.period?.start,
          r.json?.data?.period?.end,
          Number(r.json?.data?.[field]?.toFixed(2)),
        ],
        [200, from, to, expected],
      )
    }
  }
}
// Read the actual report files in memory. Persist only status, date match and amount.
async function verifyExports(check) {
  const from = '2026-04-04',
    to = '2026-04-06'
  const query = '?period_id=' + fixture.period + '&from_date=' + from + '&to_date=' + to
  const expected = total(from, to)
  const endpoint = '/api/reports/income-statement/'
  await check(
    'Anpassat · XLSX Sammanfattning jämfört med SQL',
    endpoint + 'xlsx' + query,
    'GET',
    undefined,
    (r) => {
      const amount = execFileSync(
        'python3',
        [
          '-c',
          [
            'import sys,openpyxl,io,json',
            'sheet=openpyxl.load_workbook(io.BytesIO(sys.stdin.buffer.read()),data_only=True,read_only=True)["Sammanfattning"]',
            'print(json.dumps([n for r in sheet.values if "Årets resultat" in r for n in r if isinstance(n,(int,float))]))',
          ].join('\n'),
        ],
        { input: r.bytes, encoding: 'utf8' },
      )
      return [r.http, ...JSON.parse(amount)]
    },
    [200, expected],
  )
  await check(
    'Anpassat · PDF period och netto jämfört med SQL',
    endpoint + 'pdf' + query,
    'GET',
    undefined,
    (r) => {
      const text = execFileSync('pdftotext', ['-layout', '-', '-'], { input: r.bytes, encoding: 'utf8' })
      const amounts = text
        .split('\n')
        .filter((l) => l.includes('Årets resultat'))
        .map((l) =>
          Number(
            l
              .replace(/[^,.\d−-]/g, '')
              .replace('−', '-')
              .replace(',', '.'),
          ),
        )
      return [r.http, text.includes(from) && text.includes(to), ...amounts]
    },
    [200, true, expected],
  )
}

// Two valid requests, deliberately delivered in reverse order. No response contents are changed.
async function verifyOldPeriod(p, compare, blocked) {
  const name = '390 resultatrapport · sena helårssiffror efter giltigt byte till april'
  const path = '/api/reports/resultatrapport'
  const pin = async (word) => p.getByRole('button', { name: word, exact: true }).tap()
  const amount = async () =>
    Number(
      (
        await p
          .getByText('Beräknat resultat', { exact: true })
          .last()
          .locator('xpath=following-sibling::span[1]')
          .innerText()
      )
        .replace(/\s|kr/g, '')
        .replace('−', '-')
        .replace(',', '.'),
    )
  let release
  const hold = new Promise((r) => {
    release = r
  })
  try {
    await p.setViewportSize({ width: 390, height: 844 })
    await p.clock.setFixedTime(new Date('2026-04-26T22:35:00Z'))
    await p.goto(origin + '/reports/resultatrapport', { waitUntil: 'domcontentloaded' })
    await p.getByRole('button', { name: 'Exportera', exact: true }).waitFor()
    const isReport = (r) => new URL(r.url()).pathname === path
    const isAnnual = (r) => isReport(r) && !new URL(r.url()).searchParams.has('from_date')
    const [initial] = await Promise.all([
      p.waitForResponse(
        (r) => isReport(r) && new URL(r.url()).searchParams.get('from_date') === '2026-03-01',
      ),
      pin('Förra månaden'),
    ])
    await initial.finished()
    await p.route(origin + path + '?*', async (route) => {
      if (!isAnnual(route.request())) return route.fallback()
      const response = await route.fetch({ timeout: 40000 })
      await hold
      return route.fulfill({ response })
    })
    const [earlier] = await Promise.all([p.waitForRequest(isAnnual), pin('Hela året')])
    const [later] = await Promise.all([
      p.waitForResponse(
        (r) => isReport(r) && new URL(r.url()).searchParams.get('from_date') === '2026-04-01',
      ),
      pin('Denna månad'),
    ])
    const correct = (await later.json())?.data
    await p.waitForTimeout(300)
    const before = await amount()
    release()
    const old = await earlier.response()
    const stale = (await old.json())?.data
    await p.waitForTimeout(400)
    const after = await amount()
    const selected = await p
      .getByRole('button', { name: 'Denna månad', exact: true })
      .evaluate((e) => e.classList.contains('bg-secondary'))
    const april = total('2026-04-01', '2026-04-30')
    compare(
      name,
      [
        later.status(),
        old.status(),
        correct?.net_result_current,
        stale?.net_result_current,
        selected,
        before,
        after,
      ],
      [200, 200, april, total(...year), true, april, april],
    )
  } catch (e) {
    blocked(name, e.name)
  } finally {
    release()
  }
}

await suite('datebuttons', async ({ check, compare, blocked }) => {
  const company = await check(
    'Aktivt provföretag',
    '/api/company/current',
    'GET',
    undefined,
    (r) => r.json?.companyId === fixture.company,
    true,
  )
  if (company?.json?.companyId !== fixture.company) return blocked('Rapporturval', 'Annat provföretag')
  const bounds = sql(
    "select period_start,period_end from fiscal_periods where company_id='" +
      fixture.company +
      "' and id='" +
      fixture.period +
      "'",
  ).split('|')
  compare('Räkenskapsår i lokal databas', bounds, year)
  if (String(bounds) !== String(year)) return
  await verifyAmounts(check)
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
  try {
    const c = await browser.newContext({
      locale: 'sv-SE',
      timezoneId: 'Europe/Stockholm',
      viewport: { width: 1440, height: 940 },
      hasTouch: true,
      serviceWorkers: 'block',
      reducedMotion: 'reduce',
      proxy: { server: 'http://127.0.0.1:9', bypass: '127.0.0.1' },
    })
    let lag, release
    await c.route('**/*', async (route) => {
      const req = route.request(),
        u = new URL(req.url())
      if (![origin, process.env.NEXT_PUBLIC_SUPABASE_URL].includes(u.origin)) return route.abort()
      if (u.origin === origin && req.method() !== 'GET' && u.pathname !== '/api/auth/signup-draft/claim')
        return route.abort()
      if (lag && u.pathname.startsWith('/api/reports/') && u.searchParams.get('to_date') === '2026-10-02') {
        const hold = lag
        const response = await route.fetch()
        await hold
        return route.fulfill({ response })
      }
      return route.continue()
    })
    const p = await c.newPage()
    p.setDefaultTimeout(44000)
    p.setDefaultNavigationTimeout(31000)
    await p.goto(origin + '/login?next=/salary', { waitUntil: 'domcontentloaded' })
    await p.waitForTimeout(600)
    await p.locator('[name=email]').fill('owner@audit.example.org')
    await p.locator('[name=password]').fill(process.env.NKPW)
    await p.locator('form button[type=submit]').last().click()
    await p.waitForURL((u) => u.pathname === '/salary', { waitUntil: 'commit', timeout: 44000 })
    const press = (el) => (p.viewportSize().width <= 500 ? el.tap() : el.click())
    const btn = (name) => p.getByRole('button', { name, exact: true })
    const fields = p.locator('input[type=date]')
    const values = () => fields.evaluateAll((els) => els.map((e) => e.value))
    const empty = p
      .getByText('Inga bokförda intäkter eller kostnader i denna period.', { exact: false })
      .first()
    const exp = btn('Exportera').or(empty).first()
    const alert = p.getByText('from_date får inte vara efter to_date.', { exact: false }).first()
    for (const width of [1440, 390]) {
      await p.setViewportSize({ width, height: width === 390 ? 844 : 940 })
      for (const slug of reports) {
        const title = width + ' ' + slug + ' · ',
          path = '/api/reports/' + slug
        let step = 'Öppna'
        try {
          await p.clock.setFixedTime(new Date('2026-12-26T23:35:00Z'))
          await p.goto(origin + '/reports/' + slug, { waitUntil: 'domcontentloaded' })
          await btn(dates[0]).waitFor({ timeout: 44000 })
          await exp.waitFor({ timeout: 44000 })
          await p.waitForTimeout(450)
          const isReport = (r) => new URL(r.url()).pathname === path && r.request().method() === 'GET'
          const observe = async (label, range, act, code = 200) => {
            step = label
            const r = await check(
              title + label,
              path,
              'GET',
              undefined,
              (r) => r.value,
              [code, true, ...range, ...(code === 200 ? range : [])],
              async () => {
                const start = performance.now()
                const [req] = await Promise.all([
                  p.waitForRequest((r) => new URL(r.url()).pathname === path && r.method() === 'GET', {
                    timeout: 14000,
                  }),
                  act(),
                ])
                const resp = await req.response()
                if (!resp) throw Error('Missing reply')
                const q = new URL(resp.url()).searchParams
                const reply = await resp.json()
                const value = [
                  resp.status(),
                  q.get('period_id') === fixture.period,
                  q.get('from_date') ?? year[0],
                  q.get('to_date') ?? year[1],
                ]
                if (resp.status() === 200) value.push(reply.data?.period?.start, reply.data?.period?.end)
                return { http: resp.status(), ms: Math.round(performance.now() - start), value }
              },
            )
            if (!r) throw Error('Missing report')
          }
          const choose = (n, range, prefix = '') =>
            observe(prefix + dates[n], range, () => press(btn(dates[n])))
          // A restored custom preset has no dates after reload. Transition away before choosing full year to ensure a new request.
          if (
            (await btn(dates[0]).evaluate((e) => e.classList.contains('bg-secondary'))) ||
            (await fields.first().isVisible())
          )
            await choose(1, [year[0], day], 'Start · ')
          await choose(0, year)
          await choose(1, [year[0], day])
          await choose(2, ['2026-12-01', year[1]])
          if (slug === 'resultatrapport') {
            await exp.waitFor()
            compare(
              title + 'Denna månad · tom period syns när SQL saknar rader',
              [await empty.isVisible(), total('2026-12-01', year[1])],
              [true, 0],
            )
          }
          if (slug === 'income-statement') {
            await exp.waitFor()
            const text = await p
              .getByText('Årets resultat', { exact: true })
              .last()
              .locator('xpath=following-sibling::span[1]')
              .innerText()
            const printed = Number(text.replace(/\s|kr/g, '').replace('−', '-').replace(',', '.'))
            compare(
              title + 'Denna månad · synligt netto jämfört med SQL',
              Number.isFinite(printed) ? printed : null,
              total('2026-12-01', year[1]),
            )
          }
          await choose(3, ['2026-11-01', '2026-11-30'])
          await choose(4, ['2026-10-01', year[1]])
          step = 'Anpassat'
          await press(btn(dates[5]))
          await fields.first().waitFor()
          compare(title + 'Anpassat utgår från kvartalsvalet', await values(), ['2026-10-01', year[1]])
          compare(
            title + 'Aktivt förval går att uppfatta med skärmläsare',
            await btn(dates[5]).evaluate((e) =>
              e.matches('[aria-pressed=true],[aria-current=true],[aria-checked=true]'),
            ),
            true,
          )
          compare(
            title + 'Båda datumfälten har namn för skärmläsare',
            await fields.evaluateAll(
              (els) =>
                els.filter(
                  (e) => e.labels.length || e.ariaLabel || e.getAttribute('aria-labelledby') || e.title,
                ).length,
            ),
            2,
          )
          const from = '2026-10-09',
            to = '2026-10-23',
            bad = '2026-10-02'
          await observe('Välj start', [from, year[1]], () => fields.first().fill(from))
          await observe('Välj slut', [from, to], () => fields.last().fill(to))
          await observe('Omvänd ordning', [from, bad], () => fields.last().fill(bad), 400)
          compare(
            title + 'Fältordningen förklaras vid fel',
            await alert.waitFor({ timeout: 650 }).then(
              () => true,
              () => false,
            ),
            true,
          )
          await observe('Samma start och slut', [from, from], () => fields.last().fill(from))
          await exp.waitFor()
          compare(title + 'Rapporten kommer tillbaka efter rättning', !(await alert.isVisible()), true)
          // Real, unmodified GET responses. Introduce slow delivery on the first request only.
          lag = new Promise((r) => {
            release = r
          })
          step = 'Snabb ändring'
          const slow = p
            .waitForResponse((r) => isReport(r) && new URL(r.url()).searchParams.get('to_date') === bad, {
              timeout: 35000,
            })
            .catch(() => null)
          await Promise.all([
            p.waitForRequest(
              (r) =>
                new URL(r.url()).pathname === path && new URL(r.url()).searchParams.get('to_date') === bad,
            ),
            fields.last().fill(bad),
          ])
          const [first] = await Promise.all([
            p.waitForResponse((r) => isReport(r) && new URL(r.url()).searchParams.get('to_date') === to, {
              timeout: 20000,
            }),
            fields.last().fill(to),
          ])
          await exp.waitFor()
          await p.waitForTimeout(150)
          release()
          const second = await slow
          lag = null
          await p.waitForTimeout(200)
          if (first.status() === 200 && second?.status() === 400) {
            compare(
              title + 'Snabb rättning · sista val styr även om äldre svar kommer sist',
              [...(await values()), await alert.isVisible(), await exp.isVisible()],
              [from, to, false, true],
            )
          } else blocked(title + 'Snabb rättning', 'Önskad svarsordning uteblev')
          step = 'Ladda om'
          const [reloaded] = await Promise.all([
            p.waitForResponse(isReport, { timeout: 26000 }),
            p.reload({ waitUntil: 'domcontentloaded' }),
          ])
          await fields.first().waitFor()
          await exp.waitFor()
          await p.waitForTimeout(300)
          const restored = (await reloaded.json()).data?.period
          compare(
            title + 'Omstart med Anpassat markerat · datum i fält och rapport',
            [
              await btn(dates[5]).evaluate((e) => e.classList.contains('bg-secondary')),
              ...(await values()),
              restored?.start,
              restored?.end,
            ],
            [true, from, to, from, to],
          )
          if (slug === 'income-statement') {
            await p.clock.setFixedTime(new Date('2026-03-31T21:59:00Z'))
            await choose(1, [year[0], '2026-03-31'], '23.59 · ')
            await p.clock.setFixedTime(new Date('2026-03-31T22:01:00Z'))
            await choose(2, ['2026-04-01', '2026-04-30'], '00.01 · ')
            await choose(3, ['2026-03-01', '2026-03-31'], '00.01 · ')
            await choose(4, ['2026-04-01', '2026-06-30'], '00.01 · ')
            await choose(1, [year[0], '2026-04-01'], '00.01 · ')
          }
        } catch (e) {
          release?.()
          lag = null
          blocked(title + 'Avbruten vid ' + step, e.name)
        }
      }
    }
    await verifyOldPeriod(p, compare, blocked)
  } finally {
    await browser.close()
  }
  await verifyExports(check)
})
