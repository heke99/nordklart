import { origin, launch, sql, write } from './lab.mjs'
// A disposable consultant from extended/consultants. Only the active lab workspace changes.
const browser = await launch()
const account = 'labconsultant249@audit.example.org'
const active = () =>
  sql(
    "select c.name from public.user_preferences p join auth.users u on u.id=p.user_id join companies c on c.id=p.active_company_id where u.email='" +
      account +
      "'",
  )
const rows = []
async function record(name, expected, fn) {
  const start = performance.now()
  let actual, state
  try {
    actual = await fn()
    state = JSON.stringify(expected) === JSON.stringify(actual) ? 'PASS' : 'FAIL'
  } catch (e) {
    actual = e.name
    state = 'BLOCKED'
  }
  rows.push({
    view: '/agency/clients',
    name,
    expected,
    actual,
    state,
    ms: Math.round(performance.now() - start),
  })
  write('agency', rows)
  console.log(name, state, actual)
  return state === 'PASS'
}
try {
  const ctx = await browser.newContext({
    locale: 'sv-SE',
    timezoneId: 'Europe/Stockholm',
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
    proxy: { server: 'http://127.0.0.1:9', bypass: '127.0.0.1' },
  })
  const page = await ctx.newPage()
  ctx.setDefaultTimeout(28000)
  ctx.setDefaultNavigationTimeout(65000)
  const route = origin + '/agency/clients'
  const list = page.locator('main tbody tr')
  const shown = async (p, name) =>
    p
      .locator('button:visible')
      .filter({ hasText: name })
      .first()
      .waitFor({ timeout: 22000 })
      .then(
        () => true,
        () => false,
      )
  const start = await record('Konsult öppnar kundlistan', [100, 100], async () => {
    await page.goto(origin + '/login?next=/agency/clients')
    await page.locator('[name=email]').fill(account)
    await page.locator('[name=password]').fill(process.env.NKPW)
    await page.locator('form button[type=submit]').last().click()
    await page.waitForURL((u) => u.pathname !== '/login', { waitUntil: 'domcontentloaded' })
    if (page.url() !== route) await page.goto(route)
    await list.first().waitFor()
    return [await list.count(), await list.getByRole('button', { name: 'Öppna', exact: true }).count()]
  })
  if (start) {
    let second
    for (const n of [99, 98, 99]) {
      const name = 'Testkund ' + n
      const ok = await record(
        'Öppna kundbolag ' + n + ', kontrollera vy och aktivt bolag i SQL',
        ['/app', true, true],
        async () => {
          if (page.url() !== route) await page.goto(route, { waitUntil: 'domcontentloaded' })
          const open = list
            .filter({ has: page.getByText(name, { exact: true }) })
            .getByRole('button', { name: 'Öppna' })
          await open.click()
          await page.waitForURL((u) => u.pathname === '/app', { waitUntil: 'domcontentloaded' })
          return [new URL(page.url()).pathname, await shown(page, name), active() === name]
        },
      )
      if (!ok) break
      if (second) {
        await record('Kontrollera andra fliken efter byte till ' + n, true, () => shown(second, name))
      } else {
        second = await ctx.newPage()
        await record('Öppna i ytterligare flik', true, async () => {
          await second.goto(origin + '/app', { waitUntil: 'domcontentloaded' })
          return shown(second, name)
        })
      }
      await record('Ladda om efter byte till ' + n, [true, true], async () => {
        await page.reload({ waitUntil: 'domcontentloaded' })
        return [await shown(page, name), active() === name]
      })
    }
  }
} finally {
  await browser.close()
}
if (rows.some((r) => r.state !== 'PASS')) process.exitCode = 1
