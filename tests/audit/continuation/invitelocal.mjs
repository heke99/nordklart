// Local Next process started with offline.mjs and mailbox.mjs, never a live provider.
// Receipts contain only counts. Do not retain response bodies, recipient names or invite URLs.
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright'
import { generateInviteToken } from '../../../lib/auth/invite-tokens.ts'
import { makeK2 } from './k2lab.mjs'
import { login, provision } from '../extended/local.mjs'
import { suite, sql, uuid, origin } from './suite.mjs'
const tag = randomUUID().replaceAll('-', '').slice(0, 12)
const address = (label) => 'lab' + label + tag + '@audit.example.org'
const local = (recipient) => /^lab[a-z0-9]+@audit\.example\.org$/.test(recipient)
async function counts(recipient) {
  if (!local(recipient)) throw Error('Local mailbox only')
  const res = await fetch('http://127.0.0.1:58438/counts/' + recipient.split('@')[0], {
    redirect: 'error',
    signal: AbortSignal.timeout(6000),
  })
  if (!res.ok) throw Error('Local mailbox required')
  const values = await res.json()
  return ['accepted', 'refused', 'subjects', 'body', 'pdfs'].map((k) => values?.[k] ?? 0)
}
if ((await counts(address('setup'))).some(Boolean)) throw Error('Unused mailbox required')
const fixture = () => makeK2('labinvitations', '556082')
const ownerLab = await fixture(),
  billingLab = await fixture(),
  otherLab = await fixture()
const { company, owner, actor, where } = ownerLab
const agency = randomUUID(),
  agencyWhere = "agency_id='" + agency + "'"
const newAdmin = await provision('labfailclient' + tag)
const adminEmail = address('failclient')
const ownerEmail = actor + '@audit.example.org'
const clientEmail = otherLab.actor + '@audit.example.org'
const members = '/api/company/members',
  invite = members + '/invite',
  staff = '/api/agency/staff/invite',
  clients = '/api/agency/clients',
  links = '/api/company/agency-links'
const data = (r) => r?.json?.data
const http = (r) => r.http
const count = (q) => Number(sql('select count(*) from ' + q))
const active = (row) => "company_id='" + row.company + "'"
const sqlMail = (f, template, recipient) =>
  sql(
    "select count(*) filter(where status='sent' and provider_message_id is not null),count(*) filter(where status='failed' and error is not null),count(*) filter(where status='pending') from email_deliveries where " +
      active(f) +
      " and template_key='" +
      template +
      "' and recipient='" +
      recipient +
      "'",
  )
    .split('|')
    .map(Number)
const agencyName = 'Lab Byråtjänst'
for (const [f, name] of [
  [ownerLab, 'Lab Direkt'],
  [billingLab, 'Lab Byråabonnemang'],
  [otherLab, 'Lab Separat'],
]) {
  if (
    !local(f.actor + '@audit.example.org') ||
    count('company_members where ' + f.where) !== 1 ||
    count('webhook_endpoints where ' + f.where)
  )
    throw Error('New local fixture required')
  sql(
    "update companies set name='" +
      name +
      "' where id='" +
      f.company +
      "' and created_by='" +
      f.owner +
      "';update company_settings set company_name='" +
      name +
      "' where " +
      f.where,
  )
}
sql(
  "begin; insert into company_members(company_id,user_id,role) values('" +
    billingLab.company +
    "','" +
    owner +
    "','admin'),('" +
    otherLab.company +
    "','" +
    newAdmin +
    "','admin');" +
    "insert into agencies(id,name,company_id,created_by,status) values('" +
    agency +
    "','" +
    agencyName +
    "','" +
    billingLab.company +
    "','" +
    owner +
    "','active');" +
    "insert into agency_members(agency_id,user_id,role,status) values('" +
    agency +
    "','" +
    owner +
    "','agency_owner','active');commit;",
)
if (
  count(
    "company_members m join profiles p on p.id=m.user_id where m.company_id='" +
      otherLab.company +
      "' and p.email in ('" +
      clientEmail +
      "','" +
      adminEmail +
      "')",
  ) !== 2
)
  throw Error('New local recipients required')
await suite(
  'invitelocal',
  async ({ check, compare, blocked }) => {
    compare('Lokal simulator är tom för nya adresser', await counts(address('company')), [0, 0, 0, 0, 0])
    const current = await check(
      'Aktiv ägare i eget bolag',
      '/api/company/current',
      'GET',
      undefined,
      (r) => data(r)?.companyId === company || r.json?.companyId === company,
      true,
    )
    if (current?.json?.companyId !== company) return blocked('Väntar på eget företag', 'Nytt bolag saknas')
    const part = async (label, work) => {
      try {
        await work()
      } catch (e) {
        console.log(label, e.name, e.stack?.match(/invitelocal\.mjs:\d+/)?.[0])
        blocked(label, e.name)
      }
    }
    await part('Avstängd äldre teamhantering', async () => {
      const auth = await login(actor)
      try {
        await auth.client.rpc('ensure_user_team')
      } finally {
        await auth.close()
      }
      const teamList = await check(
        'Läs det egna personliga teamet',
        '/api/team/members',
        'GET',
        undefined,
        (r) => [r.http, data(r)?.members?.length, data(r)?.isOwner],
        [200, 1, true],
      )
      const team = uuid(data(teamList)?.teamId),
        member = uuid(data(teamList)?.members?.[0]?.id),
        teamKey = "team_id='" + team + "'"
      const target = address('team')
      await check(
        'Äldre teamväg hänvisar inbjudan till bolagsnivå',
        '/api/team/invite',
        'POST',
        { email: target, role: 'member' },
        (r) => [r.http, /inaktiverade/.test(r.json?.error), /företag/.test(r.json?.error)],
        [403, true, true],
      )
      compare('Teamförsöket skapade ingen post', count('team_invitations where ' + teamKey), 0)
      const old = randomUUID()
      sql(
        "insert into team_invitations(id,team_id,email,role,token_hash,invited_by,expires_at) values('" +
          old +
          "','" +
          team +
          "','" +
          target +
          "','member','" +
          generateInviteToken().hash +
          "','" +
          owner +
          "',now() + interval '1 day')",
      )
      await check(
        'Äldre återkallelse är uttryckligen avstängd',
        '/api/team/invite/' + old,
        'DELETE',
        undefined,
        (r) => [r.http, /inaktiverade/.test(r.json?.error)],
        [403, true],
      )
      compare(
        'Förberedd äldre testinbjudan bevaras',
        count('team_invitations where ' + teamKey + " and id='" + old + "' and status='pending'"),
        1,
      )
      await check(
        'Borttagning är avstängd i personligt team',
        '/api/team/members/' + member,
        'DELETE',
        undefined,
        (r) => [r.http, /ägare/.test(r.json?.error)],
        [403, true],
      )
      compare(
        'SQL visar fortfarande exakt en ägare',
        count('team_members where ' + teamKey + " and user_id='" + owner + "' and role='owner'"),
        1,
      )
      compare('Teamförsöken skickade inget till simulatorn', await counts(target), [0, 0, 0, 0, 0])
    })
    const body = (isStaff, email, role) => (isStaff ? { agency_id: agency, email, role } : { email, role })
    const issued = (isStaff, email) =>
      isStaff
        ? 'agency_invitations where ' + agencyWhere + " and email='" + email + "'"
        : 'company_invitations where ' + where + " and email='" + email + "'"
    const getId = (isStaff, email) =>
      sql('select id from ' + issued(isStaff, email) + " and status='pending' limit 1")
    const path = (isStaff) => (isStaff ? staff : invite)
    const deliveries = (isStaff, email) =>
      sqlMail(
        isStaff ? billingLab : ownerLab,
        isStaff ? 'agency.staff_invite' : 'company.member_invite',
        email,
      )
    const inviting = (isStaff, label, email, role, expected) =>
      check(label, path(isStaff), 'POST', body(isStaff, email, role), http, expected)
    for (const isStaff of [false, true]) {
      const label = isStaff ? 'Byrå' : 'Bolag'
      await inviting(isStaff, label + ' redan aktiv ägare får ingen ny inbjudan', ownerEmail, undefined, 409)
      await inviting(isStaff, label + ' tom e-post avvisas', '', undefined, 400)
      compare(label + ' inga leveransposter för ägaren', deliveries(isStaff, ownerEmail), [0, 0, 0])
    }
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
    let prevented = 0
    try {
      async function start(f, to, small) {
        const context = await browser.newContext({
          locale: 'sv-SE',
          timezoneId: 'Europe/Stockholm',
          viewport: { width: small ? 390 : 1440, height: small ? 844 : 900 },
          hasTouch: true,
          serviceWorkers: 'block',
          reducedMotion: 'reduce',
          proxy: { server: 'http://127.0.0.1:9', bypass: '127.0.0.1' },
        })
        await context.route('**/*', (route) => {
          const req = route.request(),
            u = new URL(req.url())
          if (![origin, process.env.NEXT_PUBLIC_SUPABASE_URL].includes(u.origin)) return route.abort()
          if (
            u.origin === origin &&
            /^\/api\/(?:extensions|company-registry|public|agent|bank|billing|cron|platform)/.test(u.pathname)
          )
            return route.abort()
          if (req.method() === 'POST' && [staff, invite, clients].includes(u.pathname)) {
            const value = req.postDataJSON()
            const ok =
              u.pathname === clients
                ? value.company_id === company && value.status === 'active' && value.agency_id === agency
                : local(value.email) && value.email.endsWith(tag + '@audit.example.org')
            if (!ok) {
              prevented++
              return route.abort()
            }
          }
          return route.continue()
        })
        const p = await context.newPage()
        p.setDefaultTimeout(11000)
        p.setDefaultNavigationTimeout(38000)
        await p.goto(origin + '/login?next=' + to, { waitUntil: 'domcontentloaded' })
        await p.locator('[name=email]').fill(f.actor + '@audit.example.org')
        await p.locator('[name=password]').fill(process.env.NKPW)
        await p.locator('form button[type=submit]').last().click()
        await p.waitForURL((u) => u.pathname === to, { waitUntil: 'commit', timeout: 33000 })
        return p
      }
      const page = await start(ownerLab, '/settings/company', false)
      const open = async (p, url) => {
        await p.goto(origin + url, { waitUntil: 'domcontentloaded' })
        await p.waitForTimeout(360)
      }
      const reload = async (p) => {
        await p.reload({ waitUntil: 'domcontentloaded' })
        await p.waitForTimeout(300)
      }
      const mobile = (on) =>
        page.setViewportSize(on ? { width: 390, height: 844 } : { width: 1440, height: 900 })
      const press = (el) => (el.page().viewportSize().width < 500 ? el.tap() : el.click())
      const shown = (el, timeout = 5000) =>
        el.waitFor({ state: 'visible', timeout }).then(
          () => true,
          () => false,
        )
      const hidden = (el, timeout = 5000) =>
        el.waitFor({ state: 'hidden', timeout }).then(
          () => true,
          () => false,
        )
      const button = (name, root = page) =>
        root.getByRole('button', { name, exact: typeof name === 'string' })
      const getText = (txt, root = page) => root.getByText(txt, { exact: true })
      const observed = (p, label, endpoint, method, click, extract = http, expected = 200) =>
        check(label, endpoint, method, undefined, extract, expected, async () => {
          const start = performance.now()
          const [res] = await Promise.all([
            p.waitForResponse(
              (r) => new URL(r.url()).pathname === endpoint && r.request().method() === method,
              {
                timeout: 17000,
              },
            ),
            click(),
          ])
          return {
            http: res.status(),
            json: await res.json().catch(() => null),
            ms: Math.round(performance.now() - start),
          }
        })
      const select = async (combo, option, p = page) => {
        await press(combo)
        await press(p.getByRole('option', { name: option, exact: typeof option === 'string' }))
      }
      const submitCompany = async (email, role) => {
        const field = page.locator('#company-invite-email'),
          form = page.locator('form:has(#company-invite-email)')
        await field.fill(email)
        if (role) await select(form.getByRole('combobox'), role)
        await press(button('Bjud in', form))
      }
      const submitStaff = async (email, role) => {
        await press(button('Bjud in medarbetare'))
        const dlg = page.getByRole('dialog', { name: 'Bjud in en byråmedarbetare' })
        await dlg.locator('#agency-invite-email').fill(email)
        if (role) await select(dlg.getByRole('combobox'), role)
        await press(button('Skicka inbjudan', dlg))
      }
      const inviteRow = (isStaff, email) =>
        getText(email).locator(isStaff ? 'xpath=ancestor::li[1]' : 'xpath=ancestor::div[.//button][1]')
      const revoke = async (isStaff, label, email, id) => {
        const row = inviteRow(isStaff, email)
        const endpoint = isStaff ? staff : invite + '/' + uuid(id)
        await observed(
          page,
          label + ' återkalla i listan',
          endpoint,
          'DELETE',
          () => press(row.getByRole('button')),
          (r) => [r.http, data(r)?.revoked === id],
          [200, true],
        )
        compare(
          label + ' SQL visar återkallad med rätt ägare och tid',
          count(
            issued(isStaff, email) +
              " and id='" +
              id +
              "' and status='revoked' and revoked_by='" +
              owner +
              "' and revoked_at is not null",
          ),
          1,
        )
        compare(label + ' raden försvinner', await hidden(getText(email)), true)
      }
      async function round(isStaff, fail) {
        const prefix = isStaff ? 'Byrå' : 'Bolag',
          label = prefix + (fail ? ' med avslag' : ' med godkänd simulering')
        const email = address((fail ? 'fail' : '') + (isStaff ? 'staff' : 'company'))
        const role = isStaff ? (fail ? 'reviewer' : 'payroll') : fail ? 'admin' : 'auditor'
        const pretty = isStaff ? (fail ? 'Granskare' : 'Lönekonsult') : fail ? 'Admin' : 'Revisor'
        const url = isStaff ? '/agency' : '/settings/company'
        await mobile(isStaff ? !fail : fail)
        await open(page, url)
        const submit = isStaff ? submitStaff : submitCompany
        const status = isStaff ? 201 : 200
        const result = await observed(
          page,
          label + ' skicka med valt uppdrag',
          path(isStaff),
          'POST',
          () => submit(email, pretty),
          (r) => [r.http, data(r)?.status, data(r)?.email === email],
          [status, 'pending', true],
        )
        const toast = await shown(getText('Inbjudan skickad').first(), 3200)
        const report = await counts(email)
        compare(label + ' svar från lokal simulator', report, fail ? [0, 1, 1, 1, 0] : [1, 0, 1, 1, 0])
        compare(
          label + ' SQL för simulerad leverans',
          deliveries(isStaff, email),
          fail ? [0, 1, 0] : [1, 0, 0],
        )
        if (fail) {
          compare(
            prefix + ' API upplyser om den avvisade leveransen',
            !!result &&
              (result.http >= 400 ||
                !!result.json?.warning ||
                !!data(result)?.warning ||
                data(result)?.sent === false),
            true,
          )
          compare(prefix + ' visar inte skickat när leveransen avvisats', toast, false)
        } else compare(label + ' visar lyckat resultat', toast, true)
        const id = getId(isStaff, email)
        if (!id) return blocked(label + ' återkallelse', 'Ingen väntande inbjudan')
        compare(
          label + ' SQL rätt roll, giltighet och avsändare',
          count(
            issued(isStaff, email) +
              " and role='" +
              role +
              "' and status='pending' and invited_by='" +
              owner +
              "' and expires_at between now()+interval '6 days' and now()+interval '8 days'" +
              (isStaff ? '' : " and membership_kind='" + (role === 'admin' ? 'internal' : 'external') + "'"),
          ),
          1,
        )
        const row = inviteRow(isStaff, email)
        compare(label + ' visas automatiskt i listan', await shown(row), true)
        await reload(page)
        compare(label + ' rätt roll efter omladdning', (await row.innerText()).includes(pretty), true)
        await inviting(isStaff, label + ' förnyat försök före återkallelse', email, role, 409)
        compare(label + ' försöket ledde inte till nytt anrop', await counts(email), report)
        compare(
          label + ' fortfarande en väntande inbjudan',
          count(issued(isStaff, email) + " and status='pending'"),
          1,
        )
        await revoke(isStaff, label, email, id)
        if (!fail) {
          const newRole = isStaff ? 'read_only' : 'member'
          await inviting(isStaff, prefix + ' skicka på nytt efter återkallelse', email, newRole, status)
          const fresh = getId(isStaff, email)
          compare(
            prefix + ' ny roll och nollställda avslutsfält',
            count(
              issued(isStaff, email) +
                " and status='pending' and role='" +
                newRole +
                "' and revoked_at is null and revoked_by is null",
            ),
            1,
          )
          compare(prefix + ' leverans av den nya inbjudan', await counts(email), [2, 0, 2, 2, 0])
          await reload(page)
          await revoke(isStaff, prefix + ' ny inbjudan', email, uuid(fresh))
        }
      }
      for (const staffMode of [false, true])
        for (const rejection of [false, true])
          await part((staffMode ? 'Byrå' : 'Bolag') + (rejection ? ' avslag' : ' leverans'), () =>
            round(staffMode, rejection),
          )
      const joined = (id) => agencyWhere + " and company_id='" + id + "'"
      const relationships = (f, condition) =>
        count('agency_clients where ' + joined(f.company) + ' and ' + condition)
      const ownBody = { agency_id: agency, company_id: company, status: 'active' }
      const request = {
        agency_id: agency,
        company_id: otherLab.company,
        status: 'pending',
        access_level: 'full_service',
        billing_owner: 'shared',
      }
      const removeLink = async (p, id, f, label) => {
        const row = getText(agencyName, p).locator('xpath=ancestor::li[1]')
        await row.waitFor()
        const remove = button('Återkalla', row)
        p.once('dialog', (d) => d.dismiss())
        await press(remove)
        compare(label + ' avbryt bevarar aktiv koppling', relationships(f, "status='active'"), 1)
        p.once('dialog', (d) => d.accept())
        await observed(
          p,
          label + ' bekräfta återkallelse',
          links + '/' + uuid(id),
          'PATCH',
          () => press(remove),
          (r) => [r.http, data(r)?.status],
          [200, 'ended'],
        )
        compare(
          label + ' SQL avslutar utan att radera historiken',
          relationships(
            f,
            "status='ended' and ended_at is not null and ended_by='" + f.owner + "' and end_date is not null",
          ),
          1,
        )
        compare(
          label + ' bolaget ser ingen aktiv koppling',
          await shown(getText('Ingen byrå är kopplad till bolaget.', p)),
          true,
        )
      }
      await part('Direkt koppling av eget kundbolag', async () => {
        await mobile(false)
        await open(page, '/agency/clients')
        const dlg = page.getByRole('dialog', { name: 'Koppla ett kundbolag till byrån' })
        const start = button('Koppla kundbolag'),
          combo = dlg.getByRole('combobox'),
          submit = button('Koppla bolaget', dlg)
        await press(start)
        await combo.waitFor()
        compare('Bekräfta är avstängd innan val', await submit.isDisabled(), true)
        compare(
          'Kundväljaren har tillgängligt namn',
          await dlg.getByRole('combobox', { name: /\S/ }).count(),
          1,
        )
        await press(combo)
        compare(
          'Enbart egna fristående kundbolaget finns som alternativ',
          await page.getByRole('option').count(),
          1,
        )
        await press(page.getByRole('option', { name: /Lab Direkt/ }))
        compare('Bekräftelse aktiverad efter kundval', await submit.isEnabled(), true)
        await page.keyboard.press('Escape')
        compare('Avbryt koppling via Escape', await hidden(dlg), true)
        compare('SQL ingen ändring vid avbryt', relationships(ownerLab, 'true'), 0)
        await mobile(true)
        await press(start)
        await combo.waitFor()
        if (!(await submit.isEnabled())) await select(combo, /Lab Direkt/)
        compare('Vald kund i mobildialog', /Lab Direkt/.test(await combo.innerText()), true)
        const result = await observed(
          page,
          'Koppla bolag med ett tryck på mobil',
          clients,
          'POST',
          () => press(submit),
          (r) => [
            r.http,
            data(r)?.status,
            data(r)?.access_level,
            data(r)?.billing_owner,
            data(r)?.company_id === company,
          ],
          [201, 'active', 'bookkeeping', 'agency', true],
        )
        if (!data(result)?.id) return blocked('Direkt koppling och omtag', 'Direktkoppling saknas')
        const id = uuid(data(result).id)
        compare(
          'Direktkoppling har godkännande från rätt ägare i SQL',
          relationships(
            ownerLab,
            "status='active' and access_level='bookkeeping' and billing_owner='agency' and approved_at is not null and approved_by_client_user_id='" +
              owner +
              "' and id='" +
              id +
              "'",
          ),
          1,
        )
        compare(
          'Direktkoppling utan simulerad e-post',
          sqlMail(ownerLab, 'agency.link_request', ownerEmail),
          [0, 0, 0],
        )
        compare('Dialog stängd vid lyckad koppling', await hidden(dlg), true)
        const row = page.locator('table tbody tr').filter({ hasText: 'Lab Direkt' })
        compare('Kundlistan uppdateras efter koppling', await shown(row), true)
        await reload(page)
        compare('Aktivt bolag finns en gång efter omladdning', await row.count(), 1)
        await press(start)
        compare(
          'Ny koppling saknar redan aktiv kund',
          await shown(dlg.getByText(/Du administrerar inga bolag/)),
          true,
        )
        await page.keyboard.press('Escape')
        await check(
          'Redan kopplad aktiv kund stoppas',
          clients,
          'POST',
          ownBody,
          (r) => [r.http, r.json?.status],
          [409, 'active'],
        )
        await check(
          'Bolaget kan läsa den direkta relationen',
          links,
          'GET',
          undefined,
          (r) => [r.http, data(r)?.length, data(r)?.[0]?.status],
          [200, 1, 'active'],
        )
        await open(page, '/settings/company')
        await removeLink(page, id, ownerLab, 'Direkt kund')
        await mobile(false)
        await open(page, '/agency/clients')
        await press(start)
        compare('Avslutat kundbolag kan väljas för ett nytt uppdrag', await shown(combo, 2100), true)
        await page.keyboard.press('Escape')
        await check(
          'Koppla på nytt efter avslut eller erbjud en väg tillbaka',
          clients,
          'POST',
          ownBody,
          (r) => [r.http, r.json?.status || data(r)?.status],
          [201, 'active'],
        )
      })
      await part('Begäran till företag med separat ägare', async () => {
        const response = await check(
          'Skapa väntande förfrågan till separat testbolag',
          clients,
          'POST',
          request,
          (r) => [r.http, data(r)?.status, data(r)?.access_level, data(r)?.billing_owner],
          [201, 'pending', 'full_service', 'shared'],
        )
        if (!data(response)?.id) return blocked('Kundens beslut om förfrågan', 'Ingen väntande relation')
        const id = uuid(data(response).id)
        compare(
          'SQL väntande förfrågan saknar godkännandedatum',
          relationships(
            otherLab,
            "status='pending' and approved_by_client_user_id is null and approved_at is null and created_by='" +
              owner +
              "'",
          ),
          1,
        )
        compare('Ägaren får simulerad avisering', await counts(clientEmail), [1, 0, 1, 1, 0])
        compare('Simulerad avisering avvisas för administratör', await counts(adminEmail), [0, 1, 1, 1, 0])
        compare(
          'SQL skiljer accepterad avisering från avslag',
          [
            sqlMail(otherLab, 'agency.link_request', clientEmail),
            sqlMail(otherLab, 'agency.link_request', adminEmail),
          ],
          [
            [1, 0, 0],
            [0, 1, 0],
          ],
        )
        await check(
          'Förnya inte redan väntande förfrågan',
          clients,
          'POST',
          request,
          (r) => [r.http, r.json?.status],
          [409, 'pending'],
        )
        compare(
          'Undvik ny avisering vid dubbel begäran',
          [await counts(clientEmail), await counts(adminEmail)],
          [
            [1, 0, 1, 1, 0],
            [0, 1, 1, 1, 0],
          ],
        )
        const p = await start(otherLab, '/settings/company', true)
        try {
          const row = getText(agencyName, p).locator('xpath=ancestor::li[1]')
          await row.waitFor()
          compare(
            'Kundens mobil visar väntande begäran och rätt nivå',
            [/Väntar på godkännande/.test(await row.innerText()), /Full service/.test(await row.innerText())],
            [true, true],
          )
          await select(row.getByRole('combobox', { name: 'Åtkomstnivå' }), 'Revision (endast läsa)', p)
          await observed(
            p,
            'Kund godkänner med annan nivå än begärd',
            links + '/' + id,
            'PATCH',
            () => press(button('Godkänn', row)),
            (r) => [r.http, data(r)?.access_level, data(r)?.status],
            [200, 'audit', 'active'],
          )
          compare(
            'SQL visar aktiv nivå enligt kundens beslut',
            relationships(
              otherLab,
              "status='active' and access_level='audit' and billing_owner='shared' and approved_by_client_user_id='" +
                otherLab.owner +
                "' and approved_at is not null",
            ),
            1,
          )
          await reload(p)
          compare(
            'Revision syns efter omladdning',
            /Revision \(endast läsa\)/.test(await row.innerText()),
            true,
          )
          await removeLink(p, id, otherLab, 'Separat kund')
          await reload(p)
          compare(
            'Den avslutade relationen är fortsatt borta för kunden',
            await shown(getText('Ingen byrå är kopplad till bolaget.', p)),
            true,
          )
        } finally {
          await p.context().close()
        }
        await check(
          'Kund som avslutat kan få ny förfrågan till byrån',
          clients,
          'POST',
          request,
          (r) => [r.http, r.json?.status || data(r)?.status],
          [201, 'pending'],
        )
        compare(
          'Historiken för den föregående kundrelationen finns kvar',
          relationships(otherLab, "status='ended' and id='" + id + "'"),
          1,
        )
      })

      await part('Neka en ny väntande förfrågan', async () => {
        const declined = await fixture()
        const recipient = declined.actor + '@audit.example.org'
        if (
          !local(recipient) ||
          count('company_members where ' + declined.where) !== 1 ||
          count('webhook_endpoints where ' + declined.where)
        )
          throw Error('New local fixture required')
        const declinedRequest = { agency_id: agency, company_id: declined.company, status: 'pending' }
        const response = await check(
          'Separat kund får begäran enligt standardval',
          clients,
          'POST',
          declinedRequest,
          (r) => [r.http, data(r)?.status, data(r)?.access_level, data(r)?.billing_owner],
          [201, 'pending', 'bookkeeping', 'agency'],
        )
        if (!data(response)?.id) return blocked('Neka en väntande förfrågan', 'Ingen väntande relation')
        const id = uuid(data(response).id)
        compare('Endast separat ägare får simulerad avisering', await counts(recipient), [1, 0, 1, 1, 0])
        const p = await start(declined, '/settings/company', false)
        try {
          const row = getText(agencyName, p).locator('xpath=ancestor::li[1]')
          await row.waitFor()
          let wording = null
          p.once('dialog', (d) => {
            wording = /förlorar direkt åtkomst/.test(d.message())
            return d.dismiss()
          })
          await press(button('Neka', row))
          compare(
            'Avbryt ett nekande behåller väntande uppdrag',
            relationships(declined, "status='pending'"),
            1,
          )
          compare('Dialogen Neka påstår inte att befintlig åtkomst dras in', wording, false)
          p.once('dialog', (d) => d.accept())
          await observed(
            p,
            'Bekräfta Neka av en väntande begäran',
            links + '/' + id,
            'PATCH',
            () => press(button('Neka', row)),
            (r) => [r.http, data(r)?.status],
            [200, 'ended'],
          )
          compare(
            'SQL visar avslut utan tidigare godkännande',
            relationships(
              declined,
              "status='ended' and approved_at is null and approved_by_client_user_id is null and ended_by='" +
                declined.owner +
                "'",
            ),
            1,
          )
          compare(
            'Ingen koppling visas efter avslag',
            await shown(getText('Ingen byrå är kopplad till bolaget.', p)),
            true,
          )
        } finally {
          await p.context().close()
        }
        await check(
          'Ny förfrågan möjlig efter avslag',
          clients,
          'POST',
          declinedRequest,
          (r) => [r.http, r.json?.status || data(r)?.status],
          [201, 'pending'],
        )
      })
      for (const isStaff of [false, true]) {
        const label = isStaff ? 'Byrå' : 'Bolag'
        await part(label + ' med passerad giltighetstid', async () => {
          const email = address(isStaff ? 'renewa' : 'renewc'),
            expected = isStaff ? 201 : 200
          await inviting(isStaff, label + ' bjud in med standardroll', email, undefined, expected)
          const old = uuid(getId(isStaff, email))
          compare(
            label + ' standardroll på väntande inbjudan',
            count(
              issued(isStaff, email) +
                " and status='pending' and role='" +
                (isStaff ? 'accountant' : 'viewer') +
                "'",
            ),
            1,
          )
          // Simulate the passage of eight days on this new synthetic invitation only.
          sql(
            'update ' +
              (isStaff ? 'agency_invitations' : 'company_invitations') +
              " set expires_at=now()-interval '1 day', created_at=now()-interval '8 days' where " +
              (isStaff ? agencyWhere : where) +
              " and id='" +
              old +
              "' and status='pending'",
          )
          await inviting(
            isStaff,
            label + ' förnya efter utgång',
            email,
            isStaff ? 'agency_admin' : 'accountant',
            expected,
          )
          const current = uuid(getId(isStaff, email))
          compare(
            label + ' giltig ny roll efter förnyelse',
            count(
              issued(isStaff, email) +
                " and role='" +
                (isStaff ? 'agency_admin' : 'accountant') +
                "' and status='pending' and expires_at>now()",
            ),
            1,
          )
          compare(label + ' två leveranser efter förnyelse', await counts(email), [2, 0, 2, 2, 0])
          await check(
            label + ' återkalla förnyad inbjudan',
            isStaff ? staff : invite + '/' + current,
            'DELETE',
            isStaff ? { agency_id: agency, id: current } : undefined,
            (r) => [r.http, data(r)?.revoked === current],
            [200, true],
          )
          compare(
            label + ' ingen väntande post efter återkallelse',
            count(issued(isStaff, email) + " and status='pending'"),
            0,
          )
        })
      }

      await check(
        'Bolagets lista efter återkallelser',
        members,
        'GET',
        undefined,
        (r) => [r.http, data(r)?.invitations?.length, data(r)?.members?.length],
        [200, 0, 1],
      )
      await check(
        'Inga väntande byråinbjudningar',
        staff + '?agency_id=' + agency,
        'GET',
        undefined,
        (r) => [r.http, data(r)?.length],
        [200, 0],
      )
      compare(
        'Inga inbjudningar skapade medlemskap utan accept',
        [count('company_members where ' + where), count('agency_members where ' + agencyWhere)],
        [1, 1],
      )
      compare(
        'Ingen markering som accepterad i bolaget eller byrån',
        [
          count('company_invitations where ' + where + ' and accepted_by is not null'),
          count('agency_invitations where ' + agencyWhere + ' and accepted_by is not null'),
        ],
        [0, 0],
      )
      compare(
        'Inga andra maildomäner i leveransjournalen',
        count(
          "email_deliveries where company_id in ('" +
            company +
            "','" +
            billingLab.company +
            "','" +
            otherLab.company +
            "') and recipient not like '%@audit.example.org'",
        ),
        0,
      )
      compare('Inga avvikande anrop till utskick', prevented, 0)
    } finally {
      await browser.close()
    }
  },
  actor,
)
