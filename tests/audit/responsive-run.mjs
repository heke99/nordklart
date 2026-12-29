import assert from 'node:assert/strict'
import { chromium } from 'playwright'
const long = 'LångtFöretagsnamn'.repeat(7)
const row = {
  account_number: '1930',
  account_name: 'Företagskonto',
  account_class: 1,
  opening_debit: 100,
  opening_credit: 0,
  period_debit: 0,
  period_credit: 0,
  closing_debit: 100,
  closing_credit: 0,
  current_period: 100,
}
function fixture(path) {
  if (path.endsWith('/faq'))
    return { enabled: true, indexed_entries: 17, expected_entries: 17, db_seeded: true }
  if (path.includes('/articles/'))
    return {
      id: 'demo',
      type: 'vara',
      name: long,
      article_number: '001',
      unit: 'st',
      active: true,
      price_excl_vat: 100,
      vat_rate: 25,
    }
  if (path.endsWith('/chain'))
    return {
      entry: {
        id: 'demo',
        description: long,
        entry_date: '2025-11-30',
        voucher_series: 'A',
        voucher_number: 103,
        status: 'posted',
        source_type: 'manual',
        lines: [],
      },
      chain: [],
      is_last_in_series: true,
    }
  if (path.endsWith('/employees'))
    return [
      {
        id: 'demo',
        first_name: 'Anna',
        last_name: 'Svensson',
        employment_type: 'permanent',
        monthly_salary: 25000,
        employment_degree: 100,
        is_active: true,
      },
    ]
  if (path.endsWith('/fiscal-periods'))
    return [{ id: 'period', name: '2025', period_start: '2025-01-01', period_end: '2025-12-31' }]
  if (path.endsWith('/trial-balance'))
    return { rows: [row], totalDebit: 100, totalCredit: 100, isBalanced: true }
  if (path.endsWith('/resultatrapport'))
    return {
      groups: [
        {
          class: 3,
          class_label: 'Försäljning',
          rows: [{ ...row, account_number: '3001' }],
          subtotal_current: 100,
        },
      ],
      prior_period: null,
      net_result_current: 100,
    }
  if (path.endsWith('/saldo'))
    return {
      nastaAvstamningsdatum: '2025-05-01',
      senastUppdaterad: '2025-04-02',
      informationstext: [],
      saldoSkatteverket: 500,
      saldoKronofogden: 0,
      rantaSkatteverket: 0,
      rantaKronofogden: 0,
      ocrNummer: '1234567890',
    }
  if (path.endsWith('/transaktioner')) return { booked: [], upcoming: [], overdue: [] }
  return []
}
const views = {
  '/articles/demo': 'main button',
  '/agency/clients': 'main button',
  '/bookkeeping/demo': 'main button',
  '/reports/trial-balance': 'main table',
  '/reports/resultatrapport': 'main table',
  '/skattekonto': 'main [role=tab]',
  '/salary/employees': 'main table a',
  '/platform/companies/demo': 'main a[download]',
  '/platform/skatteverket': 'main h1',
}
export async function run(origin, locales = ['sv', 'en'], faqOnly = false) {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' })
  const failures = []
  try {
    for (const locale of locales) {
      const page = await browser.newPage({
        viewport: { width: locale === 'sv' ? 390 : 1440, height: 844 },
        serviceWorkers: 'block',
      })
      await page.context().addCookies([
        { name: 'fixture', value: 'member', url: origin },
        { name: 'locale', value: locale, url: origin },
      ])
      await page.route('**/*', (r) => {
        const u = new URL(r.request().url())
        if (u.origin !== origin || r.request().method() !== 'GET') return r.abort()
        if (u.pathname.startsWith('/api/')) return r.fulfill({ json: { data: fixture(u.pathname) } })
        return r.continue()
      })
      page.setDefaultTimeout(15000)
      page.on('pageerror', (e) => {
        console.log('error', e.message.slice(0, 164))
        failures.push(e.message.slice(0, 84))
      })
      page.on('console', (m) => {
        if (m.text().includes('MISSING_MESSAGE')) failures.push(m.text().slice(0, 90))
      })
      const goto = async (path) => {
        const res = await page.goto(origin + path, { timeout: 90000 })
        assert.equal(res.status(), 200)
      }
      try {
        await goto('/salary')
        const link = page.getByRole('link', { name: 'Assistant' })
        await link.waitFor()
        await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {})
        await link.click()
        const dialog = page.getByRole('dialog')
        await dialog.waitFor({ timeout: 90000 })
        const tab = (name) => page.getByRole('tab', { name, exact: true })
        for (const name of ['Kompetens', 'FAQ']) {
          await tab(name).click()
          await tab(name).and(page.locator('[aria-selected=true]')).waitFor()
          assert.equal(await dialog.count(), 1)
          assert.equal(await tab(name).evaluate((e) => e === document.activeElement), true)
        }
        await page.getByText('17 av 17', { exact: false }).first().waitFor()
        await page.keyboard.press('Escape')
        await page.waitForURL(origin + '/salary')
        await dialog.waitFor({ state: 'hidden' })
        await page.waitForFunction(
          () => document.activeElement?.getAttribute('href') === '/settings/assistant',
          null,
          { timeout: 3000 },
        )
        await goto('/settings/assistant')
        for (const name of ['Kompetens', 'FAQ']) {
          await tab(name).click()
          await tab(name).and(page.locator('[aria-selected=true]')).waitFor()
          assert.equal(await dialog.count(), 0)
          assert.equal(await tab(name).evaluate((e) => e === document.activeElement), true)
        }
        await page.reload({ timeout: 90000 })
        await page.getByText('17 av 17', { exact: false }).first().waitFor()
        assert.equal(await dialog.count(), 0)
        assert.equal(new URL(page.url()).searchParams.get('view'), 'faq')
        await tab('FAQ').focus()
        await page.keyboard.press('ArrowLeft')
        await tab('Kompetens').and(page.locator('[aria-selected=true]')).waitFor()
        assert.equal(await tab('Kompetens').evaluate((e) => e === document.activeElement), true)
        await page.goBack({ timeout: 90000 })
        await link.waitFor()
        console.log('FAQ PASS', locale)
      } catch (e) {
        console.log('FAQ FAIL', e.message.slice(0, 195), page.url())
        failures.push('FAQ')
      }
      for (const [path, selector] of Object.entries(faqOnly ? {} : views)) {
        try {
          await goto(path)
          await page
            .locator(selector + ':visible')
            .first()
            .waitFor()
          if (path === '/agency/clients') assert.ok((await page.locator('main button').count()) >= 100)
          await page.waitForTimeout(200)
          for (const width of [320, 390, 768, 1440]) {
            await page.setViewportSize({ width, height: 844 })
            await page.waitForTimeout(90)
            const result = await page.evaluate(() => {
              const active = [
                ...document.querySelectorAll('main button,main a[href],main select,main input,main textarea'),
              ].filter(
                (e) =>
                  e.getBoundingClientRect().width > 1 &&
                  e.getBoundingClientRect().height > 1 &&
                  e.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
              )
              const outside = active.filter(
                (e) =>
                  e.getBoundingClientRect().right > innerWidth + 1 || e.getBoundingClientRect().left < -1,
              )
              const excess = document.documentElement.scrollWidth - innerWidth
              const wide = excess
                ? [...document.querySelectorAll('main *')]
                    .filter((e) => e.getBoundingClientRect().right > innerWidth + 1)
                    .slice(0, 3)
                    .map((e) => e.tagName + '.' + String(e.className).slice(0, 52))
                : []
              return {
                excess,
                controls: active.length,
                outside: outside.map((e) => e.innerText.slice(0, 26) || e.getAttribute('aria-label')),
                wide,
              }
            })
            console.log(locale, path, width, JSON.stringify(result))
            if (result.excess || result.outside.length) failures.push(path + width)
          }
        } catch (e) {
          console.log(
            'FAIL',
            path,
            e.message.slice(0, 123),
            (await page.locator('body').innerText()).slice(0, 121),
          )
          failures.push(path)
        }
      }
      await page.close()
    }
    assert.deepEqual(failures, [])
  } finally {
    await browser.close()
  }
}
