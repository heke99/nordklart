// Run from repository root. Actual page and selector with local fixtures,
// browser history as Next navigation, and no signing or external services.
import { build } from 'esbuild'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const bundle = await build({
  bundle: true,
  jsx: 'automatic',
  write: false,
  minify: true,
  define: { 'process.env.NODE_ENV': '"production"' },
  stdin: {
    loader: 'tsx',
    resolveDir: process.cwd(),
    contents: `
import {createRoot} from 'react-dom/client'
import Annual from '@/app/(dashboard)/bookkeeping/year-end/arsredovisning/page'
const root=createRoot(document.querySelector('main'))
window.onpopstate=()=>root.render(<Annual/>)
window.onpopstate()
`,
  },
  plugins: [
    {
      name: 'fixture',
      setup(b) {
        b.onResolve(
          {
            filter:
              /^(next\/navigation|next\/link|next-intl|@\/contexts\/CompanyContext|@\/components\/(ui\/use-toast|bankid\/ConsentSigningDialog|bookkeeping\/year-end\/PriorPeriodCorrectionCard))$/,
          },
          (args) => ({ path: args.path, namespace: 'stub' }),
        )
        b.onLoad({ filter: /.*/, namespace: 'stub' }, (args) => ({
          contents: `
 export default ${args.path === 'next/link' ? '"a"' : '()=>null'}
 const router={push:url=>{history.pushState(null,'',url);window.onpopstate()},replace:url=>{history.replaceState(null,'',url);window.onpopstate()}}
 export const useRouter=()=>router,useSearchParams=()=>new URLSearchParams(location.search),useCompany=()=>({company:{id:'other'}}),
 useToast=()=>({toast:console.error}),ConsentSigningDialog=()=>null,useTranslations=()=>key=>key
 `,
        }))
      },
    },
  ],
})
const path = '/bookkeeping/year-end/arsredovisning'
const base = 'http://local.invalid' + path + '?company_id=client'
const periods = [2024, 2025].map((year) => ({
  id: 'fy' + year,
  name: String(year),
  period_start: year + '-01-01',
  period_end: year + '-12-31',
  is_closed: false,
}))
const actions = [
  { id: 'enter_verified_comparatives', label: 'Registrera verifierade jämförelsetal' },
  { id: 'import_prior_annual_report', label: 'Importera fastställd årsredovisning' },
  { id: 'complete_multi_year_overview', label: 'Komplettera flerårsöversikten' },
]
function report(period) {
  return {
    company: { name: 'Example AB', org_number: '5560000001' },
    fiscal_period: period,
    accounting_framework: 'k2',
    prior_period: period === periods[1] ? periods[0] : null,
    forvaltningsberattelse: {
      description: 'År ' + period.name,
      important_events: '',
      resultatdisposition: '',
      flerarsoversikt: [
        { year: period.name, net_revenue: 100, result_after_financial: 12, soliditet_pct: 50 },
      ],
    },
    formal_report: { rr: { Nettoomsattning: { current: 100 } }, br: {} },
    disclosures: {},
    warnings: [],
  }
}
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' })
try {
  for (const width of [390, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } })
    page.setDefaultTimeout(10000)
    const errors = [], saves = [], narrativeSaves = []
    const extended = { ...periods[1], period_start: '2025-07-01', period_end: '2026-12-31' }
    let testTransition = false
    let testLiquidation = false
    let savedReview
    let liquidation
    page.on('pageerror', (err) => {
      errors.push(err.message)
      console.error(err.message)
    })
    await page.route('**/*', (route) => {
      const req = route.request()
      const url = new URL(req.url())
      if (url.pathname === path)
        return route.fulfill({
          contentType: 'text/html',
          body: '<!doctype html><main></main><script src="/ui.js"></script>',
        })
      if (url.pathname === '/ui.js')
        return route.fulfill({ contentType: 'text/javascript', body: bundle.outputFiles[0].text })
      if (!url.pathname.startsWith('/api/bookkeeping/fiscal-periods')) return route.abort()
      assert.equal(url.searchParams.get('company_id'), 'client')
      if (url.pathname.endsWith('/fiscal-periods')) return route.fulfill({ json: { data: testTransition ? [extended] : periods } })
      if ((testTransition || testLiquidation) && url.pathname.endsWith('/narrative')) {
        narrativeSaves.push(req.postDataJSON())
        if (testLiquidation && Object.hasOwn(narrativeSaves.at(-1), 'in_liquidation')) liquidation = narrativeSaves.at(-1).in_liquidation
        return route.fulfill({ json: { data: narrativeSaves.at(-1) } })
      }
      if (url.pathname.endsWith('/comparatives')) {
        saves.push(req.postDataJSON())
        return route.fulfill({
          status: 422,
          json: { error: { details: { reason: 'Jämförelseunderlaget är ofullständigt.' } } },
        })
      }
      if (!url.pathname.endsWith('/arsredovisning')) return route.fulfill({ json: { data: [] } })
      const period = periods.find((p) => url.pathname.includes('/' + p.id + '/'))
      const lifecycle = {
        status: 'draft',
        annual_report_locked: false,
        preflight: {
          preflight_status: 'failed',
          blocking_issue_count: 1,
          issues: [{ code: 'COMPARATIVE', message: 'Uppgifter saknas', actions }],
        },
      }
      const data = testTransition ? { ...report(extended), accounting_framework: 'k3' } : report(period)
      if (testLiquidation) {
        // Even a stale "passed" from the API must not enable an unconfirmed draft.
        lifecycle.preflight = { preflight_status: 'passed', blocking_issue_count: 0, issues: [] }
        data.company.in_liquidation = liquidation
        if (savedReview && !testTransition) data.framework_assessment = savedReview
      }
      return route.fulfill({ json: { data, lifecycle } })
    })
    const selector = page.getByRole('combobox', { name: 'Räkenskapsår', exact: true })
    async function check(year) {
      await page
        .getByText('Årsredovisning ' + year, { exact: true })
        .first()
        .waitFor()
      await selector.filter({ hasText: String(year) }).waitFor()
      assert.equal(new URL(page.url()).searchParams.get('company_id'), 'client')
      assert.equal(new URL(page.url()).searchParams.get('period'), 'fy' + year)
    }
    await page.goto(base)
    await check(2025)
    await selector.click()
    await page.getByRole('option', { name: /2024/ }).click()
    await check(2024)
    await page.goBack()
    assert.equal(new URL(page.url()).searchParams.get('period'), 'fy2025')
    await check(2025)
    await page.reload()
    await check(2025)
    await page.goto(base + '&period=fy2024')
    await check(2024)
    await page.goto(base + '&period=fy2025')
    await check(2025)
    const panel = page.locator('#annual-comparatives')
    for (const action of actions) {
      await page.getByRole('button', { name: action.label, exact: true }).click()
      assert.equal(await panel.evaluate((el) => el.open), true)
      if (action.id === 'import_prior_annual_report') {
        await panel
          .locator('input[type=file]')
          .setInputFiles({
            name: 'source.json',
            mimeType: 'application/json',
            buffer: Buffer.from(JSON.stringify(report(periods[0]))),
          })
      } else await panel.getByText('Hämta föregående års uppgifter').click()
      const save = panel.getByText('Spara verifierade jämförelsetal')
      await save.waitFor()
      assert.equal(await save.isDisabled(), true)
      await panel.getByLabel('Underlag och datum').fill('Årsredovisning 2024')
      await panel.getByRole('checkbox').check()
      await save.click()
      await panel.getByText('Jämförelseunderlaget är ofullständigt.').waitFor()
      assert.equal(saves.at(-1).source_fiscal_period_id, 'fy2024')
      await panel.locator('summary').first().click()
    }
    assert.deepEqual(
      saves.map((s) => s.source_type),
      ['manually_verified', 'established_annual_report', 'manually_verified'],
    )
    assert.deepEqual(errors, [])
    console.log('F79 PASS', width, 'automatic, change, back, reload, direct, all three review actions')
    testLiquidation = true
    await page.reload()
    await check(2025)
    const choice = page.getByRole('combobox', { name: 'Är bolaget i likvidation?' })
    const saveText = page.getByRole('button', { name: 'Spara texten' })
    const finalize = page.getByRole('button', { name: 'Färdigställ årsredovisning' })
    assert.equal(await choice.count(), 1)
    assert.equal(await choice.inputValue(), '')
    assert(await saveText.isDisabled())
    assert(await finalize.isDisabled())
    for (const [key, answer] of [['ArrowDown', false], ['End', true], ['Home', null]]) {
      await choice.press(key)
      assert.equal(await choice.inputValue(), String(answer ?? ''))
      assert(await finalize.isDisabled())
      const refreshed = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/arsredovisning'))
      await saveText.press('Enter')
      await refreshed
      await page.getByText('Sparat', {exact:true}).waitFor()
      assert.equal(narrativeSaves.at(-1).in_liquidation, answer)
      assert.equal(await finalize.isEnabled(), answer === false)
      await page.reload()
      await check(2025)
      assert.equal(await choice.inputValue(), String(answer ?? ''))
      assert(await saveText.isDisabled())
      assert.equal(await finalize.isEnabled(), answer === false)
      if (answer === true) {
        assert.match(await page.locator('#annual-report-narrative').innerText(), /likvidator/i)
        assert.equal(await page.getByRole('link', {name:'Ladda ner PDF-utkast'}).count(), 1)
      }
    }
    assert.deepEqual(narrativeSaves.map(item => item.in_liquidation), [false, true, null])
    console.log('Å4 PASS', width, 'legacy, no, yes, clear, save and reload, draft access')
    // A second editor confirms liquidation while this page still has no answer.
    liquidation = true
    await page.locator('#ar-description').fill('Uppdaterad verksamhet')
    const reread = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/arsredovisning'))
    await saveText.press('Enter')
    await reread
    assert(!Object.hasOwn(narrativeSaves.at(-1), 'in_liquidation'))
    await page.waitForFunction(() => document.getElementById('ar-in-liquidation')?.value === 'true')
    assert(await finalize.isDisabled())
    console.log('Å4 PASS', width, 'unrelated save preserved concurrent answer')
    await page.locator('#annual-report-narrative summary').filter({ hasText: 'Kontrollera K2' }).press('Enter')
    const role = page.getByLabel('Koncernroll')
    const parent = page.getByRole('combobox', { name: /Upprättar något moderföretag/ })
    await role.selectOption('subsidiary')
    assert.equal(await parent.inputValue(), '')
    await parent.press('ArrowDown')
    await page.locator('#ar-parent-name').fill('Holding AB')
    await page.locator('#ar-parent-orgnr').fill('556012-5790')
    await page.locator('#ar-parent-city').fill('Lund')
    await role.selectOption('parent')
    assert.equal(await parent.inputValue(), '')
    await parent.press('End')
    assert.equal(await page.locator('#ar-parent-name').count(), 0)
    const cleared = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/arsredovisning'))
    await saveText.press('Enter')
    await cleared
    const savedParent = narrativeSaves.at(-1)
    assert.equal(savedParent.framework_assessment.groupRole, 'parent')
    assert.equal(savedParent.framework_assessment.hasConsolidatingParent, false)
    for (const key of ['parent_company_name','parent_company_org_number','parent_company_city']) {
      assert.equal(savedParent[key], null)
    }
    console.log('Å4 PASS', width, 'subsidiary to parent resets answer, no clears all three fields')
    savedReview = savedParent.framework_assessment
    await page.reload()
    await check(2025)
    await page.locator('#ar-description').fill('Nytt verksamhetsår')
    const unrelated = page.waitForResponse(response => response.url().includes('/narrative'))
    await saveText.press('Enter')
    await unrelated
    for (const key of ['report_framework', 'framework_assessment', 'parent_company_name', 'parent_company_org_number', 'parent_company_city']) {
      assert(!Object.hasOwn(narrativeSaves.at(-1), key), key)
    }
    console.log('Å4 PASS', width, 'unrelated save omits parent and framework answers')
    // A company starting directly in K3 has no previously saved K2 answers.
    testLiquidation = false
    testTransition = true
    await page.goto(base + '&period=fy2025')
    await check(2025)
    const review = page.locator('#annual-report-narrative')
    assert.equal(await review.getByLabel('Regelverk för detta räkenskapsår').inputValue(), 'k3')
    const age = review.getByLabel('Vilket räkenskapsår är detta?')
    assert.equal(await age.count(), 1)
    await review.getByText('Ange om detta är verksamhetens första räkenskapsår.').waitFor()
    await age.selectOption('second')
    await review.getByText(/Tidigare K3-version/).waitFor()
    await age.selectOption('first')
    await review.getByText(/Ny K3-version/).waitFor()
    assert.equal(await review.getByLabel(/filial utomlands/).count(), 0)
    const saved = page.waitForResponse(response => response.url().includes('/narrative'))
    await review.getByRole('button', { name: 'Spara texten' }).click()
    await saved
    assert.equal(narrativeSaves.at(-1)?.report_framework, 'k3')
    assert.deepEqual(narrativeSaves.at(-1).framework_assessment, {
      periodStart: extended.period_start, periodEnd: extended.period_end, history: 'first',
    })
    assert.deepEqual(errors, [])
    console.log('Å3 PASS', width, 'K3 version choice and save with extended first year')
    await page.close()
  }
} finally {
  await browser.close()
}
