// Disabled UI tested only in an isolated bundle. No requests leave Chromium.
import { readFileSync } from 'node:fs'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const bundle = await build({
  stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
    import {createRoot} from 'react-dom/client'
    import {DigitalInlamning} from '@/components/bokslut/DigitalInlamning'
    const root=createRoot(document.querySelector('main'))
    window.show=id=>root.render(<DigitalInlamning periodId={id}/>)
    window.show('2025')
  `},
  bundle:true,write:false,jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},
  plugins:[{name:'local-panel',setup(b){
    b.onLoad({filter:/DigitalInlamning\.tsx$/},({path})=>{
      const source=readFileSync(path,'utf8')
      assert(source.includes('const INLAMNING_COMING_SOON = true'))
      return {contents:source.replace('const INLAMNING_COMING_SOON = true','const INLAMNING_COMING_SOON = false'),loader:'tsx'}
    })
    b.onLoad({filter:/use-toast\.tsx?$/},()=>({contents:'export const useToast=()=>({toast:msg=>window.notices.push(msg)})'}))
  }}],
})
const browser=await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium'})
try{
  for(const width of [390,1280]){
    const page=await browser.newPage({viewport:{width,height:900}})
    const errors=[]
    page.on('pageerror',err=>errors.push(err.message))
    await page.route('**/*',route=>route.abort())
    await page.setContent('<main></main>')
    await page.evaluate(()=>{
      window.notices=[]
      window.fetch=async (url,options={})=>{
        if(url.endsWith('/status')) return Response.json({data:{environment:'test'}})
        if(url.includes('submissions?'))return Response.json(window.historyFail?{message:'missing'}:{data:[]})
        if(url.endsWith('/poll-events'))return Response.json(window.poll.body,{status:window.poll.status})
        if(url.endsWith('/validate'))return Response.json(window.validation.body,{status:window.validation.status})
        if(options.method==='POST' && url.endsWith('/submissions'))return Response.json({data:window.upload})
        throw Error('unexpected request')
      }
    })
    await page.addScriptTag({content:bundle.outputFiles[0].text})
    const button=name=>page.getByRole('button',{name,exact:true})
    const notice=async name=>{
      await page.evaluate(()=>window.notices=[])
      await button(name).click()
      await page.waitForFunction(()=>window.notices.length>0,null,{timeout:4000})
      return page.evaluate(()=>window.notices.at(-1))
    }
    await page.getByText('Inga inlämningar ännu.').waitFor()
    for(const [status,body] of [[503,{message:'failure'}],[200,{}],[200,{data:{applied:-1}}]]){
      await page.evaluate(poll=>window.poll=poll,{status,body})
      assert.equal((await notice('Uppdatera status')).variant,'destructive')
    }
    await page.evaluate(()=>window.poll={body:{data:{applied:0}},status:200})
    assert.match((await notice('Uppdatera status')).title,/Inga nya/)
    await page.evaluate(()=>{window.poll.body.data.applied=1;window.historyFail=true})
    assert.equal((await notice('Uppdatera status')).variant,'destructive')
    await page.evaluate(()=>window.historyFail=false)
    await button('Läs in historiken igen').click()
    await page.getByText('Inga inlämningar ännu.').waitFor()
    assert.match((await notice('Uppdatera status')).title,/uppdaterad/)
    await page.evaluate(()=>window.validation={status:200,body:{data:{ok:true,error_count:0,warning_count:0,issues:[]}}})
    await button('Validera').click()
    await page.getByText('Klar för inlämning').waitFor()
    await page.evaluate(()=>window.validation.status=503)
    assert.equal((await notice('Validera')).variant,'destructive')
    assert.equal(await page.getByText('Klar för inlämning').count(),0)
    await page.evaluate(()=>window.validation.status=200)
    await button('Validera').click()
    await page.getByText('Klar för inlämning').waitFor()
    for(const [id,value] of Object.entries({'avsandare-pnr':'198001019876',pnr:'198001019876',fornamn:'Test',efternamn:'Test',epost:'test@example.test'})){
      await page.locator('#di-'+id).fill(value)
    }
    await page.evaluate(()=>window.upload={outcome:'uploaded',utfall:[]})
    assert.equal((await notice('Kontrollera och skicka in')).variant,'destructive')
    assert.equal(await page.getByText('Uppladdad till eget utrymme',{exact:true}).count(),0)
    await page.evaluate(()=>window.show('2026'))
    await page.waitForFunction(()=>document.querySelector('#di-fornamn')?.value==='')
    await page.evaluate(()=>window.upload={outcome:'uploaded',submissionId:'sub1',idnummer:'12345',url:'https://example.test/receipt',utfall:[],subscriptionConfirmed:false})
    for(const [id,value] of Object.entries({'avsandare-pnr':'198001019876',pnr:'198001019876',fornamn:'Test',efternamn:'Test',epost:'test@example.test'})){
      await page.locator('#di-'+id).fill(value)
    }
    await notice('Kontrollera och skicka in')
    await page.getByText('Uppladdad till eget utrymme',{exact:true}).waitFor()
    await page.getByText(/Automatisk statusuppdatering kunde inte bekräftas/).waitFor()
    assert(await button('Kontrollera och skicka in').isDisabled())
    assert.deepEqual(errors,[])
    console.log('PASS',width,'D2')
    await page.close()
  }
}finally{await browser.close()}
