import { build } from 'esbuild'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const bundle = await build({
  bundle:true, write:false, jsx:'automatic',
  define:{'process.env.NODE_ENV':'"production"'},
  stdin:{ resolveDir:process.cwd(),loader:'tsx',contents:`
    import {createRoot} from 'react-dom/client'
    import {NextIntlClientProvider} from 'next-intl'
    import messages from './messages/sv.json'
    import Step from './components/onboarding/Step3TaxRegistration'
    const root=createRoot(document.querySelector('main'))
    window.loadForm=entityType=>root.render(<NextIntlClientProvider locale="sv" timeZone="Europe/Stockholm" messages={messages}>
      <Step key={entityType} entityType={entityType} initialData={{is_first_fiscal_year:true}}
        onBack={()=>{}} onNext={data=>window.saved=data} isSaving={false} />
    </NextIntlClientProvider>)
  `},
})
const browser = await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium'})
try {
  for (const [width,entity] of [[390,'aktiebolag'],[1280,'enskild_firma']]) {
    const page=await browser.newPage({viewport:{width,height:900}})
    page.setDefaultTimeout(45000)
    page.on('pageerror',err=>console.error(err.message))
    await page.route('**/*',r=>r.request().url()==='http://localhost/' ? r.fulfill({contentType:'text/html',body:'<main></main>'}) : r.abort())
    await page.goto('http://localhost/')
    await page.addScriptTag({content:bundle.outputFiles[0].text})
    await page.evaluate(type=>window.loadForm(type),entity)
    await page.locator('#fiscal-period-start').fill('2026-10-10')
    const month = page.getByRole('combobox',{name:/Räkenskapsåret slutar/})
    assert.equal(await month.count(),entity==='aktiebolag'?1:0)
    await page.getByRole('combobox',{name:'Slutdatum'}).click()
    await page.getByRole('option',{name:/31 december 2027/}).waitFor()
    await page.getByRole('option',{name:/31 december 2026/}).click()
    await page.locator('button[type=submit]').click()
    await page.waitForFunction(()=>window.saved?.first_year_end==='2026-12-31')
    assert.equal(await page.evaluate(()=>window.saved.first_year_start),'2026-10-10')
    if (entity==='aktiebolag') {
      await page.getByRole('button',{name:/Annat räkenskapsår/}).click()
      await page.getByRole('combobox',{name:/När slutar företagets/}).waitFor()
    }
    await page.close()
    console.log('PASS',width,entity)
  }
} finally { await browser.close() }
