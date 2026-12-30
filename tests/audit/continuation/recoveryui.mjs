// SQL prepares entirely new, verified synthetic users at the recovery screen.
// No outbound registration or real ID provider.
import { randomUUID } from 'node:crypto'
import { login, provision } from '../extended/local.mjs'
import { suite, sql, origin } from './suite.mjs'
import { fresh } from './visitlab.mjs'
import { launch } from '../ui/lab.mjs'
const problem = '/onboarding/problem',
  retry = '/api/auth/signup-draft/retry'
const n = (q) => Number(sql(q))
await suite('recoveryui', async ({ check, compare, blocked }) => {
  const b = await launch()
  try {
    for (const width of [1440, 390]) {
      const actor = 'labrec' + randomUUID().replaceAll('-', '').slice(0, 12)
      const email = actor + '@audit.example.org'
      const user = await provision(actor)
      const who = "user_id='" + user + "'"
      const q = await login(actor)
      try {
        const docs = await q.client.rpc('pending_legal_documents')
        if (docs.data?.length)
          await q.send('/api/legal/accept', 'POST', {
            versionIds: docs.data.map((d) => d.legal_text_version_id),
          })
      } finally {
        await q.close()
      }
      const { ctx, p, at, tap, call, start, measure, visible, errors } = await fresh(b, width)
      const c = (n, a, e) => compare(width + ' ' + n, a, e)
      const status = () => sql('select status from signup_drafts where claimed_by_' + who)
      const counts = () => [
        n("select count(*) from companies where created_by='" + user + "'"),
        n('select count(*) from company_members where ' + who + " and status='active'"),
        n('select count(*) from onboarding_sessions where ' + who),
      ]
      const button = (name) => p.getByRole('button', { name })
      let step = 'Förbered lokal arbetsyta'
      try {
        await start(actor, '/onboarding')
        c('SQL inga företag före lokalt prov', counts(), [0, 0, 0])
        const id = randomUUID()
        sql(
          "insert into signup_drafts(id,token_hash,login_email,first_name,last_name,workspace_type,legal_form,company_name,contact_email,accepted_terms_at,accepted_privacy_at,expires_at,claimed_by_user_id,email_verified_at,password_set_at,status,provision_reference) values('" +
            id +
            "','" +
            randomUUID() +
            "','" +
            email +
            "','Prov','Exempel','company','enskild_firma','Lab omstart','" +
            email +
            "',now(),now(),now()+interval '1 day','" +
            user +
            "',now(),now(),'provisioning','Lab-omstart')",
        )
        await p.goto(origin + problem)
        c(
          'Väntande installation visar tydlig text och inget nytt försök',
          [
            at() === problem,
            await visible('Installationen pågår redan'),
            await button('Fortsätt installationen').count(),
          ],
          [true, true, 0],
        )
        c(
          'Pågående installation ska inte kallas misslyckad',
          await visible('Arbetsytan blev inte klar'),
          false,
        )
        c(
          'Länkarna till inloggning och startsida finns',
          [
            await p.getByRole('link', { name: 'Till inloggning' }).count(),
            await p.getByRole('link', { name: 'Till startsidan' }).count(),
          ],
          [1, 1],
        )
        c('Ingen överbredd vid pågående installation', await measure(), 0)
        step = 'Försök igen vid avbrott'
        sql("update signup_drafts set status='failed' where id='" + id + "'")
        await p.reload({ waitUntil: 'domcontentloaded' })
        const again = button('Fortsätt installationen')
        await again.waitFor({ timeout: 8000 })
        c(
          'Felkodens referens och aktiv knapp',
          [await visible('Lab-omstart'), await again.isEnabled()],
          [true, true],
        )
        await p.route(origin + retry, (r) => r.abort(), { times: 1 })
        await p.waitForTimeout(500)
        await tap(again)
        await p.waitForTimeout(550)
        c(
          'Avbrutet försök kan köras om utan ändrad databas',
          [await visible('Vi kunde inte nå'), await again.isEnabled(), status(), counts()],
          [true, true, 'failed', [0, 0, 0]],
        )
        step = 'Starta om arbetsytan'
        await call(check, width + ' Försök igen via ordinarie knapp', retry, () => tap(again), 200)
        await p.waitForTimeout(1900)
        c(
          'Bolag, medlem och startad arbetsyta efter nytt försök',
          [status(), counts()],
          ['provisioned', [1, 1, 1]],
        )
        c('Problemvyn har ersatts av introduktion', at().startsWith('/onboarding') && at() !== problem, true)
        c(
          'Ordinarie försök ger läsbar förklaring vid fel',
          at() !== problem || (await visible('Kunde inte')) || (await visible('Vi kunde inte')),
          true,
        )
        const before = counts()
        await p.reload({ waitUntil: 'domcontentloaded' })
        c('Omladdning skapar inga dubletter', counts(), before)
        if (status() === 'provisioned') {
          await call(
            check,
            width + ' Upprepad fortsättning efter lyckad återställning',
            retry,
            () =>
              p.evaluate(async (path) => {
                await fetch(path, { method: 'POST' })
              }, retry),
            200,
          )
          c('Samma bolag efter omtag', counts(), [1, 1, 1])
        }
        c('Webbläsaren utan fel', errors.length, 0)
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
