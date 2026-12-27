"""Run in an isolated checkout with Vitest and pdftotext."""
from pathlib import Path
import tempfile, subprocess
dir=Path('lib/bokslut/arsredovisning/__tests__')
base=(dir/'arsredovisning-k3.test.ts').read_text().split("describe('buildArsredovisningData")[0]
base+="""
it('X2 policies from wrong period',async()=>{
 const db=makeSupabase({accountingFramework:'k2',agmDate:'2026-05-01'})
 const common={acquisition_cost:60000,salvage_value:0,useful_life_months:60}
 mockedListAssets.mockResolvedValue([
  {...common,category:'computer',acquisition_date:'2025-01-01',disposed_at:'2026-02-01'},
  {...common,category:'vehicle',acquisition_date:'2026-03-01',disposed_at:null}
 ] as any)
 const d=await buildArsredovisningData(db as never,'co1','fp1')
 const policy=d.noter.find(n=>n.title==='Avskrivningar')!.body
 const note=d.noter.find(n=>n.title==='Anläggningstillgångar')!.body
 expect(policy).toContain('Fordon: 5 år')
 expect(policy).not.toContain('Datorer')
 expect(note).toContain('Datorer')
 expect(note).not.toContain('Fordon')
})
"""
digital=Path('tests/audit/ars-digital.test.ts.txt').read_text().split("it('chair decision")[0]
digital+="""
import {applyVerifiedComparativeSnapshot} from '../../formal-report/k2-model'
import {overviewRowFromSnapshot} from '../comparatives'
import {buildAnlaggningstillgangarNote} from '../anlaggningstillgangar-note'
async function validate(){
 const ix=await input()
 expect(runPreflightChecks(ix,todayIso).errors).toEqual([])
 expect(runAnnualReportPreflight(data,state).issues.filter(i=>i.severity==='blocking')).toEqual([])
 expect(compareCoreAmounts(coreAmountsFromAnnualReport(data),coreAmountsFromIxbrl(ix)).match).toBe(true)
 const bytes=await renderToBuffer(ArsredovisningPDF({data,isDraft:false,draftBlockers:[]}))
 const pdf=execFileSync('pdftotext',['-nopgbrk','-','-'],{input:bytes,encoding:'utf8'}).replace(/\\s+/g,' ')
 const xhtml=generateK2IxbrlDocument(ix,{isDraft:false}).xhtml
 return {pdf,xhtml,ix}
}
it('X3 asset note vs ledger',async()=>{
 const note=buildAnlaggningstillgangarNote({noteNumber:2,assets:[{category:'computer',acquisition_cost:60000,acquisition_date:'2025-01-01',salvage_value:0,useful_life_months:60,disposed_at:null}],periodStart:period.period_start,periodEnd:period.period_end})
 data.noter.push(note)
 const {pdf,xhtml,ix}=await validate()

 expect(ix.totals.anlaggningstillgangar.current).toBe(0)
 expect(pdf).toContain('Utgående redovisat värde: 48 041')
 expect(xhtml).toContain('Utgående redovisat värde: 48')
 data.noter.pop()
})
it.each([false,true])('comparison drift, prior imbalance %s',async(bad)=>{
 const prior={id:'prev',name:'2024',period_start:'2024-01-01',period_end:'2024-12-31'}
 const orig=db.from
 db.from=(t:string)=>{
   const q=orig(t)
   if(t==='fiscal_periods'){
     q.order=()=>({data:[period,prior]})
     q.maybeSingle=()=>({data:prior})
     q.single=()=>({data:{...period,previous_period_id:'prev'}})
   }
   return q
 }
 data.prior_period={id:'prev',name:'2024',source_type:'manually_verified'}
 const historical=structuredClone(model)
 if(bad){
   historical.totals.tillgangar.current=35000
   historical.nodes.find(x=>x.key.endsWith(':tillgangar'))!.current=35000
 }
 data.formal_report=applyVerifiedComparativeSnapshot(model,historical)
 data.resultatrakning=formalIncomeStatementLines(data.formal_report)
 data.balansrakning=formalBalanceSheetLines(data.formal_report)
 data.forvaltningsberattelse.flerarsoversikt=data.forvaltningsberattelse.flerarsoversikt.slice(-1)
 data.forvaltningsberattelse.flerarsoversikt.unshift(overviewRowFromSnapshot({overview_snapshot:[{year:'2024',net_revenue:bad?100:9876,result_after_financial:bad?100:4321,soliditet_pct:100}]} as any,'2024'))
 const {pdf,xhtml,ix}=await validate()
 db.from=orig
 if(bad){expect(ix.totals.tillgangar.previous).toBe(35000);expect(ix.totals.egetKapitalSkulder.previous).toBe(25100);expect(pdf).toContain("35 000");return}
 expect(pdf).toContain('9 876 100 4 321 100')
 expect(pdf).toContain('Nettoomsättning 100 100')
 expect(ix.forvaltningsberattelse.flerarsoversikt[1]).toMatchObject({nettoomsattning:100,resultatEfterFinansiellaPoster:100})
 expect(xhtml.replace(/\\s/g,'')).not.toContain('9876')
})
"""
with tempfile.NamedTemporaryFile(mode='w',suffix='.test.ts',dir=dir) as a,tempfile.NamedTemporaryFile(mode='w',suffix='.test.ts',dir=dir) as b:
 for f,s in [(a,base),(b,digital)]:
  f.write(s)
  f.flush()
 subprocess.run(['node_modules/.bin/vitest','run','--project','unit','--maxWorkers=1',a.name,b.name],check=True)
