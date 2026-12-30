// Run only against the synthetic lab after basic company setup. No form submissions except local login.
// Each row measures an interaction and its direct outcome, including waits under concurrent load.
// NAV_ONLY=MOB,CMD selects whole groups. NAV_RESUME=1 retains previous completed link tests
// for the same lab run and retries blocked links. Omit both flags for a full, independent run.
// Exits 1 for FAIL or BLOCKED. The TSV deliberately includes unsuccessful checks.
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const origin = 'http://127.0.0.1:3420'
const auth = 'http://127.0.0.1:58431'
if (process.env.NEXT_PUBLIC_SUPABASE_URL !== auth || !process.env.NKPW)
  throw Error('Disposable browser lab required')
const tsv = fileURLToPath(new URL('../results/ui/ui-navigation.tsv', import.meta.url))
mkdirSync(new URL('../results/ui/', import.meta.url), { recursive: true })
const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {})
const results = []
const header = 'ID\tVy\tKontroll\tFörväntat\tUtfall\tStatus\tms'
// Opt in only within the same lab run after an interruption. Fresh runs exercise every group.
const previous =
  process.env.NAV_RESUME === '1' && existsSync(tsv)
    ? readFileSync(tsv, 'utf8')
        .trimEnd()
        .split('\n')
        .filter((line) => line.startsWith('NAV-'))
        .map((line) => line.split('\t'))
    : []
const delay = (n) => new Promise((r) => setTimeout(r, n))
const urlPath = (page) => new URL(page.url()).pathname.replace(/[a-f0-9-]{36}/g, '[id]')
async function setup(mobile = false) {
  // Use the same loopback-only browser proxy as lab.mjs so cached assets stay available.
  const ctx = await browser.newContext({
    proxy: { server: 'http://127.0.0.1:9', bypass: '127.0.0.1' },
    locale: 'sv-SE',
    timezoneId: 'Europe/Stockholm',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    isMobile: mobile,
    hasTouch: mobile,
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(24000)
  page.setDefaultNavigationTimeout(38000)
  return page
}
async function go(page, path) {
  const response = await page.goto(origin + path, { waitUntil: 'domcontentloaded' })
  if (!response?.ok()) throw Error('Page unavailable')
}
async function login(page) {
  const landing = group.startsWith('SET') ? '/customers' : '/salary'
  await go(page, '/login?next=' + landing)
  await page.waitForLoadState('load')
  await delay(800)
  page.on('response', (r) => {
    if (new URL(r.url()).pathname === '/auth/v1/token') console.log(group, 'login HTTP', r.status())
  })
  await page.locator('[name=email]').fill('owner@audit.example.org')
  await page.locator('[name=password]').fill(process.env.NKPW)
  await page.locator('form button[type=submit]').last().click()
  await page.waitForURL((u) => u.pathname !== '/login', { waitUntil: 'commit', timeout: 42000 })
  if (urlPath(page) !== landing) await go(page, landing)
  await page.locator('main h1:visible,main h2:visible').first().waitFor({ timeout: 40000 })
  await page.locator('aside nav a:visible,button[aria-label="Öppna meny"]:visible').first().waitFor()
}
const pass = (ok, yes, no) => ({ ok, actual: ok ? yes : no })
let group
async function test(page, control, expected, fn) {
  const start = performance.now()
  const id =
    'NAV-' + group + '-' + String(results.filter((r) => r.group === group).length + 1).padStart(3, '0')
  const view = urlPath(page) + ' · ' + page.viewportSize().width + ' px'
  if (group === 'PUB' || /^(Ctrl\+K|Sidomeny|Inställningslista|Inställningsmeny) · /.test(control)) {
    const prior = previous.find(
      ([key, , action, wanted, , status]) =>
        key === id && action === control && wanted === expected && status !== 'BLOCKED',
    )
    if (prior) {
      results.push({ group, status: prior[5], values: prior })
      return
    }
  }
  let actual = 'Ej körbar',
    status = 'BLOCKED'
  try {
    const r = await fn()
    actual = r.actual
    status = r.blocked ? 'BLOCKED' : r.ok ? 'PASS' : 'FAIL'
  } catch (e) {
    actual = (e.name === 'TimeoutError' ? 'Tidsgräns' : 'Avbrott') + ' på ' + urlPath(page)
    console.log(id, control, e.name)
  }
  const elapsed = Math.round(performance.now() - start)
  const values = [id, view, control, expected, actual, status, elapsed]
  results.push({ group, status, values })
  if (status !== 'PASS') console.log(id, status, control, actual)
}
function flush() {
  const current = existsSync(tsv) ? readFileSync(tsv, 'utf8').trimEnd().split('\n').slice(1) : []
  const rows = results
    .filter((r) => r.group === group)
    .map(({ values }) =>
      values
        .map((v) =>
          String(v)
            .replace(/[\t\n\r]/g, ' ')
            .replace(/[a-f0-9-]{36}/gi, '[id]')
            .replace(/[\w.+-]+@[\w.-]+/g, '[e-post]')
            .replace(/^[=+@-]/, "'$&"),
        )
        .join('\t'),
    )
  if (
    process.env.NAV_RESUME === '1' &&
    rows.at(-1)?.includes('Miljö för') &&
    current.filter((line) => line.startsWith('NAV-' + group + '-')).length > rows.length
  )
    return
  const all = [...current.filter((line) => !line.startsWith('NAV-' + group + '-')), ...rows].sort()
  if (all.some((line) => /[\w.+-]+@[\w.-]+/.test(line))) throw Error('Unexpected identity')
  writeFileSync(tsv, [header, ...all].join('\n') + '\n')
  console.log(
    group,
    rows.length,
    results.filter((r) => r.group === group && r.status === 'PASS').length + ' PASS',
  )
}
async function publicSite(page) {
  const intents = {
    'year-end': 'Bokslut',
    'automated-bookkeeping': 'Automatisk bokföring',
    auto: 'Automatisk bokföring',
    year_end: 'Bokslut',
    bankgiro: 'Bankgiro/Autogiro',
    agency: 'Byrånamn',
    'all-in-one': 'Automatisk bokföring',
  }
  for (const source of [
    '/',
    '/priser',
    '/bokforing',
    '/bokslut',
    '/bankgiro',
    '/byra',
    '/om-oss',
    '/kontakt',
    '/boka-demo',
  ]) {
    await go(page, source)
    for (const scope of source === '/' ? ['header', 'main', 'footer'] : ['main']) {
      const selector = scope + ' a[href^="/"]:visible'
      const links = await page.locator(selector).evaluateAll((els) =>
        els.map((e) => ({
          label: e.getAttribute('aria-label') || e.innerText.replace(/\s+/g, ' ').trim().slice(0, 60),
          href: e.getAttribute('href'),
          plan: e.closest('article')?.querySelector('h2')?.innerText,
        })),
      )
      for (const [index, { label, href, plan }] of links.entries()) {
        if (urlPath(page) !== source) await go(page, source)
        const target = new URL(href, origin)
        if (target.origin !== origin) continue
        const intent = target.searchParams.get('intent')
        const work = target.searchParams.get('workspace')
        const form = target.searchParams.get('legal_form')
        const expected = /Boka .*demo/i.test(label)
          ? '/boka-demo'
          : target.pathname === '/register'
            ? plan || intents[intent] || 'Registrering'
            : target.pathname
        await test(page, scope + ' ' + (index + 1) + ' · ' + label, expected, async () => {
          await page.locator(selector).nth(index).click()
          const path = target.pathname
          await page
            .waitForURL((u) => u.pathname === path, { timeout: 8500, waitUntil: 'commit' })
            .catch(() => {})
          if (urlPath(page) !== path) return pass(false, '', urlPath(page))
          if (path === '/register') {
            await page.locator('form input[type="checkbox"]').waitFor()
            const params = new URL(page.url()).searchParams
            const matchesUrl = [...target.searchParams.entries()].every(([k, v]) => params.get(k) === v)
            if (!matchesUrl) return pass(false, '', 'Registreringsval saknas i adressen')
            if (/Boka .*demo/i.test(label)) {
              const agency = await page.getByLabel('Byrånamn', { exact: true }).isVisible()
              return pass(
                false,
                '',
                agency ? 'Byråregistrering i stället för demo' : 'Registrering i stället för demo',
              )
            }
            if (plan && target.searchParams.has('plan_version_id')) {
              const labelForPlan = page.getByText('Vald plan:', { exact: false }).first()
              await labelForPlan.waitFor({ timeout: 4000 }).catch(() => {})
              const text = await page.locator('form').innerText()
              const named = text.includes('Vald plan:') && text.includes(plan)
              const workspace = await page
                .getByLabel(work === 'agency' ? 'Byrånamn' : 'Företagsnamn', { exact: true })
                .isVisible()
              const formSet =
                !form ||
                (await page
                  .getByLabel(
                    form === 'enskild_firma' ? 'Person- eller organisationsnummer' : 'Organisationsnummer',
                    { exact: true },
                  )
                  .isVisible())
              return pass(
                named && workspace && formSet,
                'Rätt plan, arbetsyta och företagsform',
                !named ? 'Planen visas inte' : !workspace ? 'Fel arbetsyta' : 'Fel företagsform',
              )
            }
            const text = await page.locator('form').innerText()
            const flag = intents[intent]
            const ok = flag ? text.includes(flag) : text.includes('Förnamn')
            return pass(ok, 'Registrering med ' + expected, 'Saknat val i formuläret')
          }
          if (path === '/login')
            return pass(
              (await page.locator('[name=email]').isVisible()) &&
                (await page.locator('[name=password]').isVisible()),
              'Inloggningsfält',
              'Fält saknas',
            )
          const h = page.locator('h1:visible').first()
          await h.waitFor({ timeout: 2500 }).catch(() => {})
          const body = await page.locator('body').innerText()
          const text = await h.innerText({ timeout: 500 }).catch(() => '')
          const ok =
            !!text && !/sidan hittades inte|application error|något gick fel|404/i.test(body.slice(0, 280))
          return pass(ok, path + ' med sidrubrik', path + ' utan säker sidrubrik')
        })
      }
      if (urlPath(page) !== source) await go(page, source)
    }
  }
}
async function waitPath(page, path) {
  await page.waitForURL((u) => u.pathname === path, { timeout: 26000, waitUntil: 'commit' }).catch(() => {})
  if (urlPath(page) !== path) return { ok: false, actual: 'Målsida ' + urlPath(page) }
  if (path === '/settings/billing') {
    const bill = page.getByRole('heading', { name: 'Bankgiro och Autogiro', exact: true })
    const modal = page.getByRole('dialog', { name: 'Inställningar' })
    await bill.or(modal).first().waitFor({ timeout: 13500 })
    const inCompany = modal.getByText('Företagsnamn', { exact: false }).first()
    if (await modal.isVisible()) await inCompany.waitFor({ timeout: 6000 }).catch(() => {})
    const actual = (await inCompany.isVisible())
      ? 'Företagsformulär i inställningsdialogen'
      : (await modal.isVisible())
        ? 'Inställningsdialog'
        : 'Ingen synlig Bankgiro-sektion'
    return pass((await bill.isVisible()) && !(await modal.isVisible()), 'Bankgiro och Autogiro visas', actual)
  }
  if (path === '/settings') {
    const dialog = page.getByRole('dialog', { name: 'Inställningar' })
    await dialog.waitFor({ timeout: 4000 }).catch(() => {})
    return pass(await dialog.isVisible(), 'Inställningsdialog', 'Ingen inställningsdialog')
  }
  if (path === '/customers') {
    const ready = page.locator('main button[aria-haspopup=dialog]:visible').first()
    await ready.waitFor({ timeout: 24000 })
    return pass(true, 'Kundvyn med dialogknapp synlig', '')
  }
  const h = page.locator('main h1:visible,main h2:visible').first()
  await h.waitFor({ timeout: path === '/app' ? 115000 : 15000 }).catch(() => {})
  const main = page.locator('main').first()
  await page
    .waitForFunction(() => document.querySelector('main')?.innerText.trim().length >= 20, null, {
      timeout: 8500,
    })
    .catch(() => {})
  const body = (await main.innerText({ timeout: 1100 }).catch(() => '')).trim()
  if (
    new RegExp('sidan hittades inte|application error|något gick fel|internt serverfel', 'i').test(
      body.slice(0, 320),
    )
  )
    return pass(false, '', 'Felsida på ' + urlPath(page))
  if (!body || body.length < 20) return { actual: 'Innehåll saknas på ' + urlPath(page), blocked: true }
  return pass(true, path + ' med synligt innehåll', '')
}
async function sidebar(page) {
  const mobile = group === 'MOB'
  const opener = page.getByRole('button', { name: 'Öppna meny' })
  const sidebar = page
    .locator('aside:visible')
    .filter({ has: page.locator('nav > section') })
    .first()
  const icon = sidebar.getByRole('button', { name: 'Stäng meny' })
  const links = sidebar.locator('nav a')
  const open = async () => {
    if (await sidebar.isVisible()) return
    await opener.click()
    await links.first().waitFor()
  }
  if (mobile) {
    await test(page, 'Öppna meny', 'Sidomeny visas', async () => {
      await open()
      return pass(await sidebar.isVisible(), 'Meny öppen', 'Meny dold')
    })
    await test(page, 'Fokus efter öppning', 'Fokus i öppen meny', async () =>
      pass(
        await sidebar.evaluate((e) => e.contains(document.activeElement)),
        'Fokus i menyn',
        'Fokus utanför menyn',
      ),
    )
    await test(page, 'Escape', 'Överliggande meny stängs', async () => {
      await page.keyboard.press('Escape')
      await delay(400)
      return pass(!(await sidebar.isVisible()), 'Meny stängd', 'Meny kvar')
    })
    await open()
    await test(page, 'Tryck på skuggan utanför menyn', 'Meny stängs', async () => {
      const b = await sidebar.boundingBox()
      if (b.x + b.width >= page.viewportSize().width)
        return { blocked: true, actual: 'Ingen yta utanför menyn' }
      await page.touchscreen.tap(Math.round((b.x + b.width + page.viewportSize().width) / 2), 420)
      await delay(350)
      return pass(!(await sidebar.isVisible()), 'Meny stängd', 'Meny kvar')
    })
    await open()
    await test(page, 'Stäng med kryss', 'Stängd, fokus på menyknapp', async () => {
      await icon.click()
      await delay(300)
      return pass(
        !(await sidebar.isVisible()) && (await opener.evaluate((e) => e === document.activeElement)),
        'Stängd och fokus tillbaka',
        (await sidebar.isVisible()) ? 'Meny kvar' : 'Stängd utan återställt fokus',
      )
    })
    await test(page, 'Öppna med Enter och tryck Tab', 'Fokus flyttas inom appens meny', async () => {
      await opener.focus()
      await page.keyboard.press('Enter')
      await sidebar.waitFor()
      await page.keyboard.press('Tab')
      const inside = await sidebar.evaluate((e) => e.contains(document.activeElement))
      const backdrop = await page.evaluate(
        () => document.activeElement.getAttribute('aria-label') === 'Stäng meny',
      )
      return pass(inside || backdrop, 'Fokus på menykontroll', 'Fokus bakom menyn')
    })
    await test(
      page,
      'Fortsätt tabba förbi sista menyalternativet',
      'Fokus bakom spärren undviks',
      async () => {
        await sidebar.getByRole('button', { name: 'Logga ut' }).focus()
        await page.keyboard.press('Tab')
        const inside = await sidebar.evaluate((e) => e.contains(document.activeElement))
        const background = await page.evaluate(() => !!document.activeElement.closest('main'))
        return pass(inside || !background, 'Ingen träff i huvudvyn', 'Tangentbordet når huvudvyn bakom menyn')
      },
    )
  }
  if (mobile) await open()
  const menu = await links.evaluateAll((els) =>
    els.map((e) => ({
      label: e.innerText.replace(/\s+/g, ' ').replace(/ \d+$/, '').trim(),
      href: e.getAttribute('href'),
    })),
  )
  if (!menu.length) throw Error('Missing sidebar')
  for (const { label, href } of menu) {
    const path = new URL(href, origin).pathname
    if (mobile) await open()
    await test(page, 'Sidomeny · ' + label, path + (mobile ? ' och stängd meny' : ''), async () => {
      const item = links.filter({ hasText: label.split(' AKTIVERA')[0] }).first()
      const actualHref = await item.getAttribute('href')
      if (actualHref !== href) return { blocked: true, actual: 'Menyval har ändrats' }
      if (mobile) await item.tap()
      else await item.click()
      const out = await waitPath(page, path)
      if (out.ok && mobile && (await sidebar.isVisible())) return pass(false, '', 'Navigerat men menyn kvar')
      return out
    })
    if (urlPath(page).startsWith('/settings')) {
      const dlg = page.getByRole('dialog').first()
      if (await dlg.isVisible()) {
        await page.keyboard.press('Escape')
        await dlg.waitFor({ state: 'hidden', timeout: 26000 }).catch(() => {})
      }
      await delay(550)
      if (urlPath(page).startsWith('/settings')) await go(page, '/salary')
    }
    if ((!mobile && !(await sidebar.isVisible())) || (mobile && !(await opener.isVisible())))
      await go(page, '/salary')
  }
}
const paletteCommands = [
  ['Ny faktura', '/invoices/new'],
  ['Boka transaktion', '/transactions'],
  ['Lägg till kund', '/customers'],
  ['Skapa leverantörsfaktura', '/supplier-invoices/new'],
  ['Visa resultaträkning', '/reports/income-statement'],
  ['Kunder', '/customers'],
  ['Leverantörer', '/suppliers'],
  ['Leverantörsfakturor', '/supplier-invoices'],
  ['Bokföring', '/bookkeeping'],
  ['Anläggningstillgångar', '/assets'],
  ['Rapporter', '/reports'],
  ['Visa rapport: Resultatrapport', '/reports/resultatrapport'],
  ['Visa rapport: Balansrapport', '/reports/balansrapport'],
  ['Visa rapport: Saldobalans', '/reports/trial-balance'],
  ['Visa rapport: Momsdeklaration', '/reports/vat-declaration'],
  ['Visa rapport: Huvudbok', '/reports/huvudbok'],
  ['Visa rapport: Kundreskontra', '/reports/kundreskontra'],
  ['Importera', '/import'],
  ['Granskning', '/pending'],
  ['Löner', '/salary'],
  ['Anställda', '/salary/employees'],
  ['Dokumentinkorg', '/e/general/invoice-inbox'],
  ['Nyckeltal', '/kpi'],
  ['Hjälp', '/help'],
  ['Inställningar', '/settings'],
]
async function commands(page) {
  const dialog = page.getByRole('dialog', { name: 'Snabbkommandon' })
  const input = dialog.getByRole('textbox')
  const active = dialog.locator('[role=option][aria-selected=true]')
  const open = async () => {
    if (!(await dialog.isVisible())) await page.keyboard.press('Control+k')
    await input.waitFor()
    await delay(150)
  }
  await test(page, 'Ctrl+K', 'Sökfältet har fokus', async () => {
    await open()
    return pass(await input.evaluate((e) => e === document.activeElement), 'Sökfältet aktivt', 'Fokus saknas')
  })
  await test(page, 'Sökord på engelska', 'Sök på ledger ger Huvudbok', async () => {
    await input.fill('ledger')
    return pass(
      await dialog.getByText('Visa rapport: Huvudbok', { exact: true }).isVisible(),
      'Huvudbok',
      'Huvudbok saknas',
    )
  })
  await test(page, 'Piltangenter ned och upp', 'Valet ändras och återgår', async () => {
    await input.fill('')
    const a = await active.innerText()
    await page.keyboard.press('ArrowDown')
    const b = await active.innerText()
    await page.keyboard.press('ArrowUp')
    return pass(a !== b && (await active.innerText()) === a, 'Val återställt', 'Fel markering')
  })
  await test(
    page,
    'Piltangenter till sista alternativet',
    'Aktivt alternativ inom synlig lista',
    async () => {
      for (let i = 0; i < 14; i++) await page.keyboard.press('ArrowDown')
      const visible = await active.evaluate((e) => {
        const rect = e.getBoundingClientRect(),
          box = e.closest('[role=listbox]').getBoundingClientRect()
        return rect.top >= box.top - 1 && rect.bottom <= box.bottom + 1
      })
      return pass(visible, 'Sista alternativet synligt', 'Markerad rad hamnar utanför listans synliga del')
    },
  )
  await test(
    page,
    'DOM-koppling för aktivt val',
    'Aktivt alternativ får fokus eller anges från sökfält',
    async () => {
      const associated = await active.evaluate(
        (e) =>
          e === document.activeElement ||
          (!!e.id && document.activeElement.getAttribute('aria-activedescendant') === e.id),
      )
      return pass(associated, 'Aktivt val kopplat', 'Ingen fokus- eller id-koppling till vald rad')
    },
  )
  await test(page, 'Okänd sökning', 'Anna-förslag utan sändning', async () => {
    await input.fill('LABZZZ')
    return pass((await active.innerText()).includes('Fråga Anna'), 'Anna-förslag', 'Inget reservval')
  })
  await test(page, 'Escape och Ctrl+K', 'Tomt fält och översta valet', async () => {
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    await open()
    return pass(
      (await input.inputValue()) === '' && (await active.innerText()).startsWith('Ny faktura'),
      'Sökning återställd',
      'Kvarvarande sökning',
    )
  })
  for (const [label, path] of paletteCommands) {
    await test(
      page,
      'Ctrl+K · ' + label,
      path + (label === 'Lägg till kund' ? ' med formulär' : ''),
      async () => {
        await open()
        await input.fill(label)
        const row = dialog
          .getByText(label, { exact: true })
          .and(dialog.locator('[role=option] > span:first-of-type'))
        await row.waitFor()
        if ((await active.locator('span:first-of-type').first().innerText()) === label)
          await input.press('Enter')
        else await row.click()
        await dialog.waitFor({ state: 'hidden' })
        if (label === 'Visa resultaträkning') {
          await page.waitForURL((u) => u.pathname.startsWith('/reports'), { timeout: 17000 })
          await delay(800)
          if (urlPath(page) === '/reports')
            return pass(false, '', 'Rapportbiblioteket, ingen vald resultaträkning')
        }
        const result = await waitPath(page, path)
        if (result.ok && label === 'Lägg till kund') {
          const form = page.locator('[role=dialog]:visible').first()
          await form.waitFor({ timeout: 1600 }).catch(() => {})
          return pass(await form.isVisible(), 'Kundformulär', 'Endast kundlistan, stängt formulär')
        }
        return result
      },
    )
    if (urlPath(page).startsWith('/login')) break
    if (await dialog.isVisible()) await page.keyboard.press('Escape')
    if (!(await page.locator('aside nav a:visible').count()) && !urlPath(page).startsWith('/settings'))
      await go(page, '/salary')
  }
}

// Main
const groups = {
  PUB: publicSite,
  PUBM: publicMobile,
  MOB: sidebar,
  CMD: commands,
  BILL: billing,
  DESK: sidebar,
  SET: settings,
  SETM: settings,
}
try {
  for (const [key, fn] of Object.entries(groups)) {
    if (process.env.NAV_ONLY && !process.env.NAV_ONLY.split(',').includes(key)) continue
    group = key
    const page = await setup(['MOB', 'PUBM', 'SETM'].includes(key))
    try {
      if (!key.startsWith('PUB')) await login(page)
      await fn(page)
    } catch (e) {
      await test(page, 'Miljö för ' + key, 'Tillgänglig', async () => {
        throw e
      })
    } finally {
      flush()
      await page.context().close()
    }
  }
} finally {
  await browser.close()
}
if (results.some((r) => r.status !== 'PASS')) process.exitCode = 1

async function settings(page) {
  const mobile = group === 'SETM'
  const cases = [
    ['Konto', 'account', 'Utseende'],
    ['Företag', 'company', 'Företagsnamn'],
    ['Bokföring', 'bookkeeping', 'Bokföringsmetod'],
    ['Skatt', 'tax', 'Skatt & moms'],
    ['Löner', 'salary', 'Löneinställningar'],
    ['Fakturering', 'invoicing', 'Fakturainställningar'],
    ['Mallar', 'templates', 'Bokföringsmallar'],
    ['Bank (PSD2)', 'banking', 'bank'],
    ['Automation', 'automation', 'Trösklar och gränser'],
    ['API', 'api', 'API-nycklar'],
    ['Webhooks', 'webhooks', 'Registrerade webhooks'],
    ['BankID', 'bankid', 'BankID-verifierade samtycken'],
    ['Integrationer', 'integrations', 'Bankkoppling (PSD2)'],
  ]
  const dialog = page.getByRole('dialog', { name: 'Inställningar' })
  const opener = dialog.getByRole('combobox', { name: 'Inställningar' })
  const menu = dialog.getByRole('navigation', { name: 'Inställningar' })
  const before = urlPath(page)
  const heading = await page.locator('main h1:visible,main h2:visible').first().innerText()
  await test(page, 'Ctrl+,', 'Öppna inställningar ovanpå kundlistan', async () => {
    await page.keyboard.press('Control+Comma')
    await dialog.waitFor({ timeout: 26000 })
    const under = await page.locator('main').getByText(heading, { exact: true }).count()
    return pass(
      urlPath(page) === '/settings' && under > 0,
      'Dialog öppen, kundlistan kvar',
      'Bakgrund eller adress avviker',
    )
  })
  const errors = new Set()
  page.on('response', (resp) => {
    const u = new URL(resp.url())
    if (resp.status() >= 400 && [auth, origin].includes(u.origin))
      errors.add(resp.status() + ' ' + u.pathname.replace(/[a-f0-9-]{36}/g, '[id]'))
  })
  for (const [label, key, content] of cases) {
    const path = '/settings/' + key
    errors.clear()
    if (!(await dialog.isVisible())) await page.keyboard.press('Control+Comma')
    await test(
      page,
      (mobile ? 'Inställningslista' : 'Inställningsmeny') + ' · ' + label,
      path + ' visar ' + content,
      async () => {
        if (mobile) {
          await opener.tap()
          await page.getByRole('option', { name: label, exact: true }).tap()
        } else await menu.getByRole('button', { name: label, exact: true }).click()
        await page
          .waitForURL((u) => u.pathname === path, { waitUntil: 'commit', timeout: 26000 })
          .catch(() => {})
        if (urlPath(page) !== path) return pass(false, '', 'Målsida ' + urlPath(page))
        const active = mobile ? opener : menu.locator('button[aria-current=page]')
        const selection = await active.innerText()
        const marker = dialog.getByText(content, { exact: false }).filter({ visible: true }).last()
        await marker.waitFor({ timeout: 12000 }).catch(() => {})
        await delay(250)
        const loaded = await marker.isVisible()
        const ok = selection.trim() === label && loaded
        const overflow = await dialog.evaluate(
          (e) => e.getBoundingClientRect().left < -1 || e.getBoundingClientRect().right > innerWidth + 1,
        )
        const shown = ok
          ? overflow
            ? 'Sektion visas men dialog utanför skärmen'
            : 'Vald sektion och innehåll'
          : !loaded
            ? 'Sektionens innehåll saknas'
            : 'Fel aktiv menyrad'
        return {
          ok: ok && !overflow,
          actual: shown + (errors.size ? ' · ' + [...errors].slice(0, 3).join(', ') : ''),
        }
      },
    )
  }
  await test(page, 'Escape efter byte av sektion', before + ' utan inställningsdialog', async () => {
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden', timeout: 6000 }).catch(() => {})
    return pass(
      urlPath(page) === before && !(await dialog.isVisible()),
      'Tillbaka på kundlistan',
      'Kvar på ' + urlPath(page),
    )
  })
}
async function publicMobile(page) {
  await go(page, '/')
  for (const [name, selector] of [
    ['Inloggning i sidhuvud', 'header a[href="/login"]:visible'],
    ['Produktmeny eller menyknapp i sidhuvud', 'header nav:visible, header button:visible'],
  ]) {
    await test(page, name, 'Kontroll åtkomlig på mobil', async () =>
      pass((await page.locator(selector).count()) > 0, 'Synlig', 'Dold på 390 px utan menyknapp'),
    )
  }
  await test(page, 'Starta i sidhuvudet', 'Öppna registrering för automatisk bokföring', async () => {
    await page.locator('header a[href*="/register"]').tap()
    await page.getByText('Automatisk bokföring', { exact: true }).first().waitFor()
    return pass(urlPath(page) === '/register', 'Rätt val visas', 'Fel mål')
  })
  await go(page, '/')
  await test(page, 'Logga in i sidfoten', 'Visa inloggningsformulär', async () => {
    await page.locator('footer a[href="/login"]').tap()
    await page.locator('[name=email]').waitFor()
    return pass(
      urlPath(page) === '/login' && (await page.locator('[name=password]').isVisible()),
      'Inloggningsformulär',
      'Inloggning saknas',
    )
  })
  await test(page, 'Tangentbord i inloggningen', 'Tab går via Glömt lösenord till lösenord', async () => {
    await page.locator('[name=email]').focus()
    await page.keyboard.press('Tab')
    const forgot = await page
      .locator('a[href^="/forgot-password"]')
      .first()
      .evaluate((node) => node === document.activeElement)
    await page.keyboard.press('Tab')
    return pass(
      forgot && (await page.locator('[name=password]').evaluate((node) => node === document.activeElement)),
      'Lösenord i fokus',
      'Annat element i fokus',
    )
  })
  await test(page, 'Glömt lösenord', 'Återställningsformulär utan utskick', async () => {
    await page.locator('a[href^="/forgot-password"]').first().tap()
    await page.waitForURL((u) => u.pathname === '/forgot-password', { waitUntil: 'commit' })
    await page.locator('form input[type=email]').first().waitFor()
    return pass(urlPath(page) === '/forgot-password', 'Formulär utan utskick', 'Fel mål')
  })
}
async function billing(page) {
  const link = page.locator('aside nav a[href^="/settings/billing"]:visible').first()
  const href = await link.getAttribute('href')
  if (!href?.startsWith('/settings/billing?')) throw Error('Missing activation link')
  await test(page, 'Bankgiro · Aktivera', 'Bankgiro och Autogiro i abonnemangsvyn', async () => {
    await link.click()
    return waitPath(page, '/settings/billing')
  })
  await test(page, 'Ladda om samma adress', 'Bankgiro och Autogiro i abonnemangsvyn', async () => {
    await page.reload({ waitUntil: 'domcontentloaded' })
    return waitPath(page, '/settings/billing')
  })
}
