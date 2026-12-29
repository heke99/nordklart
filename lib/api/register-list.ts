import type { SupabaseClient } from '@supabase/supabase-js'
import { fetchAllRows } from '@/lib/supabase/fetch-all'

export async function registerList<T>(
  supabase: SupabaseClient,
  companyId: string,
  table: 'customers' | 'suppliers' | 'articles',
  params: URLSearchParams,
) {
  return fetchAllRows<T>(({ from, to }) => {
    let query = supabase.from(table).select('*').eq('company_id', companyId)
    if (table === 'articles') {
      if (params.get('include_inactive') !== '1') query = query.eq('active', true)
    } else {
      query = params.get('archived') === '1'
        ? query.not('archived_at', 'is', null)
        : query.is('archived_at', null)
    }
    const term = params.get('q')?.trim()
    if (term) query = query.ilike('name', '%' + term.replace(/[\\%_]/g, '\\$&') + '%')
    return query.order('name').order('id').range(from, to) as unknown as PromiseLike<{
      data: T[] | null
      error: { message: string } | null
    }>
  })
}
