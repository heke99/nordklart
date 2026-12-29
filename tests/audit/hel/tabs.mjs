import {writeFileSync} from 'node:fs'
import {context,launch,origin,sql} from '../ui/lab.mjs'
import {repo} from '../inventory.mjs'
if(!sql('show data_directory').endsWith('/pghel14')||origin!=='http://127.0.0.1:3420')throw Error('Local pghel14 fixture required')
const browser=await launch()
const rows=[['Bredd','Val','Förväntad vy','Vald i förgrunden','Dialog synlig','Sida efter Escape']]
try{
 for(const width of [360,1280]){
  const ctx=await context(browser,'owner',width)
  const p=await ctx.newPage()
  await p.goto(origin+'/salary',{waitUntil:'domcontentloaded'})
  await p.goto(origin+'/settings/assistant',{waitUntil:'domcontentloaded'})
  for(const [name,value] of [['Kompetens','skills'],['FAQ','faq'],['Minne','memory']]){
   const tab=p.getByRole('tab',{name,exact:true}).last()
   await tab.waitFor()
   if(width===360)await tab.tap()
   else await tab.click()
   await p.waitForURL(u=>u.pathname==='/settings/assistant'&&(u.searchParams.get('view')||'memory')===value)
   await p.waitForTimeout(1400)
   const dialog=await p.locator('[role="dialog"]:visible').count()
   const active=(dialog?p.locator('[role="dialog"]:visible').last():p).getByRole('tab',{name,exact:true})
   const selected=await active.getAttribute('aria-selected')
   rows.push([width,name,value,selected==='true'?'Ja':'Nej',dialog?'Ja':'Nej','—'])
   if(name==='Minne'&&dialog){
    await p.keyboard.press('Escape')
    await p.waitForURL(u=>u.pathname!=="/settings/assistant",{waitUntil:"domcontentloaded",timeout:12000}).catch(()=>{})
    await p.waitForTimeout(2300)
    rows.at(-1)[5]=new URL(p.url()).pathname
   }
  }
  await ctx.close()
 }
}finally{await browser.close()}
const text=rows.map(r=>r.join('\t')).join('\n')+'\n'
console.log(text)
writeFileSync(repo+'/docs/audits/system/underlag/hel-flikar.tsv',text)
