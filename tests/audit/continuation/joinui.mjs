// Synthetic invitation data only, same generation helper as the local application. No mail.
import { randomUUID } from 'node:crypto'
import { generateInviteToken } from '../../../lib/auth/invite-tokens.ts'
import { suite, sql, origin } from './suite.mjs'
import { fresh } from './visitlab.mjs'
import { makeK2 } from './k2lab.mjs'
import { launch } from '../ui/lab.mjs'
const { actor, owner, company, where } = await makeK2('labteamnew', '556096')
const n = (q) => Number(sql(q))
await suite(
  'joinui',
  async ({ check, compare, blocked }) => {
    const browser = await launch()
    try {
      for (const width of [1440, 390]) {
        const { ctx, p, at, tap, call, measure, errors } = await fresh(browser, width)
        const c = (n, a, e) => compare(width + ' ' + n, a, e)
        const { token, hash } = generateInviteToken()
        const mail = 'labjoined' + randomUUID().replaceAll('-', '') + '@audit.example.org'
        const u = "select id from auth.users where email='" + mail + "'"
        const count = () => n("select count(*) from auth.users where email='" + mail + "'")
        const member = () =>
          n(
            'select count(*) from company_members where ' +
              where +
              ' and user_id in (' +
              u +
              ") and status='active'",
          )
        const active = () =>
          n(
            "select count(*) from user_preferences where active_company_id='" +
              company +
              "' and user_id in (" +
              u +
              ')',
          )
        const state = () =>
          sql('select status from company_invitations where ' + where + " and email='" + mail + "'")
        sql(
          "insert into company_invitations(company_id,email,token_hash,invited_by,expires_at,role) values('" +
            company +
            "','" +
            mail +
            "','" +
            hash +
            "','" +
            owner +
            "',now()+interval '1 day','member')",
        )
        c('SQL lokal väntande inbjudan till ny medarbetare', [state(), count(), member()], ['pending', 0, 0])
        let step = 'Öppna väntande inbjudan'
        try {
          const name = 'Skapa konto och gå med'
          await call(
            check,
            width + ' Öppna lokal inbjudan',
            '/api/team/accept',
            () => p.goto(origin + '/invite/' + token, { waitUntil: 'domcontentloaded' }),
            200,
            (r) => r.http,
            'GET',
          )
          const join = p.getByRole('button', { name })
          await join.waitFor({ timeout: 9000 })
          c('Bredd på inbjudan', await measure(), 0)
          await tap(join)
          step = 'Fyll i inbjudan'
          const given = p.locator('#invite-first-name'),
            family = p.locator('#invite-last-name')
          await given.waitFor()
          c(
            'Företagets inbjudan väljer rätt e-post',
            await p
              .locator('#invite-email')
              .inputValue()
              .then((v) => v === mail),
            true,
          )
          await given.fill('Prov')
          await family.fill('Exempel')
          await p.locator('#invite-password').fill('Test!a9' + randomUUID())
          c('Bredd efter öppnat formulär', await measure(), 0)
          c('Första valet kräver godkännande', await join.isDisabled(), true)
          const tick = p.getByRole('checkbox')
          await tap(tick)
          c('Aktivt val öppnar anslutning', await join.isEnabled(), true)
          await tap(tick)
          c('Ångrat val blockerar anslutning', await join.isDisabled(), true)
          c('SQL ingen ändring före sändning', [state(), count(), member()], ['pending', 0, 0])
          await tap(tick)
          step = 'Ny medarbetare'
          await call(
            check,
            width + ' Registrera ny medarbetare i provbolaget',
            '/api/auth/invite-signup',
            () => tap(join),
            201,
          )
          await p.waitForTimeout(2100)
          c('SQL ett konto och aktivt medlemskap', [state(), count(), member()], ['accepted', 1, 1])
          c('SQL bolagsval knutet till mottagaren', active(), 1)
          c(
            'SQL två aktuella dokument från inbjudan',
            n(
              'select count(distinct a.document_type) from legal_acceptances a join legal_text_versions v on v.id=a.legal_text_version_id where v.is_active and a.user_id in (' +
                u +
                ')',
            ),
            2,
          )
          c('Ankomst i arbetsytan efter registrering', at() === '/app', true)
          c('Ankomst i stället på publik startsida', at() === '/', false)
          await p.goto(origin + '/app', { waitUntil: 'domcontentloaded' })
          c('Öppna ordinarie app utan extra inloggning', at() === '/app', true)
          c('SQL omladdning har kvar rätt medlemskap och aktivt bolag', [member(), active()], [1, 1])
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
