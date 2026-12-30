const esbuild=require(process.cwd()+'/node_modules/esbuild')
esbuild.build({bundle:true,jsx:'automatic',platform:'browser',outfile:process.env.FORM_OUTPUT+'/ui.js',define:{'process.env.NODE_ENV':'"production"'},
stdin:{contents:`import {createRoot} from 'react-dom/client'
import {useState} from 'react'
import {FrameworkReview} from './components/bookkeeping/year-end/FrameworkReview'
function App(){
 const [value,setValue]=useState({periodStart:'2026-01-01',periodEnd:'2026-12-31'})
 window.answers=value
 return <div style={{maxWidth:720,padding:16,margin:'auto'}}><FrameworkReview value={value} onChange={setValue}/></div>
}
createRoot(document.getElementById('root')).render(<App/>)`,resolveDir:process.cwd(),loader:'jsx'}}).catch(()=>process.exitCode=1)
