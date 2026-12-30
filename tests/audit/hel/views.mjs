import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs'
import {paths} from '../ui/paths.mjs'
import {context,origin,launch,sql,clean} from '../ui/lab.mjs'
import {out,read} from '../inventory.mjs'
if (!sql('show data_directory').endsWith('/pghel14')||origin!=='http://127.0.0.1:3420')throw Error('Local pghel14 fixture required')
const folder=out+'/hel'
mkdirSync(folder,{recursive:true})
const tests=read('docs/audits/system/underlag/fort-vyer.tsv').trimEnd().split('\n').slice(1).map(l=>l.split('\t')).filter(r=>r[2]==='390')
if(tests.length!==176) throw Error('Expected 176 test targets')
const browser=await launch()
const file=folder+'/combined.json'
const results=existsSync(file)?JSON.parse(readFileSync(file,'utf8')):[]
const retry=process.argv.includes('--retry')
if(retry){
 for(let i=results.length-1;i>=0;i--){
  const r=results[i]
  if(['Hinder','HTTP','Kontrollera'].includes(r.status)||r.items.some(j=>j.press&& !['Vald','Öppnad'].includes(j.press)))results.splice(i,1)
 }
}
const safe=s=>clean(s).replace(/[0-9a-f]{24,}/gi,'[id]')
async function scan(p,view,role,missing){
 const path=paths[view]??view
 const row={view,role,status:'Hinder',http:0,errors:[],js:0,items:[],links:[]}
 p.setDefaultTimeout(5000)
 p.on('pageerror',()=>row.js++)
 p.on('response',r=>{const u=new URL(r.url());if(r.status()>=400&&u.origin===origin)row.errors.push([safe(u.pathname),r.status()])})
 const t=Date.now()
 const collected={}
 try{
  if(view.startsWith('/docs/api')){
    const res=await p.context().request.get(origin+path,{maxRedirects:0,timeout:14000})
    const dest=new URL(res.headers().location||path,origin)
    if(dest.origin!==origin)return {...row,http:res.status(),dest:dest.hostname,status:'Extern'}
  }
  const resp=await p.goto(origin+path,{waitUntil:'domcontentloaded',timeout:retry?85000:28000})
  row.http=resp?.status()
  await p.waitForTimeout(retry?1700:620)
  if(retry&&['/reports/sie-export','/reports/kpi','/reports/arsredovisning','/expenses/new','/expenses/[id]','/settings','/settings/backup','/year-end'].includes(view)){
    await p.waitForURL(u=>u.pathname!==path,{timeout:8500,waitUntil:'domcontentloaded'}).catch(()=>{})
  }
  const modal=view.includes('[[...')
  if(modal){
    await p.keyboard.press('Control+Comma')
    await p.getByRole('dialog').last().waitFor()
  }
  if(role!=='public'&&!modal&&!view.startsWith('/onboarding')){
    await p.locator('main :is(a,button,input,textarea):visible').first().waitFor({timeout:1400}).catch(()=>{})
    await p.waitForTimeout(340)
  }
  row.dest=safe(new URL(p.url()).pathname)
  row.ms=Date.now()-t
  if(!resp.ok())return {...row,status:'HTTP'}
  if(!modal&&new URL(p.url()).pathname!==path)return {...row,status:'Omdirigerad'}

  row.status='Öppnad'
  for(const width of missing){
    await p.setViewportSize({width,height:900})
    await p.waitForTimeout(retry?950:330)
  const stats=await p.evaluate(modal=>{
   for(const e of document.querySelectorAll('[data-nk14]'))e.removeAttribute('data-nk14')
   const root=modal?document.querySelector('[role=dialog]'):document
   const vis=e=>e.checkVisibility({opacityProperty:true,visibilityProperty:true})&&e.getBoundingClientRect().width>0&&e.getBoundingClientRect().height>0
   const controls=[...root.querySelectorAll('button,a[href],summary,[role=button],[role=link],[role=tab],[role=combobox],[role=switch],[role=checkbox],input,select,textarea')].filter(vis)
   const result={targets:[...root.querySelectorAll('[id]')].map(e=>e.id).filter(k=>/^[a-z][a-z0-9-]{0,40}$/i.test(k)),overflow:Math.max(0,document.documentElement.scrollWidth-innerWidth),items:[],links:[],problem:/application error:|this page could not be found|internal server error|något gick fel/i.test(document.body.innerText)}
   for(const [i,e] of controls.entries()){
     const r=e.getBoundingClientRect()
     const type=e.matches('a[href]')?'link':e.getAttribute('role')||e.localName
     const label=e.getAttribute('aria-label')||e.getAttribute('title')||e.innerText||e.getAttribute('placeholder')||e.labels?.[0]?.innerText||''
     const disabled=e.matches(':disabled,[aria-disabled=true]')
     const hitRight=r.left>=innerWidth||r.right<=0
     const has=e.getAttribute('aria-haspopup')||''
     const pick=!disabled&&(type==='combobox'&&e.localName==='button'||has==='menu'||e.localName==='summary'||type==='tab'&&e.getAttribute('aria-selected')==='false')
     if(pick)e.setAttribute('data-nk14',i)
     result.items.push({i,type,disabled,hitRight,has,pick,label,small:r.width<24||r.height<24})
     if(type==='link'){
       const u=new URL(e.href,location.href)
       const local=u.origin===location.origin&&!u.search&&!/\/(api|auth|logout|signout|invite|invoice-action)(\/|$)/.test(u.pathname)
       result.links.push({i,exact:local?u.pathname:null,kind:u.origin===location.origin?'local':u.protocol,path:u.origin===location.origin?u.pathname:u.hostname,hash:u.hash,params:[...u.searchParams.keys()].join(','),same:u.origin===location.origin&&u.pathname===location.pathname,anchor:!!u.hash&&!!document.getElementById(decodeURIComponent(u.hash.slice(1)))})
     }
   }
   return result
  },modal)

  for(const item of stats.items)item.label=safe(item.label)
  for(const l of stats.links){l.path=safe(l.path);l.hash=safe(l.hash);l.params=safe(l.params)}
  const sample=collected[width]={...row,...stats,width,status:stats.problem?'Kontrollera':'Öppnad'}
  const picks=sample.items.filter(x=>x.pick)
  const initial=p.locator('[role=tab][aria-selected=true]:visible').first()
  const back=await initial.count()?await initial.elementHandle().catch(()=>null):null
  for(const item of [...picks.filter(x=>x.type!=='tab').slice(0,6),...picks.filter(x=>x.type==='tab').slice(0,1)]){
    const el=p.locator('[data-nk14="'+item.i+'"]')
    if(!await el.isVisible())continue
    try{
      const k=item.type==='tab'?'[aria-selected=true]':'[aria-expanded=true]'
      if(width===360)await el.tap({timeout:retry?7500:3800})
      else await el.click({timeout:retry?7500:3800})
      item.press='Inget kvitto'
      await p.waitForTimeout(150)
      if(item.type==='tab') {
        item.press=await el.getAttribute('aria-selected')==='true'?'Vald':'Kontrollera flik'
        if(back && width!==missing.at(-1))await back.click({timeout:1800}).catch(()=>{})
        await p.waitForTimeout(160)
        break
      }
      const open=await el.evaluate((e,k)=>e.matches(k)||e.parentElement?.open===true,k).catch(()=>false)
      const popup=await p.locator('[role=listbox]:visible,[role=menu]:visible').count()
      if(open||popup)item.press='Öppnad'
      if(item.type==='combobox')item.options=await p.locator('[role=option]:visible').count()
      if(item.type==='summary')await el.click({timeout:900})
      else await p.keyboard.press('Escape')
      await p.waitForTimeout(95)
      item.closed=await el.evaluate(e=>e.getAttribute('aria-expanded')!=='true'&&e.parentElement?.open!==true).catch(()=>false)
    }catch{item.press=item.press?'Hinder efter klick':'Klickhinder'}
  }

   if(new URL(p.url()).pathname!==path&&!modal)break
  }
  return collected
 }catch(e){row.reason=e.name;return {...row,status:'Hinder'}}
}
const delay=ms=>new Promise(r=>setTimeout(r,ms).unref())
try{
 for(const role of ['owner','public','admin','viewer','new']){
   const todo=v=>[360,1280].filter(w=>!results.some(x=>x.role===role&&x.view===v&&x.width===w))
   const queue=tests.slice().sort(([a],[b])=>Number(a.startsWith('/chat'))-Number(b.startsWith('/chat'))).filter(([v,r])=>r===role&&todo(v).length)
   if(!queue.length)continue
   const ctx=await context(browser,role,360)
   await ctx.addInitScript(()=>{window.addEventListener('submit',e=>e.preventDefault(),true)})
   const job=async()=>{while(queue.length){
      const [v]=queue.shift(),missing=todo(v)
      const p=await ctx.newPage()
      const start=Date.now()
      const rows=await Promise.race([scan(p,v,role,missing),delay(retry?110000:46000)])
      for(const width of missing){
       const fallback={view:v,role,status:'Hinder',http:0,errors:[],js:0,items:[],links:[]}
       const row=rows?.status?rows:rows?.[width]||fallback
       results.push({...row,width})
      }
      writeFileSync(file,JSON.stringify(results))
      console.log(results.length,v,results.at(-1).status,results.at(-1).http,Date.now()-start)
      await Promise.race([p.close().catch(()=>{}),delay(1500)])
   }}
   if(retry)await job();else await Promise.all([job(),job()])
   await Promise.race([ctx.close().catch(()=>{}),delay(5000)])
 }
}finally{await browser.close()}
