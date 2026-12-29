import type { SupabaseClient } from '@supabase/supabase-js'
import { fetchAllRows } from '@/lib/supabase/fetch-all'
import { effectivePay, type StoredPay } from './effective-pay'
import { roundOre } from '@/lib/money'

export async function payHistory(db: SupabaseClient, companyId: string, paymentDate: string) {
  const rows = await fetchAllRows<StoredPay & { employee_id: string }>(async ({from, to}) => {
    const { data, error } = await db.from('salary_run_employees')
      .select('employee_id, gross_salary, tax_withheld, tax_withheld_override, net_salary, salary_run:salary_runs!inner(payment_date, status)')
      .eq('company_id', companyId)
      .eq('salary_run.status', 'booked')
      .gte('salary_run.payment_date', paymentDate.slice(0, 4) + '-01-01')
      .lte('salary_run.payment_date', paymentDate)
      .order('id')
      .range(from, to)
    if (error || !data) throw new Error('Lönehistorik kunde inte läsas')
    return { data, error: null }
  })
  const totals = new Map<string, {gross: number; tax: number; net: number}>()
  for (const row of rows) {
    const { tax, net } = effectivePay(row)
    if (![row.gross_salary, row.tax_withheld, row.net_salary, tax, net].every(Number.isFinite)) {
      throw new Error('Lönehistorik är ofullständig')
    }
    const current = totals.get(row.employee_id) ?? {gross: 0, tax: 0, net: 0}
    totals.set(row.employee_id, {
      gross: roundOre(current.gross + row.gross_salary),
      tax: roundOre(current.tax + tax),
      net: roundOre(current.net + net),
    })
  }
  return totals
}
