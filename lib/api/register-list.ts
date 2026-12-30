import { countedRows } from '@/lib/supabase/counted-rows'
import type { SupabaseClient } from '@supabase/supabase-js'

type Register = 'customers' | 'suppliers' | 'articles'

export function registerList<T>(
  supabase: SupabaseClient,
  companyId: string,
  table: Register,
  params: URLSearchParams,
) {
  return readRegister<T>(supabase, companyId, table, { params, columns: '*' })
}

// Customer and supplier exports include archived rows. Article exports
// hide inactive rows by default. Never fetch the encrypted personal number.
export function registerExportRows<T>(
  supabase: SupabaseClient, companyId: string, table: Register, includeInactive = false,
) {
  const columns = table === 'customers'
    ? 'id,name,org_number,personal_number_last4,customer_type,email,phone,address_line1,address_line2,postal_code,city,country,vat_number,default_payment_terms,notes'
    : '*'
  const params = table === 'articles' && !includeInactive ? new URLSearchParams() : null
  return readRegister<T>(supabase, companyId, table, { params, columns })
}

async function readRegister<T>(
  supabase: SupabaseClient,
  companyId: string,
  table: Register,
  { params, columns }: { params: URLSearchParams | null; columns: string },
) {
  const term = params?.get('q')?.trim()
  return countedRows<T & { id: string }>(async ({ from, to }) => {
    let query = supabase.from(table).select(columns, { count: 'exact' }).eq('company_id', companyId)
    if (params && table === 'articles') {
      if (params.get('include_inactive') !== '1') query = query.eq('active', true)
    } else if (params) {
      query = params.get('archived') === '1'
        ? query.not('archived_at', 'is', null)
        : query.is('archived_at', null)
    }
    if (term) query = query.ilike('name', '%' + term.replace(/[\\%_]/g, '\\$&') + '%')
    const { data, error, count } = await query.order('name').order('id').range(from, to)
    return { data: data as unknown as (T & { id: string })[] | null, error, count }
  }, row => row.id)
}
