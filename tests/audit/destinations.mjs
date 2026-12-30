// CHROMIUM=/usr/bin/chromium node tests/audit/destinations.mjs
// Real page components and SIE GET/generator. Synthetic auth, data, actions and navigation.
// Every browser request is intercepted locally, including the SIE download popup.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {compile} from 'tailwindcss'

const periods=[2024,2025].map(year=>({id:'p-'+year,name:String(year),period_start:year+'-01-01',period_end:year+'-12-31'}))
function database(tables){
  function query(table){
    let row=tables[table]
    const b={
      eq(field,value){if(table==='fiscal_periods'&&field==='id')row=tables[table].find(p=>p.id===value);return this},
      single:async()=>({data:row??null,error:null}),
      maybeSingle:async()=>({data:Array.isArray(row)?null:row??null,error:null}),
      then:resolve=>resolve({data:[],count:0,error:null}),
    }
    for(const k of ['select','neq','in','order','range','lt','lte','gte','gt','limit','is','or','not'])b[k]=()=>b
    return b
  }
  return {auth:{getUser:async()=>({data:{user:{id:'me',email:'kim@example.test'}}})},from:query,rpc:query}
}
function fixture(mocks){
  return {name:'fixture',setup(b){
    b.onResolve({filter:/.*/},({path})=>Object.hasOwn(mocks,path)?{path,namespace:'mock'}:undefined)
    b.onLoad({filter:/.*/,namespace:'mock'},({path})=>({contents:mocks[path],resolveDir:process.cwd()}))
  }}
}
const api=await build({entryPoints:['app/api/reports/sie-export/route.ts'],platform:'node',format:'esm',bundle:true,write:false,
  plugins:[fixture({
    'next/server':'export const NextResponse=Response',
    '@/lib/api/with-route-context':'export const withRouteContext=(_,handler)=>handler',
    '@/lib/errors/get-structured-error':'export const errorResponseFromCode=code=>{throw Error(code)}',
  })]})
const {GET}=await import('data:text/javascript;base64,'+Buffer.from(api.outputFiles[0].contents).toString('base64'))
const supabase=database({company_settings:{company_name:'Prov AB',entity_type:'aktiebolag',org_number:'5560125790'},fiscal_periods:periods})
const log={child:()=>log,error:(_,err)=>{throw err}}

const mocks={
  'server-only':'',
  'next/navigation':`const query=new URLSearchParams(location.search)
    export const useSearchParams=()=>query,redirect=x=>{throw Error(x)},notFound=()=>redirect('404'),
      useRouter=()=>({push:url=>location.assign(url),replace:url=>history.replaceState(null,'',url)})`,
  'next/link':'export default "a"',
  'next/dynamic':'export default ()=>()=>null',
  'next-intl':`import sv from '@/messages/sv.json'
    import {createTranslator} from 'use-intl/core'
    export const useTranslations=namespace=>createTranslator({namespace,locale:'sv',messages:sv})`,
  '@/components/ui/use-toast':'export const useToast=()=>({toast:()=>{}})',
  '@/contexts/CompanyContext':'const company={id:"C",name:"Prov AB"};export const useCompany=()=>({company}),useCompanyOptional=useCompany',
  '@/lib/supabase/server':'export const createClient=async()=>window.db, createServiceClient=()=>window.db',
  '@/lib/supabase/client':'export const createClient=()=>window.db',
  '@/lib/company/context':'export const getActiveCompanyId=async()=>"C"',
  '@/lib/platform/entitlements':'export const checkFeatureAccess=async()=>({allowed:true}),NORDKLART_FEATURES={}',
  '@/lib/auth/platform':'export const requirePlatformRole=async()=>({role:"platform_admin"})',
  '@/lib/platform/company-detail':`export const getPlatformCompanyDetail=async()=>({
    company:{id:'C',name:'Bolagsnamn'.repeat(8)+' AB'},commercial:{plan_name:'Provtjänst'},operational:{},
    users:[{membership_id:'m',full_name:'Kim Andersson',email:'prov'.repeat(15)+'@example.test'}],
    subscriptions:[],planVersions:[],integrityIssues:[],grants:[]})`,
  './actions':`const stop=()=>{throw Error('unexpected action')}
    export const addSubscriptionItemFromCardAction=stop,grantCompanyAccessFromCardAction=stop,revokeCompanyAccessFromCardAction=stop,
      setCompanySubscriptionFromCardAction=stop,createFiscalYearFromCompanyCardAction=stop,requestBankgiroApplicationAction=stop`,
  '@/lib/extensions/_generated/enabled-extensions':'export const ENABLED_EXTENSION_IDS=new Set()',
  '@/extensions/general/enable-banking/components/BankSelector':'export const BankSelector=()=>null',
  '@/extensions/general/enable-banking/components/BankConnectionStatus':'export const BankConnectionStatus=()=>null',
  '@/lib/import/account-mapper':'export const applyMappingOverride=()=>{}',
  blank:'export default ()=>null',
}
const contents=`
import {createRoot} from 'react-dom/client'
import Company from './app/(dashboard)/platform/companies/[companyId]/page'
import Companies from './app/(dashboard)/platform/companies/page'
import Workspace from './app/(onboarding)/onboarding/workspace/page'
import YearEnd from './app/(dashboard)/year-end/page'
import Bank from './app/(dashboard)/bank-automation/page'
import Bankgiro from './app/(dashboard)/payments/bankgiro/page'
import {AccountDangerZone} from './components/settings/AccountDangerZone'
import ImportPage from './app/(dashboard)/import/page'
const query=Object.fromEntries(new URLSearchParams(location.search))
window.db=(${database.toString()})({companies:{name:'Prov AB'},company_settings:{is_sandbox:false},onboarding_sessions:{id:'session',path:query.path}})
const routes={
  '/platform/companies/C':Company,'/platform/companies':Companies,
  '/onboarding/workspace':Workspace,'/year-end':YearEnd,'/bank-automation':Bank,'/payments/bankgiro':Bankgiro,
  '/settings/account':()=><AccountDangerZone/>,'/import':()=><ImportPage/>,
}
async function mount(){
  const view=await routes[location.pathname]({params:Promise.resolve({companyId:'C'}),searchParams:Promise.resolve(query)})
  createRoot(document.querySelector('main')).render(view)
}
mount()
`
const bundle=await build({minify:true,bundle:true,jsx:'automatic',write:false,metafile:true,define:{'process.env.NODE_ENV':'"production"','process.env':'{}'},
  stdin:{loader:'tsx',resolveDir:process.cwd(),contents},
  plugins:[fixture(mocks),{name:'unrelated',setup(b){
    b.onResolve({filter:/^@\/(components\/(import\/|extensions\/general\/NordklartMigrationWorkspace|transactions\/BankSyncStatusChip)|extensions\/general\/cloud-backup\/components\/CloudBackupCard)/},()=>({path:'blank',namespace:'mock'}))
  }}]})
const read=file=>readFileSync(file,'utf8')
const tw=await compile(read('node_modules/tailwindcss/index.css'))
const css=tw.build(Object.keys(bundle.metafile.inputs).filter(k=>k.startsWith('components/')||k.startsWith('app/')).map(read).join(' ').split(/[\s'"`]+/))
const origin='http://localhost'
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium'})
async function run(width){
  const context=await browser.newContext({viewport:{width,height:820},hasTouch:width<600,serviceWorkers:'block'})
  const errors=[],exports=[]
  let completion='ok',posts=0
  await context.route('**/*',async route=>{
    const req=route.request()
    const {origin:host,pathname,search}=new URL(req.url())
    if(host===origin){
      if(req.method()==='POST'&&pathname==='/api/onboarding/complete-core'){
        posts++
        if(completion==='offline')return route.abort()
        if(completion==='error')return route.fulfill({status:503,json:{error:'Sparfel'}})
        return route.fulfill({json:{data:{dashboard_href:'/app'}}})
      }
      if(req.method()==='GET'){
        if(pathname==='/bundle.js')return route.fulfill({contentType:'text/javascript',body:Buffer.from(bundle.outputFiles[0].contents)})
        if(pathname==='/api/company')return route.fulfill({json:{data:[]}})
        if(pathname==='/api/bookkeeping/fiscal-periods')return route.fulfill({json:{data:periods}})
        if(pathname==='/api/reports/sie-export'){
          exports.push(search)
          const res=await GET(new Request(req.url()),{supabase,companyId:'C',log,requestId:'synthetic'})
          return route.fulfill({headers:Object.fromEntries(res.headers),status:res.status,body:Buffer.from(await res.arrayBuffer())})
        }
        if(req.isNavigationRequest()&&!pathname.startsWith('/api/'))return route.fulfill({contentType:'text/html',body:
          '<!doctype html><meta charset="utf-8"><script>window.process={env:{}}</script><style>'+css+'</style><main style="padding:16px"></main><script src="/bundle.js"></script>'})
      }
    }
    errors.push(req.url())
    return route.abort()
  })
  const page=await context.newPage()
  page.setDefaultTimeout(15000)
  page.on('pageerror',err=>{errors.push(err.message);console.error(err.stack?.slice(0,350))})
  const role=(role,name)=>page.getByRole(role,{name,exact:true})
  const goto=url=>page.goto(origin+url,{waitUntil:'commit'})
  const at=url=>page.waitForURL(origin+url)

  async function F161(){
    await goto('/platform/companies/C')
    const back=role('link','Alla bolag')
    await back.waitFor()
    for(const scale of ['150%','100%']){
      await page.evaluate(scale=>document.documentElement.style.fontSize=scale,scale)
      for(const [name,url] of [
        ['Felsökningsrapport','/api/platform/companies/C/troubleshooting'],
        ['Administrera bokslut','/bookkeeping/year-end?company_id=C'],
        ['Alla bolag','/platform/companies'],
      ]){
        const link=role('link',name)
        assert.equal(await link.getAttribute('href'),url)
        const ok=await link.evaluate(el=>{
          window.scrollBy(0,el.getBoundingClientRect().top-100)
          const r=el.getBoundingClientRect()
          return r.left>=0&&r.right<=innerWidth&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
        })
        assert.ok(ok,name+' '+scale)
      }
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width,'page width at '+scale)
    }
    if(width<600)await back.tap()
    else await back.click()
    await at('/platform/companies')
    await role('heading','Bolag, byråer och åtkomst').waitFor()
  }
  async function F89(){
    for(const [path,label,url,title] of [
      ['year_end_one_time','Öppna bokslut','/year-end','Bokslut från SIE eller befintlig bokföring'],
      ['bank_automation','Fortsätt till bankautomation','/bank-automation','Automatiserad bokföring med granskning först'],
      ['bankgiro_autogiro','Öppna Bankgiro','/payments/bankgiro?start=1#bankgiro-application-form','Bankgiro och Autogiro som tillägg'],
    ]){
      await goto('/onboarding/workspace?path='+path)
      const button=role('button',label)
      completion='error'
      await button.click()
      await page.getByRole('alert').filter({hasText:'Sparfel'}).waitFor()
      completion='offline'
      await button.click()
      await page.getByRole('alert').filter({hasText:'Kunde inte öppna arbetsytan just nu.'}).waitFor()
      completion='ok'
      await button.click()
      await at(url)
      await role('heading',title).waitFor()
      if(url.includes('#'))await page.locator('#bankgiro-application-form').waitFor()
    }
    assert.equal(posts,9)
  }
  async function V6(){
    await goto('/settings/account')
    const link=role('link','Exportera bokföringsdata (SIE)')
    await link.click()
    await at('/import?view=export#sie-export')
    await role('combobox','Räkenskapsår').click()
    await page.getByRole('option',{name:/2024/}).click()
    const checkbox=page.locator('#sie-export input[type=checkbox]')
    assert.ok(await checkbox.isChecked())
    for(const exclude of [true,false]){
      if(!exclude)await checkbox.uncheck()
      const [download]=await Promise.all([page.waitForEvent('download'),role('button','Ladda ner SIE').click()])
      assert.equal(download.suggestedFilename(),'export_p-2024.se')
      assert.equal(exports.at(-1),'?period_id=p-2024'+(exclude?'&exclude_closing=true':''))
      const file=readFileSync(await download.path(),'latin1')
      assert.match(file,/#FORMAT PC8/)
      assert.match(file,/#SIETYP 4/)
      assert.match(file,/#RAR 0 20240101 20241231/)
    }
    await page.goBack()
    await at('/settings/account')
    await link.waitFor()
  }
  for(const test of [F161,F89,V6]){
    if(process.argv.length>2&&!process.argv.includes(test.name))continue
    try{await test();console.log(width,test.name,'OK')}
    catch(err){errors.push(test.name);console.error(width,test.name,err.message.slice(0,380),page.url(),(await page.locator('body').innerText()).slice(0,190))}
  }
  await context.close()
  assert.deepEqual(errors,[])
}
try{for(const width of [390,320,430,1280])await run(width)}finally{await browser.close()}
