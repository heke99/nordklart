import { build } from 'esbuild'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const mocks = {
  'next-intl': 'export const useTranslations=()=>key=>key',
  '@/lib/hooks/use-can-write': 'export const useCanWrite=()=>({canWrite:true})',
  '@/components/ui/use-toast': 'export const useToast=()=>({toast:message=>window.lastToast=message})',
}
const bundle = await build({
  stdin: {resolveDir:process.cwd(),loader:'tsx',contents:`
    import {createRoot} from 'react-dom/client'
    import Form from '@/components/customers/CustomerForm'
    window.fetch=()=>new Promise(resolve=>window.reply=(data,status=200)=>resolve(Response.json(data,{status})))
    createRoot(document.querySelector('main')).render(<Form initialData={{customer_type:'eu_business',vat_number:'DE123456789'}} />)
  `},
  plugins:[{name:'mocks',setup(b){
    b.onResolve({filter:/.*/},({path})=>path in mocks?{path,namespace:'mock'}:undefined)
    b.onLoad({filter:/.*/,namespace:'mock'},({path})=>({contents:mocks[path]}))
  }}],
  bundle:true,jsx:'automatic',write:false,define:{'process.env.NODE_ENV':'"production"'},
})
const browser=await chromium.launch({executablePath:'/usr/bin/chromium'})
try {
 for(const width of [390,1280]){
  const page=await browser.newPage({viewport:{width,height:920}})
  page.setDefaultTimeout(8000)
  await page.route('**/*',route=>route.abort())
  await page.setContent('<main></main>')
  await page.addScriptTag({content:bundle.outputFiles[0].text})
  const field=page.locator('#vat_number')
  const button=page.locator('div.flex:has(> #vat_number) button')
  const verify=async(data,status=200)=>{
    await page.evaluate(([data,status])=>window.reply(data,status),[data,status])
    await page.waitForFunction(()=>!document.querySelector('#vat_number + button').disabled)
  }
  await button.click()
  await field.fill('DE000000000')
  await verify({valid:true,name:'First'})
  assert.equal(await button.locator('.text-success').count(),0)
  assert.equal(await page.evaluate(()=>window.lastToast),undefined)
  await button.click()
  await verify({valid:true,name:'Second'})
  assert.equal(await button.locator('.text-success').count(),1)
  await field.fill('DE123456789')
  assert.equal(await button.locator('.text-success').count(),0)
  await button.click()
  await verify({valid:false,error:'offline'})
  assert.equal(await button.locator('.text-destructive').count(),0)
  await button.click()
  await verify({valid:false})
  assert.equal(await button.locator('.text-destructive').count(),1)
  await page.close()
  console.log(width,'ok')
 }
} finally { await browser.close() }
