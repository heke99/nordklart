// Isolated UI audit. Writes are limited to a fresh synthetic company, owner and viewer.
// Provider requests below are answered by the local browser before they reach Next.
import { chromium } from 'playwright'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { suite, sql, origin } from './suite.mjs'
import { makeK2 } from './k2lab.mjs'
import { press } from './presslab.mjs'
import { provision, login } from '../extended/local.mjs'
const bankPath = '/api/extensions/ext/enable-banking/connect',
  taxPath = '/api/salary/tax-tables/status',
  registryPath = '/api/company-registry/bolagsverket/sync'
const memory = '/api/agent/memory',
  settings = '/api/settings',
  templates = settings + '/booking-templates'
const actionSet = new Set([
  'POST /api/auth/signup-draft/claim',
  'POST /api/user/locale',
  'POST ' + memory,
  'PUT ' + settings,
  'PUT /api/automation/settings',
  'POST /api/invoices/preview-pdf',
])
const banks = ['Nordea', 'SEB', 'Swedbank', 'Handelsbanken']
const pathOf = (r) => new URL(r.url()).pathname
const active = (el) =>
  el.evaluate((n) => n.classList.contains('bg-secondary') || n.classList.contains('bg-primary'))
const seen = async (el, timeout = 3900) =>
  el.waitFor({ timeout }).then(
    () => true,
    () => false,
  )
const response = (p, path, method = 'GET', timeout = 17000) =>
  p
    .waitForResponse((r) => pathOf(r) === path && r.request().method() === method, { timeout })
    .catch(() => null)
const fire = async (p, path, method, fn) => {
  const [res] = await Promise.all([response(p, path, method), fn()])
  return res
}
const aim = async (el) => {
  await el.scrollIntoViewIfNeeded()
  return el.evaluate((e) => {
    const r = e.getBoundingClientRect()
    return r.width > 0 && r.height > 0 && r.left >= -1 && r.right <= window.innerWidth + 1
  })
}

await suite('prefpress', async ({ compare, blocked }) => {
  if (process.env.AUDIT_OUTBOX !== 'simulated' || process.env.AUDIT_DOCUMENTS !== '1')
    throw Error('Requires offline flow lab')
  const { items, record, skip } = press('prefpress', compare, blocked)
  const done = new Set()
  compare('Antal okopplade inställningsknappar i fryst inventering', items.length, 186)
  const { actor, owner, company, where } = await makeK2('labpresspref', '556104')
  const viewerName = actor + 'view',
    viewer = await provision(viewerName)
  const agency = randomUUID(),
    agencyCo = randomUUID(),
    agencyOrg =
      '557' +
      actor.length.toString().padStart(2, '0') +
      String(actor.slice('labpresspref'.length) || 0).padStart(5, '0')
  const invite = randomUUID(),
    salt = randomUUID().replaceAll('-', '') + randomUUID().replaceAll('-', '')
  sql(`begin;
insert into companies(id,name,entity_type,org_number,created_by) values('${agencyCo}','Lab förmedling','aktiebolag','${agencyOrg}','${owner}');
insert into agencies(id,name,company_id,created_by,status) values('${agency}','Lab förmedling','${agencyCo}','${owner}','active');
insert into agency_clients(agency_id,company_id,status) values('${agency}','${company}','active');
insert into company_members(company_id,user_id,role) values('${company}','${viewer}','viewer');
insert into user_preferences(user_id,active_company_id,locale) values('${viewer}','${company}','sv') on conflict(user_id) do update set active_company_id=excluded.active_company_id,locale='sv';
update user_preferences set locale='sv' where user_id='${owner}';
insert into company_invitations(id,company_id,email,role,token_hash,invited_by,expires_at,membership_kind) values('${invite}','${company}','${actor}invite@audit.example.org','viewer','${salt}','${owner}',now()+interval '7 days','external');
insert into fiscal_periods(company_id,user_id,name,period_start,period_end) values('${company}','${owner}','2026','2026-01-01','2026-12-31');
commit;`)
  const legal = await login(viewerName)
  try {
    const docs = await legal.client.rpc('pending_legal_documents')
    if (docs.data?.length)
      await legal.send('/api/legal/accept', 'POST', {
        versionIds: docs.data.map((d) => d.legal_text_version_id),
      })
  } finally {
    await legal.close()
  }
  const pref = (uid, col) => sql('select ' + col + " from user_preferences where user_id='" + uid + "'")
  const cfg = (col) => sql('select ' + col + ' from company_settings where ' + where)
  const nrows = (table, condition = 'true') =>
    Number(sql('select count(*) from ' + table + ' where ' + where + ' and ' + condition))
  const invariant = () => [
    pref(owner, 'active_company_id') === company,
    pref(viewer, 'active_company_id') === company,
    nrows('company_members'),
    nrows('company_invitations'),
    nrows('journal_entries'),
  ]
  compare('Eget provföretag utan verifikationer', invariant(), [true, true, 2, 1, 0])
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
  let serial = 0
  async function open(user) {
    const ctx = await browser.newContext({
      locale: 'sv-SE',
      timezoneId: 'Europe/Stockholm',
      viewport: { width: 1440, height: 910 },
      hasTouch: true,
      serviceWorkers: 'block',
      reducedMotion: 'reduce',
      colorScheme: 'light',
      proxy: { server: 'http://127.0.0.1:9', bypass: '127.0.0.1' },
    })
    await ctx.route('**/*', async (route) => {
      const r = route.request(),
        u = new URL(r.url()),
        path = u.pathname
      if (![origin, process.env.NEXT_PUBLIC_SUPABASE_URL].includes(u.origin)) return route.abort()
      if (u.origin !== origin)
        return ['GET', 'HEAD'].includes(r.method()) || path.startsWith('/auth/')
          ? route.continue()
          : route.abort()
      if (path === taxPath)
        return route.fulfill({
          status: 200,
          json: {
            data: { year: 2026, source: 'unavailable', reachable: false, checkedAt: '2026-12-26T23:10:00Z' },
          },
        })
      if ([bankPath, registryPath].includes(path))
        return route.fulfill({ status: 503, json: { error: 'Lokalt avbrott ' + ++serial } })
      if (path === '/api/extensions/ext/enable-banking/banks')
        return route.fulfill({ status: 200, json: { banks: banks.map((name) => ({ name, country: 'SE' })) } })
      if (!['GET', 'HEAD'].includes(r.method()) && !actionSet.has(r.method() + ' ' + path))
        return route.abort()
      return route.continue()
    })
    const page = await ctx.newPage()
    page.setDefaultTimeout(8800)
    page.setDefaultNavigationTimeout(30000)
    await page.goto(origin + '/login?next=/salary', { waitUntil: 'domcontentloaded' })
    await page.waitForTimeout(500)
    await page.locator('[name=email]').fill(user + '@audit.example.org')
    await page.locator('[name=password]').fill(process.env.NKPW)
    await page.locator('form button[type=submit]').last().click()
    await page.waitForURL((u) => u.pathname !== '/login', { waitUntil: 'commit', timeout: 33000 })
    return page
  }

  async function audit(role, width, p) {
    const uid = role === 'owner' ? owner : viewer
    const small = width === 390
    const tap = async (el) => (small ? el.tap() : el.click())
    const rows = items.filter((x) => x.width === width && x.role === role)
    const section = (s) => rows.filter((i) => i.view === '/settings/' + s)
    const btn = (label, root = p) => root.getByRole('button', { name: label, exact: true }).first()
    const dialog = p.getByRole('dialog').last()
    const prefix = width + ' ' + role + ' · '
    const verify = (t, a, e = true) => compare(prefix + t, a, e)
    const nav = async (path) => {
      const r = await p.goto(origin + path, { waitUntil: 'domcontentloaded' })
      if (!r?.ok()) throw Error('Missing local view')
    }
    const entry = (s, label) =>
      section(s).find((i) => (typeof label === 'number' ? i.index === label : i.label === label))
    const mark = (i, mode, title, a, e = true) => {
      if (!i || done.has(i)) throw Error('Missing row')
      done.add(i)
      record(i, mode, title, a, e)
    }
    const tryView = async (s, job) => {
      try {
        await nav('/settings/' + s)
        await job()
      } catch (e) {
        console.log('Avbrott', s, width, role, e.name, e.stack?.match(/prefpress\.mjs:(\d+)/)?.[1] ?? '')
        blocked(prefix + s + ' · fortsättning', e.name)
      }
    }
    async function inspect(i, el = btn(i.label), why = 'utan aktivering') {
      if (!(await seen(el, 2800))) return
      await p.waitForTimeout(580)
      if (!(await seen(el, 1800))) return
      const disabled = await el.isDisabled(),
        inside = await aim(el).catch(async () => {
          await p.waitForTimeout(500)
          return aim(el)
        })
      mark(
        i,
        disabled ? 'Inaktiv' : 'Visning',
        i.label + ' · ' + why,
        [inside, disabled],
        [true, i.ready === 'DISABLED'],
      )
    }
    await p.setViewportSize({ width, height: small ? 844 : 910 })

    await tryView('account', async () => {
      await btn('Ljust').waitFor({ timeout: 14500 })
      const theme = () => p.evaluate(() => localStorage.getItem('theme') ?? 'light')
      const before = await theme()
      for (const [label, mode] of [
        ['Mörkt', 'dark'],
        ['System', 'system'],
        ['Ljust', 'light'],
      ]) {
        const b = btn(label)
        await tap(b)
        await p.waitForTimeout(140)
        mark(
          entry('account', label),
          'Klick',
          'Tema ' + label,
          [
            await theme(),
            await b.evaluate((el) => el.classList.contains('border-primary')),
            await p.evaluate(() => document.documentElement.classList.contains('dark')),
          ],
          [mode, true, mode === 'dark'],
        )
      }
      if (before !== 'light') await tap(btn(before === 'system' ? 'System' : 'Mörkt'))
      verify('Utgångstema återställt', await theme(), before)
      for (const i of section('account').filter(
        (i) => !done.has(i) && !['Kontakta support', 'Engelska', 'Svenska'].includes(i.label),
      ))
        await inspect(i)
      const help = entry('account', 'Kontakta support')
      if (await seen(btn(help.label))) {
        await tap(btn(help.label))
        const wasOpen = await seen(dialog)
        await p.keyboard.press('Escape')
        if (wasOpen) await dialog.waitFor({ state: 'hidden' })
        mark(
          help,
          'Dialog',
          'Support · öppna och stäng utan meddelande',
          [wasOpen, await dialog.isVisible()],
          [true, false],
        )
      }
      for (const [label, language, next] of [
        ['Engelska', 'en', 'Swedish'],
        ['Svenska', 'sv', 'Engelska'],
      ]) {
        const b = btn(language === 'sv' ? 'Swedish' : label)
        const res = await fire(p, '/api/user/locale', 'POST', () => tap(b))
        const changed = await seen(btn(next), 8500)
        mark(
          entry('account', label),
          'Klick',
          'Språk ' + label + ' och SQL',
          [res?.status(), pref(uid, 'locale'), changed],
          [200, language, true],
        )
        await p.reload({ waitUntil: 'domcontentloaded' })
        await btn(language === 'en' ? 'Light' : 'Ljust').waitFor({ timeout: 14500 })
        verify('Språket består efter omladdning ' + language, await seen(btn(next), 9000))
      }
    })
    if (role !== 'owner') return
    const modal = '[[...section]]'
    const links = [
      'account',
      'company',
      'bookkeeping',
      'tax',
      'salary',
      'invoicing',
      'templates',
      'banking',
      'automation',
      'api',
      'webhooks',
      'bankid',
      'integrations',
    ]
    try {
      await nav('/salary')
      await p.waitForTimeout(900)
      await p.keyboard.press('Control+Comma')
      await dialog.waitFor({ timeout: 12000 })
      for (const i of section(modal)) {
        const b = btn(i.label, dialog)
        if (!(await seen(b, 2000))) continue
        await tap(b)
        if (i.label === 'Close') {
          await dialog.waitFor({ state: 'hidden' })
          mark(i, 'Klick', 'Stäng tillbaka till ursprungsvyn', pathOf(p) === '/salary')
        } else {
          const target = '/settings/' + links[i.index]
          await p
            .waitForURL((u) => u.pathname === target, { waitUntil: 'commit', timeout: 8500 })
            .catch(() => {})
          const focused = await seen(
            dialog.locator('button[aria-current=page]').filter({ hasText: i.label }),
            3500,
          )
          mark(
            i,
            'Klick',
            'Öppna ' + i.label + ' · rätt sökväg och markerad flik',
            [pathOf(p) === target, focused],
            [true, true],
          )
        }
      }
    } catch (e) {
      blocked(prefix + 'Inställningsdialog', e.name)
    }

    await tryView('templates', async () => {
      const src = await p.request.get(origin + templates, { maxRedirects: 0 })
      const catalog = (await src.json()).data
      const group = section('templates').filter((i) => i.index >= 41)
      verify('Antal standardmallar att granska', group.length, 26)
      const exportBtn = btn('Exportera')
      await exportBtn.waitFor({ timeout: 14500 })
      const [download] = await Promise.all([p.waitForEvent('download', { timeout: 14000 }), tap(exportBtn)])
      const json = JSON.parse(await readFile(await download.path(), 'utf8'))
      mark(
        entry('templates', 'Exportera'),
        'Klick',
        'Exportera och öppna lokal JSON',
        download.suggestedFilename() === 'bokforingsmallar.json' && !!json,
      )
      const [file] = await Promise.all([p.waitForEvent('filechooser'), tap(btn('Importera'))])
      await file.setFiles({
        name: 'lab.json',
        mimeType: 'application/json',
        buffer: Buffer.from('inte-json'),
      })
      mark(
        entry('templates', 'Importera'),
        'Klick',
        'Ogiltigt JSON-underlag ger förklaring utan import',
        await seen(p.getByText('Ogiltig fil', { exact: false }).first()),
      )
      await tap(btn('Ny mall'))
      const shown = await seen(dialog)
      if (shown) {
        await dialog.locator('input').first().fill('Lab utan sparning')
        await p.keyboard.press('Escape')
        await dialog.waitFor({ state: 'hidden' })
      }
      mark(
        entry('templates', 'Ny mall'),
        'Dialog',
        'Ny mall avbruten utan att spara',
        shown && !(await dialog.isVisible()),
      )
      let maxOver = 0,
        expanded = 0
      for (const i of group) {
        const model = catalog
          .filter((t) => i.label.startsWith(t.name))
          .sort((a, b) => b.name.length - a.name.length)[0]
        if (!model) continue
        const b = p
          .locator('main button')
          .filter({ has: p.getByText(model.name, { exact: true }) })
          .first()
        if (!(await seen(b, 950))) continue
        const table = b.locator('../..').locator('table')
        await tap(b)
        if (!(await seen(table, 1200))) {
          mark(i, 'Klick', 'Visa mallens konteringsrader', false)
          continue
        }
        const rows = await table
          .locator('tbody tr')
          .evaluateAll((ns) =>
            ns.map((n) => [
              n.cells[0].textContent,
              n.cells[1].textContent,
              Boolean(n.cells[3].textContent),
              Boolean(n.cells[4].textContent),
            ]),
          )
        const correct = model.lines.every(
          (line, j) =>
            rows[j]?.[0] === line.account &&
            rows[j]?.[1] === line.label &&
            rows[j]?.[2] === (line.side === 'debit') &&
            rows[j]?.[3] === (line.side === 'credit'),
        )
        if ((await b.getAttribute('aria-expanded')) === 'true') expanded++
        maxOver = Math.max(
          maxOver,
          await table.evaluate((e) => Math.ceil(e.getBoundingClientRect().right - window.innerWidth)),
        )
        if (small) await tap(b)
        else await b.press('Enter')
        await table.waitFor({ state: 'hidden' })
        mark(
          i,
          'Klick',
          'Öppna mall, kontrollera konto, text, D/K och stäng',
          [rows.length, correct, await table.isVisible()],
          [model.lines.length, true, false],
        )
      }
      verify('Samtliga mallknappar anger utfällt läge för hjälpmedel', expanded, group.length)
      verify('Mallar · största överskjutande bredd i pixlar', maxOver, 0)
    })

    await tryView('assistant', async () => {
      const add = btn('Lägg till minne')
      await add.waitFor({ timeout: 24500 })
      await p.waitForTimeout(600)
      const chooseFilter = async (label, kind) => {
        const b = btn(label)
        const [res] = await Promise.all([
          p.waitForResponse(
            (r) =>
              pathOf(r) === memory &&
              r.request().method() === 'GET' &&
              (new URL(r.url()).searchParams.get('kind') ?? 'all') === kind,
            { timeout: 14000 },
          ),
          small ? b.press('Enter') : tap(b),
        ])
        const data = (await res.json()).data
        await p.waitForTimeout(140)
        mark(
          entry('assistant', label),
          'Klick',
          'Minnesfilter ' + label,
          [res.status(), await active(b), data.every((x) => kind === 'all' || x.kind === kind)],
          [200, true, true],
        )
      }
      await chooseFilter('Preferenser', 'preference')
      await tap(add)
      const text = p.getByPlaceholder(/T.ex. Vi använder/)
      const save = btn('Spara')
      await text.fill('x')
      const stops = await save.isDisabled()
      await tap(btn('Avbryt'))
      const off = !(await text.isVisible())
      await tap(add)
      const cleared = (await text.inputValue()) === ''
      const draft = 'Syntetisk lokal notering ' + width
      await text.fill(draft)
      const initial = nrows('agent_memory')
      const res = await fire(p, memory, 'POST', () => tap(save))
      await text.waitFor({ state: 'hidden' })
      mark(
        entry('assistant', 'Lägg till minne'),
        'Klick',
        'Avbryt, validera och spara nytt faktaminne',
        [stops, off, cleared, res?.ok(), nrows('agent_memory') - initial],
        [true, true, true, true, 1],
      )
      const fact = p.getByText(draft, { exact: true }).first()
      await p.waitForTimeout(200)
      verify(
        'Faktaminne ska inte listas under valt filter Preferenser',
        [await active(btn('Preferenser')), await fact.isVisible()],
        [true, false],
      )
      for (const [label, kind] of [
        ['Fakta', 'fact'],
        ['Mönster', 'pattern'],
        ['Korrigeringar', 'correction'],
        ['Alla', 'all'],
      ]) {
        await chooseFilter(label, kind)
        verify(
          'Sparat faktaminne synligt enbart i relevant urval · ' + label,
          await fact.isVisible(),
          kind === 'fact' || kind === 'all',
        )
      }
    })
    await tryView('automation', async () => {
      const auto = p.locator('#min-auto'),
        suggest = p.locator('#min-suggest'),
        cap = p.locator('#max-amount'),
        b = btn('Spara inställningar')
      await auto.waitFor({ timeout: 12000 })
      const path = '/api/automation/settings'
      await auto.fill('70')
      await suggest.fill('90')
      const rejected = await fire(p, path, 'PUT', () => tap(b))
      verify(
        'Förslagsgräns över automatikgräns ska ge begripligt fel',
        [
          rejected?.status(),
          await seen(p.getByText(/Tröskeln för förslag kan inte vara högre/).first(), 2200),
        ],
        [400, true],
      )
      await auto.fill('95')
      await suggest.fill('70')
      await cap.fill('0')
      verify(
        'Nollgräns enligt min-attribut ska inte ändras tyst',
        [await cap.getAttribute('min'), await cap.inputValue()],
        ['0', '0'],
      )
      const earlier = sql('select max_auto_book_amount from company_automation_settings where ' + where)
      const zero = await fire(p, path, 'PUT', () => tap(b))
      const savedZero = sql('select max_auto_book_amount from company_automation_settings where ' + where)
      verify(
        'Nollgräns · sparar inte annat belopp utan godkännande',
        [zero?.request().postDataJSON().max_auto_book_amount, zero?.status(), Number(savedZero)],
        [0, 400, Number(earlier)],
      )
      const amount = small ? 1250 : 1750
      await cap.fill(String(amount))
      const res = await fire(p, path, 'PUT', () => tap(b))
      const saved = Number(sql('select max_auto_book_amount from company_automation_settings where ' + where))
      await p.reload({ waitUntil: 'domcontentloaded' })
      await cap.waitFor({ timeout: 12500 })
      mark(
        entry('automation', 50),
        'Klick',
        'Rätta trösklar, spara beloppsgräns och kontrollera SQL och omladdning',
        [res?.status(), saved, Number(await cap.inputValue())],
        [200, amount, amount],
      )
    })
    await tryView('banking', async () => {
      const personal = btn('Privatkonto'),
        business = btn('Företagskonto')
      await personal.waitFor({ timeout: 13000 })
      for (const [label, other, kind, indices] of [
        ['Privatkonto', business, 'personal', [40, 41]],
        ['Företagskonto', personal, 'business', [42, 43]],
      ]) {
        const b = btn(label)
        await tap(b)
        await p.waitForTimeout(150)
        mark(
          entry('banking', label),
          'Klick',
          'Lokalt val ' + label,
          [await active(b), await active(other)],
          [true, false],
        )
        for (const index of indices) {
          const item = entry('banking', index),
            bank = btn(item.label)
          if (!(await seen(bank, 2500))) continue
          const before = serial
          const report = await fire(p, bankPath, 'POST', () => tap(bank))
          const body = report?.request().postDataJSON()
          const recover = await seen(
            p.getByText('Lokalt avbrott ' + (before + 1), { exact: false }).first(),
            2000,
          )
          mark(
            item,
            'Simulerat',
            item.label + ' · lokalt avslag utan bankkontakt',
            [
              report?.status(),
              body?.psu_type === kind,
              body?.aspsp_name === item.label,
              recover,
              await bank.isEnabled(),
            ],
            [503, true, true, true, true],
          )
        }
      }
    })
    await tryView('salary', async () => {
      const fields = p
        .locator('main select')
        .filter({ has: p.locator('option[value="L"], option[value="none"], option[value="0.008"]') })
      const target = ['L', 'sammaloneregeln', '0.008']
      const read = () => fields.evaluateAll((els) => els.map((e) => e.value))
      await fields.first().waitFor({ timeout: 9000 })
      const saveCount = await p.getByRole('button', { name: /Spara/ }).count()
      for (let i = 0; i < target.length; i++) await fields.nth(i).selectOption(target[i])
      verify('Lön · tre reglage accepterar val', await read(), target)
      if (small) {
        const b = btn('Kontrollera igen')
        const res = await fire(p, taxPath, 'GET', () => tap(b))
        mark(
          entry('salary', 38),
          'Simulerat',
          'Ny kontroll utan Skatteverkskontakt',
          [res?.status(), await seen(p.getByText(/Skattetabeller för 2026 kunde inte hämtas/).first())],
          [200, true],
        )
      }
      await p.reload({ waitUntil: 'domcontentloaded' })
      await fields.first().waitFor({ timeout: 10500 })
      verify(
        'Lön · verifikationsserie, semesterregel och tillägg efter omladdning',
        [saveCount, ...(await read())],
        [0, ...target],
      )
    })

    await tryView('company', async () => {
      const city = p.locator('#city'),
        newCity = small ? 'Mobilstad' : 'Skärmstad'
      await city.waitFor({ timeout: 13500 })
      const save = btn('Spara ändringar')
      await city.fill(newCity)
      const res = await fire(p, settings, 'PUT', () => tap(save))
      await p.reload({ waitUntil: 'domcontentloaded' })
      await city.waitFor({ timeout: 13000 })
      mark(
        entry('company', 45),
        'Klick',
        'Ort består efter omladdning och i SQL',
        [res?.status(), cfg('city') === newCity, (await city.inputValue()) === newCity],
        [200, true, true],
      )
      const logo = p.locator('main button').filter({ hasText: 'Välj fil eller dra hit' }).first()
      const [file] = await Promise.all([p.waitForEvent('filechooser'), tap(logo)])
      await file.setFiles([])
      mark(
        entry('company', 46),
        'Dialog',
        'Avbruten logotypväljare utan uppladdning',
        !cfg('logo_url') && (await logo.isVisible()),
      )
      const inviteText = p.locator('#company-invite-email'),
        send = btn('Bjud in')
      const stopped = await send.isDisabled()
      const overflow = await send.evaluate((b) =>
        Math.max(0, Math.ceil(b.getBoundingClientRect().right - innerWidth)),
      )
      verify('Bjud in ligger inom visningsytan utan sidscroll', overflow, 0)
      await inviteText.fill('saknar-domän')
      await tap(send)
      const invalid = await inviteText.evaluate((e) => e.validity.typeMismatch)
      await inviteText.fill('')
      mark(
        entry('company', 51),
        'Klick',
        'Tom och ofullständig adress stoppas före utskick',
        [stopped, invalid, await send.isDisabled(), nrows('company_invitations')],
        [true, true, true, 1],
      )
      const icon = p
        .locator('main button')
        .filter({ has: p.locator('svg.lucide-trash-2') })
        .filter({ hasNotText: /\S/ })
        .first()
      if (await seen(icon)) {
        const accessible = await icon.evaluate((e) =>
          Boolean(e.textContent.trim() || e.title || e.ariaLabel || e.getAttribute('aria-labelledby')),
        )
        mark(
          entry('company', 52),
          'Visning',
          'Ikonknappen för borttagning behöver ett tillgängligt namn',
          accessible,
        )
      }
      let asked = false
      p.once('dialog', async (d) => {
        asked = d.type() === 'confirm'
        await d.dismiss()
      })
      await tap(btn('Återkalla'))
      mark(
        entry('company', 53),
        'Dialog',
        'Avbruten återkallelse lämnar byrårelationen aktiv',
        [asked, nrows('agency_clients', "status='active'")],
        [true, 1],
      )
      const reset = btn('Återställ'),
        apply = btn('Spara ändring'),
        end = p.locator('#fp_end')
      const initial = await end.inputValue()
      const untouched = (await reset.isDisabled()) && (await apply.isDisabled())
      await end.fill('2026-11-30')
      await tap(reset)
      mark(
        entry('company', 56),
        'Klick',
        'Återställ datum utan att spara',
        [untouched, (await end.inputValue()) === initial, await apply.isDisabled()],
        [true, true, true],
      )
      await end.fill('2026-11-30')
      if (await apply.isDisabled()) await end.fill('2027-01-31')
      if (await apply.isDisabled()) await inspect(entry('company', 57), apply, 'datumvillkor')
      else {
        await tap(apply)
        const question = await seen(p.getByText('Ändra första räkenskapsåret?', { exact: true }).first())
        await tap(btn('Avbryt'))
        await tap(reset)
        mark(
          entry('company', 57),
          'Dialog',
          'Avbryt före ändring av år och kontrollera SQL',
          [question, nrows('fiscal_periods', "period_end='2026-12-31'")],
          [true, 1],
        )
      }
      const registry = btn('Uppdatera från Bolagsverket')
      const sync = await fire(p, registryPath, 'POST', () => tap(registry))
      mark(
        entry('company', 58),
        'Simulerat',
        'Registeravbrott utan extern anslutning',
        [
          sync?.status(),
          await seen(p.getByText('Bolagsverket kunde inte uppdateras', { exact: false }).first()),
          cfg('city') === newCity,
        ],
        [503, true, true],
      )
      await inspect(entry('company', 60))
    })
    await tryView('bookkeeping', async () => {
      const series = p.locator('#default_voucher_series'),
        choice = small ? 'C' : 'B'
      await series.waitFor({ timeout: 12500 })
      await series.selectOption(choice)
      const first = await fire(p, settings, 'PUT', () => tap(btn('Spara ändringar')))
      await p.reload({ waitUntil: 'domcontentloaded' })
      await series.waitFor({ timeout: 12500 })
      mark(
        entry('bookkeeping', 43),
        'Klick',
        'Verifikationsserie i formulär och SQL',
        [first?.status(), await series.inputValue(), cfg('default_voucher_series')],
        [200, choice, choice],
      )
      const btnSave = btn('Spara serier'),
        manual = p.locator('#series-manual'),
        value = small ? 'F' : 'E'
      const initial = await btnSave.isDisabled()
      await tap(manual)
      await tap(p.getByRole('option', { name: value, exact: true }))
      const changed = await fire(p, settings, 'PUT', () => tap(btnSave))
      const posted = changed?.request().postDataJSON().default_voucher_series_per_source_type ?? {}
      const issues = (await changed?.json())?.errors ?? []
      const missing = issues.filter(
        (x) =>
          x.field?.startsWith('default_voucher_series_per_source_type.') &&
          !Object.hasOwn(posted, x.field.split('.').at(-1)),
      )
      verify(
        'Antal skickade serietyper och avvisade osynliga saknade nycklar',
        [Object.keys(posted).length, missing.length],
        [Object.keys(JSON.parse(cfg('default_voucher_series_per_source_type'))).length, 0],
      )
      await p.reload({ waitUntil: 'domcontentloaded' })
      await manual.waitFor({ timeout: 12000 })
      mark(
        entry('bookkeeping', 54),
        'Klick',
        'Spara manuell serie, jämför efter omladdning',
        [
          initial,
          changed?.status(),
          cfg("default_voucher_series_per_source_type->>'manual'"),
          (await manual.innerText()).trim(),
          await btnSave.isDisabled(),
        ],
        [true, 200, value, value, true],
      )
    })
    await tryView('invoicing', async () => {
      const preview = btn('Förhandsvisa faktura'),
        days = p.locator('#invoice_default_days')
      await days.waitFor({ timeout: 14000 })
      const before = nrows('invoices')
      const pdf = await fire(p, '/api/invoices/preview-pdf', 'POST', () => tap(preview))
      const object = dialog.locator('object[type="application/pdf"]')
      const visible = await seen(object, 6500)
      // Verify bytes separately via the same read-only preview endpoint. Chromium's
      // inline PDF viewer can consume the click response before Playwright reads it.
      const replay =
        pdf?.status() === 200 &&
        (await p.request.post(origin + '/api/invoices/preview-pdf', {
          headers: { origin },
          data: pdf.request().postDataJSON(),
          maxRedirects: 0,
        }))
      const header = !!replay && replay.ok() && (await replay.body()).subarray(0, 5).toString() === '%PDF-'
      const pdfOK = [pdf?.status(), pdf?.headers()['content-type'] === 'application/pdf', header, visible]
      const opened = await seen(dialog)
      await p.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' })
      mark(
        entry('invoicing', 37),
        'Klick',
        'Faktura-PDF utan skapad faktura',
        [opened, ...pdfOK, nrows('invoices') === before],
        [true, 200, true, true, true, true],
      )
      const save = btn('Spara ändringar')
      const setDays = async (n) => {
        await days.fill(String(n))
        const valid = await days.evaluate((el) => el.validity.valid)
        const res = await fire(p, settings, 'PUT', () => tap(save))
        const submitted = res?.request().postDataJSON() ?? {}
        const sent = submitted.invoice_default_days
        if (n > 0) {
          const body = await res?.json()
          const missing = ['account_number', 'clearing_number', 'bank_name', 'invoice_default_notes'].filter(
            (key) =>
              Object.hasOwn(submitted, key) &&
              !sql(
                "select 1 from information_schema.columns where table_schema='public' and table_name='company_settings' and column_name='" +
                  key +
                  "'",
              ),
          )
          verify(
            'Faktureringsformuläret · saknade kolumner och svar som nämner dem',
            [missing.length, missing.some((k) => String(body?.error).includes(k))],
            [0, false],
          )
        }
        await p.reload({ waitUntil: 'domcontentloaded' })
        await days.waitFor({ timeout: 12000 })
        return [
          valid,
          res?.status(),
          sent,
          Number(cfg('invoice_default_days')),
          Number(await days.inputValue()),
        ]
      }
      const positive = small ? 11 : 16
      verify('Positiv betalningsfrist sparas före gränsprovet', await setDays(positive), [
        true,
        200,
        positive,
        positive,
        positive,
      ])
      mark(
        entry('invoicing', 48),
        'Klick',
        'Tillåtna noll dagar · skickat, SQL och omladdat',
        await setDays(0),
        [true, 200, 0, 0, 0],
      )
      for (const [index, pos] of [
        [57, 'footer'],
        [56, 'header'],
      ]) {
        const item = entry('invoicing', index)
        const res = await fire(p, settings, 'PUT', () => tap(btn(item.label)))
        mark(
          item,
          'Klick',
          'Företagsnamn i ' + item.label.toLowerCase() + ' och SQL',
          [
            res?.status(),
            res?.request().postDataJSON().invoice_company_name_position,
            cfg('invoice_company_name_position'),
          ],
          [200, pos, pos],
        )
      }
    })

    for (const s of ['api', 'tax', 'webhooks', 'billing']) {
      await tryView(s, async () => {
        for (const i of section(s)) {
          const b = btn(i.label)
          await inspect(
            i,
            b,
            s === 'billing' || s === 'webhooks' ? 'ingen beställning eller registrering' : 'ingen aktivering',
          )
        }
      })
    }
  }
  try {
    for (const role of ['owner', 'viewer']) {
      const p = await open(role === 'owner' ? actor : viewerName)
      try {
        for (const width of [1440, 390]) await audit(role, width, p)
      } finally {
        await p.context().close()
        const who = role === 'owner' ? owner : viewer
        if (pref(who, 'locale') !== 'sv') {
          const reset = await login(role === 'owner' ? actor : viewerName)
          try {
            await reset.send('/api/user/locale', 'POST', { locale: 'sv' })
          } finally {
            await reset.close()
          }
        }
      }
    }
  } finally {
    await browser.close()
  }
  for (const i of items) if (!done.has(i)) skip(i, 'Reglaget kunde inte bekräftas i läget för provkontot')
  compare('Alla inventerade rader fick egen kontroll', done.size, items.length)
  compare('Roller, aktivt provbolag, inbjudan och verifikationer oförändrade', invariant(), [
    true,
    true,
    2,
    1,
    0,
  ])
  compare(
    'Båda testkontona tillbaka på svenska',
    [pref(owner, 'locale'), pref(viewer, 'locale')],
    ['sv', 'sv'],
  )
})
