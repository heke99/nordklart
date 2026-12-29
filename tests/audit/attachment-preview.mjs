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
        return Response.json({data:[{id:'one',file_name:'Prov.png',file_size_bytes:32,mime_type:'image/png'}]})
      }
      if(url!=='/api/documents/one') throw new Error(url)
      if(!previews++) await new Promise(resolve=>window.release=resolve)
      return Response.json({data:{download_url:'about:blank'}})
    }
    createRoot(document.querySelector('main')).render(<Attachments journalEntryId="entry" />)
  ` },
})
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
    const chooser=page.waitForEvent('filechooser')
    await page.keyboard.press('Enter')
    await (await chooser).setFiles([])
    await page.close()
    console.log('F97 OK',width)
  }
} finally { await browser.close() }
