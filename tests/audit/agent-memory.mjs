// CHROMIUM=/usr/bin/chromium node tests/audit/agent-memory.mjs
// Simulate failed reads, interrupted mutations and adding a fact while filtering preferences.
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const mocks = {
  'next/link':'export default "a"',
  'next/navigation':"export const useRouter=()=>({}), usePathname=()=>'/chat'",
  './AgentAvatar':'export default ()=>null',
  './AgentSheetProvider':'export const useAgentSheet=()=>({identity:{}})',
  '@/lib/hooks/use-can-write': 'export const useCanWrite=()=>({canWrite:true})',
  '@/components/ui/use-toast': 'export const useToast = () => ({toast:console.log})',
}
const bundle = await build({
  bundle: true, jsx: 'automatic', write: false, define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [{ name: 'fixture', setup(b) {
    b.onResolve({ filter: /.*/ }, ({ path }) => Object.hasOwn(mocks,path) ? {path,namespace:'mock'} : null)
    b.onLoad({ filter: /.*/, namespace:'mock' }, ({path}) => ({contents:mocks[path],resolveDir:root}))
  } }],
  stdin: { resolveDir: root, loader: 'tsx', contents: `
    import {createRoot} from 'react-dom/client'
    import {AgentMemoryPanel} from '@/components/settings/AgentMemoryPanel'
    import ChatSidebar from '@/components/agent/ChatSidebar'
    let lists=0
    localStorage.setItem('Nordklart:chat-sidebar-collapsed','false')
    window.patches=0
    const base={id:'one',kind:'preference',content:'Leverans via brev',source:'user_taught',is_active:true,is_pinned:false,created_at:'2026-04-04'}
    window.fetch=async (url,options={})=>{
      if(options.method==='PATCH') {
        if(url.includes('conversations')) window.patches++
        throw new Error('offline')
      }
      if(options.method==='POST') return Response.json({data:{...base,id:'two',...JSON.parse(options.body)}})
      if(!lists++) return Response.json({}, {status:503})
      return Response.json({data:[base,{...base,id:'hidden',is_active:false,content:'Dold anteckning'}]})
    }
    createRoot(document.querySelector('main')).render(<><AgentMemoryPanel />
      <ChatSidebar initialConversations={[{id:'one',title:'Provkonversation',intent_id:'chat',created_at:'2026-04-04'}]} />
    </>)
  ` },
})
const browser = await chromium.launch({executablePath:process.env.CHROMIUM})
try {
  for (const width of [390,1280]) {
    const page = await browser.newPage({viewport:{width,height:820}})
    page.on('pageerror',err=>console.error(err.message))
    await page.route('**/*', r=>r.fulfill({ contentType:'text/html', body:'<!doctype html><meta charset="utf-8"><main></main>' }))
    await page.goto('http://localhost/')
    await page.evaluate(()=>{window.process={env:{NODE_ENV:'production'}}})
    await page.addScriptTag({content:bundle.outputFiles[0].text})
    await page.getByText('Minnena kunde inte hämtas.').waitFor()
    assert.equal(await page.getByText('Inga minnen ännu').count(),0)
    await page.getByRole('button',{name:'Försök igen'}).press('Enter')
    const row=page.getByText('Leverans via brev')
    await row.waitFor()
    assert.equal(await page.getByText('Dold anteckning').count(),0)
    for (const name of ['Fäst','Dölj']) {
      await page.getByRole('button',{name, exact:true}).click()
      await row.waitFor()
      assert.equal(await page.getByRole('button',{name:'Fäst', exact:true}).count(),1)
    }
    const filter=page.getByRole('button',{name:'Preferenser'})
    await filter.click()
    assert.equal(await filter.getAttribute('aria-pressed'),'true')
    await page.getByRole('button',{name:'Lägg till minne'}).click()
    await page.locator('textarea').fill('Nytt faktum')
    await page.getByRole('button',{name:'Spara'}).click()
    await page.locator('textarea').waitFor({state:'detached'})
    assert.equal(await page.getByText('Nytt faktum').count(),0)
    await row.waitFor()
    for (const name of ['Fäst konversation','Arkivera konversation']) {
      const action=page.getByRole('button',{name, exact:true})
      await action.click()
      await page.getByText('Provkonversation').waitFor()
      assert.equal(await page.getByRole('button',{name:'Fäst konversation', exact:true}).count(),1)
    }
    assert.equal(await page.evaluate(()=>window.patches),2)
    await page.close()
    console.log('F122 F186 F208 OK',width)
  }
} finally { await browser.close() }
