// Inputs contain only synthetic records. Publish normalized paths and aggregate outcomes.
import { readFileSync,writeFileSync,existsSync } from 'node:fs'
import {context,launch,origin,sql} from '../ui/lab.mjs'
import {paths} from '../ui/paths.mjs'
import {repo,out} from '../inventory.mjs'
if(!sql('show data_directory').endsWith('/pghel14')||origin!=='http://127.0.0.1:3420')throw Error('Local pghel14 fixture required')
const folder=out+'/hel/'
const views=JSON.parse(readFileSync(folder+'combined.json','utf8'))
const file=folder+'visited.json'
const cache=existsSync(file)?JSON.parse(readFileSync(file,'utf8')):{}
const group=new Map()
const browser=process.argv.includes('--visit')?await launch():null
const write=(name,rows)=>{
 if(rows.some(r=>r.some(k=>/[\n\t]|[a-f0-9]{8}-[a-f0-9]{4}-|@audit\./i.test(String(k)))))throw Error('Unexpected raw data')
 writeFileSync(repo+'/docs/audits/system/underlag/hel-'+name+'.tsv',rows.map(r=>r.join('\t')).join('\n')+'\n')
}
const count=(rows,key)=>rows.reduce((c,r)=>{const a=key(r);c[a]=(c[a]||0)+1;return c},{})
const table=[['Vy','Roll','Bredd','Resultat','HTTP','Kontroller','Knappar','Inaktiva','Länkar','Tryckförsök','Kvitterade','JS-fel','Felsvar under prov','Breddöverskott px']]
const actions=[['Vy','Roll','Bredd','Ordning','Typ','Metod','Resultat','Stängning efter prov','Synliga alternativ']]
const failed=[['Vy','Roll','Bredd','Begärd lokal sökväg','HTTP']]
const assessments=[['Roll','Typ','Mål','Parameternamn','Ankare','Antal','Källvyer','Bedömning','Utfall','Ankarkontroll']]
views.sort((a,b)=>a.view.localeCompare(b.view)||a.role.localeCompare(b.role)||a.width-b.width)
for(const v of views){
 const head=[v.view,v.role,v.width]
 const clicks=v.items.filter(i=>i.press)
 const ok=clicks.filter(i=>['Vald','Öppnad'].includes(i.press)).length
 table.push([...head,v.status,v.http,v.items.length,v.items.filter(i=>i.type==='button').length,v.items.filter(i=>i.disabled).length,v.links.length,clicks.length,ok,v.js,v.errors.length,v.overflow??'—'])
 for(const i of clicks)actions.push([...head,i.i+1,i.type,v.width===360?'Pekskärm':'Mus',i.press,i.closed===undefined?'—':i.closed?'Stängd':'Kontrollera',i.options??'—'])
 for(const e of v.errors)failed.push([...head,...e])
 for(const l of v.links){
   const key=[v.role,l.kind,l.path,l.params||'—',l.hash||'—']
   const k=JSON.stringify(key)
   if(!group.has(k))group.set(k,{key,links:[],sources:new Set()})
   group.get(k).links.push(l)
   group.get(k).sources.add(v.view)
 }
}
try {
 for(const role of [...new Set(views.map(v=>v.role))]){
  let ctx
  for(const g of group.values()){
   if(g.key[0]!==role)continue
   const l=g.links[0]
   const knownPage=['/settings/api','/docs/api/webhooks'].includes(l.path)
   const exact=l.exact??(knownPage&&!l.params?l.path:null)
   let state='Ingen målsida prövad',value='—',anchor='—'
   const sameView=views.find(v=>v.role===role&&(paths[v.view]??v.view)===(exact??l.path)&&v.http&&v.status!=='Hinder'&&!v.view.includes('[[...'))
   const dynamic=new Set(g.links.map(link=>link.exact)).size>1
   const prefix=dynamic?'Stickprov, ':''
   if(l.kind!=='local')state='Utanför appen'
   else if(l.path.startsWith('/api/'))state='API, ingen åtgärd'
   else if(l.params)state='Parametrar, prövas separat i urval'
   else if(sameView){
      value=sameView.http+' '+sameView.status
      state=prefix+'samma adress och roll i vyprovet'
   }else if(exact&&/^\/(?!\/)/.test(exact)&&new URL(exact,origin).origin===origin&&(knownPage||!/\/(?:auth|api|logout|signout|invite|invoice-action|callback)(?:\/|$)/.test(exact))){
      const k=role+' '+exact
      if(browser&&(!cache[k]||cache[k]==='Hinder')){
        ctx??=await context(browser,role,1000)
        try{
         const r=await ctx.request.get(origin+exact,{maxRedirects:0,timeout:32000})
         cache[k]=String(r.status())
         await r.dispose()
        }catch{cache[k]='Hinder'}
        writeFileSync(file,JSON.stringify(cache))
      }
      if(cache[k]){state=prefix+'lokalt GET, första svar';value=cache[k]}
   }
   if(l.kind==='local'&&l.hash){
    const hits=g.links.filter(link=>link.same)
    if(hits.length)anchor=hits.filter(link=>link.anchor).length+' av '+hits.length+' på samma sida'
    else if(!l.params&&sameView?.targets)anchor=sameView.targets.includes(l.hash.slice(1))?'ID finns i målvyn':'ID ej belagt'
    else anchor='Separat kontroll krävs'
   }
   assessments.push([...g.key,g.links.length,g.sources.size,state,value,anchor])
  }
  await ctx?.close()
 }
}finally{await browser?.close()}
if(views.length===352){
 if(new Set(views.map(r=>[r.view,r.role,r.width].join(' '))).size!==352)throw Error('Duplicate view')
 const direct=[['Bredd','Kontroll','Förväntat','Uppmätt']]
 for(const w of [360,1280]){
  const list=JSON.parse(readFileSync(folder+'links-'+w+'.json','utf8'))
  if(list.some(x=>x[0].startsWith('Hinder')))throw Error('Recheck focused links')
  for(const [test,expected,actual] of list){
    const value=test==='V2 fakturor'?actual.replace(/^.* · (.*? kr att få in).*$/,'$1'):actual
    direct.push([w,test,expected,value.trim()])
  }
 }
 write('direktprov',direct)
 write('vyer',table)
 write('tryck',actions)
 write('lankar',assessments)
 write('felsvar',failed)
}
const links=views.flatMap(v=>v.links),items=views.flatMap(v=>v.items)
console.log(JSON.stringify({n:views.length,status:count(views,v=>v.status),links:count(links,l=>l.kind),press:count(items.filter(i=>i.press),i=>i.press),controls:items.length,groups:group.size,destinations:count(assessments.slice(1),r=>r[7]),hits:count(assessments.slice(1),r=>r[8]),errors:failed.length-1,types:count(items,i=>i.type)}))
