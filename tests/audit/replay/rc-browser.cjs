// F142 / F127. Real report, drill-down, tax panel and gap calculations.
// Only local fixtures supply the HTTP responses, including the storno.
const { build } = require('esbuild')
const assert = require('node:assert/strict')
const { chromium } = require('playwright')

async function bundle() {
  const script = await build({
    bundle: true, write: false, jsx: 'automatic', platform: 'browser',
    define: { 'process.env.NODE_ENV': '"production"' },
    stdin: {
      contents: `
        import { createRoot } from 'react-dom/client'
        import { VatDeclarationView } from '@/components/reports/views'
        import { calculateRcGaps } from '@/lib/reports/rc-basis-gaps'
        window.calculateRcGaps = calculateRcGaps
        createRoot(document.body).render(<VatDeclarationView />)
      `,
      resolveDir: process.cwd(), loader: 'tsx',
    },
    plugins: [{ name: 'mocks', setup(b) {
      b.onResolve({ filter: /AgentSparkleButton|ReportExportMenu|useSettings|TrialBalanceChart|IncomeExpenseChart|VatCompositionChart|next\/link/ },
        arg => ({ path: arg.path, namespace: 'stub' }))
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
        contents: `export default () => null
          export const ReportExportMenu = () => null, TrialBalanceChart = () => null,
            IncomeExpenseChart = () => null, VatCompositionChart = () => null, useSettings = () => ({})`,
      }))
    } }],
  })
  return script.outputFiles[0].text
}

function fixtures() {
  const base = '/api/reports/vat-declaration'
  const line = (account_number, value) => ({
    account_number, debit_amount: Math.max(value, 0), credit_amount: Math.max(-value, 0),
  })
  const voucher = [line('2614', -250), line('2645', 250)]
  const pair = amount => [line('4535', amount), line('4598', -amount)]
  const ledgers = {
    mixed: [line('2614', -250), line('2624', -60), line('2645', 310)],
    missing: voucher,
    partial: [...voucher, ...pair(400)],
    fixed: [...voucher, ...pair(400), ...pair(600)],
  }
  window.mode = 'mixed'
  window.fixes = []
  window.sources = []
  window.unexpected = []
  window.fetch = async (url, options = {}) => {
    const { pathname, searchParams } = new URL(url, 'https://local.invalid')
    if (pathname === '/api/extensions/ext/skatteverket/status') {
      return Response.json({ connected: true, scope: 'test', expired: false, canRefresh: true, expiresAt: '2027-01-01' })
    }
    const mode = window.mode
    const lines = ledgers[mode]
    const entryId = mode === 'partial' ? '11111111-1111-4111-8111-111111111111' : '22222222-2222-4222-8222-222222222222'
    if (pathname === base + '/rc-basis-gaps/fix' && options.method === 'POST') {
      const body = JSON.parse(options.body)
      window.fixes.push(body)
      if (!window.acceptFix || mode !== 'partial') {
        return Response.json({ error: {
          code: 'VALIDATION_ERROR', message_sv: 'Förslaget är inaktuellt. Hämta momsdeklarationen igen.',
        } }, { status: 409 })
      }
      window.mode = 'fixed'
      return Response.json({ data: { basisAccount: '4535', basisAmount: 600, reversalId: 'storno', correctedId: 'new' } })
    }
    if (searchParams.get('periodType') !== 'monthly' || searchParams.get('year') !== '2026' || searchParams.get('period') !== '4') {
      window.unexpected.push(url)
      return Response.json({}, { status: 400 })
    }
    if (pathname === base + '/rc-basis-gaps') {
      const gaps = window.calculateRcGaps(lines).map(gap => ({
        ...gap, entryId, voucherNumber: 1, voucherSeries: 'A', entryDate: '2026-04-01', description: 'Prov',
      }))
      return Response.json({ data: { gaps } })
    }
    const net = account => lines.reduce((sum, line) =>
      line.account_number === account ? sum + line.debit_amount - line.credit_amount : sum, 0)
    if (pathname === base + '/ruta/21/sources') {
      window.sources.push(mode)
      return Response.json({ data: { lines: [{
        journal_entry_line_id: 'line', journal_entry_id: entryId, date: '2026-04-01',
        voucher_number: mode === 'fixed' ? 3 : 1, voucher_series: 'A', description: 'Bokfört underlag',
        debit: net('4535'), credit: 0,
      }], next_cursor: null, remaining: 0 } })
    }
    if (pathname !== base) {
      window.unexpected.push(url)
      return Response.json({}, { status: 404 })
    }
    const rutor = Object.fromEntries(Array.from({ length: 63 }, (_, i) => ['ruta' + String(i).padStart(2, '0'), 0]))
    Object.assign(rutor, { ruta21: net('4535'), ruta30: -net('2614'), ruta31: -net('2624'), ruta48: net('2645') })
    return Response.json({ data: {
      rutor, period: { start: '2026-04-01', end: '2026-04-30' }, invoiceCount: 0, transactionCount: 0,
      breakdown: { invoices: { base25: 0, base12: 0, base6: 0 }, transactions: { ruta48: rutor.ruta48 }, receipts: { ruta48: 0 } },
    } })
  }
}

async function check(browser, script, width) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, timezoneId: 'Europe/Stockholm' })
  const errors = []
  page.on('pageerror', e => { errors.push(e.message); console.error(e.message) })
  await page.route('**/*', route => { errors.push(route.request().url()); return route.abort() })
  page.setDefaultTimeout(15000)
  await page.clock.setFixedTime(new Date('2026-07-02T10:00:00Z'))
  await page.setContent('<html lang="sv"><body></body></html>')
  await page.evaluate(fixtures)
  await page.addScriptTag({ content: script })
  const button = name => page.getByRole('button', { name, exact: true })
  const get = button('Hämta')
  const fix = button('Korrigera')
  const validate = button('Validera')
  const month = page.locator('#vat-period')
  const supplier = page.locator('select:has(option[value="eu_business"])')
  const supply = page.locator('select:has(option[value="goods"])')
  const toggle = page.locator('button[aria-controls="expansion-vat-21"]')
  const source = page.locator('#expansion-vat-21')
  const report = page.getByText('Momsdeklaration - 2026-04-01 till 2026-04-30', { exact: true })
  const sourceAmount = async () => {
    if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.press('Enter')
    await source.getByText('Bokfört underlag').waitFor()
    return (await source.innerText()).replace(/\s/g, '')
  }
  await page.locator('#vat-type').selectOption('monthly')
  await month.locator('option[value="12"]').waitFor({ state: 'attached' })
  await month.selectOption('4')
  await get.click()
  await page.getByText('Verifikationen har flera momssatser. Korrigera den manuellt.').nth(1).waitFor()
  assert.equal(await fix.count(), 0)
  assert.equal(await validate.isDisabled(), true)

  // Supplier and supply may only be changed when the entire basis is absent.
  await page.evaluate(() => { window.mode = 'missing' })
  await get.click()
  await supply.selectOption('goods')
  await supplier.selectOption('non_eu_business')
  await page.getByText('Varuimport kräver manuell rättelse.').waitFor()
  assert.equal(await report.count(), 1)
  assert.equal(await fix.count(), 0)
  assert.equal(await button('Spara utkast').isDisabled(), true)
  assert.deepEqual(await page.evaluate(() => window.fixes), [])

  await page.evaluate(() => { window.mode = 'partial' })
  await get.click()
  await fix.waitFor()
  assert.equal(await supplier.inputValue(), 'eu_business')
  assert.equal(await supply.inputValue(), 'service')
  assert.equal(await supplier.isDisabled(), true)
  assert.equal(await supply.isDisabled(), true)
  assert.match(await sourceAmount(), /400,00/)
  await fix.click()
  await page.getByText('Förslaget är inaktuellt. Hämta momsdeklarationen igen.').waitFor()
  assert.equal(await month.inputValue(), '4')
  assert.equal(await get.isVisible(), true)
  assert.equal(await validate.isDisabled(), true)
  const expected = {
    entryId: '11111111-1111-4111-8111-111111111111', missingBasisAmount: 600,
    supplierType: 'eu_business', supplyType: 'service',
  }
  assert.deepEqual(await page.evaluate(() => window.fixes), [expected])
  await page.evaluate(() => { window.acceptFix = true })
  await fix.click()
  await page.getByText(/Storno \+ ny verifikation/).waitFor()
  await fix.waitFor({ state: 'detached' })
  assert.equal(await month.inputValue(), '4')
  assert.equal(await validate.isEnabled(), true)
  assert.equal(await report.count(), 1)
  const row = page.getByRole('row').filter({ has: toggle })
  assert.equal(await row.count(), 1)
  const displayed = await row.locator('td').last().innerText()
  assert.equal(displayed.replace(/\s/g, ''), '1000,00kr')
  assert.match(await sourceAmount(), /1000,00/)
  assert.deepEqual(await page.evaluate(() => window.sources), ['partial', 'fixed'])
  assert.deepEqual(await page.evaluate(() => window.fixes), [expected, expected])
  assert.deepEqual(await page.evaluate(() => window.unexpected), [])
  assert.deepEqual(errors, [])
  await page.close()
  console.log('PASS F142/F127', width, 'mixed rates, import, 409, partial +600, refreshed box 21 and source 1000, April retained')
}

;(async () => {
  const script = await bundle()
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless: true })
  try {
    for (const width of [390, 1280]) await check(browser, script, width)
  } finally { await browser.close() }
})().catch(err => { console.error(err); process.exitCode = 1 })
