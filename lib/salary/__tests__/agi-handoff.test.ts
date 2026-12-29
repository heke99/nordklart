import { describe, expect, it } from 'vitest'
import { agiFingerprint, AgiConflict, buildAgiUnderlag, checkAgiSubmission } from '@/extensions/general/skatteverket/lib/declaration-prep'

const xml = '<gem:AgRegistreradId faltkod="201">165561234567</gem:AgRegistreradId>' +
  '<gem:RedovisningsPeriod faltkod="006">202601</gem:RedovisningsPeriod>' +
  '<gem:SummaArbAvgSlf faltkod="487">314</gem:SummaArbAvgSlf>'
const expected = { period:'202601', arbetsgivare:'165561234567', inlamningId:17, salaryRunId:'run' }
function payroll(change: string) {
  const declaration = {
    salary_run_id:'run', employee_count:1, period_year:2026, period_month:1, total_tax:0, total_avgifter:314,
    status: change === 'pending' ? 'pending_signature' : 'generated',
    xml_content: xml + change, is_correction:true,
  }
  return { from(table:string) {
    return {
      select(){return this},eq(){return this},order(){return this},limit(){return this},
      in(){return this},gte(){return this},lte(){return this},
      single:async()=>({data:table==='company_settings' ? {org_number:'5561234567',entity_type:'aktiebolag'} :
        {status:'booked',payment_date:'2026-01-23'}}),
      maybeSingle:async()=>({data:declaration}),
      then(resolve:(value:unknown)=>void) {
        resolve(table==='salary_runs'?{data:change==='second'?[{id:'run'},{id:'other'}]:[{id:'run'}]}:
          {data:[{tax_withheld:0,avgifter_rate:0.3142,avgifter_amount:314}],count:change==='short'?2:1})
      },
    }
  }} as never
}
describe('AGI review',()=>{
  it.each(['second','pending','short','<gem:TotalSjuklonekostnad faltkod="499">','<gem:Franvarouppgift>'])(
    'blocks stale declarations before transfer (%s)',async change=>{
      await expect(buildAgiUnderlag(payroll(change),'company','run')).rejects.toThrow(AgiConflict)
    })
  it('rechecks the month, employer, submission and exact XML before signing',async()=>{
    const saved = JSON.stringify({...expected,xmlFingerprint:await agiFingerprint(xml)})
    await expect(checkAgiSubmission(payroll(''),'company',saved,expected)).resolves.toMatchObject({salaryRunId:'run'})
    for (const change of ['second','new version']) {
      await expect(checkAgiSubmission(payroll(change),'company',saved,expected)).rejects.toThrow(AgiConflict)
    }
    for (const mismatch of [{period:'202602'},{arbetsgivare:'other'},{inlamningId:19}]) {
      await expect(checkAgiSubmission(payroll(''),'company',saved,mismatch)).rejects.toThrow(AgiConflict)
    }
  })
})
