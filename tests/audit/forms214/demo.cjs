const esbuild=require(process.cwd()+'/node_modules/esbuild')
const mocks={
 'next-intl':"export const useTranslations=()=>Object.assign(key=>key,{rich:key=>key}),useLocale=()=>'sv-SE'",
 'next/link':'export default function Link(props){return <a {...props}/>}',
 'next/navigation':"export const useSearchParams=()=>new URLSearchParams(),useRouter=()=>({refresh(){}})",
 '@/lib/supabase/client':"export function createClient(){return {auth:{getUser:async()=>({data:{user:null}})}}}",
 '@/lib/recapt':'export const clearRecaptIdentity=()=>{}',
 '@/components/branding/BrandWordmark':'export const BrandWordmark=()=>null',
 '@/components/auth/AuthLegalFooter':'export const AuthLegalFooter=()=>null,LegalInlineLinks=()=>null',
 '@/components/ui/use-toast':'const toast=console.log;export const useToast=()=>({toast})',
 '@/contexts/CompanyContext':"export const useCompany=()=>({company:{id:'org',entity_type:'aktiebolag'}})",
}
esbuild.build({bundle:true,jsx:'automatic',platform:'browser',outfile:process.env.FORM_OUTPUT+'/ui.js',define:{'process.env.NODE_ENV':'"production"'},
stdin:{contents:`import {createRoot} from 'react-dom/client'
import App from './app/(dashboard)/skattekonto/page'
window.mode='good'
window.fetch=async (url,options={})=>{
 if(url.endsWith('/sync')){window.mode='outage'; return Response.json({data:{booked:1,upcoming:0}})}
 if(url.endsWith('/saldo'))return Response.json({data:null})
 if(!url.endsWith('/transaktioner'))throw new Error(url)
 if(mode==='outage')return Response.json({},{status:503})
 if(mode==='disabled')return Response.json({code:'EXTENSION_DISABLED'},{status:503})
 if(mode==='forbidden')return Response.json({},{status:403})
 if(mode==='unauthorized')return Response.json({},{status:401})
 const booked=['draft','posted','reversed','cancelled',null].map((status,i)=>({id:String(i),journal_entry_id:status?i+1:null,journal_entry:{status},journal_link_removed_at:status?null:'stamp',transaktionstext:'Syntetisk rad '+i,belopp_skatteverket:123,transaktionsdatum:'2026-03-03'}))
 return Response.json({data:{booked:mode==='empty'?[]:booked,overdue:[],upcoming:[]}})
}
createRoot(document.getElementById('root')).render(<App/>)`,resolveDir:process.cwd(),loader:'jsx'},plugins:[{name:'fixture',setup(b){
 b.onResolve({filter:/.*/}, args=>Object.hasOwn(mocks,args.path)?{path:args.path,namespace:'fixture'}:null)
 b.onLoad({filter:/.*/,namespace:'fixture'},args=>({loader:'jsx',contents:mocks[args.path],resolveDir:process.cwd()}))
}}]}).catch(()=>process.exitCode=1)
