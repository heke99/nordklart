import { expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { buildK2FormalReportModel } from '../../formal-report/k2-model'
import { buildFlerarsoversikt } from '../build-data'
import type { VerifiedComparativeSnapshot } from '../comparatives'

const row = (account_number: string, closing_debit: number, closing_credit: number) => ({
  account_number, account_name: account_number, closing_debit, closing_credit,
})

// 100 000 assets each year. Equity excluding reserves is 20, 30, 40 and
// 50 thousand respectively. With 10 000 reserves the adjustment is 7 940.
function model(i: number) {
  const net = 10000 + i * 1000
  const result = net - 8000
  const equity = 20000 + i * 10000
  return buildK2FormalReportModel({
    full: [row('1930',100000,0),row('2081',0,equity-result),row('2099',0,result),
      row('2122',0,10000),row('2440',0,90000-equity)],
    preClosing:[row('3001',0,net),row('5010',8000,0)],
  },null)
}

const years = [2021,2025,2023,2026,2022,2024].map(y => ({
  id:String(y),name:String(y),period_start:y+'-01-01',period_end:y+'-12-31',
}))
const expected = [27.9,37.9,47.9,57.9].map((soliditet_pct,i) => ({
  year:String(2022+i),net_revenue:10000+i*1000,result_after_financial:2000+i*1000,soliditet_pct,
}))

function source(index: number, overrides: Record<string,unknown> = {}): VerifiedComparativeSnapshot {
  return {
    id:'s'+index,source_type:'manually_verified',source_fiscal_period_id:expected[index].year,
    source_label:'Fastställd handling',verified_at:'2026-01-01',verified_by:'u',
    formal_report_snapshot:model(index),overview_snapshot:[{...expected[index],...overrides}],
  }
}
function overview(overrides: Record<string,unknown> = {}, offline=false) {
  const db = {
    from(table:string) {
      expect(table).toBe('annual_report_comparative_snapshots')
      let year = ''
      return {
        select(){return this}, is(){return this},
        eq(key:string,value:string){
          if(key==='company_id') expect(value).toBe('company')
          if(key==='source_fiscal_period_id') year=value
          return this
        },
        async maybeSingle(){
          expect(['2022','2023']).toContain(year)
          return offline ? {error:{message:'offline'}} : {data:year==='2022'?source(0,overrides):source(1)}
        },
      }
    },
  } as unknown as SupabaseClient
  return buildFlerarsoversikt(db,'company','2025',years,'k2',source(2),model(3))
}

it('Å4 uses four chronological years, excluding future periods and reusing the classified current report', async () => {
  expect(await overview()).toEqual([...expected.slice(0,3),{...expected[3],data_missing:false}])
})
it.each([{soliditet_pct:20},{soliditet_pct:'27.9'},{data_missing:true},{net_revenue:10001},{result_after_financial:1999}])(
  'Å4 refuses inconsistent values in the oldest year %j', async invalid => {
    const rows = await overview(invalid)
    expect(rows[0]).toMatchObject({year:'2022',data_missing:true})
    expect(rows[1]).toEqual(expected[1])
  },
)
it('Å4 distinguishes unavailable history from missing data',async()=>{
  await expect(overview({},true)).rejects.toThrow('offline')
})
