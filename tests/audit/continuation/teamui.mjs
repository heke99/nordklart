// Disposable lab only. Browser and API sessions belong to a fresh synthetic owner.
// BankID disabled. Only local synthetic companies. No registry lookups or purchases.
import { randomUUID, randomInt } from 'node:crypto'
import { chromium } from 'playwright'
import { generateInviteToken } from '../../../lib/auth/invite-tokens.ts'
import { suite, origin, sql, uuid } from './suite.mjs'
import { login, provision } from '../extended/local.mjs'

const newActor = () => 'labteam' + randomUUID().replaceAll('-', '').slice(0, 12)
const actor = newActor(),
  owner = await provision(actor),
  company = randomUUID()
const seedAdmin = await provision(newActor())
function syntheticOrg() {
  const digits = '556' + String(randomInt(100000, 1000000))
  const checksum = [...digits].reduce(
    (sum, d, i) => sum + (i % 2 ? Number(d) : ((Number(d) * 2) % 10) + Math.floor((Number(d) * 2) / 10)),
    0,
  )
  return digits + ((10 - (checksum % 10)) % 10)
}
const org = syntheticOrg()
const agency = randomUUID(),
  agencyCo = randomUUID(),
  link = randomUUID()
const agencyOrg = syntheticOrg()
const where = "company_id='" + company + "'"
const mine = "user_id='" + owner + "'"
const count = (query) => Number(sql('select count(*) from ' + query))
const roles = ['viewer', 'member', 'auditor', 'accountant', 'admin', 'member']
const names = ['Läsbehörig', 'Medlem', 'Revisor', 'Konsult', 'Admin', 'Neka']
const display = ['Läsbehörighet', 'Medlem', 'Revisor', 'Redovisningskonsult', 'Admin']
const invites = [
  'auditor',
  'accountant',
  'viewer',
  'member',
  'payroll',
  'reviewer',
  'read_only',
  'accountant',
]
const people = []
for (let i = 0; i < roles.length + invites.length; i++) {
  const a = newActor()
  const uid = await provision(a)
  people.push({ actor: a, user: uid, email: a + '@audit.example.org', id: randomUUID() })
}
const requests = people.slice(0, roles.length)
const tickets = people.slice(roles.length).map((u, i) => ({
  ...u,
  ...generateInviteToken(),
  role: invites[i],
  external: i > 3,
  expired: i === 1 || i === 5,
}))
const agencyWhere = "agency_id='" + agency + "'"
const companyMembers = 'company_members where ' + where
const companyRequests = 'company_access_requests where ' + where
const companyInvites = 'company_invitations where ' + where
const staffInvites = 'agency_invitations where ' + agencyWhere
const activeMembers = () => count(companyMembers + " and status='active'")
const members = '/api/company/members',
  access = '/api/company/access-requests',
  staff = '/api/agency/staff/invite',
  links = '/api/company/agency-links',
  accept = '/api/team/accept'

if (count('company_members where ' + mine) || count("companies where org_number='" + org + "'"))
  throw Error('Fresh lab data required')
// Same fixture as seed.mjs, separate local users and company for each run.
function createFixture() {
  const requestRows = requests.map(
    (u, i) => `('${u.id}','${company}','${u.user}','${u.email}','${roles[i]}')`,
  )
  const ticketRows = tickets.map((u) =>
    u.external
      ? `insert into agency_invitations(id,agency_id,email,role,token_hash,invited_by,expires_at) values('${u.id}','${agency}','${u.email}','${u.role}','${u.hash}','${owner}',now()+interval '${u.expired ? -1 : 7} days');`
      : `insert into company_invitations(id,company_id,email,role,token_hash,invited_by,expires_at,membership_kind) values('${u.id}','${company}','${u.email}','${u.role}','${u.hash}','${owner}',now()+interval '${u.expired ? -1 : 7} days','${u.role === 'member' ? 'internal' : 'external'}');`,
  )
  sql(`begin;
insert into companies(id,name,entity_type,org_number,created_by) values('${company}','Lab Grupp','aktiebolag','${org}','${owner}');
insert into company_members(company_id,user_id,role) values('${company}','${owner}','owner');
insert into company_settings(company_id,company_name,accounting_method,org_number,entity_type) values('${company}','Lab Grupp','accrual','${org}','aktiebolag') on conflict(company_id) do update set company_name=excluded.company_name,org_number=excluded.org_number,entity_type=excluded.entity_type;
insert into user_preferences(user_id,active_company_id) values('${owner}','${company}') on conflict(user_id) do update set active_company_id=excluded.active_company_id;
insert into fiscal_periods(company_id,user_id,name,period_start,period_end) values('${company}','${owner}','2026','2026-01-01','2026-12-31');
insert into chart_of_accounts(user_id,company_id,account_number,account_name,account_class,account_type,normal_balance)
 values ('${owner}','${company}','1930','Bank',1,'asset','debit'),('${owner}','${company}','1940','Övriga bankkonton',1,'asset','debit') on conflict(company_id,account_number) do nothing;
insert into companies(id,name,entity_type,org_number,created_by) values('${agencyCo}','Lab Byråbolag','aktiebolag','${agencyOrg}','${owner}');
insert into company_members(company_id,user_id,role) values('${agencyCo}','${owner}','owner');
insert into company_settings(company_id,company_name,accounting_method) values('${agencyCo}','Lab Byråbolag','accrual') on conflict(company_id) do nothing;
insert into agencies(id,name,company_id,created_by,status) values('${agency}','Lab Byrå','${agencyCo}','${owner}','active');
insert into agency_members(agency_id,user_id,role,status) values('${agency}','${owner}','agency_owner','active');
insert into agency_clients(id,agency_id,company_id,status,access_level,created_by) values('${link}','${agency}','${company}','pending','bookkeeping','${owner}');
insert into company_access_requests(id,company_id,requester_user_id,requester_email,requested_role) values ${requestRows.join(',')};
${ticketRows.join('\n')}
insert into platform_roles(user_id,role) values('${seedAdmin}','platform_admin');
select set_config('request.jwt.claims','{"sub":"${seedAdmin}","role":"authenticated"}',true);
select set_config('request.jwt.claim.sub','${seedAdmin}',true);
select set_config('request.jwt.claim.role','authenticated',true);
select platform_grant_complimentary_full_access('${company}');
select platform_grant_complimentary_full_access('${agencyCo}');
commit;`)
}

await suite(
  'teamui',
  async ({ check, compare, blocked }) => {
    const legal = await login(actor)
    try {
      const docs = await legal.client.rpc('pending_legal_documents')
      if (docs.data?.length)
        await check(
          'Lokala testvillkor för ny användare',
          '/api/legal/accept',
          'POST',
          { versionIds: docs.data.map((d) => d.legal_text_version_id) },
          (r) => r.json?.data?.accepted,
          true,
        )
      const team = await legal.client.rpc('ensure_user_team')
      compare('Ägaren har ett eget lokalt team', !!team.data, true)
    } finally {
      await legal.close()
    }

    createFixture()
    const active = await check(
      'Aktiv testägare har sitt nya kundföretag',
      '/api/company/current',
      'GET',
      undefined,
      (r) => r.json?.companyId === company,
      true,
    )
    if (!active?.json?.companyId || active.json.companyId !== company) return

    const metrics = (r) => [
      r.http,
      r.json?.data?.members?.length,
      r.json?.data?.invitations?.length,
      r.json?.data?.accessRequests?.length,
    ]
    await check(
      'Medlemslistan visar ägaren, fyra inbjudningar och sex förfrågningar',
      members,
      'GET',
      undefined,
      metrics,
      [200, 1, 4, 6],
    )
    await check(
      'Förfrågningarna läses separat',
      access,
      'GET',
      undefined,
      (r) => [r.http, r.json?.data?.length],
      [200, 6],
    )
    await check(
      'Byråns lista identifierar en utgången inbjudan',
      staff + '?agency_id=' + agency,
      'GET',
      undefined,
      (r) => [r.http, r.json?.data?.length, r.json?.data?.filter((i) => i.expired).length],
      [200, 4, 1],
    )
    await check(
      'Byråkopplingen väntar på beslut',
      links,
      'GET',
      undefined,
      (r) => [r.http, r.json?.data?.length, r.json?.data?.[0]?.status],
      [200, 1, 'pending'],
    )
    await check(
      'Teamvyn har bara den egna ägaren',
      '/api/team/members',
      'GET',
      undefined,
      (r) => [r.http, r.json?.data?.members?.length, r.json?.data?.isOwner],
      [200, 1, true],
    )
    let attempts = 0
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
    try {
      const ctx = await browser.newContext({
        locale: 'sv-SE',
        timezoneId: 'Europe/Stockholm',
        viewport: { width: 1440, height: 900 },
        hasTouch: true,
        reducedMotion: 'reduce',
        serviceWorkers: 'block',
        proxy: { server: 'http://127.0.0.1:9', bypass: '127.0.0.1' },
      })

      let page = await ctx.newPage()
      page.setDefaultTimeout(13500)
      page.setDefaultNavigationTimeout(40000)
      const localOnly = (route) => {
        const r = route.request(),
          u = new URL(r.url())
        if (
          r.method() === 'POST' &&
          [
            staff,
            members + '/invite',
            '/api/team/invite',
            '/api/agency/clients',
            '/api/auth/invite-signup',
          ].includes(u.pathname)
        ) {
          attempts++
          return route.abort()
        }
        if (
          ![origin, process.env.NEXT_PUBLIC_SUPABASE_URL].includes(u.origin) ||
          /^\/api\/(?:company-registry(?!\/bolagsverket\/snapshot$)|public\/company-lookup|bankid|cron|billing|agent)/.test(
            u.pathname,
          )
        )
          return route.abort()
        return route.continue()
      }
      await ctx.route('**/*', localOnly)
      const mobile = async (on) =>
        page.setViewportSize(on ? { width: 390, height: 844 } : { width: 1440, height: 900 })
      const press = (el) => (page.viewportSize().width < 500 ? el.tap() : el.click())
      const button = (name, root = page) =>
        root.getByRole('button', { name, exact: typeof name === 'string' })
      const field = (s) => page.locator(s)
      const go = async (path) => {
        await page.goto(origin + path, { waitUntil: 'domcontentloaded' })
        await page.waitForTimeout(380)
      }
      const reload = async () => {
        await page.reload({ waitUntil: 'domcontentloaded' })
        await page.waitForTimeout(400)
      }
      const at = async (path, timeout = 23000) =>
        page
          .waitForURL((u) => u.pathname === path, { waitUntil: 'commit', timeout })
          .then(
            () => true,
            () => false,
          )
      const widthOK = async () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)
      const shown = async (el, timeout = 7400) =>
        el.waitFor({ state: 'visible', timeout }).then(
          () => true,
          () => false,
        )
      const observed = (label, endpoint, method, click, extract = (r) => r.http, expected = 200) =>
        check(label, endpoint, method, undefined, extract, expected, async () => {
          const start = performance.now()
          const [resp] = await Promise.all([
            page.waitForResponse(
              (r) => new URL(r.url()).pathname === endpoint && r.request().method() === method,
              {
                timeout: 20000,
              },
            ),
            click(),
          ])
          const json = await resp.json().catch(() => null)
          return { http: resp.status(), json, ms: Math.round(performance.now() - start) }
        })
      async function part(label, work) {
        try {
          await work()
        } catch (e) {
          console.log(label, e.name, e.stack?.match(/teamui\.mjs:\d+/)?.[0])
          blocked(label, 'Kontrollen avbröts med ' + e.name)
        }
      }
      await go('/login?next=/settings/company')
      await field('[name=email]').fill(actor + '@audit.example.org')
      await field('[name=password]').fill(process.env.NKPW)
      await field('form button[type=submit]').last().click()
      compare('Inloggning öppnar företagsinställningar', await at('/settings/company', 38000), true)
      const textOf = (name) => page.getByText(name, { exact: true })
      const personRow = (u) => textOf(u.email).locator('xpath=ancestor::div[.//button][1]')
      const one = (p, label) => p.getByRole('button', { name: label, exact: true })
      const inviteField = field('#company-invite-email')
      const settingsLoaded = async () => {
        await inviteField.waitFor({ timeout: 20000 })
        await page.waitForTimeout(300)
      }
      await part('Företagets inbjudningsformulär utan sändning', async () => {
        await settingsLoaded()
        const form = page.locator('form:has(#company-invite-email)')
        const submit = form.locator('button[type=submit]')
        const dropdown = form.getByRole('combobox')
        compare('Tom adress kan inte skickas', await submit.isDisabled(), true)
        compare(
          'Rollväljaren har tillgängligt namn',
          await form.getByRole('combobox', { name: /\S/ }).count(),
          1,
        )
        await inviteField.fill('ogiltig')
        compare(
          'Felaktig adress markeras av webbläsaren',
          await inviteField.evaluate((e) => !e.validity.valid),
          true,
        )
        await inviteField.fill('')
        for (const [idx, label] of [
          'Läsbehörighet',
          'Medlem',
          'Revisor',
          'Redovisningskonsult',
          'Admin',
        ].entries()) {
          await mobile(idx > 1)
          await press(dropdown)
          await press(page.getByRole('option', { name: label, exact: true }))
          compare(
            'Välj inbjudningsroll ' + label,
            await dropdown.innerText().then((s) => s.trim() === label),
            true,
          )
        }
        compare('Mobilens företagsvy ryms i fönstret', await widthOK(), true)
        const addressFit = async (width) => {
          await page.setViewportSize({ width, height: 844 })
          await page.waitForTimeout(140)
          const [inputPx, neededPx] = await inviteField.evaluate((e) => {
            const css = getComputedStyle(e),
              canvas = document.createElement('canvas').getContext('2d')
            canvas.font = css.font
            return [
              Math.max(
                0,
                Math.floor(e.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight)),
              ),
              Math.ceil(canvas.measureText(e.placeholder).width),
            ]
          })
          compare(
            'Adressfält rymmer exemplets text i pixlar vid ' + width + ' px',
            Math.min(inputPx, neededPx),
            neededPx,
          )
        }
        for (const width of [1440, 360, 430, 390]) await addressFit(width)
        await reload()
        await settingsLoaded()
        compare(
          'Omladdning nollställer rollvalet',
          await dropdown.innerText().then((s) => s.trim() === 'Läsbehörighet'),
          true,
        )
        compare('Inbjudningsutkastet resulterade inte i något anrop', attempts, 0)
      })
      for (const i of [0, 1, 3])
        await part('Återkalla bolagsinbjudan ' + (i + 1), async () => {
          const ticket = tickets[i],
            row = personRow(ticket)
          await mobile(i === 1)
          await row.waitFor()
          const remove = row.getByRole('button')
          if (i === 0)
            compare('Inbjudan visar Revisor på svenska', (await row.innerText()).includes('Revisor'), true)
          if (i === 1)
            compare(
              'Redan utgången inbjudan identifieras som utgången',
              /gått ut|utgången/i.test(await row.innerText()),
              true,
            )
          compare(
            'Knapp för att återkalla inbjudan ' + (i + 1) + ' har tillgängligt namn',
            await row.getByRole('button', { name: /\S/ }).count(),
            1,
          )
          await observed(
            'Återkalla inbjudan ' + (i + 1),
            members + '/invite/' + ticket.id,
            'DELETE',
            () => press(remove),
            (r) => [r.http, r.json?.data?.revoked === ticket.id],
            [200, true],
          )
          compare(
            'SQL visar återkallad inbjudan ' + (i + 1) + ' med datum och beslutsfattare',
            count(
              companyInvites +
                " and id='" +
                ticket.id +
                "' and status='revoked' and revoked_at is not null and revoked_by='" +
                owner +
                "'",
            ),
            1,
          )
          await textOf(ticket.email)
            .waitFor({ state: 'hidden', timeout: 8000 })
            .catch(() => {})
          await settingsLoaded()
          compare('Återkallad inbjudan ' + (i + 1) + ' försvinner', await textOf(ticket.email).count(), 0)
        })
      for (const [i, user] of requests.entries())
        await part('Beslut ' + names[i], async () => {
          await mobile(i % 2 === 0)
          const row = personRow(user)
          const approve = i < 5,
            role = roles[i],
            act = approve ? 'approve' : 'reject'
          const pick = one(row, names[i])
          await pick.waitFor()
          compare(names[i] + ' har sex tillgängliga beslut', await row.getByRole('button').count(), 6)
          compare(names[i] + ' visar en svensk roll', !(await row.innerText()).includes(role), true)
          await observed(
            'Klicka ' + names[i] + ' på förfrågan',
            access + '/' + user.id + '/' + act,
            'POST',
            () => press(pick),
            (r) => [r.http, approve ? r.json?.data?.role === role : r.json?.data?.rejected],
            [200, true],
          )
          compare(
            'SQL bekräftar beslut ' + names[i],
            count(
              companyRequests +
                " and id='" +
                user.id +
                "' and status='" +
                (approve ? 'approved' : 'rejected') +
                "' and reviewed_by='" +
                owner +
                "' and reviewed_at is not null",
            ),
            1,
          )
          const kind = ['viewer', 'auditor', 'accountant'].includes(role) ? 'external' : 'internal'
          compare(
            'SQL visar rätt medlemskap för ' + names[i],
            count(
              companyMembers +
                " and user_id='" +
                user.user +
                "' and role='" +
                role +
                "' and membership_kind='" +
                kind +
                "' and status='active'",
            ),
            approve ? 1 : 0,
          )
          await pick.waitFor({ state: 'hidden', timeout: 8000 }).catch(() => {})
          await settingsLoaded()
          if (approve) {
            compare(
              'Aktivt bolag efter ' + names[i],
              count(
                "user_preferences where user_id='" + user.user + "' and active_company_id='" + company + "'",
              ),
              1,
            )
            compare(
              'Medlemslistan visar ' + display[i],
              (await personRow(user).innerText()).includes(display[i]),
              true,
            )
          } else compare('Nekad förfrågan försvinner', await textOf(user.email).count(), 0)
        })
      await check(
        'Aktiva medlemmar och kvarvarande inbjudan efter samtliga beslut',
        members,
        'GET',
        undefined,
        metrics,
        [200, 6, 1, 0],
      )
      compare(
        'SQL efter samtliga beslut',
        [
          activeMembers(),
          count(companyRequests + " and status='rejected'"),
          count(companyInvites + " and status='revoked'"),
        ],
        [6, 1, 3],
      )
      const ownerPage = page
      await part('Byråkoppling och åtkomstnivå', async () => {
        await mobile(false)
        await reload()
        await settingsLoaded()
        const agencyRow = textOf('Lab Byrå').locator('xpath=ancestor::li[1]')
        await agencyRow.waitFor()
        const scope = agencyRow.getByRole('combobox', { name: 'Åtkomstnivå' })
        for (const option of [
          'Full service',
          'Löpande bokföring',
          'Revision (endast läsa)',
          'Granskning (endast läsa)',
        ]) {
          await press(scope)
          await press(page.getByRole('option', { name: option, exact: true }))
          compare('Vald nivå ' + option, await scope.innerText().then((s) => s.trim() === option), true)
        }
        compare(
          'Inget av nivåvalen har ännu aktiverats',
          count(
            'agency_clients where ' +
              where +
              " and id='" +
              link +
              "' and status='pending' and access_level='bookkeeping'",
          ),
          1,
        )
        await observed(
          'Godkänn byråkoppling som granskning',
          links + '/' + link,
          'PATCH',
          () => press(one(agencyRow, 'Godkänn')),
          (r) => [r.http, r.json?.data?.status, r.json?.data?.access_level],
          [200, 'active', 'review'],
        )
        compare(
          'SQL visar rätt nivå, tidpunkt och godkännare',
          count(
            'agency_clients where ' +
              where +
              " and id='" +
              link +
              "' and status='active' and access_level='review' and approved_at is not null and approved_by_client_user_id='" +
              owner +
              "'",
          ),
          1,
        )
        await part('Ny byråmedarbetare med aktiv kund', () => join(tickets[7], true))
        await part('Öppna aktivt kundbolag från byrån', async () => {
          await mobile(true)
          await go('/agency')
          await press(page.getByRole('link', { name: 'Öppna kundlistan', exact: true }))
          compare('Öppna kundlistan visar kundstatus', await at('/agency/clients'), true)
          const table = field('table').filter({ hasText: 'Lab Grupp' })
          const open = button('Öppna', table)
          compare('Aktivt bolag har knapp för att öppna arbetsyta', await shown(open), true)
          if (!(await open.count())) return
          const layout = () =>
            open.evaluate((e) => {
              const region = e.closest('table').parentElement
              const visible = e.getBoundingClientRect().right <= region.getBoundingClientRect().right + 1
              const canScroll = ['auto', 'scroll'].includes(getComputedStyle(region).overflowX)
              return [region.clientWidth, region.scrollWidth, visible || canScroll]
            })
          const [visible, needed, reaches] = await layout()
          compare(
            'Kundstatus med aktiv kund ryms på mobil',
            await page.evaluate(() => document.documentElement.scrollWidth),
            page.viewportSize().width,
          )
          compare(
            'Kundtabell på mobil har plats eller rullning fram till Öppna',
            reaches ? needed : visible,
            needed,
          )
          await mobile(false)
          compare('Kundtabell på dator har synlig eller nåbar öppningsknapp', (await layout())[2], true)
          await press(open)
          compare('Öppna från kundraden går till bolaget', await at('/app', 22000), true)
          compare(
            'SQL visar öppnat kundbolag',
            count(
              'user_preferences where ' +
                mine +
                " and active_company_id='" +
                company +
                "' and active_workspace_type='company'",
            ),
            1,
          )
        })
        await mobile(true)
        await go('/settings/company')
        await agencyRow.waitFor()
        compare(
          'Byråns nivå är sparad på mobil',
          /Granskning \(endast läsa\)/.test(await agencyRow.innerText()),
          true,
        )
        const end = one(agencyRow, 'Återkalla')
        await end.waitFor()
        page.once('dialog', (d) => d.dismiss())
        await press(end)
        compare(
          'Avbryt i dialogen låter kopplingen ligga kvar',
          count('agency_clients where ' + where + " and id='" + link + "' and status='active'"),
          1,
        )
        page.once('dialog', (d) => d.accept())
        await observed(
          'Mobil återkallar bekräftad byråkoppling',
          links + '/' + link,
          'PATCH',
          () => press(end),
          (r) => [r.http, r.json?.data?.status],
          [200, 'ended'],
        )
        compare(
          'SQL bevarar avslutad relation och slutdatum',
          count(
            'agency_clients where ' +
              where +
              " and id='" +
              link +
              "' and status='ended' and ended_at is not null and end_date is not null and ended_by='" +
              owner +
              "'",
          ),
          1,
        )
        compare(
          'Företagets lista visar tomt läge igen',
          await shown(textOf('Ingen byrå är kopplad till bolaget.')),
          true,
        )
      })
      async function join(u, hasClient = false) {
        const prefix = hasClient ? 'Byrå med kund' : u.external ? 'Byrå utan kund' : 'Bolag'
        const context = await browser.newContext({
          locale: 'sv-SE',
          timezoneId: 'Europe/Stockholm',
          viewport: { width: u.external ? 390 : 1440, height: 900 },
          hasTouch: true,
          serviceWorkers: 'block',
          reducedMotion: 'reduce',
          proxy: { server: 'http://127.0.0.1:9', bypass: '127.0.0.1' },
        })
        const auth = await login(u.actor)
        try {
          await context.route('**/*', localOnly)
          page = await context.newPage()
          page.setDefaultTimeout(13500)
          page.setDefaultNavigationTimeout(40000)
          const docs = await auth.client.rpc('pending_legal_documents')
          if (docs.data?.length)
            await check(
              prefix + ' testvillkor för mottagare',
              '/api/legal/accept',
              'POST',
              { versionIds: docs.data.map((d) => d.legal_text_version_id) },
              (r) => r.json?.data?.accepted,
              true,
              auth.send,
            )
          await go('/login?next=/onboarding')
          await field('[name=email]').fill(u.email)
          await field('[name=password]').fill(process.env.NKPW)
          await field('form button[type=submit]').last().click()
          await at('/onboarding', 28000)
          await observed(
            prefix + ' mottagare öppnar förberedd lokal inbjudan',
            accept,
            'GET',
            () => go('/invite/' + u.token),
            (r) => [r.http, r.json?.data?.type, r.json?.data?.expired, r.json?.data?.alreadyHasAccount],
            [200, u.external ? 'agency' : 'company', false, true],
          )
          const joinButton = button(/^Gå med i /)
          compare(prefix + ' visar rätt knapp för redan inloggad mottagare', await shown(joinButton), true)
          compare(
            prefix + ' inbjudningssidan ryms på skärmen',
            await page.evaluate(() => document.documentElement.scrollWidth),
            page.viewportSize().width,
          )
          // The client loads a fresh document immediately after accepting. Chromium
          // may have discarded the previous response body before Playwright reads it.
          // Check HTTP here, and actual membership, status and workspace in SQL below.
          const joined = await observed(prefix + ' godtar lokal inbjudan utan utskick', accept, 'POST', () =>
            press(joinButton),
          )
          if (joined?.http !== 200) return
          await page
            .waitForURL((p) => !p.pathname.startsWith('/invite'), { waitUntil: 'commit', timeout: 25000 })
            .catch(() => {})
          await page.waitForTimeout(1000)
          const cameToWorkspace =
            (await at(u.external ? '/agency' : '/app', 5000)) ||
            (hasClient && new URL(page.url()).pathname === '/app')
          const actualPage = new URL(page.url()).pathname
          compare(
            prefix + ' kommer in i rätt arbetsyta efter accept',
            cameToWorkspace
              ? u.external
                ? 'byrå'
                : 'bolag'
              : actualPage === '/'
                ? 'offentlig startsida'
                : actualPage === '/onboarding'
                  ? 'introduktion'
                  : 'annan sida',
            u.external ? 'byrå' : 'bolag',
          )
          if (actualPage === '/') {
            compare(
              prefix + ' publik marknadsföring visades efter accept',
              await shown(page.getByRole('heading', { name: /Automatiserad bokföring från bank/ })),
              true,
            )
            await go('/app')
            compare(prefix + ' kan gå vidare manuellt till appen', await at('/app', 6500), true)
          }
          compare(
            prefix + ' SQL visar registrerad accept',
            [
              count(
                (u.external ? staffInvites : companyInvites) +
                  " and id='" +
                  u.id +
                  "' and status='accepted' and accepted_at is not null and accepted_by='" +
                  u.user +
                  "'",
              ),
              count(
                (u.external ? 'agency_members where ' + agencyWhere : companyMembers) +
                  " and user_id='" +
                  u.user +
                  "' and role='" +
                  u.role +
                  "' and status='active'",
              ),
            ],
            [1, 1],
          )
          compare(
            prefix + ' SQL visar mottagarens arbetsyta',
            count(
              "user_preferences where user_id='" +
                u.user +
                "' and " +
                (u.external
                  ? "active_workspace_type='agency' and active_agency_id='" + agency + "'"
                  : "active_workspace_type='company' and active_company_id='" + company + "'"),
            ),
            1,
          )
          if (u.external)
            compare(
              prefix + ' SQL rätt aktiv kund',
              count(
                "user_preferences where user_id='" +
                  u.user +
                  "' and active_company_id " +
                  (hasClient ? "='" + company + "'" : 'is null'),
              ),
              1,
            )
          if (u.external && !hasClient && cameToWorkspace) {
            await press(button('Öppna meny'))
            const menu = field('aside:visible')
            await menu.waitFor()
            compare(
              'Byråmedarbetaren utan aktiva kunder har byråläge i mobilmenyn',
              await menu.getByText('Byråarbetsyta', { exact: true }).isVisible(),
              true,
            )
            compare(
              'Medarbetarens meny har byråöversikt och kunder',
              await menu.locator('a[href="/agency"],a[href="/agency/clients"]').count(),
              2,
            )
            await press(button('Stäng meny', menu))
            await menu.waitFor({ state: 'hidden' })
            compare(
              'Byrån utan kunder har länk till kundstatus',
              await page.getByRole('link', { name: 'Visa kundstatus', exact: true }).isVisible(),
              true,
            )
          }
          if (!u.external)
            await check(
              'Mottagarens egen medlemsrad efter accept',
              members,
              'GET',
              undefined,
              (r) => [
                r.http,
                r.json?.data?.members?.filter((m) => m.is_current_user && m.role === u.role).length,
              ],
              [200, 1],
              auth.send,
            )
        } finally {
          page = ownerPage
          await context.close()
          await auth.close()
        }
      }
      await part('Bolagsinbjudan och accept från dator', () => join(tickets[2]))
      await part('Avsluta aktiva provmedlemskap', async () => {
        await mobile(false)
        await go('/settings/company')
        await settingsLoaded()
        const namesKnown = await check(
          'Aktiva efter inbjudan',
          members,
          'GET',
          undefined,
          metrics,
          [200, 7, 0, 0],
        )
        for (const [idx, user] of [tickets[2], requests[0], requests[3]].entries()) {
          const member = namesKnown?.json?.data?.members?.find((m) => m.user_id === user.user)
          if (!member) {
            blocked('Ta bort provmedlem ' + (idx + 1), 'Medlemmen har inte godtagit inbjudan')
            continue
          }
          await mobile(idx !== 0)
          const row = personRow(user)
          await row.waitFor()
          compare(
            'Ta bort medlem ' + (idx + 1) + ' har tillgängligt namn',
            await row.getByRole('button', { name: /\S/ }).count(),
            1,
          )
          await observed(
            'Ta bort provmedlem ' + (idx + 1),
            members + '/' + uuid(member.id),
            'DELETE',
            () => press(row.getByRole('button')),
            (r) => [r.http, r.json?.data?.removed === member.id],
            [200, true],
          )
          await textOf(user.email)
            .waitFor({ state: 'hidden', timeout: 8000 })
            .catch(() => {})
          compare('Medlem ' + (idx + 1) + ' försvinner ur vyn', await textOf(user.email).count(), 0)
          compare(
            'SQL bevarar medlem ' + (idx + 1) + ' och avslutsdatum',
            count(
              companyMembers +
                " and user_id='" +
                user.user +
                "' and status='revoked' and revoked_at is not null and revoked_by='" +
                owner +
                "'",
            ),
            1,
          )
        }
        await reload()
        await settingsLoaded()
        await check('Aktiva efter tre avslut', members, 'GET', undefined, metrics, [200, 4, 0, 0])
        const returning = tickets[2],
          newRequest = randomUUID()
        if (count(companyMembers + " and user_id='" + returning.user + "' and status='revoked'") === 1) {
          sql(
            `insert into company_access_requests(id,company_id,requester_user_id,requester_email,requested_role) values('${newRequest}','${company}','${returning.user}','${returning.email}','member')`,
          )
          await reload()
          await settingsLoaded()
          await observed(
            'Återanslut tidigare läsare efter ny förfrågan som medlem',
            access + '/' + newRequest + '/approve',
            'POST',
            () => press(one(personRow(returning), 'Medlem')),
            (r) => [r.http, r.json?.data?.role],
            [200, 'member'],
          )
          compare(
            'SQL behåller en rad med ny roll och nollställda avslutsfält',
            [
              count(companyMembers + " and user_id='" + returning.user + "'"),
              count(
                companyMembers +
                  " and user_id='" +
                  returning.user +
                  "' and status='active' and role='member' and revoked_at is null and revoked_by is null",
              ),
            ],
            [1, 1],
          )
          await reload()
          await settingsLoaded()
          compare(
            'Ny roll syns efter omladdning',
            /Medlem/.test(await personRow(returning).innerText()),
            true,
          )
        }
      })
      await part('Teamlistan från dator', async () => {
        await mobile(false)
        await go('/settings/team')
        const own = page
          .locator('main')
          .getByText(actor + '@audit.example.org', { exact: false })
          .first()
        compare('Egna teamet visar ägaren', await shown(own), true)
        compare(
          'Dold teamsektion har ingen länk i inställningsmenyn',
          await field('main a[href="/settings/team"]').count(),
          0,
        )
      })

      const toCompany = button(/^Bolagsarbetsyta/),
        toAgency = button(/^Byråarbetsyta/)
      const pref = 'user_preferences where ' + mine + " and active_company_id='" + company + "'"
      await part('Byt till byråläge på dator', async () => {
        await mobile(false)
        await go('/settings/account')
        const switcher = await shown(toAgency)
        compare('Ägare i två arbetsytor kan välja byrån i sidomenyn', switcher, true)
        if (!switcher) return
        compare(
          'Aktiv arbetsyta är markerad',
          [await toCompany.isDisabled(), await toCompany.getAttribute('aria-current')],
          [true, 'page'],
        )
        await press(toAgency)
        compare('Växla roll öppnar byrån', await at('/agency', 25000), true)
        compare(
          'SQL visar byråläge och bevarat bolag',
          count(pref + " and active_workspace_type='agency' and active_agency_id='" + agency + "'"),
          1,
        )
        await reload()
        compare('Byråläget är kvar efter omladdning', await toAgency.getAttribute('aria-current'), 'page')
      })
      await part('Byråns teamlänk', async () => {
        const teamLink = page.locator('aside:visible a[href="/settings/team"]')
        compare('Byråns sidomeny har länk till Team', await shown(teamLink), true)
        if (!(await teamLink.count())) return
        await press(teamLink)
        compare('Team i byråmenyn går till teamadressen', await at('/settings/team'), true)
        const coForm = page.getByRole('dialog').locator('#company-invite-email')
        const coShown = await shown(coForm)
        compare(
          'Team öppnar avsedd vy i stället för formulär för bolagsinbjudan',
          coShown ? 'bolagsinbjudan' : 'team',
          'team',
        )
        compare(
          'Team i byråmenyn visar även den nya medarbetaren',
          await textOf(tickets[7].email).isVisible(),
          true,
        )
        compare(
          'SQL visar byråns aktiva personal inklusive ägaren',
          count('agency_members where ' + agencyWhere + " and status='active'"),
          2,
        )
        await observed(
          'Omladdning på teamadressen hämtar det personliga teamet',
          '/api/team/members',
          'GET',
          () => reload(),
          (r) => [r.http, r.json?.data?.members?.length],
          [200, 1],
        )
        compare(
          'Team visar ägaren efter omladdning',
          await shown(
            page
              .locator('main')
              .getByText(actor + '@audit.example.org', { exact: false })
              .first(),
          ),
          true,
        )
        compare('Omladdad teamadress saknar bolagets inbjudningsformulär', await inviteField.count(), 0)
      })
      await part('Byråns dialog på dator', async () => {
        await mobile(false)
        await go('/agency')
        const dlg = page.getByRole('dialog', { name: 'Bjud in en byråmedarbetare' })
        await press(button('Bjud in medarbetare'))
        const send = button('Skicka inbjudan', dlg)
        compare('Byrån kan inte skicka med tom adress', await send.isDisabled(), true)
        const dropdown = dlg.getByRole('combobox')
        compare(
          'Byråns rollväljare har tillgängligt namn',
          await dlg.getByRole('combobox', { name: /\S/ }).count(),
          1,
        )
        for (const option of [
          'Lönekonsult',
          'Granskare',
          'Läsbehörighet',
          'Byråadministratör',
          'Redovisningskonsult',
        ]) {
          await press(dropdown)
          await press(page.getByRole('option', { name: option, exact: true }))
          compare(
            'Välj byråroll ' + option,
            await dropdown.innerText().then((s) => s.trim() === option),
            true,
          )
        }
        await page.keyboard.press('Escape')
        await dlg.waitFor({ state: 'hidden', timeout: 2000 }).catch(() => {})
        compare('Escape stänger byråns dialog', await dlg.isVisible(), false)
      })
      for (const i of [4, 5])
        await part('Återkalla byråinbjudan ' + (i - 3), async () => {
          await mobile(i === 5)
          await go('/agency')
          const ticket = tickets[i],
            row = textOf(ticket.email).locator('xpath=ancestor::li[1]')
          await row.waitFor()
          const remove = row.getByRole('button', { name: /Återkalla inbjudan till/ })
          compare(
            'Byråinbjudan ' + (i - 3) + ' visar svensk roll',
            (await row.innerText()).includes(i === 4 ? 'Lönekonsult' : 'Granskare'),
            true,
          )
          if (i === 5)
            compare(
              'Utgången byråinbjudan har varning',
              /gått ut|utgången/i.test(await row.innerText()),
              true,
            )
          compare('Byråns återkalla-knapp ' + (i - 3) + ' har tillgängligt namn', await remove.count(), 1)
          await observed(
            'Återkalla byråinbjudan ' + (i - 3),
            staff,
            'DELETE',
            () => press(remove),
            (r) => [r.http, r.json?.data?.revoked === ticket.id],
            [200, true],
          )
          compare(
            'SQL visar återkallad byråinbjudan ' + (i - 3),
            count(
              staffInvites +
                " and id='" +
                ticket.id +
                "' and status='revoked' and revoked_by='" +
                owner +
                "' and revoked_at is not null",
            ),
            1,
          )
          await reload()
          await textOf(tickets[6].email).waitFor()
          compare(
            'Byråns återkallade inbjudan ' + (i - 3) + ' försvinner',
            await textOf(ticket.email).count(),
            0,
          )
        })
      await check(
        'Byrån har en kvarvarande inbjudan',
        staff + '?agency_id=' + agency,
        'GET',
        undefined,
        (r) => [r.http, r.json?.data?.length],
        [200, 1],
      )
      await part('Byråns kundstatus från mobil', async () => {
        await mobile(true)
        await go('/agency')
        compare('Byråns startsida ryms på mobil', await widthOK(), true)
        await press(page.getByRole('link', { name: 'Visa kundstatus', exact: true }))
        compare('Visa kundstatus fungerar på mobil', await at('/agency/clients'), true)
        await field('table tbody tr').first().waitFor()
        const endedRow = field('table tbody tr').filter({ hasText: 'Lab Grupp' })
        compare(
          'Avslutad relation visas inte som fortsatt kund utan statusmarkering',
          (await endedRow.count()) === 0 || /avslutad|upphörd|inaktiv/i.test(await endedRow.innerText()),
          true,
        )
        compare(
          'Avslutad kund har ingen aktiv öppningsknapp',
          await endedRow.getByRole('button', { name: 'Öppna', disabled: false, exact: true }).count(),
          0,
        )
        compare(
          'SQL bekräftar noll aktiva kunder och en avslutad relation',
          [
            count('agency_clients where ' + agencyWhere + " and status='active'"),
            count('agency_clients where ' + agencyWhere + " and status='ended'"),
          ],
          [0, 1],
        )
        compare(
          'Byråns kundlista ryms på mobil',
          await page.evaluate(() => document.documentElement.scrollWidth),
          page.viewportSize().width,
        )
        await press(page.getByRole('link', { name: 'Byråöversikt', exact: true }))
        compare('Byråöversikt tar oss tillbaka på mobil', await at('/agency'), true)
      })
      await part('Tillbaka till bolag på mobil', async () => {
        await mobile(true)
        await go('/agency')
        await press(button('Öppna meny'))
        const switcher = await shown(toCompany)
        compare('Mobilmenyn har knapp för bolag', switcher, true)
        if (!switcher) return
        if (await toCompany.isDisabled()) {
          blocked('Tillbaka från byrå', 'Byte till byrå genomfördes inte')
          return
        }
        await press(toCompany)
        compare('Växla roll på mobil öppnar bolaget', await at('/app'), true)
        await page
          .locator('aside:visible')
          .waitFor({ state: 'hidden', timeout: 2900 })
          .catch(() => {})
        compare(
          'Mobilmenyn stängs efter växling tillbaka till bolag',
          await field('aside:visible').count(),
          0,
        )
        compare(
          'SQL bekräftar bolagsläget och nollställt byråval',
          count(pref + " and active_workspace_type='company' and active_agency_id is null"),
          1,
        )
      })
      await part('Byråinbjudan och accept från mobil', () => join(tickets[6]))
      await check(
        'Inga fler inbjudningar till byrån',
        staff + '?agency_id=' + agency,
        'GET',
        undefined,
        (r) => [r.http, r.json?.data?.length],
        [200, 0],
      )
      compare(
        'SQL för bolag och byrå efter samtliga beslut',
        [
          count(companyInvites + " and status='revoked'"),
          count(companyInvites + " and status='accepted'"),
          count(staffInvites + " and status='revoked'"),
          count(staffInvites + " and status='accepted'"),
        ],
        [3, 1, 2, 2],
      )
      compare('Inga försök till utskick', attempts, 0)
    } finally {
      await browser.close()
    }
  },
  actor,
)
