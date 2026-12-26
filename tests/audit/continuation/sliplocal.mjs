// Disposable pgjobs8 with synthetic recipients and local simulator only.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { suite, sql, uuid, origin } from './suite.mjs'
import { makeK2 } from './k2lab.mjs'
import { launch, context } from '../ui/lab.mjs'
import { read } from '../inventory.mjs'
const sink = 'http://127.0.0.1:58438/counts/'
if (
  process.env.AUDIT_OUTBOX !== 'simulated' ||
  !sql('show data_directory').endsWith('/pgjobs8') ||
  !(await fetch(sink + 'labready', { redirect: 'error' })).ok
)
  throw Error('Local job lab required')
const { actor, where } = await makeK2('labslip', '556089')
sql('update company_settings set pays_salaries=true where ' + where)
const birth = read('lib/salary/__tests__/personnummer.test.ts').match(
  /validatePersonnummer\('(\d{8})\d{4}'\)/,
)?.[1]
const identity = (i) => {
  const stem = birth + (981 + i)
  const sum = [...stem.slice(2)].reduce((a, c, j) => {
    const n = Number(c) * (j % 2 ? 1 : 2)
    return a + (n > 9 ? n - 9 : n)
  }, 0)
  return stem + ((10 - (sum % 10)) % 10)
}
const tags = ['one', 'fail', null, 'four']
const mailbox = async () =>
  Promise.all(
    tags.filter(Boolean).map(async (v) => {
      const d = await (await fetch(sink + actor + 'x' + v, { redirect: 'error' })).json()
      return [d?.accepted ?? 0, d?.refused ?? 0, d?.pdfs ?? 0]
    }),
  )
const empty = [
  [0, 0, 0],
  [0, 0, 0],
  [0, 0, 0],
]
const nets = [14700, 15400, 16100, 16800]
const pdftext = (b) =>
  execFileSync('pdftotext', ['-layout', '-', '-'], {
    input: b,
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'ignore'],
  }).replace(/\s/g, '')
const zipinfo = (b) =>
  JSON.parse(
    execFileSync(
      'python3',
      [
        '-c',
        [
          'import io,sys,zipfile,subprocess,json',
          'z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read()))',
          'texts=["".join(subprocess.run(["pdftotext","-layout","-","-"],input=z.read(i),capture_output=True).stdout.decode().split()) for i in z.namelist()]',
          'print(json.dumps([len(texts),*[sum(str(n) in t for t in texts) for n in [14700,15400,16100,16800]]]))',
        ].join('\n'),
      ],
      { input: b, encoding: 'utf8' },
    ),
  )
await suite(
  'sliplocal',
  async ({ check, compare, blocked }) => {
    const post = (name, path, body = {}, expected = 200) =>
      check(name, path, 'POST', body, (r) => r.http, expected)
    await post(
      'Nytt räkenskapsår',
      '/api/bookkeeping/fiscal-periods',
      { name: 'Lab 2026', period_start: '2026-01-01', period_end: '2026-12-31' },
      201,
    )
    const ids = []
    for (const [i, last_name] of ['Samma', 'Samma', 'Łön', 'Annan'].entries()) {
      const emp = await post(
        'Anställd ' + (i + 1),
        '/api/salary/employees',
        {
          first_name: 'Lab',
          last_name,
          personnummer: identity(i),
          email: tags[i] ? actor + 'x' + tags[i] + '@audit.example.org' : undefined,
          employment_start: '2026-01-01',
          salary_type: 'monthly',
          monthly_salary: 21000 + 1000 * i,
          is_sidoinkomst: true,
          vacation_rule: 'none',
          clearing_number: '0000',
          bank_account_number: '0000000000',
        },
        201,
      )
      if (!emp?.json?.data?.id) return blocked('Lön', 'Anställd saknas')
      ids.push(uuid(emp.json.data.id))
    }
    const run = await post(
      'Ny lönekörning',
      '/api/salary/runs',
      { period_year: 2026, period_month: 11, payment_date: '2026-11-25' },
      201,
    )
    const id = uuid(run.json.data.id),
      route = '/api/salary/runs/' + id
    for (const [i, employee_id] of ids.entries())
      await post('Lägg till ' + (i + 1), route + '/employees', { employee_id }, 201)
    for (const [act, title] of [
      ['calculate', 'Beräkna'],
      ['review', 'Granska'],
      ['approve', 'Godkänn'],
    ])
      await post(title, route + '/' + act)
    const key = where + " and salary_run_id='" + id + "'"
    compare(
      'SQL antal, brutto, skatt, netto',
      sql(
        'select count(*),sum(gross_salary),sum(tax_withheld),sum(net_salary) from salary_run_employees where ' +
          key,
      )
        .split('|')
        .map(Number),
      [4, 90000, 27000, 63000],
    )
    compare('Före utskick i simulatorn', await mailbox(), empty)
    await check(
      'Avstängt e-postflöde för attesterad lön',
      route + '/payslips/send',
      'POST',
      {},
      (r) => [r.http, /inaktiverad/i.test(r.json?.error)],
      [503, true],
    )
    compare('Efter avstängt utskick i simulatorn', await mailbox(), empty)
    compare(
      'SQL leveransloggen tom',
      Number(sql('select count(*) from salary_payslip_deliveries where ' + key)),
      0,
    )
    const path = (i) => route + '/payslips/' + ids[i] + '/pdf'
    for (const i of ids.keys())
      await check(
        'Individuell PDF med rätt netto ' + (i + 1),
        path(i),
        'GET',
        undefined,
        (r) => [r.http, r.http === 200 && pdftext(r.bytes).includes(String(nets[i]))],
        [200, true],
      )
    await testUI()
    async function testUI() {
      const browser = await launch()
      try {
        for (const width of [1440, 390]) {
          const ctx = await context(browser, 'public', width),
            tag = width + ' px '
          let stage = 'inloggning'
          try {
            await ctx.route('**/*', (route) =>
              [origin, 'http://127.0.0.1:58431'].includes(new URL(route.request().url()).origin)
                ? route.continue()
                : route.abort(),
            )
            const p = await ctx.newPage()
            p.setDefaultTimeout(9000)
            const url = '/salary/runs/' + id
            await p.goto(origin + '/login?next=' + url)
            await p.locator('[name=email]').fill(actor + '@audit.example.org')
            await p.locator('[name=password]').fill(process.env.NKPW)
            await p.locator('form button[type=submit]').last().click()
            await p.waitForURL((u) => u.pathname !== '/login', { waitUntil: 'commit', timeout: 20000 })
            if (new URL(p.url()).pathname !== url) await p.goto(origin + url)
            stage = 'Ladda ner alla'
            const btn = p.getByRole('button', { name: 'Ladda ner alla', exact: true })
            await btn.waitFor({ timeout: 15000 })
            compare(tag + 'PDF-länkar', await p.locator('a[title="Visa lönespecifikation"]').count(), 4)
            compare(
              tag + 'Ingen utskicksknapp vid avstängt utskick',
              await p.getByRole('button', { name: /skicka löne/i }).count(),
              0,
            )
            compare(
              tag + 'Hela nedladdningsknappen inom skärmbredden',
              await btn.evaluate(
                (b) => b.getBoundingClientRect().left >= 0 && b.getBoundingClientRect().right <= innerWidth,
              ),
              true,
            )
            const requests = []
            p.on('response', (r) => {
              if (r.url().includes('/payslips/')) requests.push(r.status())
            })
            const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 20000 }), btn.click()])
            stage = 'Granska zip'
            const bytes = readFileSync(await dl.path())
            await dl.delete()
            const summary = zipinfo(bytes)
            compare(tag + 'Hämtade PDF-svar vid klick', requests.slice().sort(), [200, 200, 200, 200])
            compare(tag + 'Antal filer och antal per nettolön i arkiv', summary, [4, 1, 1, 1, 1])
            const message = await p
              .getByText(/stycken i zip-arkiv/)
              .first()
              .textContent({ timeout: 2500 })
              .catch(() => null)
            if (message)
              compare(
                tag + 'Annonserat antal lika med antal filer',
                Number(message.match(/\d+/)?.[0]),
                summary[0],
              )
            else blocked(tag + 'Angivet antal i meddelande', 'Meddelande saknas')
            stage = 'Visa PDF'
            const [response] = await Promise.all([
              ctx.waitForEvent('response', { predicate: (r) => r.url() === origin + path(0), timeout: 9000 }),
              p.locator('a[href="' + path(0) + '"]').click(),
            ])
            compare(tag + 'Visa PDF öppnar enskilt underlag', response.status(), 200)
            stage = 'Formulär'
            await p.goto(origin + '/salary/employees/new')
            await p.locator('form').first().waitFor()
            compare(
              tag + 'Formuläret utlovar inget inaktiverat utskick',
              await p.getByText(/Krävs för att skicka lönebesked/i).count(),
              0,
            )

            if (width === 390) {
              stage = 'Isolera filnamnen'
              for (const [index, last_name] of [
                [2, 'Lon'],
                [1, 'Olika'],
              ]) {
                const label = index === 2 ? 'Enbart namndublett' : 'Unika ASCII-namn'
                await check(
                  label + ' byt endast syntetiskt efternamn',
                  '/api/salary/employees/' + ids[index],
                  'PATCH',
                  {
                    last_name,
                    is_sidoinkomst: true,
                    salary_type: 'monthly',
                    monthly_salary: 21000 + 1000 * index,
                    vacation_rule: 'none',
                  },
                  (r) => r.http,
                  200,
                )
                await check(
                  label + ' samma lönebesked med nytt namn',
                  path(index),
                  'GET',
                  undefined,
                  (r) => [r.http, r.http === 200 && pdftext(r.bytes).includes(String(nets[index]))],
                  [200, true],
                )
                await p.goto(origin + url)
                await btn.waitFor()
                requests.length = 0
                const [zip] = await Promise.all([p.waitForEvent('download', { timeout: 20000 }), btn.click()])
                const files = zipinfo(readFileSync(await zip.path()))
                await zip.delete()
                compare(label + ' varje PDF svarar 200', requests.slice().sort(), [200, 200, 200, 200])
                compare(label + ' samtliga löner i arkivet', files, [4, 1, 1, 1, 1])
                const msg = await p
                  .getByText(/stycken i zip-arkiv/)
                  .first()
                  .textContent({ timeout: 2500 })
                  .catch(() => null)
                if (msg)
                  compare(
                    label + ' antal filer enligt meddelandet',
                    Number(msg.match(/[0-9]+/)?.[0]),
                    files[0],
                  )
                else blocked(label + ' antal filer', 'Meddelande saknas')
              }
            }
          } catch (e) {
            blocked(tag + stage, e.name)
          } finally {
            await ctx.close()
          }
        }
      } finally {
        await browser.close()
      }
    }
  },
  actor,
)
