// CHROMIUM=/usr/bin/chromium node tests/audit/attachment-preview.mjs
// No upload or signed URL is used. Only the document API and app shell are simulated.
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const mocks = {
  'next-intl': `import sv from '@/messages/sv.json'
    export const useTranslations = ns => (key,args) => sv[ns][key].replace('{file}',args?.file || '')`,
  '@/components/ui/use-toast': 'export const useToast = () => ({toast:console.log})',
  '@/components/bookkeeping/InboxDocumentPicker': 'export default () => null',
}
const bundle = await build({
  bundle: true, jsx: 'automatic', write: false, define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [{ name: 'fixture', setup(b) {
    b.onResolve({ filter: /.*/ }, ({ path }) => Object.hasOwn(mocks,path) ? {path,namespace:'mock'} : null)
    b.onLoad({ filter: /.*/, namespace:'mock' }, ({path}) => ({contents:mocks[path],resolveDir:root}))
  } }],
  stdin: { resolveDir: root, loader: 'tsx', contents: `
    import {createRoot} from 'react-dom/client'
    import Attachments from '@/components/bookkeeping/JournalEntryAttachments'
    let lists=0, previews=0
    window.fetch=async (url) => {
      if(url.startsWith('/api/documents?')) {
        if (!lists++) return Response.json({}, {status:503})
        return Response.json({data:[{id:'one',file_name:window.probePdf?'Prov.pdf':'Prov.png',file_size_bytes:32,mime_type:window.probePdf?'application/pdf':'image/png'}]})
      }
      if(url!=='/api/documents/one') throw new Error(url)
      if(!previews++) await new Promise(resolve=>window.release=resolve)
      return Response.json({data:{download_url:'about:blank'}})
    }
    createRoot(document.querySelector('main')).render(<Attachments journalEntryId="entry" />)
  ` },
})
if(process.argv.includes('--pdf')){
  const {PDFDocument,rgb}=await import('pdf-lib')
  const {PNG}=await import('pngjs')
  const pdf=await PDFDocument.create()
  for(const n of [1,2]){
    const sheet=pdf.addPage()
    sheet.drawRectangle({x:0,y:0,width:sheet.getWidth(),height:sheet.getHeight(),color:n===1?rgb(0.9,0.3,0.3):rgb(0.3,0.3,0.9)})
    sheet.drawText('Provunderlag sida '+n,{x:40,y:700})
  }
  const bytes=Buffer.from(await pdf.save())
  const {createServer}=await import('node:http')
  const server=createServer((req,res)=>{
    if(req.url==='/api/documents/one/inline'){
      res.writeHead(200,{'Content-Type':'application/pdf','Content-Length':bytes.length,'Content-Disposition':'inline'})
      res.end(bytes)
    }else{
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'})
      res.end('<style>.hidden{display:none}object{width:90vw;height:60vh}</style><main></main><button id="after">Efter</button>')
    }
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  server.unref()
  const origin='http://127.0.0.1:'+server.address().port
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium'})
  try{
    const page=await browser.newPage()
    page.setDefaultTimeout(45000)
    await page.goto(origin)
    await page.evaluate(()=>window.probePdf=true)
    await page.addScriptTag({content:bundle.outputFiles[0].text})
    await page.getByRole('button',{name:'Försök igen'}).press('Enter')
    const preview=page.getByRole('button',{name:'Förhandsgranska Prov.pdf'})
    await preview.press('Enter')
    await page.waitForFunction(()=>!!window.release)
    await page.evaluate(()=>window.release())
    await page.locator('object').waitFor()
    const link=page.getByRole('link',{name:'Öppna Prov.pdf i ny flik'})
    const close=page.getByRole('button',{name:'Stäng förhandsgranskning'})
    const hasFocus=locator=>locator.evaluate(el=>document.activeElement===el)
    for(let i=0;i<4;i++)await page.keyboard.press('Tab')
    assert(await hasFocus(link))
    const [reader]=await Promise.all([page.waitForEvent('popup'),page.keyboard.press('Enter')])
    await reader.waitForLoadState()
    assert.equal(reader.url(),origin+'/api/documents/one/inline')
    // The native PDF viewer has a closed shadow root. Check the centre of
    // the rendered page, red for page one and blue for page two.
    await reader.bringToFront()
    const waitForPage=async n=>{
      let color
      for(let i=0;i<20;i++){
        await reader.waitForTimeout(500)
        const {data}=PNG.sync.read(await reader.screenshot({clip:{x:700,y:360,width:1,height:1}}))
        color=Array.from(data)
        if(n===1?data[0]-data[2]>100:data[2]-data[0]>100)return
      }
      assert.fail('Expected PDF page '+n+', got '+color)
    }
    await waitForPage(1)
    for(let i=0;i<20;i++){
      await reader.keyboard.press('Tab')
      await reader.keyboard.press('End')
      await reader.waitForTimeout(500)
      const {data}=PNG.sync.read(await reader.screenshot({clip:{x:700,y:360,width:1,height:1}}))
      if(data[2]-data[0]>100)break
    }
    await waitForPage(2)
    await reader.keyboard.press('Home')
    await waitForPage(1)
    await reader.close()
    await page.bringToFront()
    assert(await hasFocus(link))
    for(let i=0;i<20 && !await hasFocus(close);i++)await page.keyboard.press('Tab')
    assert(await hasFocus(close))
    await page.keyboard.press('Enter')
    await page.locator('object').waitFor({state:'detached'})
    assert(await hasFocus(preview))
    console.log('PASS PDF')
  }finally{await browser.close();server.close()}
  process.exit(0)
}
if(process.argv.includes('--orca')){
  const {runOrca}=await import('./orca.mjs')
  await runOrca({bundle,css:'.hidden{display:none}',scenario:async({page,focus,key})=>{
    await focus('button','Försök igen')
    await page.keyboard.press('Enter')
    await focus('button','Förhandsgranska Prov.png')
    await page.keyboard.press('Enter')
    await page.waitForFunction(()=>!!window.release)
    await page.evaluate(()=>window.release())
    await page.locator('[data-preview][aria-expanded=true]').waitFor()
    await key('Tab','Ersätt med ny version')
    await key('Escape',/Förhandsgranska Prov.png|infälld/)
    assert(await page.locator('[data-preview]').evaluate(el=>document.activeElement===el && el.ariaExpanded==='false'))
    await focus('button','Lägg till underlag')
    await page.keyboard.press('Enter')
    await key('Tab','Välj filer att ladda upp')
  }})
  process.exit(0)
}
const browser = await chromium.launch({executablePath:process.env.CHROMIUM})
try {
  for (const width of [390,1280]) {
    const page = await browser.newPage({viewport:{width,height:820}})
    await page.setContent('<style>.hidden{display:none}</style><main></main>')
    await page.addScriptTag({content:bundle.outputFiles[0].text})
    await page.getByText('Underlagen kunde inte läsas.').waitFor()
    assert.equal(await page.getByText('Inga underlag bifogade.').count(),0)
    await page.getByRole('button',{name:'Försök igen'}).press('Enter')
    const preview=page.getByRole('button',{name:'Förhandsgranska Prov.png'})
    await preview.press('Enter')
    await page.waitForFunction(()=>!!window.release)
    await page.keyboard.press('Escape')
    await page.evaluate(()=>window.release())
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
    assert.equal(await preview.getAttribute('aria-expanded'),'false')
    await preview.press('Enter')
    await page.locator('[data-preview][aria-expanded=true]').waitFor()
    await page.keyboard.press('Tab')
    await page.keyboard.press('Escape')
    assert.equal(await preview.getAttribute('aria-expanded'),'false')
    assert(await preview.evaluate(el=>document.activeElement===el))
    await page.getByRole('button',{name:'Lägg till underlag'}).press('Enter')
    await page.keyboard.press('Tab')
    assert.equal(await page.evaluate(()=>document.activeElement.ariaLabel),'Välj filer att ladda upp')
    const chooser=page.waitForEvent('filechooser',{timeout:60000})
    // Wait for Chromium to enable native chooser interception before Enter.
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(resolve)))
    const [opened]=await Promise.all([chooser,page.keyboard.press('Enter')])
    await opened.setFiles([])
    await page.close()
    console.log('F97 OK',width)
  }
} finally { await browser.close() }
