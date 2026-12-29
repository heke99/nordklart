import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'

export const salaryVacationRule = z.enum(['procentregeln', 'sammaloneregeln', 'none'])
export const salarySupplement = z.union([z.literal(0.0043), z.literal(0.008)])

const settings = z.object({
  salary_vacation_rule: salaryVacationRule,
  salary_semestertillagg_rate: salarySupplement,
  default_voucher_series_per_source_type: z.object({salary_payment: z.string().regex(/^[A-Z]$/).optional()}),
})

export function salaryDefaults(data: unknown) {
  const result = settings.safeParse(data)
  if (!result.success) return null
  return {
    vacation_rule: result.data.salary_vacation_rule,
    semestertillagg_rate: result.data.salary_semestertillagg_rate,
    voucher_series: result.data.default_voucher_series_per_source_type.salary_payment ?? 'A',
  }
}

export type SalaryDefaults = NonNullable<ReturnType<typeof salaryDefaults>>

export async function loadSalaryDefaults(supabase: SupabaseClient, companyId: string) {
  const { data, error } = await supabase.from('company_settings')
    .select('salary_vacation_rule,salary_semestertillagg_rate,default_voucher_series_per_source_type')
    .eq('company_id', companyId)
    .single()
  return error ? null : salaryDefaults(data)
}
