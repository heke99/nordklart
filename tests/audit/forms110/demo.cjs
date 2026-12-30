const esbuild=require(process.cwd()+'/node_modules/esbuild')
const mocks={
 'next-intl':"export const useTranslations=()=>Object.assign(key=>key,{rich:key=>key}),useLocale=()=>'sv-SE'",
 '@/components/ui/use-toast':'const toast=console.log;export const useToast=()=>({toast})',
 '@/lib/hooks/use-can-write':'export const useCanWrite=()=>({canWrite:true})',
 '@/contexts/CompanyContext':"export const useCompany=()=>({company:{id:'org',entity_type:'aktiebolag'}})",
 '@/lib/hooks/use-unsaved-changes':'export function useUnsavedChanges(){}',
 '@/lib/errors/get-error-message':'export const getErrorMessage=()=>""',
 '@/components/ui/confirmation-dialog':'export function ConfirmationDialog(){return null}',
 '@/components/bookkeeping/JournalEntryReviewContent':'export function JournalEntryReviewContent(){return null}',
 '@/components/bookkeeping/ActivateAccountsDialog':'export function ActivateAccountsDialog(){return null}',
}
for(const name of ['AccountCombobox','DocumentUploadZone','BookingTemplatePicker','CreatePeriodDialog'])mocks['@/components/bookkeeping/'+name]='export default function Placeholder(){return null}'
esbuild.build({bundle:true,jsx:'automatic',platform:'browser',outfile:process.env.FORM_OUTPUT+'/ui.js',define:{'process.env.NODE_ENV':'"production"'},
stdin:{contents:`import {createRoot} from 'react-dom/client'
import {useState} from 'react'
import {AutomationSettingsContent} from './components/settings/sections/AutomationSettingsContent'
import {AddAccountDialog} from './components/bookkeeping/AddAccountDialog'
import JournalEntryForm from './components/bookkeeping/JournalEntryForm'
const base={min_auto_confidence:.95,min_suggestion_confidence:.7,max_auto_book_amount:100,bank_transaction_mode:'auto_safe',invoice_payment_matching_mode:'suggest',supplier_invoice_matching_mode:'suggest',bank_import_after_sync_mode:'process_pending'}
window.saved=[]
window.fetch=async (url,options={})=>{
 const respond=data=>new Response(JSON.stringify({data}))
 if(options.method==='PUT'||options.method==='POST'){
  const row=JSON.parse(options.body);window.saved.push(row)
  if(options.method==='PUT')Object.assign(base,row)
  return respond({id:'saved'})
 }
 if(url==='/api/automation/settings')return respond(base)
 if(url==='/api/settings')return await new Promise(resolve=>window.finish=()=>resolve(respond({default_voucher_series:'B'})))
 if(url.includes('fiscal-periods'))return respond([{id:'fy',period_start:'2026-01-01',period_end:'2026-12-31'}])
 if(url.includes('voucher-sequences'))return respond({next:1})
 return respond([])
}
function App(){
 const [open,setOpen]=useState(false)
 const [count,rerender]=useState(0)
 return <>
 <AutomationSettingsContent key={count}/>
 <button id="reload" onClick={()=>rerender(count+1)}>Reload</button>
 <button id="add" onClick={()=>setOpen(true)}>Add</button>
 <AddAccountDialog open={open} onOpenChange={setOpen} onCreated={()=>{}}/>
 <JournalEntryForm initialDescription="Prov" initialDate="2026-06-11" initialLines={[{account_number:'1930',debit_amount:'125',credit_amount:'',line_description:''},{account_number:'6540',credit_amount:'125',debit_amount:'',line_description:''}]}/>
 </>
}
createRoot(document.getElementById('root')).render(<App/>)`,resolveDir:process.cwd(),loader:'jsx'},plugins:[{name:'fixture',setup(b){
 b.onResolve({filter:/.*/}, args=>Object.hasOwn(mocks,args.path)?{path:args.path,namespace:'fixture'}:null)
 b.onLoad({filter:/.*/,namespace:'fixture'},args=>({loader:'jsx',contents:mocks[args.path],resolveDir:process.cwd()}))
}}]}).catch(()=>process.exitCode=1)
