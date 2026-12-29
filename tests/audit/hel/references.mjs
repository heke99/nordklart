// Confirm that rendered record links have corresponding rows in the local fixture.
// This is a referential check. Access or a successful rendering needs a separate test.
import {fixture,sql} from '../ui/lab.mjs'
import {out,repo} from '../inventory.mjs'
import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
if (!sql('show data_directory').endsWith('/pghel14'))throw Error('Local pghel14 fixture required')
const data=JSON.parse(readFileSync(out+'/hel/combined.json','utf8'))
assert.equal(data.length,352)
const lookup={
  '/customers/[id]':'customers',
  '/articles/[id]':'articles',
  '/suppliers/[id]':'suppliers',
  '/platform/companies/[id]':'companies',
  '/invoices/[id]':'invoices',
  '/invoices/[id]/edit':'invoices',
  '/invoices/[id]/credit':'invoices',
  '/invoices/recurring/[id]':'recurring_invoice_schedules',
  '/supplier-invoices/[id]':'supplier_invoices',
  '/bookkeeping/[id]':'journal_entries',
  '/assets/[id]/dispose':'assets',
  '/salary/employees/[id]':'employees',
  '/salary/runs/[id]':'salary_runs',
  '/salary/runs/[id]/employees/[id]':'salary_run_employees',
}
const groups=new Map()
for(const x of data)for(const l of x.links){
  if(l.kind!=='local'||!Object.hasOwn(lookup,l.path)||!l.exact)continue
  const key=x.role+' '+l.path, table=lookup[l.path]
  if(!groups.has(key))groups.set(key,{table,path:l.path,role:x.role,refs:[]})
  const matches=l.exact.split('/').filter(k=>/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(k))
  assert.equal(matches.length,table==='salary_run_employees'?2:1)
  groups.get(key).refs.push(matches.join('/'))
}
const result=[['Roll','Sökväg','Länkar','Unika mål i gruppen','Matchade länkar','Saknad rad eller fel testbolag']]
for(const {role,path,table,refs} of groups.values()){
  const wanted=new Set(refs)
  const query=table==='salary_run_employees'
    ? "select s.id::text || '/' || x.employee_id::text from salary_run_employees x join salary_runs s on s.id=x.salary_run_id where s.company_id='"+fixture.company+"'"
    : "select id from "+table+" where id in ("+[...wanted].map(i=>"'"+i+"'").join(',')+")"+(table==='companies'?'':" and company_id='"+fixture.company+"'")
  const actual=new Set(sql(query).split('\n'))
  const hit=refs.filter(k=>actual.has(k)).length
  result.push([role,path,refs.length,wanted.size,hit,refs.length-hit])
}
writeFileSync(repo+'/docs/audits/system/underlag/hel-referenser.tsv',result.map(r=>r.join('\t')).join('\n')+'\n')
console.log('Kontrollerade',result.slice(1).reduce((n,r)=>n+r[2],0),'saknas',result.slice(1).reduce((n,r)=>n+r[5],0))
