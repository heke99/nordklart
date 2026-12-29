const esbuild=require(process.cwd()+'/node_modules/esbuild')
const mocks={
 'next-intl':"export const useTranslations=()=>Object.assign(key=>key,{rich:key=>key}),useLocale=()=>'sv-SE'",
 'next/link':'export default function Link(){return null}',
 'next/navigation':"export const useSearchParams=()=>new URLSearchParams(),useRouter=()=>({refresh(){},push(url){window.destination=url}})",
 '@/lib/supabase/client':"export function createClient(){return {channel(){return this},on(){return this},subscribe(){return this},removeChannel(){}}}",
 '@/lib/hooks/use-can-write':'export const useCanWrite=()=>({canWrite:true})',
 '@/components/ui/use-toast':'const toast=console.log;export const useToast=()=>({toast})',
 '@/components/ui/confirmation-dialog':'export function ConfirmationDialog(){return null}',
 '@/components/bookkeeping/AttachDocumentPreview':'export function AttachDocumentPreview(){return null}',
 '@/components/bookkeeping/MatchTransactionInvoicePreview':'export function MatchTransactionInvoicePreview(){return null}',
}
esbuild.build({bundle:true,jsx:'automatic',platform:'browser',outfile:process.env.FORM_OUTPUT+'/ui.js',define:{'process.env.NODE_ENV':'"production"'},
stdin:{contents:`import {createRoot} from 'react-dom/client'
import AgentOnboarding from './components/onboarding/agent/AgentOnboarding'
import Pending from './app/(dashboard)/pending/page'
const rows=Array.from({length:Number(new URL(location.href).searchParams.get('total')??54)},(_,index)=>({id:String(index+1),status:"pending",title:"Testförslag "+String(index+1),operation_type:'create_supplier',actor_type:'user',risk_level:index===0||index===53?'high':'low',created_at:new Date().toISOString(),params:{},preview_data:{}}))
window.saved=[]
let calls=0, verifications=0
window.fetch=async (url,options={})=>{
 if(url.startsWith('/api/pending-operations?')){
  const q = new URL(url,location.href).searchParams
  const filtered=rows.filter(row=>row.status===q.get('status')&&(!q.get('operation')||q.get('operation')===row.id)&&(q.get('source')!=='high_risk'||row.risk_level==='high'))
  const offset=Number(q.get('offset')??0)
  return Response.json({count:filtered.length,data:filtered.slice(offset,offset+Number(q.get('limit')))})
 }
 window.saved.push({url,body:JSON.parse(options.body)})
 if(url.endsWith('/memory')&&++calls===1)throw new Error('lost response')
 if(url.endsWith('/verify')&&++verifications===1)throw new Error('verify interrupted')
 return Response.json({data:{}})
}
function App(){
 if(location.pathname==='/pending')return <Pending/>
 return <AgentOnboarding companyName="Testbolag" companyId="a" initialFields={{city:'Teststad',sni_codes:[],entity_type_label:'Aktiebolag'}} atomTitles={{}} canInterview={false} existingProfile={{avatar_id:'notionists-4',display_name:'Sim',horizontal_atoms:['ett','två'],vertical_atoms:[],modifier_atoms:[],profile_summary:'Syntetisk profil'}}/>
}
createRoot(document.getElementById('root')).render(<App/>)`,resolveDir:process.cwd(),loader:'jsx'},plugins:[{name:'fixture',setup(b){
 b.onResolve({filter:/.*/}, args=>Object.hasOwn(mocks,args.path)?{path:args.path,namespace:'fixture'}:null)
 b.onLoad({filter:/.*/,namespace:'fixture'},args=>({loader:'jsx',contents:mocks[args.path],resolveDir:process.cwd()}))
}}]}).catch(()=>process.exitCode=1)
