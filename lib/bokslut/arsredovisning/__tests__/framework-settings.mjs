// Local Chromium check of the settings text and K3 confirmation. Never save.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { build } from 'esbuild'
const { chromium } = createRequire(import.meta.url)('playwright')
const bundle = await build({
  bundle:true, jsx:'automatic', write:false, define:{'process.env.NODE_ENV':'"production"'},
  stdin:{ resolveDir:process.cwd(),loader:'tsx', contents:`
    import {createRoot} from 'react-dom/client'
    import {AccountingFrameworkForm} from '@/components/settings/AccountingFrameworkForm'
    createRoot(document.querySelector('main')).render(<AccountingFrameworkForm current="k2"/>)
  ` },
})
const browser = await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium'})
try {
  for (const width of [390,1280]) {
    const page = await browser.newPage({viewport:{width,height:900},locale:'sv-SE'})
    await page.route('**/*',route=>route.abort())
    await page.setContent('<html lang="sv"><main></main></html>')
    await page.addScriptTag({content:bundle.outputFiles[0].text})
    await page.getByRole('combobox').click()
    await page.getByRole('option',{name:/K3/}).click()
    const dialog = await page.getByRole('dialog').innerText()
    assert.doesNotMatch(dialog,/permanent|K3 medför löpande/)
    assert.match(dialog,/utkast/)
    assert.match(dialog,/mindre aktiebolag/)
    await page.getByRole('button',{name:'Avbryt'}).click()
    assert.match(await page.getByRole('combobox').innerText(),/K2/)
    assert.match(await page.locator('main').innerText(),/två senaste räkenskapsåren/)
    console.log('Framework settings OK',width)
    await page.close()
  }
} finally { await browser.close() }
