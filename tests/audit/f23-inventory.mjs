// Used by node tests/audit/f23.mjs --inventory. No access to live accounts or routes.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'

export function resolve(b){
  b.onResolve({filter:/^\.\/actions$/},({importer})=>importer.endsWith('/platform/companies/[companyId]/page.tsx')
    ?{path:'@/app/(dashboard)/platform/companies/[companyId]/actions',namespace:'mock'}:undefined)
  b.onResolve({filter:/^\.\/personnummer$/},({importer})=>importer.endsWith('/lib/salary/tax-column.ts')
    ?{path:'@/lib/salary/personnummer',namespace:'mock'}:undefined)
}

export function configure(mocks){
  mocks['@/lib/salary/personnummer']='export const extractBirthDate=()=>null'
  mocks['next/navigation']=mocks['next/navigation'].replace('push:()=>{}','push:()=>{},replace:()=>{}')+';export function notFound(){throw Error("missing page")}'
  mocks['@/lib/hooks/use-can-write']='export const useCanWrite=()=>({canWrite:window.testRole!=="viewer"})'
  mocks['@/lib/hooks/use-salary-defaults']='export const useSalaryDefaults=()=>({voucher_series:"A",vacation_rule:"procentregeln",semestertillagg_rate:0.0043})'
  mocks['@/lib/auth/platform']='export const requirePlatformRole=async()=>({role:"platform_admin"})'
  mocks['@/lib/platform/company-detail']='export const getPlatformCompanyDetail=async()=>({company:{id:"local",name:"Prov AB"},subscriptions:[],planVersions:[],users:[],grants:[],integrityIssues:[]})'
  mocks['@/lib/platform/company-overview']='export const accessStatusLabel=()=>"Prov", bankgiroStatusLabel=accessStatusLabel, companyKindLabel=accessStatusLabel,entityTypeLabel=accessStatusLabel'
  mocks['@/components/nordklart/NordklartShell']='export const NordklartPageShell=({children})=>children,NordklartStatCard=()=>null'
  mocks['@/app/(dashboard)/platform/companies/[companyId]/actions']=['addSubscriptionItem','grantCompanyAccess','revokeCompanyAccess','setCompanySubscription','createFiscalYear'].map(key=>'export const '+key+(key==='createFiscalYear'?'FromCompanyCardAction':'FromCardAction')+'=()=>{throw Error("unexpected write")}').join(';')
  for(const name of ['bookkeeping/JournalEntryForm','bookkeeping/year-end/ClosingEntryCard'])mocks['@/components/'+name]='export default ()=>null'
  for(const [folder,names] of Object.entries({
    'bookkeeping/year-end':['PreflightStep','DispositionsStep','AccrualsStep','InventoryCountCard','PreviewStep','ExecuteStep','ResultStep'],
    salary:['EmployeeBenefitsPanel','TaxTableStatus'],
    kpi:['KPIHeroCards','KPITrendChart','KPIExpenseMixChart','KPITopSuppliersChart','KPISettingsDialog'],
    reports:['BankReconciliationView'],
  }))for(const name of names)mocks['@/components/'+folder+'/'+name]='export const '+name+'=()=>null'
}

export const extraViews=`
import Salary from '@/app/(dashboard)/salary/page'
import Employee from '@/app/(dashboard)/salary/employees/[id]/page'
import NewEmployee from '@/app/(dashboard)/salary/employees/new/page'
import {PaymentFilePanel} from '@/components/salary/PaymentFilePanel'
import {SalarySettingsContent} from '@/components/settings/sections/SalarySettingsContent'
import Platform from '@/app/(dashboard)/platform/companies/[companyId]/page'
import YearEnd from '@/app/(dashboard)/bookkeeping/year-end/page'
import Books from '@/app/(dashboard)/bookkeeping/page'
import Kpi from '@/app/(dashboard)/kpi/page'
import Reports from '@/app/(dashboard)/reports/page'
import {FocusedReport} from '@/components/reports/FocusedReport'
import {KassaflodesanalysClient} from '@/app/(dashboard)/reports/kassaflodesanalys/KassaflodesanalysClient'
const stub=window.fetch
const employee={id:'local',first_name:'Test',last_name:'Person',personnummer:'',employment_type:'employee',is_sidoinkomst:true,salary_type:'monthly',f_skatt_status:'a_skatt'}
window.fetch=async (url,options)=>{
  if(options?.method&&options.method!=='GET')throw Error('Unexpected write')
  if(window.holdYears&&url.startsWith('/api/bookkeeping/fiscal-periods?')){
    await new Promise(resolve=>{window.releaseYears=resolve})
  }
  const ok=data=>Response.json({data})
  if(url==='/api/salary/runs'){
    const run={id:'run',period_year:2026,period_month:2,payment_date:'2026-02-25',status:'approved',total_gross:12000,total_net:9000,total_avgifter:3700}
    return ok([run,{...run,id:'previous',status:'corrected'},{...run,id:'original',status:'corrected'}])
  }
  if(url==='/api/salary/employees/local')return ok(employee)
  if(url.includes('year-end/runs'))return ok([])
  if(url.startsWith('/api/reports/')||url.includes('bokslut-readiness')||url.includes('/api/kpi/'))return ok(null)
  return stub(url)
}
window.inventory=async (path,role,holdYears)=>{
  window.testRole=role
  window.holdYears=holdYears
  window.releaseYears=null
  const views={
    '/bookkeeping':<Books/>,'/bookkeeping/year-end':<YearEnd/>,'/invoices':<Invoices/>,
    '/companies/new':<Company/>, '/invoices/new':<New/>, '/invoices/[id]/edit':<Editor mode="edit" initial={{...draft,items:draft.items.slice(0,1)}}/>,
    '/invoices/recurring/new':<NewRecurring/>, '/supplier-invoices/new':<Supplier/>,
    '/deadlines':<DeadlineFilters status="pending" type="all"/>,
    '/settings/automation':<AutomationSettingsContent/>,
    '/settings/tax':<form><TaxSettingsForm settings={{entity_type:'aktiebolag',vat_registered:true}}/></form>,
    '/settings/webhooks':<WebhooksSettingsContent/>,
    '/settings/invoicing':<PdfPrintSettings settings={{}} onUpdate={()=>{}}/>,
    '/settings/company':<CompanyMembersSection/>, '/settings/bookkeeping':<form><PeriodLockingSettings settings={{}}/></form>,
    '/settings/salary':<SalarySettingsContent/>,
    '/salary':<Salary/>, '/salary/employees/new':<NewEmployee/>,
    '/salary/employees/[id]':<Employee params={Promise.resolve({id:'local'})}/>,
    '/salary/runs/[id]':<PaymentFilePanel salaryRunId="run" paymentDate="2026-02-25" periodLabel="2026-02" defaultFormat="bg_lb"/>,
    '/reports':<Reports/>, '/reports/kassaflodesanalys':<KassaflodesanalysClient/>, '/kpi':<Kpi/>
  }
  const element=path.startsWith('/platform/')?await Platform({params:{companyId:'local'},searchParams:{}}):
    views[path]??(path.startsWith('/reports/')?<FocusedReport slug={path.split('/').pop()}/>:null)
  if(!element)throw Error(path)
  root.render(<div key={path+role} data-test-view={path+role}><button id="start">Start</button>{element}<button id="end">Slut</button></div>)
}
`

const inventory=readFileSync('docs/audits/system/underlag/ui-reglage.tsv','utf8').trimEnd().split('\n')
const rows=inventory.map((line,i)=>{
  const [path,role,w,,kind,,,disabled,status,,tab,size,height,,index,count]=line.split('\t')
  return {line:i+1,path,role,width:+w,kind,disabled,status,tab,size,height,index:+index,count:+count}
}).filter(e=>['nej','okänt'].includes(e.status))
// The inventory grouped repetitions even across non-adjacent fields. Never
// reconstruct an original DOM index by adding an offset to the first one.
const byLabel=text=>'[aria-label="'+text+'"]'
const year=byLabel('Räkenskapsår')
const customer=byLabel('Kund')
const amount=['#invoice-0-quantity','#invoice-0-unit_price']
const dates=['#invoice-invoice-date','#invoice-due-date']
const remove=byLabel('Ta bort fakturarad 1')
const deduction=byLabel('Skattereduktion, rad 1')
const employee={33:'#employment_type',38:'#salary_type',41:'#f_skatt_status'}
const mappings={
  '/platform/companies/[companyId]':{
    24:'select[name=plan_version_id]:required:not(:disabled)',25:'select[name=status]',
    26:['form:has(select[name=status]) input[name=current_period_end]','input[name=quantity]',
      'form:has(input[name=quantity]) input[name=current_period_end]','input[name=starts_at]','input[name=expires_at]'],
    32:'select[name=plan_version_id]:disabled',39:'select[name=grant_type]',52:['input[name=period_start]','input[name=period_end]'],
  },
  '/bookkeeping':{24:year,27:year,26:byLabel('Sortera verifikationer'),29:byLabel('Sortera verifikationer')},
  '/bookkeeping/year-end':{24:'#year-end-period'},
  '/companies/new':{0:'a[href="/app"]'},
  '/deadlines':{23:byLabel('Status'),24:byLabel('Typ')},
  '/invoices':{24:byLabel('Filtrera fakturor'),28:byLabel('Filtrera fakturor')},
  '/invoices/[id]/edit':{25:customer,26:customer,29:'#invoice-0-article',30:'#invoice-0-article',
    31:byLabel('Spara som artikel, rad 1'),34:amount,35:'#invoice-0-unit',36:'#invoice-0-unit',38:'#invoice-0-vat',
    39:'#invoice-0-vat',45:'#invoice-document-type',46:'#invoice-document-type',47:'#invoice-currency',
    48:'#invoice-currency',49:dates,51:'#invoice-delivery-date'},
  '/invoices/new':{27:customer,28:customer,31:remove,32:amount,33:'#invoice-0-unit',34:'#invoice-0-unit',
    36:'#invoice-0-vat',37:'#invoice-0-vat',38:remove,39:deduction,40:deduction,43:'#invoice-document-type',
    44:'#invoice-document-type',45:'#invoice-currency',46:'#invoice-currency',47:dates,49:'#invoice-delivery-date'},
  '/invoices/recurring/new':{26:'#customer_id',28:'#currency',30:'#interval_months',33:'#billing_timing',
    40:byLabel('Artikel'),44:byLabel('Enhet'),47:byLabel('Moms')},
  '/kpi':{24:year},'/reports':{23:year,20:year},
  '/reports/periodisk-sammanstallning':{24:year,25:'#ps-type',26:'#ps-year',27:'#ps-period'},
  '/reports/vat-declaration':{24:year,26:'#vat-type',27:'#vat-year',28:'#vat-period'},
  '/salary':{21:'a[href="/salary/runs/run"]',25:'a[href="/salary/runs/run"]'},
  '/salary/employees/[id]':{...employee,44:'#vacation_rule'},
  '/salary/employees/new':{...employee,46:'#tax_column',48:'#vacation_rule'},
  '/salary/runs/[id]':{27:'button[role=combobox]'},
  '/settings/automation':{37:[byLabel('Banktransaktioner'),byLabel('Leverantörsfakturamatchning')],
    38:byLabel('Kundfakturamatchning'),40:byLabel('Efter banksynk/import')},
  '/settings/bookkeeping':{42:'button#auto_lock_period_days'},
  '/settings/company':{49:byLabel('Roll för inbjudan'),50:byLabel('Roll för inbjudan'),52:byLabel('Ta bort exempel@example.invalid')},
  '/settings/invoicing':{49:['#pdf-ore-rounding','#pdf-show-ocr','#pdf-show-bankgiro','#pdf-show-plusgiro',
    '#pdf-show-swish','#pdf-show-logo','#pdf-show-company-name']},
  '/settings/salary':{37:'#voucher_series',39:'#vacation_rule',40:'#vacation_supplement'},
  '/settings/tax':{46:'#tax-fiscal-year-start',47:'#tax-fiscal-year-start'},
  '/settings/webhooks':{39:'#webhook-event'},
  '/supplier-invoices/new':{26:'#bill-supplier',27:'#bill-supplier',29:['#bill-invoice-date','#bill-due-date'],
    33:'#bill-currency',34:'#bill-currency'},
}
const results=[]
function targets(row){
  const mapping=mappings[row.path]??(row.path.startsWith('/reports/')?{24:year}:null)
  const selectors=[mapping?.[row.index]].flat()
  assert.equal(selectors.length,row.count,'Unmatched group on line '+row.line)
  return selectors.map((selector,idx)=>{
    assert.ok(selector,'Missing selector for line '+row.line)
    return {...row,selector,ordinal:idx+1,key:row.line+'-'+(idx+1),hidden:row.status==='okänt'}
  })
}

// Same backend DOM key as the original controls.mjs run. A single DOM
// control can appear in both the missing-name and the hidden-select sample.
async function tree(session){
  const dom=await session.send('DOM.getDocument',{depth:-1,pierce:true})
  const backend=new Map()
  function visit(node){
    const attrs=node.attributes??[]
    for(let i=0;i<attrs.length;i+=2)if(attrs[i]==='data-probe')backend.set(attrs[i+1],node.backendNodeId)
    for(const child of node.children??[])visit(child)
  }
  visit(dom.root)
  const {nodes}=await session.send('Accessibility.getFullAXTree')
  const visible=new Map(nodes.filter(n=>!n.ignored).map(n=>[n.backendDOMNodeId,n]))
  return key=>{
    assert.ok(backend.has(key),'Missing node '+key)
    return visible.get(backend.get(key))
  }
}

async function probe(page,session,group){
  const {path,role,width}=group[0]
  const plan=group.flatMap(targets)
  const holdYears=plan.some(row=>row.disabled==='ja'&&row.selector===year)
  await page.evaluate(args=>window.inventory(...args),[path,role,holdYears])
  if(holdYears){
    // Two original samples caught the fiscal year selector before the response.
    await page.waitForFunction(()=>typeof window.releaseYears==='function')
    const loading=page.getByRole('combobox',{name:'Räkenskapsår',exact:true})
    assert.ok(await loading.isDisabled())
    await page.evaluate(()=>{window.holdYears=false;window.releaseYears()})
    await page.waitForSelector(year+':enabled')
  }
  const ready=await page.waitForFunction(({id,plan})=>{
    if(document.querySelector('[data-test-view]')?.dataset.testView!==id)return false
    return plan.every(({selector})=>[...document.querySelectorAll(selector)].some(e=>e.getClientRects().length))
  },{id:path+role,plan},{timeout:12000}).catch(()=>null)
  const data=await page.evaluate(async plan=>{
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())))
    const controls=[]
    const mark=(element)=>{
      if(!element.dataset.probe)element.dataset.probe=String(controls.push(element))
      return element.dataset.probe
    }
    const result=plan.map(({selector,hidden,line})=>{
      const matches=[...document.querySelectorAll(selector)].filter(e=>e.getClientRects().length)
      if(matches.length!==1)throw Error('Line '+line+' '+selector+' found '+matches.length)
      const trigger=matches[0]
      const target=hidden?trigger.nextElementSibling:trigger
      if(!target)throw Error('No matching sibling for '+line)
      return {id:mark(target),trigger:mark(trigger),tag:target.localName,tab:target.tabIndex,
        disabled:trigger.matches(':disabled'),aria:target.getAttribute('aria-hidden')}
    })
    document.querySelector('#start').focus()
    window.tabOrder=[]
    document.querySelector('[data-test-view]').addEventListener('focusin',event=>{
      const id=event.target.dataset.probe
      if(id&&window.tabOrder.at(-1)!==id)window.tabOrder.push(id)
    })
    return result
  },plan)
  assert.ok(ready,'Controls did not settle on '+path)
  if(path==='/salary'){
    assert.equal(await page.locator('a[href="/salary/runs/new"]').count(),role==='viewer'?0:1)
    for(const [index,id] of ['run','previous','original'].entries()){
      const name='Öppna lönekörning 2026-02, '+(index?'Korrigerad, '+index+' av 2':'Godkänd')
      const link=page.getByRole('link',{name,exact:true})
      assert.equal(await link.getAttribute('href',{timeout:3000}),'/salary/runs/'+id)
    }
  }
  assert.equal(new Set(data.map(e=>e.id)).size,plan.length,'Repeated control on '+path)
  const read=await tree(session)
  // Follow the actual tab sequence until the last targeted enabled control.
  // Native date fields can have more than one internal segment.
  const goal=data.filter(e=>!e.disabled).map(e=>e.trigger)
  for(let n=0;n<150;n++){
    if(await page.evaluate(ids=>ids.every(id=>window.tabOrder.includes(id))||document.activeElement.id==='end',goal))break
    await page.keyboard.press('Tab')
  }
  const seen=await page.evaluate(()=>window.tabOrder)
  for(const [i,row] of plan.entries()){
    const current=data[i],node=read(current.trigger),name=node?.name?.value?.trim()??''
    const context=path+' '+width+' '+row.key
    if(row.hidden){
      assert.deepEqual([row.kind,row.size,row.height,row.tab],['select','1','1',"'-1"],context)
      assert.deepEqual([current.tag,current.tab,current.aria,read(current.id),seen.includes(current.id)],
        ['select',-1,'true',undefined,false],context)
      assert.equal(node?.role?.value,'combobox',context)
    }else{
      const tag=['combobox','switch'].includes(row.kind)?'button':row.kind
      assert.equal(current.tag,tag,context)
    }
    assert.ok(name&&!name.includes('invoice_editor.'),context+' missing accessible name')
    assert.equal(seen.includes(current.trigger),!current.disabled,context+' '+name)
    const tab=current.disabled?'inaktiv':String(seen.indexOf(current.trigger)+1)
    results.push([row.line,row.index,row.ordinal,path,role,width,row.kind,row.status,row.selector,
      row.hidden?'Dolt listfält':'Namngivet',node.role.value,name,tab])
  }
  if(path==='/invoices/new'){
    const vat=page.locator('#invoice-0-vat')
    assert.ok(await vat.isDisabled())
    await page.getByRole('combobox',{name:'Kund',exact:true}).click()
    await page.getByRole('option',{name:'Prov AB'}).click()
    await page.waitForSelector('#invoice-0-vat:enabled')
    await page.locator('#invoice-0-unit_price').focus()
    await page.keyboard.press('Tab')
    assert.ok(await vat.evaluate(e=>document.activeElement===e))
  }
}

export async function measure(page,width){
  const cases=Map.groupBy(rows.filter(row=>row.width===width),row=>row.path+' '+row.role)
  const session=await page.context().newCDPSession(page)
  try{
    for(const group of cases.values()){
      await probe(page,session,group)
      console.log(width,group[0].path,group[0].role,group.reduce((n,r)=>n+r.count,0))
    }
  }finally{await session.detach()}
}
export function check(){
  assert.equal(results.length,250)
  assert.equal(results.filter(r=>r[7]==='nej').length,184)
  assert.equal(results.filter(r=>r[7]==='okänt').length,66)
  assert.equal(new Set(results.map(r=>[r[3],r[4],r[5],r[8]].join('|'))).size,218)
  assert.equal(process.exitCode??0,0,'Browser errors')
  const title='Källrad|Första index|Del i grupp|Vy|Roll|Bredd|Tidigare typ|Hade namn|Synligt reglage|Nu|Roll i Chromium|Namn i Chromium|Tabbplats bland mätta'
  const tsv=[title.split('|'),...results.sort((a,b)=>a[0]-b[0]||a[2]-b[2])].map(r=>r.join('\t')).join('\n')+'\n'
  const file='docs/audits/system/underlag/reglage-omprov.tsv'
  if(process.argv.includes('--write'))writeFileSync(file,tsv)
  else assert.ok(readFileSync(file,'utf8')===tsv,'Result changed, review before regenerating '+file)
}
