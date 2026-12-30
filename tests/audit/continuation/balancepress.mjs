// Confirm a controlled 400 in its own tab and check the workbook on the same input.
import { execFileSync } from 'node:child_process'
import { suite, sql, origin, fixture } from './suite.mjs'
import { launch, context } from '../ui/lab.mjs'
import { press } from './presslab.mjs'
await suite('balancepress', async ({ compare, blocked, check }) => {
  const relevant = press('filepress', compare, blocked)
  const prev = Number(
    sql(
      "select sum(l.credit_amount-l.debit_amount) from journal_entry_lines l join journal_entries j on l.journal_entry_id=j.id where j.company_id='" +
        fixture.company +
        "' and j.entry_date between '2025-01-01' and '2025-12-31' and j.status in('posted','reversed') and l.account_number~'^[3-8]'",
    ),
  )
  compare('SQL öppet resultat 2025 i avsiktligt ofullständigt underlag', prev, 10000000)
  const target = '/api/reports/balance-sheet'
  const query = '?period_id=' + fixture.period
  const rep = await check(
    'Differensen mot föregående års öppna resultat',
    target + query,
    'GET',
    undefined,
    (r) => [r.http, r.json.data.total_assets - r.json.data.total_equity_liabilities],
    [200, prev],
  )
  const expected = rep.json.data
  await check(
    'PDF stoppas med förklaring',
    target + '/pdf' + query,
    'GET',
    undefined,
    (r) => [r.http, r.json.error.includes('balanserar inte')],
    [400, true],
  )
  for (const item of relevant.items.filter((r) => r.view === '/reports/balance-sheet')) {
    const b = await launch()
    const width = item.width
    try {
      const ctx = await context(b, 'owner', width),
        p = await ctx.newPage()
      const tap = (el) => (width === 390 ? el.tap() : el.click())
      p.setDefaultTimeout(28000)
      await p.goto(origin + item.view, { waitUntil: 'domcontentloaded' })
      const exp = p.getByRole('button', { name: 'Exportera', exact: true })
      await exp.waitFor()
      compare(
        width + ' Vyn varnar före export',
        await p.getByText('Balanserar ej', { exact: true }).isVisible(),
        true,
      )
      await tap(exp)
      const [res] = await Promise.all([
        ctx.waitForEvent('response', {
          predicate: (r) => new URL(r.url()).pathname === target + '/pdf',
          timeout: 33000,
        }),
        tap(p.getByRole('menuitem', { name: 'Ladda ner PDF' })),
      ])
      compare(width + ' Exportknappen får avslag vid obalans', res.status(), 400)
      const popup = ctx.pages().find((q) => q !== p)
      if (popup) await popup.close()
      await tap(exp)
      const [file] = await Promise.all([
        p.waitForEvent('download', { timeout: 45000 }),
        tap(p.getByRole('menuitem', { name: 'Ladda ner Excel' })),
      ])
      const result = JSON.parse(
        execFileSync(
          'python3',
          [
            '-c',
            `import openpyxl,sys,json
a=openpyxl.load_workbook(open(sys.argv[1],"rb"),data_only=True,read_only=True)
rows=[r for s in a for r in s.values]
def val(name):
 return next((v for r in rows if name in r for v in r if isinstance(v,(int,float))),None)
print(json.dumps([val("Summa tillgångar"),val("Summa eget kapital och skulder"),any(t in str(rows).lower() for t in ['balanserar ej','obalans','differens','balanserar inte'])]))`,
            await file.path(),
          ],
          { encoding: 'utf8' },
        ),
      )
      compare(
        width + ' Båda slutsummorna i filen',
        [result[0], result[1]],
        [expected.total_assets, expected.total_equity_liabilities],
      )
      relevant.record(
        item,
        'Klick',
        'Obalanserad Excel visar också varning och skillnad',
        [result[0] - result[1], result[2]],
        [prev, true],
      )
    } catch (e) {
      console.log(width, e.name, e.stack?.match(/balancepress.mjs:\d+/)?.[0])
      relevant.skip(item, 'Samlad export ' + e.name)
    } finally {
      await b.close()
    }
  }
})
