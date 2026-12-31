// Run beside local.mjs in the disposable lab seeded by prior-result.sql.
import assert from 'node:assert/strict'
import { origin, sql, uuid } from './local.mjs'
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
assert.equal(origin, 'http://127.0.0.1:3420')
assert.equal(sql("select current_setting('nordklart.disposable_copy')"), 'prior_result')
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
  proxy: { server: 'http://127.0.0.1:9', bypass: '127.0.0.1' },
})
let failed = false
try {
  for (const [user, kind, width] of [['owner','Vinst',1280],['admin','Förlust',390]]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, serviceWorkers: 'block' })
    const gain = kind === 'Vinst'
    const [company,period] = sql(`select c.id, p.id from companies c join fiscal_periods p on c.id=p.company_id
      where c.name='Omföring ${kind} AB' and p.period_start='2025-07-01'`).split('|').map(uuid)
    assert(period)
    const endpoint = '/api/bookkeeping/fiscal-periods/' + period + '/'
    const ready = r => new URL(r.url()).pathname === endpoint + 'bokslut-readiness'
    const review = page.getByRole('button', { name: 'Granska omföring' })
    const posts = []
    const calls = []
    page.on('response', r => {
      const url = new URL(r.url())
      if (url.pathname === endpoint+'prior-result' && r.request().method()==='POST') posts.push(r.status())
      if (url.pathname.startsWith(endpoint)) calls.push([url.pathname.split('/').pop(),r.status()])
    })
    const scope = `j.company_id='${company}' and j.fiscal_period_id='${period}'`
    const count = () => sql(`select count(*) from journal_entries j where ${scope} and j.source_type='result_appropriation'`)
    try {
      page.setDefaultTimeout(18000)
      assert.equal(count(), '0')
      await page.goto(origin+'/login')
      await page.locator('[name=email]').fill(user+'@audit.example.org')
      await page.locator('[name=password]').fill(process.env.NKPW)
      await page.locator('form button[type=submit]').last().click()
      await page.waitForURL(u => u.pathname !== '/login', { waitUntil: 'domcontentloaded' })
      const url = origin+'/bookkeeping/year-end?period='+period+'&company_id='+company
      await page.goto(url, { waitUntil: 'domcontentloaded' })
      await review.click()
      const consent = page.getByRole('checkbox', { name: /Jag har kontrollerat datum/ })
      await consent.waitFor()
      const form = consent.locator('../..')
      const details = await form.locator('dd').allTextContents()
      assert.equal(details[0], '2025-07-01')
      assert.equal(details[1], '123,45 kr')
      assert.equal(details[2].slice(0,4), gain ? '2099' : '2098')
      assert.equal(details[3].slice(0,4), gain ? '2098' : '2099')
      await form.getByRole('button',{name:'Avbryt'}).click()
      assert.equal(count(),'0')
      await review.click()
      const submit = page.getByRole('button', { name: 'Bokför omföring' })
      await consent.waitFor()
      assert(await submit.isDisabled())
      await consent.check()
      const [refresh] = await Promise.all([page.waitForResponse(ready),submit.click()])
      const refreshed = await refresh.json()
      assert.equal(refresh.status(),200)
      const equity = report => report.data.controls.find(c => c.control_code === 'equity_reconciliation').ledger_balance
      assert.equal(equity(refreshed), gain ? 123.45 : -123.45)
      assert(!JSON.stringify(refreshed).includes('prior_result_on_2099'))
      assert.deepEqual(posts,[201])
      assert.equal(count(),'1')
      const rows = sql(`select l.account_number, (100*(l.debit_amount-l.credit_amount))::int,
        e.event_type, e.amount, j.entry_date from journal_entries j
        join journal_entry_lines l on l.journal_entry_id=j.id
        join year_end_equity_events e on e.journal_entry_id=j.id and e.company_id=j.company_id and e.fiscal_period_id=j.fiscal_period_id
        where ${scope} and j.status='posted' and j.source_type='result_appropriation'
        order by l.account_number`)
      const suffix = '|prior_year_result_transfer|123.45|2025-07-01'
      assert.equal(rows, '2098|'+(gain?-12345:12345)+suffix+'\n2099|'+(gain?12345:-12345)+suffix)
      const [reload] = await Promise.all([page.waitForResponse(ready),page.reload({ waitUntil:'domcontentloaded' })])
      assert.equal(reload.status(),200)
      const afterReload = await reload.json()
      assert(!JSON.stringify(afterReload).includes('prior_result_on_2099'))
      assert.equal(equity(afterReload), gain ? 123.45 : -123.45)
      await page.getByText(gain ? /Huvudbok 123,45/ : /Huvudbok [−-]123,45/).first().waitFor()
      await review.waitFor({state:'hidden'})
      assert.equal(count(),'1')
      console.log(JSON.stringify({ kind,width,calls,equity:equity(afterReload),entries:1,lines:2,events:1 }))
    } catch (error) {
      failed = true
      console.log(JSON.stringify({kind,width,calls,entries:count(),path:new URL(page.url()).pathname,
        message:error.message.split('\n')[0].slice(0,100),line:error.stack.match(/prior-result.mjs:\d+/)?.[0]}))
    } finally { await page.close() }
  }
} finally { await browser.close() }
if (failed) process.exitCode = 1
