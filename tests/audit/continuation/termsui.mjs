// The acknowledgements here refer only to synthetic fixtures in the disposable offline test app.
import { makeK2 } from './k2lab.mjs'
import { suite, sql, origin } from './suite.mjs'
import { fresh } from './visitlab.mjs'
import { launch } from '../ui/lab.mjs'
const legal = '/villkor/godkann'
const { actor, owner } = await makeK2('labrouter', '556095')
const evidence = (who) =>
  sql(
    "select count(*),count(distinct a.document_type),count(*) filter(where v.is_active and v.id=a.legal_text_version_id) from legal_acceptances a join legal_text_versions v on a.legal_text_version_id=v.id where a.user_id='" +
      who +
      "'",
  )
    .split('|')
    .map(Number)
await suite(
  'termsui',
  async ({ check, compare, blocked }) => {
    const browser = await launch()
    try {
      for (const width of [1440, 390]) {
        const user = width === 1440 ? { actor, owner } : await makeK2('labrouter', '556095')
        const { ctx, p, at, tap, call, start, measure, visible, errors } = await fresh(browser, width)
        const c = (n, a, e) => compare(width + ' ' + n, a, e)
        const btn = (name) => p.getByRole('button', { name, exact: true })
        let step = 'Öppna provbolag'
        try {
          const next = '/invoices?status=draft'
          const go = () =>
            start(user.actor, next, (submit) =>
              call(
                check,
                width + ' Ordinarie inloggning utan väntande registreringsutkast',
                '/api/auth/signup-draft/claim',
                submit,
                204,
              ),
            )
          c('SQL före villkorsdialogen', evidence(user.owner), [0, 0, 0])
          await go()
          c(
            'Villkor först och planerat mål kvar',
            [at() === legal, new URL(p.url()).searchParams.get('next') === next],
            [true, true],
          )
          if (at() !== legal) {
            await p.goto(origin + legal + '?next=' + encodeURIComponent(next))
            if (at() !== legal) {
              blocked(width + ' villkorsprov', 'Kunde inte nå vyn')
              continue
            }
          }
          step = 'Läs villkoren'
          const tick = p.getByRole('checkbox')
          const approve = btn('Godkänn och fortsätt')
          await tick.waitFor()
          c('Bredd på villkorssidan', await measure(), 0)
          c(
            'Godkännande kräver aktivt val',
            [await tick.isChecked(), await approve.isDisabled()],
            [false, true],
          )
          c('Kryssrutan har uppläst namn', await p.getByRole('checkbox', { name: /Jag har läst/ }).count(), 1)
          const links = p.getByRole('link', { name: 'Läs', exact: true })
          c('Båda handlingarna kan öppnas', await links.count(), 2)
          const opened = []
          for (const link of await links.all()) {
            const [tab] = await Promise.all([ctx.waitForEvent('page'), tap(link)])
            await tab.waitForLoadState('domcontentloaded')
            opened.push(new URL(tab.url()).pathname)
            c(
              'Dokumentet har rubrik och text ' + opened.length,
              [(await tab.locator('h1').count()) > 0, (await tab.locator('body').innerText()).length > 300],
              [true, true],
            )
            await tab.close()
          }
          c(
            'Rätt dokument och oförändrad ursprungsvy',
            [opened.sort(), at() === legal],
            [['/allmanna-villkor', '/integritetspolicy'], true],
          )
          await tap(tick)
          c('Markera aktiverar', await approve.isEnabled(), true)
          await tap(tick)
          c('Avmarkera spärrar', await approve.isDisabled(), true)
          c('Ingen registrering efter läsning', evidence(user.owner), [0, 0, 0])
          step = 'Kontoinställningar utan godkännande'
          await tap(p.getByRole('link', { name: 'Kontoinställningar', exact: true }))
          await p.waitForTimeout(1100)
          c('Kontoinställningar nås före godkännande', at() === '/settings/account', true)
          await p.goto(origin + next, { waitUntil: 'domcontentloaded' })
          c('Tillbaka till väntande handlingar', at() === legal, true)
          step = 'Logga ut, därefter tillbaka'
          await p.waitForTimeout(600)
          await call(
            check,
            width + ' Logga ut från villkorsvyn',
            '/api/auth/logout',
            () => tap(btn('Logga ut')),
            200,
          )
          await p.waitForURL((u) => u.pathname === '/login', { waitUntil: 'domcontentloaded', timeout: 8500 })
          c('Logga ut visar inloggningsformuläret', at() === '/login', true)
          c('Ingen registrering vid utloggning', evidence(user.owner), [0, 0, 0])
          await go()
          await tick.waitFor()
          c('Omloggning kräver nytt aktivt val', await tick.isChecked(), false)
          step = 'Avbrutet sparande i provkopian'
          await p.route(origin + '/api/legal/accept', (r) => r.abort(), { times: 1 })
          await tap(tick)
          await tap(approve)
          await p.waitForTimeout(550)
          c(
            'Avbrott ger synligt fel och tillåter nytt försök',
            [await visible('Kunde inte spara'), await approve.isEnabled(), at() === legal],
            [true, true, true],
          )
          c('Avbrott lämnar SQL orörd', evidence(user.owner), [0, 0, 0])
          step = 'Spara syntetisk acceptans'
          await call(
            check,
            width + ' Godkänn i den isolerade testkopian',
            '/api/legal/accept',
            () => tap(approve),
            200,
          )
          await p.waitForTimeout(1700)
          c('SQL exakt två godkännanden av aktiva versioner', evidence(user.owner), [2, 2, 2])
          c(
            'Planerat mål och sökfilter kvar',
            [at() === '/invoices', new URL(p.url()).searchParams.get('status')],
            [true, 'draft'],
          )
          await p.goto(origin + legal + '?next=' + encodeURIComponent(next))
          c(
            'Omladdning går vidare utan dubbla bevis',
            [at() === '/invoices', evidence(user.owner)],
            [true, [2, 2, 2]],
          )
          step = 'Befintlig användare på sidan Exempelbolag'
          await p.goto(origin + '/sandbox')
          const back = p.getByRole('link', { name: 'Gå till översikten' })
          await back.waitFor()
          c('Visar översiktslänk i stället för ny demostart', await btn('Starta exempelbolag').count(), 0)
          await tap(back)
          await p.waitForTimeout(1200)
          c('Gå till översikten visar ordinarie app', at() === '/app', true)
          c('Inga fel i webbläsaren', errors.length, 0)
        } catch (e) {
          blocked(width + ' ' + step, e.name)
        } finally {
          await ctx.close()
        }
      }
    } finally {
      await browser.close()
    }
  },
  actor,
)
