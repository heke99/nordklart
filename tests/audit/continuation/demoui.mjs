// Isolated anonymous demo via the product's own Start button, no external services.
import { suite, sql, origin } from './suite.mjs'
import { fresh } from './visitlab.mjs'
import { launch } from '../ui/lab.mjs'
const n = (q) => Number(sql(q))
const anon = () => n('select count(*) from auth.users where is_anonymous')
const scope = 'created_by in (select id from auth.users where is_anonymous)'
const demo = () => n('select count(*) from companies where ' + scope)
const data = (table) =>
  n('select count(*) from ' + table + ' where company_id in (select id from companies where ' + scope + ')')
const state = () => [
  demo(),
  ...[
    'customers',
    'invoices',
    'supplier_invoices',
    'transactions',
    'journal_entries',
    'invoice_inbox_items',
    'pending_operations',
  ].map(data),
]
const seed = '/api/sandbox/seed'
await suite('demoui', async ({ check, compare, blocked }) => {
  const b = await launch()
  try {
    for (const width of [1440, 390]) {
      const { ctx, p, at, tap, call, measure, visible, errors } = await fresh(b, width)
      const c = (n, a, e) => compare(width + ' ' + n, a, e)
      const start = p.getByRole('button', { name: 'Starta exempelbolag' })
      const before = state(),
        users = anon()
      let step = 'Öppna exempelbolaget'
      try {
        await p.goto(origin + '/sandbox')
        await start.waitFor()
        c(
          'Startsidan har läsbar beskrivning och uppger tidsgräns',
          [await visible('24 timmar'), await measure()],
          [true, 0],
        )
        await tap(p.getByRole('link', { name: 'Logga in', exact: true }))
        await p.waitForTimeout(900)
        c(
          'Logga in lämnar demot utan att skapa data',
          [at() === '/login', state(), anon()],
          [true, before, users],
        )
        await p.goto(origin + '/sandbox')
        await start.waitFor()
        step = 'Starta ny demonstration'
        const result = await call(
          check,
          width + ' Skapa ett lokalt exempelbolag',
          seed,
          () => tap(start),
          200,
        )
        await p.waitForTimeout(1800)
        const now = state(),
          delta = now.map((x, i) => x - before[i])
        c(
          'SQL kontroll av skapad användare, bolag och sandlådemarkering',
          [
            anon() - users,
            delta[0],
            n(
              'select count(*) from company_settings s join companies c on c.id=s.company_id where c.' +
                scope +
                ' and s.is_sandbox',
            ) - before[0],
          ],
          [1, 1, 1],
        )
        c('SQL antal nya kunder, kundfakturor och leverantörsfakturor', delta.slice(1, 4), [3, 4, 2])
        c(
          'SQL transaktioner, verifikat, inkorgsposter och förslag',
          delta.slice(4).map((x) => x > 0),
          [true, true, true, true],
        )
        c('Efter start visas den nya arbetsytan', at() === '/app', true)
        c('Efter start visas den publika startsidan', at() === '/', false)
        c(
          'Felbesked om skapandet stannade',
          result?.http === 200 ||
            (await visible('Kunde inte skapa exempeldata')) ||
            (await visible('Kunde inte starta exempelbolaget')),
          true,
        )
        if (result?.http === 200) {
          step = 'Öppna fakturor i exempelbolaget'
          await p.goto(origin + '/invoices', { waitUntil: 'domcontentloaded' })
          await p.waitForTimeout(1300)
          c('Nå fakturorna utan ny registrering', at() === '/invoices', true)
          c('Se förberedd betald faktura', await visible('F-2026001'), true)
          c('Bredd på fakturavyn', await measure(), 0)
          await call(
            check,
            width + ' Omtag i startat exempelbolag',
            seed,
            () =>
              p.evaluate(async (path) => {
                await fetch(path, { method: 'POST' })
              }, seed),
            200,
          )
          c('SQL omladdning skapar inga extra affärshändelser', state(), now)
        } else {
          c('Återhämtning visar startknappen', await start.isVisible(), true)
          c('Ingen halvfärdig testarbetsyta vid fel', now, before)
        }
        c('Webbläsare utan fel', errors.length, 0)
      } catch (e) {
        blocked(width + ' ' + step, e.name)
      } finally {
        await ctx.close()
      }
    }
  } finally {
    await b.close()
  }
})
