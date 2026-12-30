// CHROMIUM=/usr/bin/chromium node tests/audit/payroll-preferences.mjs
// F197 and F33. Separate browser contexts share only simulated company settings.
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {chromium} from 'playwright'
const mocks={
  'next/navigation':'export const useRouter=()=>({push:url=>window.next=url})',
  'next/link':'export default "a"',
  '@/contexts/CompanyContext':'export const useCompany=()=>({company:{id:"C"}})',
  '@/components/ui/use-toast':'export const useToast=()=>({toast:()=>{}})',
  '@/lib/hooks/use-can-write':'export const useCanWrite=()=>({canWrite:true})',
  '@/components/salary/TaxTableStatus':'export const TaxTableStatus=()=>null',
  '@/components/salary/EmployeeTaxCard':'export default ()=>null',
  'next-intl':`import sv from '@/messages/sv.json'
    import {createTranslator} from 'use-intl/core'
    export const useTranslations=namespace=>createTranslator({namespace,locale:'sv',messages:sv})`,
}
const bundle=await build({bundle:true,jsx:'automatic',write:false,minify:true,define:{'process.env.NODE_ENV':'"production"','process.env':'{}'},
  stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`
    import {createRoot} from 'react-dom/client'
    import {SalarySettingsContent} from '@/components/settings/sections/SalarySettingsContent'
    import {SalaryCalendar} from '@/components/salary/SalaryCalendar'
    import Run from './app/(dashboard)/salary/runs/new/page'
    import Employee from './app/(dashboard)/salary/employees/new/page'
    const root=createRoot(document.querySelector('main'))
    window.show=view=>root.render(view==='run'?<Run/>:view==='employee'?<Employee/>:view==='hours'?
      <SalaryCalendar employeeId="emp" salaryType="hourly" employmentDegree={100} periodStart="2026-03-01" periodEnd="2026-03-31"/>:<SalarySettingsContent/>)
    window.show('settings')
  `},plugins:[{name:'mocks',setup(b){
    b.onResolve({filter:/.*/},({path})=>Object.hasOwn(mocks,path)?{path,namespace:'mock'}:undefined)
    b.onLoad({filter:/.*/,namespace:'mock'},({path})=>({contents:mocks[path],resolveDir:process.cwd()}))
  }}]})
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium'})
let settings={company_id:'C',default_voucher_series_per_source_type:{salary_payment:'A'},salary_vacation_rule:'procentregeln',salary_semestertillagg_rate:0.0043}
const controls=['Standard verifikationsserie för löner','Standard semesterregel','Semestertillägg']
const values=['L','sammaloneregeln','0.008']
const errors=[]
try{
  for(const width of [390,1280]){
    const page=await browser.newPage({viewport:{width,height:820}})
    page.setDefaultTimeout(9000)
    page.on('pageerror',err=>{errors.push(err.message);console.error(err.message)})
    const posted={}
    await page.route('**/*',async r=>{
      const req=r.request()
      const url=new URL(req.url())
      if(url.origin==='http://localhost'){
        if(url.pathname==='/')return r.fulfill({contentType:'text/html',body:'<main></main>'})
        if(url.pathname==='/api/settings'){
          if(req.method()==='PUT')settings={...settings,...req.postDataJSON()}
          return r.fulfill({json:{data:settings}})
        }
        if(url.pathname.startsWith('/api/salary/')){
          if(req.method()==='POST')posted[url.pathname]=req.postDataJSON()
          return r.fulfill({json:{data:req.method()==='POST'?{id:'created'}:[]}})
        }
      }
      errors.push(req.url())
      return r.abort()
    })
    await page.goto('http://localhost/')
    await page.addScriptTag({content:bundle.outputFiles[0].text})
    const button=name=>page.getByRole('button',{name,exact:true})
    for(const [i,name] of controls.entries()){
      const choice=page.getByRole('combobox',{name,exact:true})
      if(width===390)await choice.selectOption(values[i])
      else assert.equal(await choice.inputValue(),values[i])
    }
    if(width===390){
      await button('Spara löneinställningar').click()
      await page.getByText('Löneinställningarna har sparats.').waitFor()
    }
    await page.evaluate(()=>window.show('run'))
    assert.equal(await page.getByLabel('Verifikationsserie').inputValue(),'L')
    await button('Skapa och fortsätt').click()
    await page.waitForFunction(()=>window.next==='/salary/runs/created')
    assert.equal(posted['/api/salary/runs'].voucher_series,'L')
    await page.evaluate(()=>window.show('employee'))
    for(const [field,value] of Object.entries({first_name:'Kim',last_name:'Prov',personnummer:'199001019802',employment_start:'2026-01-01',monthly_salary:'21000'}))await page.locator('#'+field).fill(value)
    await page.locator('button[type=submit]').click()
    await page.waitForFunction(()=>window.next==='/salary/employees')
    assert.equal(posted['/api/salary/employees'].vacation_rule,'sammaloneregeln')
    assert.equal(posted['/api/salary/employees'].semestertillagg_rate,0.008)
    console.log(width,'F197 OK')
    await page.evaluate(()=>window.show('hours'))
    for(const day of ['10','11'])await page.getByText(day,{exact:true}).first().click()
    await button('Arbetade timmar…').click()
    await page.getByLabel('Timmar per dag').fill('4')
    await page.getByLabel('Starttid').fill('18:00')
    await button('Spara').click()
    await page.getByText('Ange både starttid och sluttid.').waitFor()
    await page.getByLabel('Sluttid').fill('22:00')
    await button('Spara').click()
    await page.getByLabel('Sluttid').waitFor({state:'hidden'})
    assert.deepEqual(posted['/api/salary/employees/emp/worked-hours/batch'],{
      dates:['2026-03-10','2026-03-11'],hours:4,start_time:'18:00',end_time:'22:00'})
    console.log(width,'F33 OK')
    await page.close()
  }
  assert.deepEqual(errors,[])
}finally{await browser.close()}
