"""Run from a checkout with npm dependencies, vitest and Poppler. Only synthetic data."""
from pathlib import Path
import tempfile, subprocess, os

root = Path.cwd()
annual = root/'lib/bokslut/arsredovisning/__tests__'
tax = root/'lib/reports/ink2/__tests__'
base = (annual/'arsredovisning-k3.test.ts').read_text().split("describe('buildArsredovisningData")[0]
base = base.replace('description: null,',"""description: 'Butik', important_events: 'Inga', resultatdisposition: 'Balanseras',
                        events_after_balance_sheet:'Brand efter balansdagen, skada 125000 kr',""").replace('important_events: null,','').replace('resultatdisposition: null,','')
base = base.replace('eq: () => Promise.resolve({ count: 0, error: null })',"""data: [{employment_start:'2025-12-01',employment_end:null,employment_degree:100}], error:null""")
base += """
import {writeFileSync} from 'node:fs'
import {renderToBuffer} from '@react-pdf/renderer'
import {execFileSync} from 'node:child_process'
import {ArsredovisningK3PDF} from '../arsredovisning-k3-pdf'
import {ArsredovisningPDF} from '../arsredovisning-pdf'
import {runAnnualReportPreflight} from '../preflight'
for(const framework of ['k2','k3'] as const){
  it('AUDIT PDF '+framework,async()=>{
    const db=makeSupabase({accountingFramework:framework,agmDate:'2026-07-01'})
    const d=await buildArsredovisningData(db as never,'co1','fp1')
    expect(db.from).toHaveBeenCalledWith('employees')
    expect(d.forvaltningsberattelse.events_after_balance_sheet).toContain('125000')
    const template=framework==='k2'?ArsredovisningPDF:ArsredovisningK3PDF
    const bytes=await renderToBuffer(template({data:d,isDraft:true,draftBlockers:[]}))
    const text=execFileSync('pdftotext',['-nopgbrk','-','-'],{input:bytes,encoding:'utf8'}).replace(/\\s+/g,' ')
    if(process.env.AUDIT_OUT)writeFileSync(process.env.AUDIT_OUT+'/'+framework+'.pdf',bytes)
    const event=text.includes('125000')
    const denial=text.includes('Inga väsentliga händelser har inträffat efter')
    const noStaff=text.includes('inte haft några anställda')
    const note=d.noter.some(n=>n.body.includes('125000'))
    const late=d.warnings.some(w=>w.includes('6-månadersgränsen'))
    console.log('AUDIT',JSON.stringify({framework,event,denial,noStaff,note,late}))
    expect({event,denial,noStaff,note,late}).toEqual({event:framework==='k2',denial:framework==='k3',noStaff:true,note:false,late:false})
    expect(d.noter.find(n=>n.title==='Ställda säkerheter')?.body).toBe('Inga.')
    expect(d.unconfirmed_defaults).toEqual([])
    d.forvaltningsberattelse.flerarsoversikt = [100,150].map((net_revenue,i)=>({year:String(2024+i),net_revenue,result_after_financial:0,soliditet_pct:50}))
    const pre=runAnnualReportPreflight(d,{period_closed:true,ledger_locked:true,closing_entry_id:'x'})
    expect(pre.issues.some(i=>/omsättning|30 procent/.test(i.message))).toBe(false)
  })
}
"""
if os.getenv('AUDIT_YEAR') == '2026':
    base = base.replace('2026-07-01','2027-07-01').replace('2025','2026')
sru = (tax/'sru-generator.test.ts').read_text().split("describe('INK2 SRU Generator'")[0]+"""
import {CLASS_1_ACCOUNTS} from '@/lib/bookkeeping/bas-data/class-1-assets'
import {INK2R_ACCOUNT_MAPPINGS,isAccountInMapping} from '../account-mappings'
it('AUDIT F26',()=>{
  const cat=CLASS_1_ACCOUNTS.find(a=>a.account_number==='1930')?.sru_code
  const codes=INK2R_ACCOUNT_MAPPINGS.filter(m=>isAccountInMapping('1930',m)).map(m=>m.sruCode)
  const dec=makeDeclaration()
  const file=generateSRUSubmission({...dec,ink2r:{...dec.ink2r,[codes[0]]:123456}}).blanketterSru
  console.log('AUDIT',JSON.stringify({cat,codes,file:file.match(/#UPPGIFT [0-9]+ 123456\\b/g)}))
  expect(cat).toBe('7212')
  expect(codes).toEqual(['7281'])
  expect(file).toContain('#UPPGIFT 7281 123456')
  expect(file).not.toContain('#UPPGIFT 7212 123456')
})
"""
with tempfile.NamedTemporaryFile(mode='w',suffix='.test.ts',dir=annual) as a, tempfile.NamedTemporaryFile(mode='w',suffix='.test.ts',dir=tax) as b:
    for f, source in ((a,base),(b,sru)):
        f.write(source)
        f.flush()
    subprocess.run(['node_modules/.bin/vitest','run','--project','unit','--maxWorkers=1',a.name,b.name],check=True)
