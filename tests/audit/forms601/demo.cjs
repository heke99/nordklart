const esbuild=require(process.cwd()+'/node_modules/esbuild')
const mocks={
 'next-intl':"export const useTranslations=()=>Object.assign(key=>key,{rich:key=>key}),useLocale=()=>'sv-SE'",
 'next/link':'export default function Link(){return null}',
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
import {useState} from 'react'
import {KPISettingsDialog} from './components/kpi/KPISettingsDialog'
import {CompanyMembersSection} from './components/settings/CompanyMembersSection'
import {BolagsverketRegistrySection} from './components/settings/BolagsverketRegistrySection'
import Register from './app/(auth)/register/page'
import Step from './components/onboarding/Step4VatAccounting'
import {getDefaultPreferences} from './lib/reports/kpi-definitions'
window.saved=[]
let calls=0
window.fetch=async (url,options={})=>{
 if(url==='/api/company/members')return Response.json({data:{canInvite:true,members:[{id:'m1',email:'synthetic@example.invalid',role:'viewer'}],invitations:[{id:'i',role:'viewer',email:'test@example.invalid',expires_at:'2001-01-01'}]}})
 if(url.endsWith('/snapshot'))return calls++?Response.json({snapshot:null}):Response.error()
 if(url.endsWith('/company-lookup')){
  const {organizationNumber}=JSON.parse(options.body)
  await new Promise(r=>setTimeout(r,200))
  return Response.json(organizationNumber==='5560125790'?{available:true,found:true,company:{organizationNumber,companyName:'Första AB',address:{street:'Gatan 1',postalCode:'12345',city:'Stad'}}}:{available:false})
 }
 throw new Error(url)
}
function App(){
 const [prefs,setPrefs]=useState(getDefaultPreferences())
 const [num,setNum]=useState('165560125790')
 return <>
 <KPISettingsDialog preferences={prefs} onSave={async data=>{saved.push(data);if(saved.length===1)return false;setPrefs(data);return true}} saving={false}/>
 <div id="member"><CompanyMembersSection/></div>
 <BolagsverketRegistrySection/>
 <button id="number" onClick={()=>setNum('5568554884')}>switch</button>
 <Step orgNumber={num} initialData={{vat_registered:true,moms_period:'monthly'}} onNext={()=>{}} onBack={()=>{}} isSaving={false}/>
 <Register/>
 </>
}
createRoot(document.getElementById('root')).render(<App/>)`,resolveDir:process.cwd(),loader:'jsx'},plugins:[{name:'fixture',setup(b){
 b.onResolve({filter:/.*/}, args=>Object.hasOwn(mocks,args.path)?{path:args.path,namespace:'fixture'}:null)
 b.onLoad({filter:/.*/,namespace:'fixture'},args=>({loader:'jsx',contents:mocks[args.path],resolveDir:process.cwd()}))
}}]}).catch(()=>process.exitCode=1)
