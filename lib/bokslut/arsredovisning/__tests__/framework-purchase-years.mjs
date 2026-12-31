// Real billing controls with synthetic periods. No payment or network requests.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { build } from 'esbuild'
const { chromium } = createRequire(import.meta.url)('playwright')

const bundle = await build({
  bundle: true, jsx: 'automatic', write: false, define: { 'process.env.NODE_ENV': '"production"' },
  stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
    import {createRoot} from 'react-dom/client'
    import {BillingActions} from '@/components/billing/BillingActions'
    const offer = {price:100,currency:'SEK',stripeReady:true}
    createRoot(document.querySelector('main')).render(<BillingActions
      companyId="33333333-3333-4333-8333-333333333333" companyName="Testbolag" companyEntity="aktiebolag" companyFramework="k2"
      plans={[
        {...offer,id:'base',name:'Företag',productType:'subscription',productCode:'company',planCode:'company_plus',billingInterval:'month'},
        {...offer,id:'year',name:'Bokslut',productType:'one_time',productCode:'year_end',planCode:'year_end_one_time',billingInterval:'one_time'}
      ]}
      fiscalPeriods={[{id:'year',name:'Kontrollår',...window.period}]} hasActiveBaseSubscription={false}
      hasBaseCommercialAccess={false} hasStripeCustomer={false} changeRequests={[]} />)
  ` },
})

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' })
try {
  for (const [periodStart, periodEnd, history, latest] of [
    ['2025-07-01', '2026-06-30', 'first', false],
    ['2025-07-01', '2026-12-31', 'first', true],
    ['2025-07-01', '2026-12-31', 'established', false],
    ['2026-02-01', '2027-01-31', 'established', true],
  ]) {
    const page = await browser.newPage({ viewport: { width: latest ? 390 : 1280, height: 900 }, locale: 'sv-SE' })
    const problems = []
    await page.route('**/*', route => { problems.push('unexpected request'); return route.abort() })
    page.on('pageerror', e => problems.push(e.message))
    await page.clock.setFixedTime(new Date('2027-02-15T12:00:00Z'))
    await page.setContent('<html lang="sv"><main></main></html>')
    await page.evaluate(period => { window.period = period }, { periodStart, periodEnd })
    await page.addScriptTag({ content: bundle.outputFiles[0].text })
    const summary = page.getByText('Pröva K2 före planvalet')
    await summary.click()
    await page.getByLabel('Räkenskapsår för K2-kontrollen').selectOption('year')
    const oneTime = page.locator('#year-end')
    await oneTime.getByRole('combobox').selectOption('year')
    for (const [type, form, buy] of [
      ['Abonnemang', page.locator('details').filter({ has: summary }), page.getByRole('button', { name: 'Välj plan' })],
      ['Engångsköp', oneTime, oneTime.getByRole('button', { name: 'Köp bokslut' })],
    ]) {
      await form.getByText(/Kontrollera K2 för/).click()
      const select = (name, value) => form.getByLabel(name).selectOption(value)
      const status = form.getByRole('status')
      await select('Typ av aktiebolag', 'private_ab')
      await select('Vilket räkenskapsår är detta?', history)
      assert.match(await status.innerText(), latest ? /Ny K2-version/ : /Tidigare K2-version/)
      await select(/Handlas företagets värdepapper/, 'false')
      await select(/Gäller särskilda redovisningsregler/, 'false')
      await select('Koncernroll', 'standalone')
      if (latest) {
        await select(/filial utomlands/, 'true')
        assert.match(await status.innerText(), /K2 kan inte användas/)
        assert.equal(await buy.isEnabled(), type === 'Abonnemang')
        await select(/filial utomlands/, 'false')
        await select(/aktierelaterad ersättning/, 'false')
        await select(/sammansatta finansiella instrument/, 'false')
        await select(/Kryptotillgångar/, 'none')
      }
      const fill = async (label, count, balance) => {
        const row = form.getByRole('group', { name: label })
        await row.getByLabel(/Medelantal/).fill(count)
        await row.getByLabel(/Balansomslutning/).fill(balance)
        await row.getByLabel(/Nettoomsättning/).fill('2500000')
      }
      if (history === 'established') {
        await fill('Föregående räkenskapsår', '2', '1000000')
        await fill('Året dessförinnan', '2', '1000000')
      }
      await select(/Kräver bolagsordningen revision/, 'false')
      await select(/Fanns en registrerad revisor/, 'false')
      assert.match(await status.innerText(), /Revisionsfrågan är inte avgjord/)
      assert.equal(await buy.isEnabled(), type === 'Abonnemang')
      await select(/frivilligt utsett en revisor/, 'true')
      assert.match(await status.innerText(), /Revision krävs/)
      await select(/frivilligt utsett en revisor/, 'false')
      assert.match(await status.innerText(), /Inget revisionskrav identifierat/)
      assert(await buy.isEnabled())
      if (history === 'established') {
        // A 6-month period with 1.5m and an 18-month period with
        // 4.5m both mean 3m annually. The reviewed year can be 18 months
        // itself. Do not apply that length to entered annual amounts.
        const firstYear = form.getByRole('group', {name:'Året dessförinnan', exact:true})
        const lastYear = form.getByRole('group', {name:'Föregående räkenskapsår', exact:true})
        for (const row of [firstYear, lastYear]) {
          await row.getByLabel(/Medelantal/).fill('4')
          await row.getByLabel(/Nettoomsättning/).fill('3000000')
        }
        assert.match(await status.innerText(), /Inget revisionskrav identifierat/)
        const amount = lastYear.getByLabel(/Nettoomsättning/)
        await amount.fill('')
        await amount.pressSequentially('3 000 000,00')
        assert.equal(await amount.inputValue(), '3 000 000,00')
        assert.match(await status.innerText(), /Inget revisionskrav identifierat/)
        for (const invalid of ['3 000 000,', '3000000.00000000001', '3e6']) {
          await amount.fill(invalid)
          assert.equal(await amount.getAttribute('aria-invalid'), 'true')
          assert.equal(await buy.isEnabled(), type === 'Abonnemang')
          assert.equal(await form.getByRole('link', {name:'Hämta preliminär K2-bedömning'}).count(), 0)
          assert.doesNotMatch(await status.innerText(), /K2 kan användas/)
        }
        for (const row of [firstYear, lastYear]) await row.getByLabel(/Nettoomsättning/).fill('3 000 000,01')
        assert.match(await status.innerText(), /Revision krävs/)
        for (const row of [firstYear, lastYear]) {
          await row.getByLabel(/Nettoomsättning/).fill('2500000')
          await row.getByLabel(/Medelantal/).fill('2')
        }
        await select('Koncernroll', 'parent')
        await select('Koncernens räkenskapsår', 'established')
        for (const label of [/Finns ett koncernföretag/, /Finns särskilt reglerade/, /Upprättar bolaget/]) await select(label, 'false')
        await select(/Har koncerninterna poster/, 'true')
        for (const label of ['Koncernen föregående år', 'Koncernen året dessförinnan']) await fill(label, '4', '1600000')
        await fill('Revisionsprövning efter eliminering föregående år', '4', '1600000')
        const previous = 'Revisionsprövning efter eliminering året dessförinnan'
        const turnovers = form.getByLabel(/Nettoomsättning omräknad till tolv månader/)
        assert.equal(await turnovers.count(), 6)
        for (const field of await turnovers.all()) {
          const id = await field.getAttribute('aria-describedby')
          assert(id)
          const hint = form.locator('[id="' + id + '"]')
          assert(await hint.isVisible())
          const help = await hint.innerText()
          assert.match(help, /6 månader/)
          assert.match(help, /12 månader/)
          assert.match(help, /18 månader/)
          assert.match(help, /3 000 000 kr/)
          assert.match(help, /redan omräknat/)
        }
        await fill(previous, '3', '1600000')
        assert.match(await status.innerText(), /medelantal anställda för året dessförinnan/)
        assert.match(await status.innerText(), /Revisionsfrågan är inte avgjord/)
        assert.equal(await buy.isEnabled(), type === 'Abonnemang')
        const href = await form.getByRole('link', { name: 'Hämta preliminär K2-bedömning' }).getAttribute('href')
        const text = decodeURIComponent(href.split(',')[1])
        assert(text.includes(type) && text.includes(periodStart) && text.includes(periodEnd))
        assert.match(text, /medelantal anställda för året dessförinnan/)
        assert.match(text, /nettoomsättning omräknad till tolv månader/)
        assert.doesNotMatch(text, /1600000|2500000|Inget revisionskrav/)
        await form.getByRole('group', { name: previous }).getByLabel(/Medelantal/).fill('4')
        assert.match(await status.innerText(), /Revision krävs/)
        assert(await buy.isEnabled())
      }
      console.log('PASS', type, periodStart, periodEnd, history)
    }
    assert.deepEqual(problems, [])
    await page.close()
  }
} finally { await browser.close() }
