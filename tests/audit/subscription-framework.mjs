// Bundle the real billing forms and intercept all browser requests locally.
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const bundle = await build({
  bundle: true, jsx: 'automatic', write: false, define: { 'process.env.NODE_ENV': '"production"' },
  stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
    import {createRoot} from 'react-dom/client'
    import {BillingActions} from '@/components/billing/BillingActions'
    const periods = window.extended
      ? [{id:'extended',name:'Förlängt år',periodStart:'2025-07-01',periodEnd:'2026-12-31',reportFramework:window.saved}]
      : [2024,2025,2026].map(y => ({id:String(y),reportFramework:y===2025 ? window.saved : undefined,name:String(y),periodStart:y+'-01-01',periodEnd:y+'-12-31'}))
    const plan = {price:100,currency:'SEK',stripeReady:true}
    createRoot(document.querySelector('main')).render(<BillingActions
      companyId="33333333-3333-4333-8333-333333333333" companyName="Testbolag" companyEntity="aktiebolag" companyFramework={window.framework}
      plans={[
        {...plan,id:'base',name:'Företag',productType:'subscription',productCode:'company',planCode:'company_plus',billingInterval:'month'},
        {...plan,id:'year',name:'Bokslut',productType:'one_time',productCode:'year_end',planCode:'year_end_one_time',billingInterval:'one_time'}
      ]}
      fiscalPeriods={periods} hasActiveBaseSubscription={false} hasBaseCommercialAccess={false}
      yearEndPurchasedPeriodIds={window.paid ? ['extended'] : []}
      yearEndReservedPeriodIds={window.reserved ? ['extended'] : []}
      hasStripeCustomer={false} changeRequests={[]} />)
  ` },
})

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' })
try {
  for (const width of [390,1280]) for (const [framework, saved, extended] of [
    ['k2','k3','open'], ['k3','k2','open'], ['k2','k3','paid'], ['k3','k2','reserved'],
    ['k2'], ['k3'], ['k2','k3'], ['k3','k2'],
  ]) {
    const origin = 'http://127.0.0.1:38300'
    const page = await browser.newPage({ viewport: { width, height: 844 }, locale:'sv-SE' })
    page.setDefaultTimeout(15000)
    const requests = [], errors = []
    page.on('pageerror', err => errors.push(err.message))
    await page.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.origin !== origin) return route.abort()
      if (url.pathname === '/api/billing/checkout') {
        requests.push(route.request().postDataJSON())
        return route.fulfill({ json:{url:origin+'/simulated'} })
      }
      return route.fulfill({ contentType:'text/html', body:'<main></main>' })
    })
    await page.goto(origin)
    await page.clock.setFixedTime(new Date('2027-01-01T10:00:00Z'))
    await page.evaluate(values => Object.assign(window, values), {
      framework, saved, extended, paid: extended === 'paid', reserved: extended === 'reserved',
    })
    await page.addScriptTag({ content:bundle.outputFiles[0].text })
    const subscription = page.locator('article').filter({hasText:'Välj plan'})
    assert.match(await subscription.innerText(), /K3 kan låsas som PDF för mindre fristående privata aktiebolag.*lämnas in utanför Nordklart/)
    const oneTime = page.locator('article').filter({hasText:'Köp bokslut'})
    const review = page.getByText('Pröva K2 före planvalet')
    if (extended) {
      // Typing the dates of an existing year must use that year's framework
      // and purchase state, even if the company default has since changed.
      const card = page.locator('article').filter({hasText:'Engångsköp'})
      await review.click()
      await page.getByLabel('Räkenskapsår för K2-kontrollen').selectOption('custom')
      await page.getByLabel('Startdatum för K2').fill('2025-07-01')
      await page.getByLabel('Slutdatum för K2').fill('2026-12-31')
      await card.getByRole('combobox').selectOption('new')
      await card.getByLabel('Första dagen').fill('2025-07-01')
      await card.getByLabel('Sista dagen').fill('2026-12-31')
      const buy = card.getByRole('button')
      const sub = page.locator('details').filter({has:review}).first()
      const k2 = /Kontrollera K2 för 2025-07-01/
      assert.equal(await sub.getByText(k2).count(), Number(saved === 'k2'))
      assert.equal(await card.getByText(k2).count(), Number(saved === 'k2' && extended === 'open'))
      assert.equal(await card.getByLabel(/Skapa räkenskapsåret/).count(), 0)
      assert(await buy.isDisabled())
      if (extended !== 'open') {
        assert.match(await buy.innerText(), extended === 'paid' ? /Redan köpt/ : /Kontrollera befintligt köp/)
        assert.deepEqual(requests, [])
      } else {
        if (saved === 'k3') {
          for (const form of [sub, card]) assert.match(await form.innerText(), /K3 gäller för det valda året/)
        } else {
          for (const form of [sub, card]) {
            await form.getByText(k2).click()
            const history = form.getByLabel('Vilket räkenskapsår är detta?')
            const result = form.locator('details').getByRole('status')
            await history.selectOption('second')
            assert.match(await result.innerText(), /Tidigare K2-version/)
            await history.selectOption('first')
            assert.match(await result.innerText(), /Ny K2-version/)
            await form.getByLabel('Typ av aktiebolag').selectOption('private_ab')
            await form.getByLabel(/Fanns en registrerad revisor/).selectOption('true')
            assert.match(await result.innerText(), /Revision krävs/)
          }
        }
        await card.getByLabel(/Jag vill köpa bokslut.*utanför Nordklart/).check()
        await buy.click()
        await page.waitForURL(origin+'/simulated')
        assert.deepEqual(requests, [{ companyId:'33333333-3333-4333-8333-333333333333', planVersionId:'year', fiscalPeriodId:'extended', externalCompletion:true }])
      }
      assert.deepEqual(errors, [])
      console.log('PASS', width, framework, saved, extended)
      await page.close()
      continue
    }
    if (saved === 'k3') {
      await review.click()
      await page.getByLabel('Räkenskapsår för K2-kontrollen').selectOption('2025')
      await page.getByText(/K3 gäller för det valda året.*slutlig PDF/).waitFor()
      await oneTime.getByRole('combobox').selectOption('2025')
      assert.equal(await page.getByText(/Kontrollera K2 för 2025/).count(), 0)
      assert(await oneTime.getByRole('button', { name:'Köp bokslut' }).isDisabled())
      await oneTime.getByLabel(/Jag vill köpa bokslut.*utanför Nordklart/).check()
    } else if ((saved ?? framework) === 'k2') {
      await review.click()
      const period = page.getByLabel('Räkenskapsår för K2-kontrollen')
      await period.selectOption('2025')
      await page.getByText(/Kontrollera K2 för 2025/).click()
      const history = page.getByLabel('Vilket räkenskapsår är detta?')
      assert(await history.locator('option[value="first"]').evaluate(option => option.disabled))
      await history.selectOption('second')
      assert.equal(await page.getByLabel(/filial utomlands/).count(), 0)
      const reviewAudit = async (form, buy) => {
        await form.getByLabel('Typ av aktiebolag').selectOption('private_ab')
        await form.getByLabel(/Handlas företagets värdepapper/).selectOption('false')
        await form.getByLabel(/Gäller särskilda redovisningsregler/).selectOption('false')
        await form.getByLabel('Koncernroll').selectOption('standalone')
        const articles = form.getByLabel(/Kräver bolagsordningen revision/)
        await articles.selectOption('false')
        const registered = form.getByLabel(/Fanns en registrerad revisor/)
        await registered.selectOption('true')
        const summary = form.getByRole('link', {name:'Hämta preliminär K2-bedömning'})
        const download = async expected => {
          assert.equal(await summary.count(), 1)
          const [file] = await Promise.all([page.waitForEvent('download'), summary.click()])
          const text = await readFile(await file.path(), 'utf8')
          assert.match(text, /Testbolag/)
          assert.match(text, /2025-01-01 – 2025-12-31/)
          assert.match(text, buy ? /Engångsköp/ : /Abonnemang/)
          assert.match(text, expected)
          assert.doesNotMatch(text, /45000000|90000000|1600000/)
        }
        const status = form.getByRole('status')
        await status.getByText(/hänvisa till revisionsberättelsen/).waitFor()
        await registered.selectOption('false')
        const voluntary = form.getByLabel(/frivilligt utsett en revisor/)
        const assertUnanswered = async () => {
          assert.equal(await voluntary.inputValue(), '')
          assert.match(await status.innerText(), /Revisionsfrågan är inte avgjord/)
          if (buy) assert(await buy.isDisabled())
        }
        await assertUnanswered()
        await voluntary.selectOption('false')
        await status.getByText(/Inget revisionskrav identifierat/).waitFor()
        if (buy) assert(await buy.isEnabled())
        await voluntary.selectOption('true')
        await status.getByText(/hänvisa till revisionsberättelsen/).waitFor()
        await voluntary.selectOption('')
        await assertUnanswered()
        await download(/Revisionsfrågan är inte avgjord/)
        for (const field of [registered, articles]) {
          await voluntary.selectOption('false')
          await field.selectOption('true')
          assert.equal(await voluntary.count(), 0)
          await status.getByText(/hänvisa till revisionsberättelsen/).waitFor()
          if (buy) assert(await buy.isEnabled())
          await field.selectOption('false')
          await assertUnanswered()
        }
        await voluntary.selectOption('true')
        await status.getByText(/hänvisa till revisionsberättelsen/).waitFor()
        await status.getByText(/K2 kan användas enligt lämnade uppgifter/).waitFor()
        await download(/Revision krävs/)
        // A net group at 45/90 MSEK exceeds both net thresholds. Switching
        // basis without entering gross amounts must not silently enable K2.
        await form.getByLabel('Koncernroll').selectOption('parent')
        await form.getByLabel('Koncernens räkenskapsår').selectOption('established')
        for (const label of [/Finns ett koncernföretag/, /Finns särskilt reglerade/, /Upprättar bolaget/]) {
          await form.getByLabel(label).selectOption('false')
        }
        const basis = form.getByLabel(/Har koncerninterna poster eliminerats/)
        await basis.selectOption('true')
        const amounts = form.locator('fieldset').filter({ hasText: /Koncernen föregående|Koncernen året/ })
        const audit = form.locator('fieldset').filter({ hasText: /Revisionsprövning/ })
        const enter = async () => {
          for (const year of await amounts.all()) {
            await year.getByLabel(/Medelantal/).fill('10')
            await year.getByLabel(/Balansomslutning/).fill('45000000')
            await year.getByLabel(/Nettoomsättning/).fill('90000000')
          }
        }
        await audit.first().getByLabel(/Balansomslutning/).fill('1600000')
        await enter()
        assert.match(await status.innerText(), /K2 kan inte användas/)
        if (buy) assert(await buy.isDisabled())
        await download(/K2 kan inte användas/)
        for (const method of ['false', '', 'true']) {
          await basis.selectOption(method)
          assert.match(await status.innerText(), /Komplettera uppgifterna för K2/)
          if (buy) assert(await buy.isDisabled())
          for (const year of await amounts.all()) {
            assert.equal(await year.getByLabel(/Balansomslutning/).inputValue(), '')
            assert.equal(await year.getByLabel(/Nettoomsättning/).inputValue(), '')
            assert.equal(await year.getByLabel(/Medelantal/).inputValue(), '10')
          }
          assert.equal(await audit.first().getByLabel(/Balansomslutning/).inputValue(), '1600000')
          if (method === 'false') {
            await enter()
            assert.match(await status.innerText(), /K2 kan användas enligt lämnade uppgifter/)
            if (buy) assert(await buy.isEnabled())
          }
        }
        await form.getByLabel('Koncernroll').selectOption('standalone')
      }
      await reviewAudit(page.locator('details').filter({ has: review }).first())
      if (saved) {
        await period.selectOption('2026')
        await page.getByText(/K3 gäller för det valda året.*slutlig PDF/).waitFor()
        assert.equal(await history.count(), 0)
      } else {
        await period.selectOption('2026')
        assert.equal(await history.inputValue(), '')
        assert(await history.locator('option[value="second"]').evaluate(option => option.disabled))
        await page.getByLabel(/filial utomlands/).selectOption('true')
        await page.getByText('K2 kan inte användas', {exact:true}).waitFor()
        await period.selectOption('custom')
        await page.getByLabel('Startdatum för K2').fill('2025-01-01')
        await page.getByLabel('Slutdatum för K2').fill('2026-12-31')
        await page.getByRole('alert').filter({hasText:'18 månader'}).waitFor()
        assert.equal(await page.getByRole('link', {name:'Hämta preliminär K2-bedömning'}).count(), 0)
        await page.getByLabel('Startdatum för K2').fill('2026-01-01')
        await page.getByText(/Kontrollera K2 för 2026/).click()
        assert.equal(await page.getByLabel(/filial utomlands/).inputValue(), '')
      }
      assert.equal(await oneTime.getByRole('combobox').inputValue(), '')
      await oneTime.getByRole('combobox').selectOption('2025')
      await oneTime.getByText(/Kontrollera K2 för 2025/).click()
      await oneTime.getByLabel('Vilket räkenskapsår är detta?').selectOption('second')
      const buy = oneTime.getByRole('button', { name: 'Köp bokslut' })
      await reviewAudit(oneTime.locator('details').filter({ hasText: 'Kontrollera K2' }), buy)
      assert(await buy.isEnabled())
    } else {
      assert.equal(await review.count(), 0)
      await oneTime.getByRole('combobox').selectOption('2025')
      await oneTime.getByLabel(/Jag vill köpa bokslut.*utanför Nordklart/).check()
    }
    assert.deepEqual(requests, [])
    if (saved) await oneTime.getByRole('button', { name:'Köp bokslut' }).click()
    else await subscription.getByRole('button',{name:'Välj plan'}).press('Enter')
    await page.waitForURL(origin+'/simulated')
    if (saved === 'k3') {
      assert.deepEqual(requests, [{ companyId:'33333333-3333-4333-8333-333333333333', planVersionId:'year', fiscalPeriodId:'2025', externalCompletion:true }])
    } else if (saved === 'k2') {
      assert.equal(requests.length, 1)
      const { frameworkAssessment, ...payload } = requests[0]
      assert.deepEqual(payload, { companyId:'33333333-3333-4333-8333-333333333333', planVersionId:'year', fiscalPeriodId:'2025' })
      assert.equal(frameworkAssessment.periodStart, '2025-01-01')
      assert.equal(frameworkAssessment.periodEnd, '2025-12-31')
      assert.equal(frameworkAssessment.voluntaryAuditorForYear, true)
    } else assert.deepEqual(requests, [{ companyId:'33333333-3333-4333-8333-333333333333', planVersionId: 'base' }])
    assert.deepEqual(errors, [])
    console.log('PASS', width, framework, saved ?? 'default')
    await page.close()
  }
} finally { await browser.close() }
