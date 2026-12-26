import { suite, sql, origin, uuid } from './suite.mjs'
import { launch, context } from '../ui/lab.mjs'
import { randomUUID } from 'node:crypto'
const versions = JSON.parse(
  sql(
    'select json_agg(t) from (select plan_version_id,plan_code,public_name,audience_type,monthly_price_ex_vat,currency,billing_interval,price_from_label from public_price_plans_v order by 2) t',
  ),
)
const prices = '/api/public/price-plan'
const format = (s) => s.replace(/\s/g, '')
const publicRead = async (path) => {
  const start = performance.now()
  const r = await fetch(origin + path, { redirect: 'manual' })
  return { http: r.status, json: await r.json(), ms: Math.round(performance.now() - start) }
}
await suite('prices', async ({ check, compare, blocked }) => {
  compare(
    'SQL tre företagsplaner och tre byråplaner',
    ['company', 'agency'].map((type) => versions.filter((x) => x.audience_type === type).length),
    [3, 3],
  )
  await check('Prisuppslag utan version', prices, 'GET', undefined, (r) => r.http, 400, publicRead)
  await check(
    'Prisuppslag för ej längre tillgänglig version',
    prices + '?plan_version_id=' + randomUUID(),
    'GET',
    undefined,
    (r) => r.http,
    404,
    publicRead,
  )
  for (const x of versions) {
    const url = prices + '?plan_version_id=' + uuid(x.plan_version_id)
    await check(
      x.public_name + ' pris mot offentlig katalog',
      url,
      'GET',
      undefined,
      (r) => {
        const d = r.json?.data
        return [
          r.http,
          d?.planVersionId === x.plan_version_id,
          d?.planCode,
          d?.name,
          d?.priceExVat,
          d?.currency,
          d?.billingInterval,
          d?.audienceType,
          d?.priceLabel,
        ]
      },
      [
        200,
        true,
        x.plan_code,
        x.public_name,
        x.monthly_price_ex_vat,
        x.currency,
        x.billing_interval,
        x.audience_type,
        x.price_from_label,
      ],
      publicRead,
    )
  }
  const browser = await launch()
  try {
    for (const width of [1440, 390]) {
      const ctx = await context(browser, 'public', width)
      const p = await ctx.newPage()
      let draft = null
      // Stop before signup. Observe the actual outgoing browser selection, not a server response.
      await p.route('**/api/auth/signup-draft', async (route) => {
        const d = route.request().postDataJSON()
        draft = { kind: d.workspaceType, code: d.selectedPlanCode, version: d.selectedPlanVersionId }
        await route.fulfill({ status: 503, json: { error: 'Simulerat lokalt avbrott' } })
      })
      await p.route('**/api/public/company-lookup*', (r) => r.abort())
      const form = p.locator('form')
      const choose = (t) => form.getByRole('button', { name: new RegExp('^' + t) }).click()
      const heading = (type) => (type === 'company' ? 'Företagsform' : 'Byråns juridiska form')
      for (const x of versions) {
        const label = width + ' ' + x.public_name
        try {
          await p.goto(origin + '/priser')
          const links = p.locator('article a[href*=plan_version_id]')
          const card = p
            .locator('article')
            .filter({ has: p.getByRole('heading', { name: x.public_name, exact: true }) })
          const a = card.locator('a[href*=plan_version_id]')
          await a.waitFor({ timeout: 5000 })
          const url = new URL(await a.getAttribute('href'), origin)
          compare(
            label + ' kort, rätt månadspris och antal planer',
            [
              await card.count(),
              format(await card.innerText()).includes(x.monthly_price_ex_vat + 'kr/mån'),
              await links.count(),
            ],
            [1, true, versions.length],
          )
          compare(
            label + ' länk till rätt version och arbetsyta',
            [
              url.origin === origin,
              url.pathname,
              url.searchParams.get('workspace'),
              url.searchParams.get('plan'),
              url.searchParams.get('plan_version_id') === x.plan_version_id,
            ],
            [true, '/register', x.audience_type, x.plan_code, true],
          )
          if (url.origin !== origin) throw Error('Local registration only')
          await a.click()
          await form.getByText(x.public_name, { exact: true }).waitFor({ timeout: 6000 })
          compare(
            label + ' rätt förval, plan och pris i formuläret',
            [
              await form.getByText(heading(x.audience_type), { exact: true }).isVisible(),
              format(await form.innerText()).includes(format(x.price_from_label)),
            ],
            [true, true],
          )
          compare(
            label + ' ingen horisontell skroll',
            await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            true,
          )
          if (x.plan_code.endsWith('_start')) {
            const next = x.audience_type === 'company' ? 'agency' : 'company'
            await choose(next === 'agency' ? 'Redovisningsbyrå' : 'Företag')
            await form.getByText(heading(next), { exact: true }).waitFor()
            compare(
              label + ' gammalt prisval försvinner vid byte av målgrupp',
              await form.getByText(x.public_name, { exact: true }).isVisible(),
              false,
            )
            compare(
              label + ' valt arbetsläge är maskinläsbart',
              (await form.locator('button[aria-pressed=true],button[aria-checked=true]').count()) > 0,
              true,
            )
            await choose('Enskild firma')
            for (const [ac, value] of [
              ['given-name', 'Test'],
              ['family-name', 'Lab'],
              ['organization', 'Testbolag'],
            ])
              await form.locator('input[autocomplete=' + ac + ']').fill(value)
            const email = 'plan' + randomUUID().slice(0, 8) + '@audit.example.org'
            for (const el of await form.locator('input[type=email]').all()) await el.fill(email)
            await form.getByRole('checkbox').check()
            draft = null
            await form.getByRole('button', { name: 'Fortsätt' }).click()
            for (let i = 0; i < 20 && !draft; i++) await p.waitForTimeout(100)
            compare(
              label + ' inkompatibelt val följer inte med vid Fortsätt',
              !draft ||
                (draft.kind === next && draft.code !== x.plan_code && draft.version !== x.plan_version_id),
              true,
            )
            if (draft)
              compare(
                label + ' begäran i webbläsaren efter bytet',
                [draft.kind, draft.code === x.plan_code, draft.version === x.plan_version_id],
                [next, false, false],
              )
            compare(
              label + ' ingen registrering skapades i SQL',
              Number(sql(`select count(*) from auth.users where email='${email}'`)),
              0,
            )
          }
          await p.goBack()
          await p.locator('article a[href*=plan_version_id]').first().waitFor({ timeout: 4500 })
          compare(label + ' Tillbaka till priskorten', new URL(p.url()).pathname, '/priser')
        } catch (e) {
          blocked(label + ' gå till registrering och tillbaka', e.name)
          console.log(
            e.stack
              .split('\n')
              .filter((l) => l.includes('prices.mjs:'))
              .map((l) => l.split('prices.mjs:').pop()),
          )
        }
      }
      await ctx.close()
    }
  } finally {
    await browser.close()
  }
})
