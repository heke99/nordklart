const esbuild=require(process.cwd()+'/node_modules/esbuild')
const mocks={
 './DepreciationPanel':'export const DepreciationPanel=()=>null',
 './EfDeclarationSection':'export const EfDeclarationSection=()=>null',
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
import { DispositionsStep } from './components/bookkeeping/year-end/DispositionsStep'
window.readCount=0
window.sent=null
window.fetch=async (url,options={})=>{
 if(options.method==='POST'){
   window.sent=JSON.parse(options.body)
   if(window.sent.expectedAmounts.bolagsskatt===16995){
     return Response.json({recalculated:{periodiseringsfond_avsattning:25000,bolagsskatt:17510}},{status:409})
   }
   window.saves=(window.saves||0)+1
   return Response.json({data:{staged:{count:1}}})
 }
 if(window.funds) return Response.json({data:{entityType:'aktiebolag',netResultBefore:100000,proposals:[
   {kind:'periodiseringsfond_avsattning',label:'Fond',amount:27500,warnings:[],lines:[{},{}]},
   {kind:'bolagsskatt',label:'Bolagsskatt',amount:16995,warnings:[],lines:[{},{}]},
 ]}})
 const slp = {kind:'sarskild_loneskatt',label:'Stäm av särskild löneskatt',description:'Kontrollera',amount:0,lines:[],warnings:['740 kr för mycket']}
 if (window.readCount++) Object.assign(slp,{label:'Pensionsskatt',amount:4260,warnings:['Preliminärt underlag'],lines:[{},{}]})
 return Response.json({data:{proposals:[slp],entityType:'aktiebolag',netResultBefore:100000}})
}
const App=()=> <DispositionsStep periodId="p" companyId="c" onBack={()=>{}} onContinue={()=>{}}/>
createRoot(document.getElementById('root')).render(<App/>)`,resolveDir:process.cwd(),loader:'jsx'},plugins:[{name:'fixture',setup(b){
 b.onResolve({filter:/.*/}, args=>Object.hasOwn(mocks,args.path)?{path:args.path,namespace:'fixture'}:null)
 b.onLoad({filter:/.*/,namespace:'fixture'},args=>({loader:'jsx',contents:mocks[args.path],resolveDir:process.cwd()}))
}}]}).catch(()=>process.exitCode=1)
