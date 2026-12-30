import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { build } from 'esbuild'

const output = await build({
  bundle: true,
  jsx: 'automatic',
  write: false,
  define: { 'process.env.NODE_ENV': '"production"' },
  stdin: {
    loader: 'tsx',
    resolveDir: process.cwd(),
    contents: `
    import {createRoot} from 'react-dom/client'
    import {useState} from 'react'
    import Upload from './components/import/OpeningBalanceUploadStep'
    import Edit from './components/import/OpeningBalanceEditStep'
    import Suppliers from './components/import/SuppliersEditStep'
    import Customers from './components/import/CustomersEditStep'
    const initial = ['1930','2099'].map((n,i)=>({ account_number:n,account_name:'Konto',debit_amount:i?0:123,
      credit_amount:i?123:0,validation_errors:[],bas_match:null,row_index:i+1,is_valid:true }))
    function Test(){
      const [rows,setRows]=useState([])
      const [step,setStep]=useState('upload')
      if(step==='upload') return <Upload onFileSelect={()=>setStep('edit')}/>
      if(step==='edit') return <Edit rows={initial} editedRows={rows} onContinue={r=>{setRows(r);setStep('period')}}/>
      return <button onClick={()=>setStep('edit')}>Tillbaka</button>
    }
    const root=createRoot(document.querySelector('main'))
    root.render(<Test/>)
    window.register=(supplier)=>{
      const Component=supplier?Suppliers:Customers
      const row={row_index:2, name:'Test',address_line1:'Gatan 1, bv',city:'Malmö',country:'SE',
        supplier_type:'swedish_business',customer_type:'swedish_business',validation_errors:[],
        is_valid:true,duplicate_match:null,default_payment_terms:0}
      root.render(<Component rows={[row]} onExecute={rows=>window.result=rows[0]}/>)
    }
  `,
  },
})
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
try {
  for (const width of [390, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } })
    page.setDefaultTimeout(15000)
    page.on('pageerror', (err) => console.error(err))
    await page.setContent('<main></main>')
    await page.addScriptTag({ content: output.outputFiles[0].text })
    await page.locator('input[type=file]').waitFor({ state: 'attached' })
    await page.keyboard.press('Tab')
    assert.equal(await page.evaluate(() => document.activeElement.type), 'file')
    await page
      .locator('input[type=file]')
      .setInputFiles({ name: 'ib.csv', mimeType: 'text/csv', buffer: Buffer.from('test') })
    const cells = page.locator('input[type=number]')
    await cells.nth(0).fill('123.45')
    await cells.nth(3).fill('123.45')
    await page.getByText('Fortsätt', { exact: true }).click()
    await page.getByText('Tillbaka', { exact: true }).click()
    assert.equal(await cells.nth(0).inputValue(), '123.45')
    assert.equal(await cells.nth(3).inputValue(), '123.45')
    for (const supplier of [true, false]) {
      await page.evaluate((s) => {
        window.result = null
        window.register(s)
      }, supplier)
      await page.getByText(supplier ? 'Granska leverantörer' : 'Granska kunder', { exact: true }).waitFor()
      assert.match(await page.innerText('body'), /Gatan 1, bv, Malmö/)
      const name = page.getByLabel('Namn på rad 2')
      await name.fill('   ')
      const submit = page.getByRole('button', { name: /Importera 1 rad/ })
      assert.equal(await submit.isDisabled(), true)
      await name.fill('Nytt')
      await submit.click()
      assert.equal(await page.evaluate(() => window.result.name), 'Nytt')
    }
    console.log('F55 register edit and opening balances OK', width)
    await page.close()
  }
} finally {
  await browser.close()
}
