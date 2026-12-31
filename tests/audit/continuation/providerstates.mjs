// Test local application behavior without connected providers, and a synthetic subscription.
// offline.mjs is required on the local application.
import { makeK2 } from './k2lab.mjs'
import { suite, sql, origin, uuid } from './suite.mjs'
import { launch } from '../ui/lab.mjs'
if (process.env.AUDIT_JOB_COPY !== 'pgjobs8' || !sql('show data_directory').endsWith('/pgjobs8'))
  throw Error('Use dedicated offline copy')
const { actor, owner, company, where } = await makeK2('labprovider', '556088')
const versions = sql(
  "select pv.id,pp.id from platform_plan_versions pv join platform_price_plans pp on pp.id=pv.plan_id join platform_products pr on pr.id=pp.product_id where pv.status='active' and pp.status='active' and pr.status='active' and pr.product_type='subscription' order by pp.id limit 2",
)
  .split('\n')
  .map((s) => s.split('|').map(uuid))
const [v, plan] = versions[0]
const target = versions[1][0]
const sub = uuid(
  sql(
    "insert into company_subscriptions(company_id,plan_id,plan_version_id,created_by,status,starts_at) values('" +
      company +
      "','" +
      plan +
      "','" +
      v +
      "','" +
      owner +
      "','active',now()) returning id",
  ),
)
const requests = () =>
  Number(
    sql(
      'select count(*) from company_subscription_change_requests where ' +
        where +
        " and subscription_id='" +
        sub +
        "'",
    ),
  )
const day = '2025-02-04'
const path = '/api/currency/rate'
const old = (currency) => path + '?currency=' + currency + '&date=' + day
const rate = (r) => [r.http, r.json?.data?.rate ?? null, r.json?.data?.date ?? null]
await suite(
  'providerstates',
  async ({ check, compare, blocked }) => {
    const post = (name, url, body, extract, exp) => check(name, url, 'POST', body, extract, exp)
    const code = (r) => r.http
    const err = (r) => [r.http, !!r.json?.error]
    await post(
      'Registrera syntetisk lokal felrapport',
      '/api/log',
      { message: 'Lokal kontroll' },
      (r) => [r.http, r.json?.ok],
      [200, true],
    )
    await post(
      'Kort supportfråga avvisas innan leverans',
      '/api/support/contact',
      { subject: 'Test', message: 'Hej' },
      err,
      [400, true],
    )
    await post('Leverantör saknas för kassa', '/api/billing/checkout', { companyId: company, planVersionId: v }, err, [503, true])
    await post('Leverantör saknas för kundportal', '/api/billing/portal', { companyId: company }, err, [503, true])
    const change = '/api/billing/subscription-changes'
    const request = { subscriptionId: sub, requestType: 'change_plan' }
    await post('Planbyte kräver målnivå', change, request, code, 422)
    await post('Samma version ger begripligt avslag', change, { ...request, targetPlanVersionId: v }, err, [
      409,
      true,
    ])
    compare('SQL inga önskemål efter fel', requests(), 0)
    const proposed = { ...request, targetPlanVersionId: target, note: '  Lokal ändring  ' }
    await post('Begär byte till annan aktiv nivå', change, proposed, (r) => [r.http, !!r.json?.requestId], [
      201,
      true,
    ])
    compare(
      'SQL exakt ett öppet önskemål med rätt mål',
      Number(
        sql(
          'select count(*) from company_subscription_change_requests where ' +
            where +
            " and target_plan_version_id='" +
            target +
            "' and status='requested' and customer_note='Lokal ändring'",
        ),
      ),
      1,
    )
    await post('Upprepat byte med samma uppgifter', change, proposed, code, 409)
    await post(
      'Uppsägning med väntande planbyte',
      change,
      { subscriptionId: sub, requestType: 'cancel_subscription' },
      code,
      409,
    )
    compare('Ingen andra begäran', requests(), 1)
    compare(
      'SQL aktuell version och betalaktivitet är oförändrade',
      Number(
        sql(
          'select count(*) from company_subscriptions where ' +
            where +
            " and id='" +
            sub +
            "' and status='active' and plan_version_id='" +
            v +
            "' and cancelled_at is null and external_subscription_id is null",
        ),
      ),
      1,
    )
    for (const route of ['/api/public/company-lookup', '/api/company-registry/lookup']) {
      await post('Felaktigt organisationsnummer stoppas lokalt', route, { organizationNumber: '123' }, err, [
        400,
        true,
      ])
      await post(
        'Reservväg vid saknad registerkoppling',
        route,
        { organizationNumber: '5560760000' },
        (r) => [r.http, r.json?.available, r.json?.found, r.json?.status],
        [200, false, false, 'provider_unavailable'],
      )
    }
    await post(
      'Ofullständigt momsnummer stoppas innan uppslag',
      '/api/vat/validate',
      { vat_number: 'SE' },
      code,
      400,
    )
    await post(
      'Felaktigt landsformat ger förklaring',
      '/api/vat/validate',
      { vat_number: 'XX12345' },
      (r) => [r.http, r.json?.valid, !!r.json?.error],
      [200, false, true],
    )
    await check(
      'Ingen skattekontodifferens före första synkronisering',
      '/api/extensions/skatteverket/skattekonto/drift',
      'GET',
      undefined,
      (r) => [r.http, r.json?.data === null],
      [200, true],
    )
    await check(
      'Kommunlista utan leverantör ska markera att uppgifter saknas',
      '/api/salary/tax-tables/kommuner?year=2026',
      'GET',
      undefined,
      (r) => [r.http, r.json?.data?.kommuner?.length ?? 0, !!r.json?.error],
      [503, 0, true],
    )
    await check('Valutakod utanför urvalet stoppas', old('CHF'), 'GET', undefined, code, 400)
    for (const currency of ['EUR', 'USD', 'GBP', 'NOK', 'DKK']) {
      const r = await check(
        'Historisk ' + currency + ' ska inte få en omärkt reservkurs',
        old(currency),
        'GET',
        undefined,
        rate,
        [502, null, null],
      )
      const data = r?.json?.data
      compare(
        currency + ' ingen omärkt kurs från annat datum',
        !data || data.date === day || !!data.fallback || !!data.source,
        true,
      )
    }
    await check(
      'Ogiltigt kursdatum ska ge valideringsfel',
      path + '?currency=EUR&date=2025-13-40',
      'GET',
      undefined,
      code,
      400,
    )
    const b = await launch()
    try {
      const ctx = await b.newContext({
        locale: 'sv-SE',
        timezoneId: 'Europe/Stockholm',
        viewport: { width: 1440, height: 900 },
        serviceWorkers: 'block',
        reducedMotion: 'reduce',
        proxy: { server: 'http://127.0.0.1:9', bypass: '127.0.0.1' },
      })
      const p = await ctx.newPage()
      let step = 'Öppna formulär'
      try {
        p.setDefaultTimeout(12000)
        await p.goto(origin + '/login?next=/supplier-invoices/new')
        await p.locator('[name=email]').fill(actor + '@audit.example.org')
        await p.locator('[name=password]').fill(process.env.NKPW)
        await p.locator('form button[type=submit]').last().click()
        await p.waitForURL((u) => u.pathname !== '/login', { waitUntil: 'domcontentloaded' })
        if (new URL(p.url()).pathname !== '/supplier-invoices/new')
          await p.goto(origin + '/supplier-invoices/new')
        const date = p.locator('input[name=invoice_date]'),
          field = p.locator('input[name=exchange_rate]')
        step = 'Ange historiskt datum'
        await date.waitFor()
        await p.waitForTimeout(1400)
        await date.fill(day)
        await date.press('Tab')
        await p.waitForTimeout(380)
        step = 'Öppna valutan'
        const currencies = p.getByRole('combobox').filter({ hasText: 'SEK' }).first()
        await currencies.click()
        step = 'Välj EUR'
        const [resp] = await Promise.all([
          p.waitForResponse((r) => r.url().includes(path + '?currency=EUR')),
          p.getByRole('option', { name: 'EUR', exact: true }).click(),
        ])
        await field.waitFor()
        await p.waitForTimeout(500)
        const amount = await field.inputValue()
        compare(
          'Datumet i formuläret når kursanropet',
          [await date.inputValue(), new URL(resp.url()).searchParams.get('date')],
          [day, day],
        )
        const marked = /reservkurs|uppskattad|ungefärlig kurs|ungefärlig växelkurs/i.test(
          await p.locator('body').innerText(),
        )
        compare(
          'Historiskt formulär utan märkt källa, omärkt belopp i fältet',
          marked ? 0 : Number(amount) || 0,
          0,
        )
        step = 'Manuell korrigering'
        await field.fill('12.3546')
        await date.fill('2025-02-06')
        await p.waitForTimeout(420)
        compare('Manuellt ifylld växelkurs bevaras vid datumbyte', Number(await field.inputValue()), 12.3546)
        compare(
          'Inget leverantörsunderlag har sparats',
          Number(sql('select count(*) from supplier_invoices where ' + where)),
          0,
        )
      } catch (e) {
        blocked(step, e.name)
      } finally {
        await ctx.close()
      }
    } finally {
      await b.close()
    }
  },
  actor,
)
