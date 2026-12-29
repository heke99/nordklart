// Isolated UI regression for F05. The extension need not be enabled.
// Supabase is replaced by a per-page fixture. No push permission is requested.
import { build } from 'esbuild'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const bundle = await build({
  stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
    import {createRoot} from 'react-dom/client'
    import Workspace from '@/components/extensions/general/PushNotificationsWorkspace'
    import Import from '@/components/import/CustomersEditStep'
    const row = {name:'Lab',row_index:2,customer_type:'individual',country:'Sweden',default_payment_terms:30,
      defaulted_fields:['customer_type','country','default_payment_terms'],duplicate_match:{existing_name:'Lab'},
      is_valid:true,validation_errors:[]}
    createRoot(document.querySelector('main')).render(<>
      <Workspace />
      <Import rows={[row]} onExecute={(rows,update)=>window.result={rows,update}} isLoading={false}/>
    </>)
  ` },
  plugins: [{ name: 'local', setup(builder) {
    builder.onResolve({filter: /\/(supabase\/client|ui\/use-toast)$/}, ({path}) => ({path,namespace:'local'}))
    builder.onLoad({filter: /.*/, namespace:'local'}, () => ({contents:`
      export const useToast=()=>({toast:message=>window.lastToast=message})
      const start={id:'settings',user_id:'user',missing_underlag_enabled:true,
        tax_deadlines_enabled:true,invoice_reminders_enabled:true,quiet_start:'21:00',quiet_end:'08:00'}
      export const createClient=()=>({
        auth:{getUser:async()=>({data:{user:{id:'user'}}})},
        from(table){
          if(table!=='notification_settings')throw Error('wrong table')
          const filters={}
          let changes
          return {
            async upsert(fields,options){
              if(fields.user_id!=='user'||!options.ignoreDuplicates)throw Error('invalid initialization')
              return {}
            },
            eq(key,value){filters[key]=value;return this},
            update(fields){changes=fields;return this},
            select(){return this},
            async single(){
              if(filters.user_id!=='user'||(changes&&filters.id!=='settings'))throw Error('wrong row')
              if(window.failed&&changes)return {error:{message:'unavailable'}}
              const row=JSON.parse(sessionStorage.getItem('saved'))||start
              if(changes){
                window.lastUpdate=changes
                Object.assign(row,changes)
                sessionStorage.setItem('saved',JSON.stringify(row))
              }
              return {data:row}
            }
          }
        }
      })
    `}))
  }}],
  define: {'process.env.NODE_ENV':'"production"'}, bundle:true, jsx:'automatic', write:false,
})
const browser = await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium'})
try {
  for (const width of [390,1440]) {
    const page = await browser.newPage({viewport:{width,height:844},serviceWorkers:'block'})
    page.setDefaultTimeout(15000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.route('**/*', route => route.request().url()==='http://localhost/'
      ? route.fulfill({contentType:'text/html',body:'<main></main>'}) : route.abort())
    const open = async () => {
      await page.goto('http://localhost/')
      await page.addScriptTag({content:bundle.outputFiles[0].text})
      await page.getByRole('switch',{name:'Saknade underlag'}).waitFor()
    }
    await open()
    const toggle=page.getByRole('switch',{name:'Saknade underlag'})
    assert.equal(await toggle.isChecked(),true)
    await toggle.click()
    await page.locator('#missing-underlag[aria-checked=false]').waitFor()
    assert.deepEqual(await page.evaluate(()=>window.lastUpdate),{missing_underlag_enabled:false})
    await open()
    assert.equal(await toggle.isChecked(),false)
    await page.evaluate(()=>window.failed=true)
    await toggle.click()
    await page.waitForFunction(()=>window.lastToast?.variant==='destructive')
    assert.equal(await toggle.isChecked(),false)

    await page.locator('#update-duplicates').click()
    await page.getByText('Fler uppgifter').click()
    await page.getByText('Behåll befintliga').waitFor()
    const submit=page.getByRole('button',{name:'Importera 1 rad'})
    await submit.click()
    assert.deepEqual(await page.evaluate(()=>window.result.rows[0].defaulted_fields),
      ['customer_type','country','default_payment_terms'])
    await page.getByRole('combobox',{name:'Kundtyp på rad 2'}).click()
    await page.getByRole('option',{name:'EU-företag',exact:true}).click()
    await submit.click()
    const result=await page.evaluate(()=>window.result)
    assert.equal(result.update,true)
    assert.equal(result.rows[0].customer_type,'eu_business')
    assert.deepEqual(result.rows[0].defaulted_fields,['country','default_payment_terms'])
    assert.deepEqual(errors,[])
    console.log(width,'opt-out, reload, failed save, import and explicit type OK')
    await page.close()
  }
} finally { await browser.close() }
