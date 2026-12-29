// Run against a local build with synthetic environment values. No form submissions.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const base = 'http://127.0.0.1:58490'
const browser = await chromium.launch({executablePath: process.env.CHROMIUM || '/usr/bin/chromium'})
try {
  for (const width of [360, 390, 1280]) {
    const page = await browser.newPage({viewport:{width,height:900}, serviceWorkers:'block'})
    const errors = []
    page.on('pageerror', err => errors.push(err.message))
    await page.route('**/*', route => {
      const req = route.request()
      if (new URL(req.url()).origin !== base || !['HEAD','GET'].includes(req.method())) return route.abort()
      return route.continue()
    })
    for (const source of ['/', '/byra']) {
      const response = await page.goto(base+source, {waitUntil:'load'})
      assert.equal(response.status(), 200)
      const header = page.locator('header').first()
      const links = header.locator('nav a, a[href="/login"]')
      const paths = await links.evaluateAll(items => items.map(item => {
        const {left,right,width,height} = item.getBoundingClientRect()
        return left >= 0 && right <= innerWidth && width && height ? item.pathname : null
      }))
      assert.deepEqual(paths.sort(), ['/bokforing','/bokslut','/bankgiro','/byra','/priser','/om-oss','/kontakt','/login'].sort())
      const demo = page.getByRole('link', {name:'Boka byrådemo',exact:true}).first()
      await demo.click()
      await page.waitForURL(url => url.pathname === '/boka-demo')
      await page.getByRole('link',{name:'Mejla för demo'}).waitFor()
      await page.reload()
      await page.goBack()
      await page.waitForURL(url => url.pathname === source)
      console.log(width, source, 'demo and return OK')
    }
    await page.goto(base+'/dpa')
    await page.locator('h1').first().waitFor()
    await page.goto(base+'/')
    await page.locator('header a[href="/login"]').first().click()
    await page.waitForURL(url => url.pathname === '/login')
    await page.locator('input[type=email]').first().waitFor()
    assert.deepEqual(errors, [])
    console.log(width, 'login OK')
    await page.close()
  }
} finally {
  await browser.close()
}
