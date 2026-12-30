// Launch with CHROMIUM=/usr/bin/chromium node tests/audit/salary-form.mjs.
// Bundle the actual form and controls, mocking only app context and network.
import { build } from 'esbuild'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const bundle = await build({
  stdin: {
    resolveDir: root, loader: 'tsx',
    contents: `
      import Page from '@/app/(dashboard)/salary/employees/[id]/page'
      import { createRoot } from 'react-dom/client'
      const params = Promise.resolve({id:'test'})
      createRoot(document.getElementById('root')).render(<Page params={params}/>)
    `,
  },
  define: {'process.env.NODE_ENV': '"production"'},
  bundle: true, write: false, jsx: 'automatic',
  plugins: [{
    name: 'fixture',
    setup(builder) {
      builder.onResolve({filter: /^\.\/personnummer$/}, args=>({path:args.path,namespace:'dob'}))
      builder.onLoad({filter: /.*/, namespace:'dob'},()=>({contents:'export function extractBirthDate(){throw Error("No personal ID in this fixture")}' }))
      builder.onResolve({ filter: /^(next\/(navigation|link)|@\/lib\/hooks\/use-can-write)$/ }, args => ({ path: args.path, namespace: 'stub' }))
      builder.onLoad({filter: /.*/, namespace:'stub'}, () => ({
        contents: 'export const useRouter=()=>({});export const useCanWrite=()=>({canWrite:true});export default "a"'
      }))
    }
  }]
})
const browser = await chromium.launch({executablePath:process.env.CHROMIUM})
try {
  for (const width of [390, 1280]) {
    const page = await browser.newPage({ viewport: {width, height: 900} })
    page.setDefaultTimeout(5000)
    const writes = []
    const errors = []
    page.on('pageerror', e => {console.error(e.message);errors.push(e.message)})
    const employee = {first_name:'Test', last_name:'Test', monthly_salary:24000, salary_type:'monthly', employment_type:'employee', employment_start:'2025-01-01', employment_end:'2027-01-01', employment_degree:100, vacation_days_per_year:25, tax_table_number:32, tax_municipality:'Test', clearing_number:'6000', bank_account_number:'1234567', phone:'12345', email:'test@example.test'}
    const benefits = [{id:'test', benefit_type:'bike', description:'Testcykel', monthly_value:100, valid_from:'2025-01-01'}]
    await page.route('**/*', route => {
      const req=route.request()
      const path=new URL(req.url()).pathname
      if (path === '/') return route.fulfill({ contentType:'text/html',body:'<div id="root"></div>' })
      if (req.method() !== 'GET') writes.push(req.method())
      if (req.method() === 'PATCH') Object.assign(employee, req.postDataJSON())
      if (req.method() === 'DELETE') return route.fulfill({status:409,json:{error:'Rejected'}})
      return route.fulfill({json:{ data:path.endsWith('/benefits') ? benefits : path.endsWith('/test') ? employee : [] }})
    })
    await page.goto('http://127.0.0.1/')
    await page.addScriptTag({content:bundle.outputFiles[0].text})
    const salary=page.locator('#monthly_salary')
    await salary.fill('24700')
    const remove=page.getByRole('button',{name:'Ta bort Testcykel'})
    await remove.waitFor()
    await page.getByText('Lägg till förmån',{exact:true}).click()
    await page.locator('#benefit_description').fill('Nytt')
    await page.locator('#benefit_description').press('Enter')
    assert.equal(await page.locator('#benefit_description').evaluate(input=>input.form),null)
    assert.equal(await remove.getAttribute('type'),'button')
    assert.deepEqual(writes,[])
    page.once('dialog', d=>d.dismiss())
    await remove.click()
    assert.deepEqual(writes,[])
    page.once('dialog', d=>d.accept())
    const failed=page.waitForResponse(r=>r.request().method()==='DELETE')
    await remove.click()
    await failed
    await remove.waitFor()
    assert.deepEqual(writes,['DELETE'])
    assert.equal(employee.monthly_salary,24000)
    assert.equal(await salary.inputValue(),'24700')
    await salary.fill('24000')
    const clear=['email','phone','employment_end','clearing_number','bank_account_number']
    for(const key of clear) await page.locator('#'+key).fill('')
    const saved=page.waitForResponse(r=>r.request().method()==='PATCH')
    await page.getByText('Spara ändringar').click()
    await saved
    for(const key of clear) assert.equal(employee[key],null,key)
    assert.deepEqual(writes,['DELETE','PATCH'])
    assert.deepEqual(errors,[])
    await page.close()
    console.log('F193 F195 F196 OK',width)
  }
} finally {
  await browser.close()
}
