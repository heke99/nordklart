import { describe, expect, it } from 'vitest'
import { employeeListForReview, employeeIdentityFields, employeeIdentityReadable, forPayrollCalculation, legacyEmployeeExists, readEmployeeIdentity } from '../employee-identity'
import { salaryDefaults } from '../defaults'
import { decryptPersonnummer } from '../personnummer'
import { CreateSalaryRunSchema, UpdateEmployeeSchema, UpdateSettingsSchema, UpsertWorkedDaySchema, BatchUpsertWorkedDaysSchema } from '@/lib/api/schemas'
import type { SupabaseClient } from '@supabase/supabase-js'

describe('F84 / F13 employee compatibility', () => {
  const identity = '190001010008'
  it('flags only matching active identities for review and omits the identifying fields', () => {
    const active = {personnummer: identity, is_active:true}
    const rows = employeeListForReview([
      active, {...employeeIdentityFields('company-1', identity), is_active:true},
      {...active,is_active:false}, {...active,personnummer:'invalid'}, {...active,personnummer:'200001010008'},
    ])
    expect(rows.map(row => row.identity_review)).toEqual(['duplicate','duplicate',null,'invalid',null])
    expect(JSON.stringify(rows)).not.toContain('identity_reference')
    expect(JSON.stringify(rows)).not.toContain('personnummer_last4')
  })
  it('stores the dashboard representation and a stable, company-specific reference', () => {
    const row = employeeIdentityFields('company-1', identity)
    expect(row.personnummer).not.toEqual(identity)
    expect(readEmployeeIdentity(row.personnummer)).toEqual(identity)
    expect(employeeIdentityFields('company-1', identity).identity_reference).toBe(row.identity_reference)
    expect(employeeIdentityFields('company-2', identity).identity_reference).not.toBe(row.identity_reference)
  })
  it('accepts validated historical v1 records in payroll, rejects unreadable records', () => {
    expect(decryptPersonnummer(forPayrollCalculation(identity))).toBe(identity)
    expect(employeeIdentityReadable('190001010000')).toBe(false)
    expect(employeeIdentityReadable('invalid')).toBe(false)
  })
  it('checks both prior representations and fails closed on incomplete queries', async () => {
    const rows = [{personnummer:identity}]
    const query = {eq:()=>query,is:()=>query,data:rows,count:1,error:null}
    const db = {from:()=>({select:()=>query})} as unknown as SupabaseClient
    expect(await legacyEmployeeExists(db,'company-1',identity)).toBe(true)
    rows[0] = employeeIdentityFields('company-1', identity)
    expect(await legacyEmployeeExists(db,'company-1',identity)).toBe(true)
    query.count=2
    await expect(legacyEmployeeExists(db,'company-1',identity)).rejects.toThrow()
  })
})

describe('F197 / F198 salary preferences', () => {
  const prefs = { salary_vacation_rule:'sammaloneregeln', salary_semestertillagg_rate:0.008,
    default_voucher_series_per_source_type:{salary_payment:'L'} }
  it('can persist just one voucher series and derive payroll defaults', () => {
    const settings = UpdateSettingsSchema.parse(prefs)
    expect(salaryDefaults(settings)).toEqual({vacation_rule:'sammaloneregeln',semestertillagg_rate:0.008,voucher_series:'L'})
    expect(UpdateSettingsSchema.safeParse({default_voucher_series_per_source_type:{manual:'E'}}).success).toBe(true)
  })
  it('does not silently replace invalid payroll settings with defaults', () => {
    expect(salaryDefaults({})).toBeNull()
    expect(UpdateSettingsSchema.safeParse({...prefs, salary_semestertillagg_rate:0.8}).success).toBe(false)
    expect(UpdateSettingsSchema.safeParse({default_voucher_series_per_source_type:{manual:'EE'}}).success).toBe(false)
  })
})

describe('F33 salary dates and conditions',()=>{
  it('rejects invalid calendar dates and shift windows',()=>{
    expect(CreateSalaryRunSchema.safeParse({period_year:2026,period_month:9,payment_date:'2026-09-31'}).success).toBe(false)
    const shift={start_time:'18:00',end_time:'22:00',hours:4}
    expect(UpsertWorkedDaySchema.parse({work_date:'2026-09-30',...shift})).toMatchObject(shift)
    expect(BatchUpsertWorkedDaysSchema.parse({dates:['2026-09-30'],...shift})).toMatchObject(shift)
    expect(UpsertWorkedDaySchema.safeParse({work_date:'2026-09-30',...shift,start_time:'26:00'}).success).toBe(false)
  })
  it('preserves stored secondary income when switching to monthly pay',()=>{
    const patch=UpdateEmployeeSchema.parse({salary_type:'monthly',monthly_salary:21000})
    expect({...{is_sidoinkomst:true},...patch}).toMatchObject({is_sidoinkomst:true,monthly_salary:21000})
  })
})
